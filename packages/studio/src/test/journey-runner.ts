// journey-runner — headless replay harness for journey fixtures (spec 032).
//
// replayJourney(fixture) walks a JourneyFixture through the SAME two routing
// layers the live studio uses (research R1):
//   - cross-manifest-step transitions: steps/advance.ts's advance() +
//     steps/reducer.ts's applyStepCompletion()/recordStepCompletion().
//   - intra-step question routing: survey/SurveyRunner.tsx's exported pure
//     evalCondition/resolveNext/advanceThrough, driving loadFlowSourceDef()
//     over the SAME steps/flowSources.ts registry the runtime/dashboard use
//     (no second flow-routing source of truth).
//
// FR-004: store-free during replay in the sense that matters — no React
// render, no Playwright, no surveySessionStore navigation state (this harness
// tracks its own step cursor / selectedTrack / touchSeedSource locally rather
// than touching that store). It DOES drive workingCopyStore's real actions
// (recordPhase/recordAssignments/instantiateFrom*/lockDesktop/...) because
// those ARE "the working copy" FR-003(c) asks the harness to apply actions
// to; workingCopyStore has no per-test-isolated factory (unlike, say, a fresh
// Zustand `create()` call per fixture), so "a fresh working copy per fixture"
// is realised the same way every other headless test in this package gets
// isolation: reset() at the top of the call and again before returning,
// exactly the beforeEach/afterEach convention already used throughout
// packages/studio/src/**/*.test.ts (e.g. stores/workingCopyStore.test.ts,
// steps/reducer.test.ts). No fixture observes another fixture's state.
//
// Non-goals honoured (spec 032 §Requirements, FR-013/014/015):
//   - no window.__ksE2E__ telemetry;
//   - no bulk-scan of the import corpus;
//   - no per-key gallery decomposition — carve/mechanisms/touch steps record
//     their fixture's action-summary events VERBATIM and apply the minimal
//     store actions those steps' completions always fire (lockDesktop,
//     setTouchLayoutJson(null), recordAssignments([])) rather than deriving
//     them from simulated per-key edits.
//
// Steps with no modular flow AND no gallery-action-summary shape in this
// harness (marks/punctuation/invisibles) are completed as a no-op advance —
// this stands in for the real S0/gate auto-skip those steps' own React
// components apply when nothing applies (marks-free alphabet, etc). A fixture
// that needs one of these steps to carry a real side effect is outside this
// feature's scope (spec §9 loop primitive, FR-015).
//
// "convenience" is the ONE exception to that no-op treatment (closing the gap
// a permanently-skipping gate would leave invisible, spec 079): the harness
// computes the REAL tri-state gate (`computeConvenienceGate`) from the SAME
// pure needed-set pieces the live component and carve gallery both read
// (`@keyboard-studio/engine`'s `deriveCarveNeededSet` +
// `@keyboard-studio/contracts`'s `nonAlphabetConfirmedInventory`, over the
// working copy's own `session.alphabet`/`marksWorklist`/`confirmedInventory`)
// and a real `buildProducedSet(ir)` produced-set. A fixture that declares a
// "convenience" event asserts the gate opened (`applies`) and which offered
// candidates it retains; a fixture that declares none asserts the gate did
// NOT open — pinned from both sides, so a regression that made the gate
// permanently skip (or permanently open) fails the corpus replay rather than
// passing silently. See `deriveConvenienceGateInputs` and the "convenience"
// case below. `session.alphabet` itself is fixture-declared data
// (`confirmed_alphabet_bases`), not re-derived from raw Phase B answers —
// mirroring `expected_outcomes.axes`' role below: the real alphabet
// confirmation UI (CLDR/SLDR exemplar lookups, manual entry) is PhaseB.tsx's
// own React state, outside this headless harness's reach, exactly like the
// axis-derivation this module already declines to reimplement.

import type {
  KeyboardIR,
  IRGroup,
  StartKeyboard,
  VirtualFS,
  SurveyPhaseResult,
  SurveyAnswer,
  DiscoveryAxisVector,
} from "@keyboard-studio/contracts";
import {
  createVirtualFS,
  buildProducedSet,
  makeConfirmedAlphabet,
  nonAlphabetConfirmedInventory,
} from "@keyboard-studio/contracts";
import { makeTestIR, basicKbdus, makeStartKeyboard, irGroup, charRule } from "@keyboard-studio/contracts/fixtures";
import { deriveCarveNeededSet, generateKvksFromIR, oskContinueResult } from "@keyboard-studio/engine";
import { selectStrategy } from "../../../engine/src/strategy-selector/index.ts";
import { completeOskStep } from "../lib/oskStepCompletion.ts";
import { completeHtmlStep } from "../lib/htmlStepCompletion.ts";
import { completeFallbackPolicyStep } from "../lib/fallbackPolicyStepCompletion.ts";
import { computeConvenienceGate } from "../survey/convenience/convenienceGate.ts";
import { recommendedRemovalChars } from "../lib/irToCarveNodes.ts";
import { manifest } from "../steps/manifest.ts";
import { advance, STEPS_WITH_APPLY_COMPLETION } from "../steps/advance.ts";
import {
  applyStepCompletion,
  CHOOSE_START_STEP_ID,
  type ReducerDeps,
  type InstantiateResult,
} from "../steps/reducer.ts";
import {
  applyPhysicalCompletionEffects,
  applyTouchCompletionEffects,
  type TouchCompleteResult,
} from "../lib/assignLoopCompletion.ts";
import { useWorkingCopyStore, bindManifest } from "../stores/workingCopyStore.ts";
import { instantiateFromExistingWithIdentitySeed } from "../lib/confirmRebase.ts";
import { flowSources } from "../steps/flowSources.ts";
import { loadFlowSourceDef, screenIdForFlow } from "../steps/flowSources.ts";
import { evalCondition as _evalCondition, resolveNext, advanceThrough } from "../survey/SurveyRunner.tsx";
import type { FlowQuestion, SurveyContext } from "../survey/types.ts";
import {
  type JourneyFixture,
  type JourneyEvent,
  type JourneySurveyAnswerEvent,
  type JourneyEditorActionEvent,
  type EditorActionType,
  type ReplayResult,
  isEditorActionEvent,
  isSurveyAnswerEvent,
} from "../survey/journeyFixture.ts";

// Re-exported so callers (journey-runner.test.ts) can
// import evalCondition from one place if they need it; keeps the "drives
// SurveyRunner's exported pure functions" contract visible from this module.
export { _evalCondition as evalCondition, resolveNext, advanceThrough };
export type { ReplayResult } from "../survey/journeyFixture.ts";

// ---------------------------------------------------------------------------
// Manifest step <-> live modular flow (steps/flowSources.ts, "live" entries
// only — status:"proposed" flows, e.g. the demoted phase_a_identity, are
// intentionally unreachable here, same as the live survey).
// ---------------------------------------------------------------------------

// Derived from steps/flowSources.ts (the inverse of screenIdForFlow over the
// live flows), so a step's hosting flow is never a second hand-kept table. A
// screen hosting two live flows would make the inverse ambiguous: that throws.
const STEP_FLOW_IDS: Readonly<Record<string, string>> = (() => {
  const byStep: Record<string, string> = {};
  for (const [flowId, source] of Object.entries(flowSources)) {
    if (source.status !== "live") continue;
    const stepId = screenIdForFlow(flowId);
    if (stepId === undefined) continue;
    if (byStep[stepId] !== undefined) {
      throw new Error(`journey-runner: screen "${stepId}" hosts two live flows (${byStep[stepId]}, ${flowId})`);
    }
    byStep[stepId] = flowId;
  }
  return byStep;
})();

// ---------------------------------------------------------------------------
// Convenience gate (spec 079) — see the module header. Not a live modular
// flow, so — like "routing_group" (the backtrack sentinel documented in
// backtrack-journey.yaml) — a fixture declares its convenience decision under
// a harness-only sentinel questionId rather than a real registry question id.
// ---------------------------------------------------------------------------

/** Harness-only sentinel questionId for the "convenience" step's retain decision. */
const CONVENIENCE_RETAIN_QUESTION_ID = "convenience_retain";

/**
 * The produced/needed/hasSignal triple `computeConvenienceGate` needs, read
 * off the CURRENT working copy via the SAME pure needed-set pieces
 * `useCarveNeededSet` (the hook the live component and carve gallery both
 * call) composes — `deriveCarveNeededSet` + `nonAlphabetConfirmedInventory`,
 * unioned exactly as that hook's `tieredNeededSet` is. The one piece this
 * harness cannot reproduce is the hook's async CLDR/SLDR exemplar lookup
 * (`neededChars`) — there is no network/service layer in this headless
 * replay — so `hasSignal` degrades to the hook's own inventory-only fallback
 * (`tieredNeededSet.size > 0`), exactly what a real session sees before its
 * exemplar lookup resolves. `form` is left at the pure functions' NFC default
 * since this harness's fixtures carry no `marksOutputForm` (the marks series
 * stays a no-op here — see module header).
 */
function deriveConvenienceGateInputs(): { produced: Set<string>; neededSet: Set<string>; hasSignal: boolean } {
  const state = useWorkingCopyStore.getState();
  const produced = state.ir !== null ? buildProducedSet(state.ir) : new Set<string>();
  const carveNeeded = deriveCarveNeededSet({
    alphabet: state.session.alphabet,
    worklist: state.session.marksWorklist,
    ...(state.session.marksOutputForm !== undefined ? { outputForm: state.session.marksOutputForm } : {}),
  });
  const nonAlphabetConfirmed = nonAlphabetConfirmedInventory(state.session.confirmedInventory, state.session.alphabet);
  const neededSet = new Set([...carveNeeded.requiredPrimary, ...carveNeeded.optionalSecondary, ...nonAlphabetConfirmed]);
  return { produced, neededSet, hasSignal: neededSet.size > 0 };
}

// ---------------------------------------------------------------------------
// Base-keyboard fixtures for the "choose_base" step (T008/T009's persona
// source_keyboard field). basic_kbdus reuses the real StartKeyboard fixture
// (@keyboard-studio/contracts/fixtures); bj_cree_woods carries the REAL
// identity from docs/keyboard-index.md row 41 (id/path/languages) but a
// representative SYNTHETIC IR built with makeTestIR — the same convention
// packages/studio's other headless tests use throughout (e.g.
// hooks/useInventoryDiff.test.ts's seedStartWithChars) — rather than invoking
// the engine codec against the ../keyboards checkout, which FR-014 rules out
// as bulk-corpus work and which this single-fixture harness has no need for.
// ---------------------------------------------------------------------------

interface StartFixture {
  base: StartKeyboard;
  vfs: VirtualFS;
  ir: KeyboardIR;
}

/**
 * A synthetic IR group producing every basic-Latin letter, both cases — one
 * rule per output char, built with `@keyboard-studio/contracts/fixtures`'s
 * own `irGroup`/`charRule` builders (the same ones `useInventoryDiff.test.ts`'s
 * `seedStartWithChars` convention is built from). Gives `buildProducedSet` a
 * real a-z/A-Z produced set for `basic_kbdus`, the signal the convenience
 * gate's surplus computation needs (see the module header) — an EMPTY IR,
 * this fixture's shape before the convenience gate needed exercising,
 * produced NOTHING and so could never show a surplus letter regardless of
 * what the orthography needed.
 */
function basicLatinIRGroup(): IRGroup {
  const chars = [..."abcdefghijklmnopqrstuvwxyz", ..."ABCDEFGHIJKLMNOPQRSTUVWXYZ"];
  return irGroup({ rules: chars.map((char) => charRule({ context: char, output: char })) });
}

const BASE_FIXTURES: Readonly<Record<string, StartFixture>> = {
  basic_kbdus: {
    base: basicKbdus,
    vfs: createVirtualFS([{ path: "source/basic_kbdus.kmn", content: "c basic_kbdus\n", isBinary: false }]),
    ir: makeTestIR([basicLatinIRGroup()]),
  },
  bj_cree_woods: {
    base: makeStartKeyboard({
      id: "bj_cree_woods",
      path: "release/bj/bj_cree_woods",
      script: "Cans",
      targets: ["windows", "macosx", "linux", "web"],
      displayName: "Western Cree (TH-Woods)",
      version: "1.0",
      sourceUrl: "https://github.com/keymanapp/keyboards/tree/master/release/bj/bj_cree_woods",
      languages: ["cr"],
    }),
    vfs: createVirtualFS([{ path: "source/bj_cree_woods.kmn", content: "c bj_cree_woods\n", isBinary: false }]),
    ir: makeTestIR([
      {
        nodeId: "g0",
        name: "main",
        usingKeys: false,
        readonly: false,
        rules: [{ nodeId: "rule#1", context: [], output: [{ kind: "char", value: "᙮" }] }],
      },
    ]),
  },
};

function resolveStartFixture(id: string): StartFixture {
  const known = BASE_FIXTURES[id];
  if (known === undefined) {
    throw new Error(
      `journey-runner: no fixture base keyboard registered for "${id}" — add one to BASE_FIXTURES in journey-runner.ts`,
    );
  }
  return known;
}

// ---------------------------------------------------------------------------
// Local re-implementations of two SurveyRunner.tsx PRIVATE helpers.
//
// hasValue/toSurveyAnswer are not exported (only evalCondition/resolveNext/
// advanceThrough/buildResumeStack are) — the contract this feature drives.
// Reproduced verbatim (same logic, same shape) rather than exporting them
// from SurveyRunner.tsx, which the programmer-agent scope for spec 032 does
// not ask for and which would touch a file outside this feature's listed
// surface.
// ---------------------------------------------------------------------------

function hasAnswerValue(v: string | string[] | undefined): boolean {
  if (v === undefined) return false;
  if (Array.isArray(v)) return v.length > 0;
  return v.trim() !== "";
}

function toSurveyAnswerLocal(
  questionId: string,
  question: FlowQuestion,
  value: string | string[] | undefined,
): SurveyAnswer | null {
  if (value === undefined) return null;
  if (question.type === "multi_select") {
    return { questionId, answerType: "char-list", value: Array.isArray(value) ? value : [value] };
  }
  if (question.type === "bool") {
    const strVal = typeof value === "string" ? value : "";
    return { questionId, answerType: "boolean", value: strVal === "true" };
  }
  if (question.type === "select" || question.type === "radio") {
    const strVal = typeof value === "string" ? value : "";
    if (strVal === "") return null;
    return { questionId, answerType: "select", value: strVal };
  }
  if (question.type === "notice") return null;
  const strVal = typeof value === "string" ? value : "";
  return { questionId, answerType: "text", value: strVal };
}

// ---------------------------------------------------------------------------
// walkFlowFromAnswers — the intra-step routing layer (research R1's second
// layer). Walks a live modular flow from its first question using
// SurveyRunner.tsx's exported advanceThrough/resolveNext, taking each
// question's answer from a fixture-supplied lookup rather than an ordered
// stack — equivalent to SurveyRunner's own walk for any flow this feature's
// four fixtures exercise (none revisit a question within one pass), and the
// natural fit for both the forward walk (built from `events`) and the
// backtrack re-walk (built from previously-given answers, T007).
// ---------------------------------------------------------------------------

interface FlowWalkResult {
  phase: SurveyPhaseResult["phase"];
  answers: SurveyAnswer[];
  visitedQuestionIds: string[];
}

function walkFlowFromAnswers(
  flowId: string,
  ctx: SurveyContext,
  answersById: ReadonlyMap<string, string | string[]>,
  options: { strict?: boolean } = {},
): FlowWalkResult {
  const strict = options.strict ?? true;
  const source = flowSources[flowId];
  if (source === undefined) {
    throw new Error(`journey-runner: unknown flow id "${flowId}" — not a live entry in steps/flowSources.ts`);
  }
  const flow = loadFlowSourceDef(source);
  const index = new Map<string, FlowQuestion>();
  for (const q of flow.questions) index.set(q.id, q);
  for (const q of flow.provenance_questions ?? []) index.set(q.id, q);

  const firstId = flow.questions[0]?.id;
  if (firstId === undefined) {
    throw new Error(`journey-runner: flow "${flowId}" has no questions`);
  }

  const answers: SurveyAnswer[] = [];
  const visited: string[] = [];
  const seen = new Set<string>();
  let currentId: string | null = firstId;

  while (currentId !== null) {
    if (seen.has(currentId)) {
      throw new Error(`journey-runner: cycle detected walking flow "${flowId}" at question "${currentId}"`);
    }
    seen.add(currentId);
    const q = index.get(currentId);
    if (q === undefined) {
      throw new Error(`journey-runner: flow "${flowId}" routes to unknown question "${currentId}"`);
    }
    if (q.engine_resolved === true) {
      // Never rendered — no fixture answer to consume; advanceThrough's own
      // internal handling of these nodes mirrors this same resolveNext call.
      currentId = resolveNext(q, undefined, ctx);
      continue;
    }
    visited.push(currentId);
    const value = answersById.get(currentId);
    if (q.required === true && !hasAnswerValue(value)) {
      throw new Error(
        `journey-runner: routing error — required question "${currentId}" (flow "${flowId}") has no fixture answer`,
      );
    }
    const answer = toSurveyAnswerLocal(currentId, q, value);
    if (answer !== null) answers.push(answer);
    currentId = advanceThrough(q, value, ctx, index);
  }

  if (strict) {
    const unconsumed = [...answersById.keys()].filter((id) => !seen.has(id));
    if (unconsumed.length > 0) {
      throw new Error(
        `journey-runner: fixture supplied answer(s) for question(s) never reached by flow "${flowId}" routing: ${unconsumed.join(", ")}`,
      );
    }
  }

  return { phase: flow.phase as SurveyPhaseResult["phase"], answers, visitedQuestionIds: visited };
}

// ---------------------------------------------------------------------------
// Fixture-event grouping + small typed accessors.
// ---------------------------------------------------------------------------

interface EventGroup {
  stepId: string;
  events: JourneyEvent[];
}

function groupContiguousByStep(events: readonly JourneyEvent[]): EventGroup[] {
  const groups: EventGroup[] = [];
  for (const e of events) {
    const last = groups[groups.length - 1];
    if (last !== undefined && last.stepId === e.stepId) {
      last.events.push(e);
    } else {
      groups.push({ stepId: e.stepId, events: [e] });
    }
  }
  return groups;
}

function answerMapFromEvents(
  events: readonly JourneySurveyAnswerEvent[],
): Map<string, string | string[]> {
  const m = new Map<string, string | string[]>();
  for (const e of events) m.set(e.questionId, e.value);
  return m;
}

function answerMapFromGroup(group: EventGroup | undefined, stepId: string): Map<string, string | string[]> {
  if (group === undefined) return new Map();
  if (group.stepId !== stepId) {
    throw new Error(
      `journey-runner: internal error — event group stepId "${group.stepId}" does not match current step "${stepId}"`,
    );
  }
  const answerEvents = group.events.filter(isSurveyAnswerEvent);
  if (answerEvents.length !== group.events.length) {
    throw new Error(
      `journey-runner: step "${stepId}" mixes survey-answer and editor-action events in one visit`,
    );
  }
  return answerMapFromEvents(answerEvents);
}

function requireStringAnswer(
  answers: ReadonlyMap<string, string | string[]>,
  questionId: string,
  stepId: string,
): string {
  const v = answers.get(questionId);
  if (typeof v !== "string" || v.length === 0) {
    throw new Error(`journey-runner: step "${stepId}" requires a string answer for "${questionId}"`);
  }
  return v;
}

/** FR-002(b)/FR-015 — verbatim pass-through; the harness records but never decomposes these. */
function collectEditorActionEvents(
  group: EventGroup | undefined,
  expected: EditorActionType,
): JourneyEditorActionEvent[] {
  if (group === undefined) return [];
  const actionEvents = group.events.filter(isEditorActionEvent);
  for (const e of actionEvents) {
    if (e.action_type !== expected) {
      throw new Error(
        `journey-runner: step "${group.stepId}" expected action_type "${expected}", got "${e.action_type}"`,
      );
    }
  }
  return actionEvents;
}

// ---------------------------------------------------------------------------
// ReducerDeps wired to the REAL workingCopyStore actions (contract: "Applies
// workingCopyStore's recordPhase/recordAssignments for survey-answer events").
// ---------------------------------------------------------------------------

function buildReplayReducerDeps(): ReducerDeps {
  return {
    instantiateFromStart: (base, opts) => useWorkingCopyStore.getState().instantiateFromStart(base, opts),
    instantiateFromExisting: (base, opts) =>
      // The live dep is the identity-seeded wrapper (the adapt identity must
      // carry the author's composed tag + language name from the moment of
      // instantiation); the replay harness wires the same composition so a
      // replayed adapt journey produces the identity the live walk would.
      instantiateFromExistingWithIdentitySeed(base, opts),
    instantiateFromStartIfConfirmed: (base, opts) => {
      // The real dep's declared signature allows a null vfs/ir (the pre-parse
      // state a real base resolution can transiently be in); this harness
      // only ever calls it with the already-parsed StartFixture, so vfs/ir are
      // always non-null in practice — guarded here rather than widening
      // instantiateFromStart's own (correctly strict) signature.
      if (opts.vfs === null || opts.ir === null) {
        throw new Error("journey-runner: instantiateFromBaseIfConfirmed called with a null vfs/ir");
      }
      useWorkingCopyStore.getState().instantiateFromStart(base, {
        vfs: opts.vfs,
        ir: opts.ir,
        ...(opts.removalCapabilities !== undefined ? { removalCapabilities: opts.removalCapabilities } : {}),
      });
      return true;
    },
    getWorkingIR: () => useWorkingCopyStore.getState().ir,
    setWorkingIR: (ir) => useWorkingCopyStore.getState().setWorkingIR(ir),
  };
}

// ---------------------------------------------------------------------------
// expected_outcomes.axes — an OPTIONAL, additive extension of the locked
// expected_outcomes shape (data-model.md declares it `[key: string]: unknown`
// specifically so fixtures can carry fixture-specific assertions like this
// one). Lets a fixture assert a REAL selectStrategy() outcome rather than a
// hand-typed string nothing re-derives.
// ---------------------------------------------------------------------------

function isPartialAxisVector(v: unknown): v is Partial<DiscoveryAxisVector> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/** Fills the two axes (A5/A6) §7.2 rule 7 (and this feature's fixtures) never
 *  elicit, with the decision tree's "nothing special" values, so a fixture
 *  only has to declare the axes its own scenario actually turns on. */
function fillAxisDefaults(partial: Partial<DiscoveryAxisVector>): DiscoveryAxisVector {
  return {
    scale: partial.scale ?? "small",
    scriptClass: partial.scriptClass ?? "alphabetic",
    phoneticIntuition: partial.phoneticIntuition ?? "weak",
    diacriticBehavior: partial.diacriticBehavior ?? "none",
    multiMode: partial.multiMode ?? "single",
    constraintEnforcement: partial.constraintEnforcement ?? "none",
    spareKeyAvailability: partial.spareKeyAvailability ?? "many",
    ...(partial.clusterSensitivity !== undefined ? { clusterSensitivity: partial.clusterSensitivity } : {}),
    ...(partial.markInputOrder !== undefined ? { markInputOrder: partial.markInputOrder } : {}),
    ...(partial.remapPosture !== undefined ? { remapPosture: partial.remapPosture } : {}),
  };
}

// ---------------------------------------------------------------------------
// replayJourney — the public API (contracts/journey-fixture-schema.md).
// ---------------------------------------------------------------------------

export async function replayJourney(fixture: JourneyFixture): Promise<ReplayResult> {
  const errors: string[] = [];
  const exercisedStepIds: string[] = [];
  const exercisedEdges: string[] = [];

  // FR-004: fresh working copy per call (see module header for the isolation
  // rationale) — reset before use and again before returning.
  useWorkingCopyStore.getState().reset();
  bindManifest(manifest); // idempotent; required before markStale/clearStale.

  const deps = buildReplayReducerDeps();

  // The fixture declares its track up front (fixture.track, default
  // "copy"), but the routing context must not see it until choose_base
  // records it: the Open-hidden screens (layout, choose_base, characters,
  // ...) are gated on the track being "adapt", and reporting it early
  // would hide the very steps the fixture walks to reach the recording
  // point. The old track step set it mid-walk; choose_base is that point
  // now, so selectedTrack stays null until its case runs.
  const declaredTrack: "copy" | "adapt" = fixture.track ?? "copy";
  let selectedTrack: "copy" | "adapt" | null = null;
  let touchSeedSource: "import-adapt" | "reseed-from-desktop" | null = null;
  let surveyContext: SurveyContext =
    fixture.persona.routing_group !== undefined
      ? { routing_group: fixture.persona.routing_group }
      : {};
  let pendingStart: StartFixture | null = null;

  const groups = groupContiguousByStep(fixture.events);
  let groupCursor = 0;
  let currentStepId = "identity";

  try {
    while (currentStepId !== "done" && currentStepId !== "unsupported") {
      exercisedStepIds.push(currentStepId);
      const group =
        groups[groupCursor]?.stepId === currentStepId ? groups[groupCursor++] : undefined;

      let result: unknown;

      switch (currentStepId) {
        case "identity": {
          const answers = answerMapFromGroup(group, "identity");
          const walked = walkFlowFromAnswers(STEP_FLOW_IDS["identity"]!, surveyContext, answers);
          const phaseResult: SurveyPhaseResult = { phase: walked.phase, answers: walked.answers };
          useWorkingCopyStore.getState().recordPhase(phaseResult);
          result = phaseResult;
          break;
        }

        case "layout": {
          // Spec 076 A4: the community-layout question. Its pick lives in the
          // answer store and feeds only the host-leak demonstration; the
          // corpus fixtures record no answer for it, so the replay passes
          // straight through.
          result = undefined;
          break;
        }

        case "choose_base": {
          const answers = answerMapFromGroup(group, "choose_base");
          const startId = requireStringAnswer(answers, "base_keyboard_id", "choose_base");
          pendingStart = resolveStartFixture(startId);
          // The track question is gone: the fixture declares its track up
          // front (fixture.track, default "copy"), and the base is
          // instantiated here at choose_base — the same point StudioShell's
          // single-instantiation effect fires once the base and the track
          // are both recorded. Recording the track here (not before) keeps
          // the Open-hidden gates open for the steps walked to reach it.
          const instantiateResult: InstantiateResult = {
            base: pendingStart.base,
            vfs: pendingStart.vfs,
            ir: pendingStart.ir,
            track: declaredTrack,
          };
          applyStepCompletion(CHOOSE_START_STEP_ID, instantiateResult, deps);
          selectedTrack = declaredTrack;
          result = undefined;
          break;
        }

        case "attribution": {
          // #1901: the author/copyright flow, replayed exactly like the
          // other survey flows (identity / project_name) — walk the flow
          // from the fixture's answers and record the phase result.
          const answers = answerMapFromGroup(group, "attribution");
          const walked = walkFlowFromAnswers(STEP_FLOW_IDS["attribution"]!, surveyContext, answers);
          const phaseResult: SurveyPhaseResult = { phase: walked.phase, answers: walked.answers };
          useWorkingCopyStore.getState().recordPhase(phaseResult);
          result = phaseResult;
          break;
        }

        case "project_name": {
          const answers = answerMapFromGroup(group, "project_name");
          const walked = walkFlowFromAnswers(STEP_FLOW_IDS["project_name"]!, surveyContext, answers);
          const phaseResult: SurveyPhaseResult = { phase: walked.phase, answers: walked.answers };
          useWorkingCopyStore.getState().recordPhase(phaseResult);
          result = phaseResult;
          break;
        }

        case "characters": {
          const answers = answerMapFromGroup(group, "characters");
          const walked = walkFlowFromAnswers(STEP_FLOW_IDS["characters"]!, surveyContext, answers);
          // `confirmed_alphabet_bases` (see module header / journeyFixture.ts):
          // fixture-declared stand-in for PhaseB.tsx's real alphabet-
          // confirmation UI, which this headless harness does not replay.
          // Only fixtures whose convenience/carve needed-set must be
          // exercised for real declare it.
          const phaseResult: SurveyPhaseResult = {
            phase: walked.phase,
            answers: walked.answers,
            ...(fixture.confirmed_alphabet_bases !== undefined
              ? { alphabet: makeConfirmedAlphabet({ bases: fixture.confirmed_alphabet_bases }) }
              : {}),
          };
          useWorkingCopyStore.getState().recordPhase(phaseResult);
          applyStepCompletion("characters", phaseResult, deps); // no-op per reducer's default case
          result = phaseResult;
          break;
        }

        case "marks":
        case "punctuation":
        case "invisibles": {
          // No modular flow and no gallery-action-summary shape for these —
          // see module header. applyStepCompletion("marks", {}, deps) is a
          // genuine no-op here (spec 090 T023 retired the reducer's marks
          // case — the guards ride the decision value's apply), mirroring a
          // marks-free alphabet's real auto-skip.
          if (currentStepId === "marks") applyStepCompletion("marks", {}, deps);
          result = undefined;
          break;
        }

        case "convenience": {
          // See module header — the ONE gate this harness computes for real
          // rather than treating as an unconditional no-op.
          const { produced, neededSet, hasSignal } = deriveConvenienceGateInputs();
          const instantiated = useWorkingCopyStore.getState().instantiationMode !== null;
          const gate = computeConvenienceGate({ produced, needed: neededSet, hasSignal, instantiated });
          const convenienceEvents = (group?.events ?? []).filter(isSurveyAnswerEvent);

          if (convenienceEvents.length > 0) {
            if (gate.kind !== "applies") {
              throw new Error(
                `journey-runner: fixture declares a "convenience" event but the gate did not open ` +
                  `(kind: "${gate.kind}") — check confirmed_alphabet_bases against the base keyboard's ` +
                  `produced characters`,
              );
            }
            const retainEvent = convenienceEvents.find((e) => e.questionId === CONVENIENCE_RETAIN_QUESTION_ID);
            if (retainEvent === undefined) {
              throw new Error(
                `journey-runner: "convenience" step event must use questionId "${CONVENIENCE_RETAIN_QUESTION_ID}"`,
              );
            }
            const retainedPrimaries = new Set(
              (Array.isArray(retainEvent.value) ? retainEvent.value : retainEvent.value.split(/\s+/)).filter(
                (s) => s.length > 0,
              ),
            );
            const offeredPrimaries = new Set(gate.candidates.map((c) => c.primary));
            for (const primary of retainedPrimaries) {
              if (!offeredPrimaries.has(primary)) {
                throw new Error(
                  `journey-runner: "convenience" step retains "${primary}", which the gate did not offer ` +
                    `(offered: ${[...offeredPrimaries].join(", ")})`,
                );
              }
            }
            const retained = gate.candidates
              .filter((c) => retainedPrimaries.has(c.primary))
              .flatMap((c) => c.chars);
            useWorkingCopyStore.getState().recordPhase({ phase: "C", answers: [], retainedConvenienceChars: retained });
          } else if (gate.kind === "applies") {
            // FR-064's inverse: a fixture that declares no "convenience"
            // event asserts the gate did NOT open. Pinning both directions
            // means a regression that makes the gate permanently skip (the
            // original bug) AND one that makes it permanently open both fail
            // the corpus replay, rather than either passing silently.
            throw new Error(
              `journey-runner: the convenience gate opened (candidates: ` +
                `${gate.candidates.map((c) => c.primary).join(", ")}) but the fixture declares no ` +
                `"convenience" event`,
            );
          }
          result = undefined;
          break;
        }

        case "carve": {
          collectEditorActionEvents(group, "gallery_edit");
          // spec 079: retained convenience letters must actually reach
          // carve — the real contract is CarveGalleryV2.tsx's own
          // `retainedSet` union (`orthographyNeededSet ∪
          // session.retainedConvenienceChars`) feeding `recommendedRemovalChars`,
          // so a retained letter is never proposed for removal. Reproduced
          // here with the SAME pure function carve calls, over the SAME
          // needed-set pieces `deriveConvenienceGateInputs` already computed —
          // not a new derivation. A no-op when no letters were retained
          // (`retained.size === 0` degrades to `[]`, same as every other
          // fixture's `recommended` list).
          {
            const state = useWorkingCopyStore.getState();
            const retained = new Set(state.session.retainedConvenienceChars ?? []);
            if (retained.size > 0 && state.ir !== null) {
              const { neededSet } = deriveConvenienceGateInputs();
              const carveNeeded = new Set([...neededSet, ...retained]);
              const recommended = recommendedRemovalChars({ ir: state.ir, needed: carveNeeded });
              for (const r of recommended) {
                if (retained.has(r.ch)) {
                  throw new Error(
                    `journey-runner: convenience-retained character "${r.ch}" is still proposed for ` +
                      `removal by carve — retainedConvenienceChars did not reach carve's needed set`,
                  );
                }
              }
            }
          }
          // Consult the real STEPS_WITH_APPLY_COMPLETION set rather than
          // hand-asserting membership — "carve" IS listed there (a prior
          // draft of this comment claimed otherwise, which was simply wrong
          // and the harness silently skipped calling applyStepCompletion for
          // it). reducer.ts currently has no case for "carve" so this call
          // hits its default no-op branch today, but consulting the set
          // means the harness stays faithful if a real handler is added.
          if (STEPS_WITH_APPLY_COMPLETION.has("carve")) {
            applyStepCompletion("carve", undefined, deps);
          }
          result = undefined;
          break;
        }

        case "deadkeys": {
          // Spec 083: the Deadkeys step sits between carve and mechanisms.
          // No modular flow and no fixture action-summary shape in this
          // harness's corpus — see module header. In the live survey the
          // step's completion records deadkey editorial decisions to the
          // working copy; these fixtures carry none, so the replay advances
          // with no side effects (the same no-op-advance convention as the
          // marks/punctuation/invisibles/convenience group above). Consult
          // the real STEPS_WITH_APPLY_COMPLETION set rather than
          // hand-asserting membership — "deadkeys" is absent there (like
          // convenience), so no applyStepCompletion call fires.
          if (STEPS_WITH_APPLY_COMPLETION.has("deadkeys")) {
            applyStepCompletion("deadkeys", undefined, deps);
          }
          result = undefined;
          break;
        }

        case "rules": {
          // Read-only view over the working copy (spec 082 Track A): the
          // demo pane simulates against the compiled artifact and the rule
          // builder owns its own answers, so replaying the step is a
          // pass-through — nothing to collect, nothing to apply. "rules"
          // is absent from STEPS_WITH_APPLY_COMPLETION, mirroring the live
          // completion path which fires no apply effect for this step.
          result = undefined;
          break;
        }

        case "mechanisms": {
          collectEditorActionEvents(group, "mechanism_edit");
          // FR-015: no per-key decomposition — record an empty assignment set.
          useWorkingCopyStore.getState().recordAssignments([]);
          // Spec 090 T041: R1 (lock + repropagate) re-homed from the
          // reducer to lib/assignLoopCompletion.ts — the same effects
          // AddPhysicalAdapter fires on the live path (D-090-38).
          applyPhysicalCompletionEffects();
          result = undefined;
          break;
        }

        case "fallback_policy": {
          completeFallbackPolicyStep();
          result = undefined;
          break;
        }

        case "osk": {
          // Mirror OskEditorAdapter: record osk-layout from generated kvks.
          const ir = useWorkingCopyStore.getState().ir;
          if (ir !== null) {
            const kvks = generateKvksFromIR(ir, ir.header.name ?? "keyboard");
            completeOskStep(oskContinueResult(kvks));
          }
          result = undefined;
          break;
        }

        case "touch_seed_source": {
          const answers = answerMapFromGroup(group, "touch_seed_source");
          const v = answers.get("touch_seed_source");
          if (v !== undefined) {
            const strVal = typeof v === "string" ? v : "";
            if (strVal !== "import-adapt" && strVal !== "reseed-from-desktop") {
              throw new Error(
                `journey-runner: touch_seed_source must be "import-adapt" or "reseed-from-desktop", got "${strVal}"`,
              );
            }
            touchSeedSource = strVal;
          } else {
            touchSeedSource = "import-adapt";
          }
          result = undefined;
          break;
        }

        case "touch": {
          collectEditorActionEvents(group, "touch_edit");
          const touchResult: TouchCompleteResult = {
            assignments: [],
            startIr: useWorkingCopyStore.getState().ir,
            startVfs: pendingStart?.vfs ?? null,
            seedSource: touchSeedSource,
          };
          // Spec 090 T042: R2 re-homed from the reducer to
          // lib/assignLoopCompletion.ts — the same effects
          // AddTouchAdapter fires on the live path (D-090-38),
          // replacing this harness's former buildTouchLayoutJson
          // stub (which always returned null json). Replay now
          // builds what the live path builds for the same inputs:
          // with assignments [] and the journey's seed choice, the
          // R11 matrix still emits on the reseed path — the
          // desktop-derived layout the author would get completing
          // touch with no edits after choosing reseed.
          applyTouchCompletionEffects(touchResult);
          result = undefined;
          break;
        }

        case "open_languages":
        case "open_missing_letters":
        case "open_upgrades": {
          // Open-only gallery steps (spec 111): journeys keep the keyboard's own
          // language list and apply no upgrade, so each step advances with no edit.
          result = undefined;
          break;
        }

        case "css": {
          // Optional embed CSS — corpus fixtures carry none; advance with empty css.
          result = { css: "" };
          break;
        }

        case "html": {
          // Documentation editor (specs/html-editor): seed from the
          // authored text, else the base's start prose, else a stub
          // paragraph, append one edited paragraph, and record the
          // completion the way HtmlEditor does on Continue.
          const htmlState = useWorkingCopyStore.getState();
          const seed =
            htmlState.authoredWelcomeHtm ?? htmlState.startWelcomeHtmText ?? "<p>Documentation.</p>";
          const edited = `${seed}\n<p>Edited in the Documentation step.</p>`;
          completeHtmlStep({ welcomeHtm: edited });
          result = { welcomeHtm: edited };
          break;
        }

        case "icon": {
          // Keyboard icon — fixtures carry no icon edits; advance with the
          // template icon unchanged (the default option is Keep, so an
          // untouched walk ships the template's icon as-is).
          result = undefined;
          break;
        }

        case "trial": {
          // Trial — the journey replay makes no test builds (building one
          // is the headless author's job, stepDrivers/trial.ts); the step
          // completes with the count at completion, zero here.
          result = { buildsAtCompletion: 0 };
          break;
        }

        case "publish": {
          // Publish — the journey replay never submits a managed PR
          // (a real network submission to the author's GitHub account);
          // the step completes unsubmitted.
          result = { submitted: false };
          break;
        }

        case "help": {
          const answers = answerMapFromGroup(group, "help");
          const walked = walkFlowFromAnswers(STEP_FLOW_IDS["help"]!, surveyContext, answers);
          const phaseResult: SurveyPhaseResult = { phase: walked.phase, answers: walked.answers };
          useWorkingCopyStore.getState().recordPhase(phaseResult);
          applyStepCompletion("help", phaseResult, deps); // no-op per reducer's default case
          result = phaseResult;
          break;
        }

        default:
          throw new Error(`journey-runner: no replay handler for manifest step "${currentStepId}"`);
      }

      const outcome = advance(currentStepId as Parameters<typeof advance>[0], result, {
        // Spec 088 FR-004: gates read a DecisionSet. This harness tracks the
        // two routing facts as locals (see the header), so it assembles the
        // equivalent set from them — it replays fixtures, it does not read
        // the live decision store. The track joins the set only once
        // choose_base has recorded it (null before that, as on main when
        // the track step did the recording) — reporting "adapt" early
        // would hide the Open-hidden steps the walk still has to reach.
        decisions: {
          ...(selectedTrack !== null
            ? { "authoring-track": { id: "authoring-track" as const, value: selectedTrack, provenance: "asked" as const } }
            : {}),
          ...(touchSeedSource !== null
            ? { "touch-seed-source": { id: "touch-seed-source" as const, value: touchSeedSource, provenance: "asked" as const } }
            : {}),
        },
        selectedTrack,
        identitySupported: true,
        touchSeedSource,
        // FR-015: the harness records gallery/mechanism/touch action
        // summaries verbatim rather than decomposing per-key coverage, so it
        // cannot compute the REAL allCharactersImplemented gate
        // (hooks/useInventoryCoverageGate.ts) — that needs exactly the
        // per-key data this feature deliberately does not build. A curated
        // fixture that reaches "help" represents a workflow its author
        // intends to complete, so the gate is treated as satisfied here.
        allCharactersImplemented: true,
      });
      exercisedEdges.push(`${currentStepId}->${outcome.next}`);
      currentStepId = outcome.next;
    }

    // T007 — backtrack handling.
    for (const bt of fixture.backtrack_events ?? []) {
      const wc = useWorkingCopyStore.getState();
      wc.markStale(bt.revisit_step);
      const staleAfterMark = new Set(useWorkingCopyStore.getState().staleSteps);

      if (bt.revisit_step === "characters" && bt.new_answer.questionId === "routing_group") {
        // "routing_group" is a harness-level sentinel, not a live question id
        // (spec §7's routing_group axis is derived/computed in the live
        // survey, not a re-askable question — the "layout_family" question
        // this scenario's spec prose describes was demoted out of the live
        // registry; see steps/flowSources.ts's phase_a_identity: "proposed").
        // It re-points the SurveyContext the "characters" flow routes on.
        const v = bt.new_answer.value;
        const newRoutingGroup = typeof v === "string" ? v : v[0];
        if (newRoutingGroup === undefined) {
          throw new Error(
            `journey-runner: backtrack new_answer for "routing_group" must be a non-empty value`,
          );
        }
        surveyContext = { ...surveyContext, routing_group: newRoutingGroup };

        // Re-derive using the SAME answers already given for "characters" —
        // only the branch the changed context reroutes needs different
        // answers, and every question unique to the new branch in this
        // fixture's flow is optional (see content/journeys/backtrack-journey.yaml),
        // so an absent value there is a legitimate "not answered", not a
        // routing error. strict:false because the ORIGINAL branch's own
        // branch-specific questions are now unreachable by design and must
        // not be reported as unconsumed.
        const priorAnswers = answerMapFromEvents(
          fixture.events.filter(
            (e): e is JourneySurveyAnswerEvent => e.stepId === "characters" && isSurveyAnswerEvent(e),
          ),
        );
        const walked = walkFlowFromAnswers(STEP_FLOW_IDS["characters"]!, surveyContext, priorAnswers, {
          strict: false,
        });
        const phaseResult: SurveyPhaseResult = { phase: walked.phase, answers: walked.answers };
        useWorkingCopyStore.getState().recordPhase(phaseResult);
      } else {
        throw new Error(
          `journey-runner: backtrack revisit_step "${bt.revisit_step}" / questionId "${bt.new_answer.questionId}" is not supported by this harness`,
        );
      }

      useWorkingCopyStore.getState().clearStale(bt.revisit_step);

      if (bt.expected_staleness !== undefined) {
        for (const id of bt.expected_staleness) {
          if (!staleAfterMark.has(id)) {
            errors.push(
              `backtrack: expected "${id}" to go stale after revisiting "${bt.revisit_step}", but observed stale set was {${[...staleAfterMark].join(", ")}}`,
            );
          }
        }
      }
    }
  } catch (err) {
    errors.push(err instanceof Error ? err.message : String(err));
  }

  // expected_outcomes.routing_group — the one outcome always checkable
  // without engine-level axis data.
  const expected = fixture.expected_outcomes;
  if (
    errors.length === 0 &&
    expected.routing_group !== undefined &&
    expected.routing_group !== surveyContext.routing_group
  ) {
    errors.push(
      `expected_outcomes.routing_group "${expected.routing_group}" does not match replayed routing_group "${String(surveyContext.routing_group)}"`,
    );
  }

  // expected_outcomes.strategy — checked for real via the engine's §7.2
  // decision tree (selectStrategy) when the fixture supplies enough axis data
  // to run it (expected_outcomes.axes, a Partial<DiscoveryAxisVector> the
  // fixture author derived from its own Phase B answers — see
  // content/journeys/*.yaml's comments for the per-fixture derivation). A
  // fixture that omits `axes` still MUST declare `strategy` (fixture-schema.md)
  // but is treated as descriptive metadata only — this harness does not
  // reimplement the axis-derivation the real survey performs from raw
  // answers (that is Content/Engine's §7.1 elicitation logic, not this
  // feature's job).
  if (errors.length === 0 && expected.strategy !== undefined && isPartialAxisVector(expected.axes)) {
    const axes = fillAxisDefaults(expected.axes);
    const recommendation = selectStrategy(axes);
    if (recommendation.primary !== expected.strategy) {
      errors.push(
        `expected_outcomes.strategy "${expected.strategy}" does not match selectStrategy()'s primary "${recommendation.primary}" (rule ${recommendation.triggeredRule}) for the fixture's declared axes`,
      );
    }
    const expectedSecondary = fixture.expected_outcomes["secondary_strategies"];
    if (Array.isArray(expectedSecondary)) {
      const actualSet: ReadonlySet<string> = new Set(recommendation.secondaries);
      for (const s of expectedSecondary) {
        if (typeof s === "string" && !actualSet.has(s)) {
          errors.push(
            `expected_outcomes.secondary_strategies expected "${s}", but selectStrategy() returned [${recommendation.secondaries.join(", ")}]`,
          );
        }
      }
    }
  }

  const finalIR = useWorkingCopyStore.getState().ir;

  // FR-004: discard the working copy — no state observable by the next call.
  useWorkingCopyStore.getState().reset();

  return {
    journeyId: fixture.journey_id,
    exercisedStepIds,
    exercisedEdges,
    finalIR,
    assertionsPassed: errors.length === 0,
    ...(errors.length > 0 ? { errors } : {}),
  };
}
