// buildDecisionPointFixture -- a base keyboard plus a DecisionSet cut at a
// decision point, run through the REAL download path (spec 106 US1, FR-001,
// contracts/decision-point-fixture.md).
//
// It seeds the studio stores exactly as a walk would leave them, then calls
// buildOutputBundle(): the same projection input, the same compile, the same
// VFS the author downloads. It never calls projectWorkingCopyVfs with
// hand-built options, so a fixture cannot drift from the product.
//
// The keyboard-wide `fallbackPolicy` is its own decision (`fallback-policy`), so a
// replay restores it from the DecisionSet like any other. A record without that
// decision (every walk before it existed) replays with DEFAULT_FALLBACK_POLICY.
// `spec.fallbackPolicy` is an explicit override for tests that vary the policy.

import { makeStartKeyboard, type StartKeyboard } from "@keyboard-studio/contracts";
import type {
  CompileResult,
  FallbackPolicy,
  KeyboardIR,
  MechanismAssignment,
  SimKeyInput,
  SimulationResult,
  SimulatorContextSeed,
  VirtualFS,
} from "@keyboard-studio/contracts";
import {
  applyFacetTransform,
  classifyRemovalCapabilities,
  parseKmn,
  parseTouchLayout,
  recognizePatterns,
} from "@keyboard-studio/engine";
import { stripDanglingAssetStores } from "../../../engine/src/compiler/index.ts";
import { dropUnbackedBitmapStore } from "../../../engine/src/compiler/stripDanglingAssetStores.ts";
import { simulate } from "@keyboard-studio/engine/simulator";
import { useWorkingCopyStore } from "../stores/workingCopyStore.ts";
import { useDecisionStore } from "../stores/decisionStore.ts";
import { useSurveySessionStore } from "../stores/surveySessionStore.ts";
import { resetRebuildTrail, rebuildWorkingCopyFromStores } from "../decisions/rebuildWorkingCopy.ts";
import type { DecisionId, DecisionSet } from "../decisions/decisionTypes.ts";
import { buildOutputBundle, type OutputBundle } from "../lib/buildOutputBundle.ts";
import { projectWorkingCopyForOutput } from "../lib/serializeWorkingCopy.ts";
import { analyseWorkingCopyContextTolerance } from "../lib/contextToleranceRun.ts";
import { applyContextToleranceDecision } from "../lib/contextToleranceApply.ts";
import { loadContextToleranceEngine } from "../lib/contextToleranceEngine.ts";
import { decisionFromProposal, defaultToleranceDecision, NORMALIZATION_STEP_SITE, toleranceProposalFor } from "../survey/marks/contextToleranceProposal.ts";
import { findTouchLayoutPath } from "../lib/findTouchLayoutPath.ts";
import { readVfsText } from "../lib/vfsText.ts";
import { migrateFallbackPolicy } from "../survey/carve/fallbackPolicyMigration.ts";
import type { MarksTreatmentValue } from "../survey/marks/marksValue.ts";
import { checkConsistencyGates, type GateResult } from "./consistencyGates.ts";
import type { DecisionPoint } from "./decisionPointBases.ts";
import { loadVfs } from "./sc004Harness.ts";

export interface DecisionPointFixtureSpec {
  /** Corpus keyboard id. */
  base: string;
  /** Corpus group directory (`basic`, `sil`, ...). */
  group: string;
  script: string;
  displayName: string;
  /** The start keyboard's BCP47 languages (the catalog record's), when known. */
  languages?: string[];
  track: "copy" | "adapt";
  point: DecisionPoint;
  /** Already cut at `point` (see recordToDecisionSet). */
  decisions: DecisionSet;
  /**
   * The touch layout the touch step left in the working copy (spec 107 FR-050): the
   * replay does not reproduce that step, so a caller that walked it passes the result
   * (null when the step emitted nothing). When given, the projection carries it and
   * G6 is evaluated on the bundle; absent, G6 stays walk-only.
   */
  touchLayoutJson?: string | null;
  /**
   * Overrides the replayed `fallback-policy` decision. Default: the decision's value,
   * else DEFAULT_FALLBACK_POLICY.
   */
  fallbackPolicy?: FallbackPolicy;
}

export interface DecisionPointFixture {
  vfs: VirtualFS;
  keyboardId: string;
  compiled: CompileResult;
  gates: GateResult[];
  simulate(keys: SimKeyInput[], seed?: SimulatorContextSeed): SimulationResult;
  /** The starting keyboard's IR, for fidelity comparisons. */
  startIr: KeyboardIR;
  /** The download-path bundle the gates were checked on (spec 107 FR-006). */
  bundle: OutputBundle;
  /**
   * Sites of a recorded accept/partial tolerance decision the replay dropped as stale
   * (the product drops it the same way once later steps change the keyboard).
   * Absent when the decision applied, was declined, or none was recorded.
   */
  toleranceStaleSiteIds?: string[];
}

function resetStores(): void {
  useWorkingCopyStore.getState().reset();
  useDecisionStore.getState().reset();
  useSurveySessionStore.getState().reset();
  resetRebuildTrail();
}

/** The starting keyboard as loaded, before any store sees it. */
export interface StartingPoint {
  vfs: VirtualFS;
  ir: KeyboardIR;
  base: StartKeyboard;
  removalCapabilities: ReturnType<typeof classifyRemovalCapabilities>;
}

/** Load and parse the starting keyboard, touching no store (the first half of instantiate). */
export function loadStartingPoint(spec: DecisionPointFixtureSpec): StartingPoint {
  const vfs = loadVfs({ id: spec.base, group: spec.group });
  const kmnPath = `source/${spec.base}.kmn`;
  const fetched = readVfsText(vfs, kmnPath);
  if (fetched === undefined) throw new Error(`fixture ${kmnPath} did not load`);
  const { kmn: afterBitmap, dropped } = dropUnbackedBitmapStore(fetched, vfs);
  if (dropped !== null) vfs.set(kmnPath, afterBitmap, false);
  const { kmn, stripped } = stripDanglingAssetStores(afterBitmap, vfs);
  if (stripped.length > 0) vfs.set(kmnPath, kmn);

  let ir: KeyboardIR = recognizePatterns(parseKmn(kmn, spec.base).ir).ir;
  if (ir.touchLayout === undefined) {
    const touchPath = findTouchLayoutPath(vfs);
    const touchText = touchPath !== undefined ? readVfsText(vfs, touchPath) : undefined;
    if (touchText !== undefined) ir = { ...ir, touchLayout: parseTouchLayout(touchText) };
  }

  const base = makeStartKeyboard({
    id: spec.base,
    script: spec.script,
    path: `release/${spec.group}/${spec.base}`,
    targets: ["windows"],
    displayName: spec.displayName,
    version: "1.0",
    ...(spec.languages !== undefined ? { languages: spec.languages } : {}),
  });
  return { vfs, ir, base, removalCapabilities: classifyRemovalCapabilities(ir) };
}

/**
 * Instantiate the way the open-base run does: the loader's asset clean-up, parse,
 * pattern recognition and the base's touch layout, then the track's entry point.
 * Shared with the headless author (spec 107 T013), which instantiates the same way.
 */
export function instantiate(spec: DecisionPointFixtureSpec): KeyboardIR {
  const { vfs, ir, base, removalCapabilities } = loadStartingPoint(spec);
  const store = useWorkingCopyStore.getState();
  const opts = { vfs, ir, removalCapabilities };
  if (spec.track === "copy") store.instantiateFromStart(base, opts);
  else store.instantiateFromExisting(base, opts);
  return ir;
}

/**
 * Install the slices the replay does not put where the projection reads them.
 * The carve slice is not one of them: replay installs it from `carved-layout`.
 */
function installUnreplayedSlices(decisions: DecisionSet, override: FallbackPolicy | undefined): void {
  const store = useWorkingCopyStore.getState();

  // The replay applies the deadkey ops to the IR, but the projection replays the
  // store's overlay (serializeWorkingCopy reads `deadkeyOverlay`).
  const ops = (decisions["deadkeys-defined"]?.value as { ops?: unknown[] } | undefined)?.ops;
  if (ops !== undefined && ops.length > 0) {
    useWorkingCopyStore.setState({
      deadkeyOverlay: { ops: ops as ReturnType<typeof useWorkingCopyStore.getState>["deadkeyOverlay"]["ops"] },
    });
  }

  const assignments = (decisions["physical-layout"]?.value as { assignments?: MechanismAssignment[] } | undefined)
    ?.assignments;
  if (assignments !== undefined) store.recordAssignments(assignments);

  // The fallback policy lives in the store only; a record without the decision
  // (or with a value this build does not know) means the default.
  store.setFallbackPolicy(
    override ?? migrateFallbackPolicy({ fallbackPolicy: decisions["fallback-policy"]?.value }),
  );
}

/**
 * A step decision's fingerprint is `site|gap-rules|step-content`. The accept
 * still covers the same gaps when the site and gap-rules components match,
 * even if the step content moved with the repertoire.
 */
function stepGapFingerprintMatches(decisionFingerprint: string, analysisFingerprint: string): boolean {
  const d = decisionFingerprint.split("|");
  const a = analysisFingerprint.split("|");
  return d.length === 3 && a.length === 3 && d[0] === a[0] && d[1] === a[1];
}

/**
 * The context-tolerance overlay cannot be derived from the decision value: it is
 * the product of an async compile and simulation against the keyboard as
 * projected so far. Mirrors useContextToleranceApply.
 */
async function installToleranceOverlay(decisions: DecisionSet): Promise<string[] | undefined> {
  const decision = (decisions["marks-treatment"]?.value as MarksTreatmentValue | undefined)?.contextTolerance;
  if (decision === undefined || decision === null || decision.decision === "decline") return undefined;

  const interim = await projectWorkingCopyForOutput();
  if (interim === null) throw new Error("tolerance: working copy not instantiated");
  const kmn = readVfsText(interim.vfs, `source/${interim.keyboardId}.kmn`);
  if (kmn === undefined) throw new Error("tolerance: projected .kmn missing");
  const ir = parseKmn(kmn, interim.keyboardId).ir;

  const analysed = await analyseWorkingCopyContextTolerance(ir, () => true);
  if (analysed === null) return undefined;
  const analysis = { status: "ready" as const, runId: 0, ...analysed };
  // A pre-US6 record carries no decision, so the cut records the deferred
  // default (spec 106 FR-060: `origin: "default"`, empty sites/fingerprint).
  // Derive the concrete decision from this analysis — the same derivation the
  // station performs on Continue — instead of applying a decision with no
  // sites. No fixable rules means no proposal and nothing to apply.
  //
  // A mid-walk step accept needs the same treatment when only the step
  // content moved: the fingerprint is `site|gap-rules|step-content`, and
  // later decisions that grow the repertoire change the step content even
  // though the gap rules the accept covers are unchanged — so the accept
  // goes stale at replay while the author's intent (accept the step) still
  // stands. When the site and gap-rule components still match and this
  // analysis offers the step, re-derive the step for the current keyboard
  // instead of dropping it. A gap-rule change is genuinely stale and is not
  // re-derived.
  let effectiveDecision = decision;
  if (decision.origin === "default" && decision.fingerprint === "") {
    const proposal = toleranceProposalFor(analysis);
    if (proposal === null) return undefined;
    effectiveDecision = defaultToleranceDecision(proposal, analysis.fingerprint);
  } else if (
    decision.decision === "accept" &&
    decision.acceptedSiteIds.includes(NORMALIZATION_STEP_SITE) &&
    analysis.normalizationStep !== undefined &&
    stepGapFingerprintMatches(decision.fingerprint, analysis.fingerprint)
  ) {
    const proposal = toleranceProposalFor(analysis);
    if (proposal !== null) effectiveDecision = decisionFromProposal(proposal, analysis.fingerprint);
  }
  const engine = await loadContextToleranceEngine();
  const outcome = await applyContextToleranceDecision(
    effectiveDecision,
    analysis,
    { engine, applyFacetTransform },
  );
  // The product drops a decision whose fingerprint no longer matches the keyboard
  // as it now stands (useContextToleranceApply): no tolerance rules are applied
  // and the author is told which sites went stale. The replay does the same and
  // reports the sites on the fixture rather than throwing.
  if (outcome.kind === "stale") return outcome.staleSiteIds;
  if (outcome.kind !== "applied") {
    throw new Error(`tolerance: recorded decision did not apply (${outcome.kind})`);
  }
  useWorkingCopyStore.getState().setContextToleranceOverlay({
    fingerprint: decision.fingerprint,
    acceptedSiteIds: [...decision.acceptedSiteIds],
    overlay: outcome.overlay,
  });
  return undefined;
}

export async function buildDecisionPointFixture(spec: DecisionPointFixtureSpec): Promise<DecisionPointFixture> {
  // 1-3. clean stores, load the base, instantiate.
  resetStores();
  const startIr = instantiate(spec);

  // 4. replay every decision over the starting point.
  useDecisionStore.getState().recordAll(Object.values(spec.decisions).filter((d) => d !== undefined));
  rebuildWorkingCopyFromStores(Object.keys(spec.decisions) as DecisionId[]);

  // 5. install what replay leaves elsewhere.
  installUnreplayedSlices(spec.decisions, spec.fallbackPolicy);
  if (spec.touchLayoutJson !== undefined) useWorkingCopyStore.getState().setTouchLayoutJson(spec.touchLayoutJson);
  const toleranceStaleSiteIds = spec.point === "tolerance" ? await installToleranceOverlay(spec.decisions) : undefined;

  // 6. the real download path.
  const bundle = await buildOutputBundle();
  if (bundle === null) throw new Error("working copy not instantiated");
  // A second projection (no compile) for the G7 determinism gate.
  const again = await projectWorkingCopyForOutput();

  const compiled: CompileResult = {
    success: true,
    artifacts: Object.entries(bundle.artifacts).map(([ext, data]) => ({
      filename: `${bundle.keyboardId}.${ext}`,
      url: "",
      sizeBytes: data.byteLength,
      data,
    })),
    diagnostics: bundle.compileDiagnostics,
    compileMs: 0,
    isWarmCompile: true,
  };

  const gates = await checkConsistencyGates({
    vfs: bundle.vfs,
    keyboardId: bundle.keyboardId,
    compileDiagnostics: bundle.compileDiagnostics,
    decisions: spec.decisions,
    point: spec.point,
    startIr,
    ...(startIr.touchLayout !== undefined ? { startTouchIr: startIr.touchLayout } : {}),
    ...(spec.touchLayoutJson !== undefined ? { includeTouch: true } : {}),
    ...(again !== null ? { repeatVfs: again.vfs } : {}),
  });

  // 7.
  return {
    vfs: bundle.vfs,
    keyboardId: bundle.keyboardId,
    compiled,
    gates,
    simulate: (keys, seed) => simulate(compiled, keys, seed),
    startIr,
    bundle,
    ...(toleranceStaleSiteIds !== undefined ? { toleranceStaleSiteIds } : {}),
  };
}
