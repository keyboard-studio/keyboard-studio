// draftSliceCodecs — the tolerant readers, writers and legacy migrations the
// draft envelope's slices need that are bigger than a store's own snapshot
// function: the survey-answer slice (filter on save, rebuild from decisions on
// load) and the pre-090 `phaseBDraft` migration.
//
// A leaf of the draft machinery: it imports stores, never draftPersistence, so
// the project-store registry (projectStores.ts) can use it without a cycle.
// draftPersistence re-exports the three functions its callers and tests
// already import from there.

import {
  AnswerTypeSchema,
  DecisionProposalSourceSchema,
  type DecisionPayload,
  type DeclaredRole,
} from "@keyboard-studio/contracts";
import { useSurveySessionStore } from "../stores/surveySessionStore.ts";
import {
  getCharacterInventoryValue,
  inventoryOps,
  restoreInventoryFromSnapshot,
} from "../survey/useInventoryDraft.ts";
import type {
  DraftProvenance,
  InvisibleDecision,
  PhaseBDraftSnapshotShape,
} from "../survey/phaseBDraftOps.ts";
import type {
  SavedAnswer,
  StepAnswers,
  StepStatus,
  SurveyAnswerSnapshot,
} from "../stores/surveyAnswerStore.ts";
import { DEFAULT_PHASE_B_FONT, isPhaseBFontValue } from "../survey/surveyStyles.ts";
import { answerFilledIds } from "../survey/questions/answerFilledIds.ts";
import { useDecisionLogStore } from "../decisions/decisionLogStore.ts";
import { alphabetKeyOf } from "../steps/evidence.ts";
import { questionRegistry } from "../survey/questions/registry.ts";
import { getDecisionSnapshot } from "../stores/decisionStore.ts";
import { deriveIdentityResult } from "../decisions/identitySelectors.ts";
import type { DecisionSet } from "../decisions/decisionTypes.ts";
import type { MigrationOrphan } from "./draftTypes.ts";

/** True for a plain JSON object (not null, not an array). */
export function isPlainRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/** The string-valued entries of a plain record, dropping anything malformed. */
export function stringEntries(v: unknown): Record<string, string> {
  if (!isPlainRecord(v)) return {};
  const out: Record<string, string> = {};
  for (const [k, val] of Object.entries(v)) if (typeof val === "string") out[k] = val;
  return out;
}

/**
 * A draft saved before spec 079 carries a built alphabet but no
 * `alphabetEvidenceKey`. Unstamped means "first build" to the characters
 * prefill confirm, which would wipe it; the alphabet was built from the
 * identity and base restored alongside it, so stamp their key here instead
 * (spec 079 R-07, FR-032). Runs after the traversal restore it reads.
 */
export function stampPre079Alphabet(): void {
  const draft = getCharacterInventoryValue();
  if (draft.alphabetEvidenceKey !== undefined || draft.chars.length === 0) return;
  const { localStart } = useSurveySessionStore.getState();
  const identityResult = deriveIdentityResult(getDecisionSnapshot());
  if (identityResult === null || localStart === null) return;
  inventoryOps("characters").setAlphabetEvidenceKey(alphabetKeyOf(identityResult, localStart));
}

/**
 * Append migration orphans to the decision trail (spec 088 T030;
 * OPEN-088-1 ruled by the owner 2026-10-06, km-lead proposals Q1: the
 * trail is the surface). Each orphan — a value this build could not map
 * — is appended as an ordinary survey-answer entry carrying its value,
 * so the author can see what the old draft held and re-answer it in the
 * current questions. The entry uses the trail's existing shape
 * throughout: the unresolvable question id renders through the trail's
 * normal degraded-label path (FR-035), and provenance is "hand-set" —
 * the truthful floor for a value the author gave, with no proposal
 * evidence surviving migration (the same floor recordSurveyAnswers
 * uses). Appending is idempotent: the log's append() no-ops an
 * identical (slot, payload, provenance) revisit, so re-applying the
 * same migrated envelope cannot duplicate entries.
 */
export function appendMigrationOrphans(orphans: readonly MigrationOrphan[]): void {
  for (const orphan of orphans) {
    const value = orphan.value;
    // DecisionPayload's survey-answer variant is discriminated by
    // answerType, so the payload is built per value shape.
    const payload: DecisionPayload =
      typeof value === "boolean"
        ? { kind: "survey-answer", questionId: orphan.questionId, answerType: "boolean", value }
        : Array.isArray(value)
          ? {
              kind: "survey-answer",
              questionId: orphan.questionId,
              answerType: "char-list",
              value: value as string[],
            }
          : {
              kind: "survey-answer",
              questionId: orphan.questionId,
              answerType: "text",
              value: value as string,
            };
    useDecisionLogStore.getState().append({
      stepId: orphan.stepId,
      payload,
      provenance: { agency: "hand-set" },
    });
  }
}

/**
 * Migrate a legacy `phaseBDraft` slice into the inventory decision
 * values (spec 090 T025): parse tolerantly and record the mapped
 * values. The unmappable entries are RETURNED, not appended here: the
 * caller appends them after the decisionRecord restore, whose hydrate
 * would otherwise replace the log and erase them (the same reason the
 * envelope's own migrationOrphans append runs last). A record with no
 * slice migrates nothing.
 */
export function migratePhaseBDraftSlice(raw: unknown): MigrationOrphan[] {
  if (raw === undefined) return [];
  const { snapshot, orphans } = parsePhaseBDraftSlice(raw);
  restoreInventoryFromSnapshot(snapshot);
  return orphans;
}

/** The slice fields the v2 phase-B draft slice could carry (spec 090 T025). */
const PHASE_B_SLICE_KEYS: ReadonlySet<string> = new Set([
  "chars",
  "declaredRoles",
  "provenance",
  "exemplarDigraphs",
  "loanwordChars",
  "rejected",
  "proposalConfidence",
  "proposalRelease",
  "exemplarMethodDeclined",
  "seededProposals",
  "invisibleDecisions",
  "alphabetEvidenceKey",
  "selectedFont",
]);

/**
 * Parse a legacy `phaseBDraft` slice (spec 090 T025 migration) field by
 * field and tolerantly — the retired `restorePhaseBDraftSnapshot`
 * semantics: a malformed field restores to its empty default and keeps
 * everything else. The one change T025 makes: entries the tolerant parse
 * cannot map into the decision values are no longer dropped silently —
 * each is returned as a {@link MigrationOrphan} so the restore can
 * surface it in the decision trail (the 088 T030 surface; never dropped,
 * 087 Q5 precedent).
 */
function parsePhaseBDraftSlice(raw: unknown): {
  snapshot: PhaseBDraftSnapshotShape;
  orphans: MigrationOrphan[];
} {
  const orphans: MigrationOrphan[] = [];
  const orphan = (field: string, value: unknown): void => {
    orphans.push({
      questionId: `phaseBDraft.${field}`,
      stepId: "characters",
      value: Array.isArray(value) ? value.map((v) => String(v)) : String(value),
    });
  };
  const pb = isPlainRecord(raw) ? raw : {};
  for (const key of Object.keys(pb)) {
    if (!PHASE_B_SLICE_KEYS.has(key)) orphan(key, pb[key]);
  }
  /** The string members of an array field; unmappable members become orphans. */
  const keptStrings = (field: string, v: unknown): string[] => {
    if (!Array.isArray(v)) {
      if (v !== undefined) orphan(field, v);
      return [];
    }
    const dropped = v.filter((x) => typeof x !== "string");
    if (dropped.length > 0) orphan(field, dropped);
    return v.filter((x): x is string => typeof x === "string");
  };
  /** The string entries of a record field; non-string values become orphans. */
  const keptEntries = (field: string, v: unknown): Record<string, string> => {
    const out: Record<string, string> = {};
    if (!isPlainRecord(v)) {
      if (v !== undefined) orphan(field, v);
      return out;
    }
    for (const [k, val] of Object.entries(v)) {
      if (typeof val === "string") out[k] = val;
      else orphan(`${field}.${k}`, val);
    }
    return out;
  };
  const declaredRoles: Record<string, DeclaredRole> = {};
  for (const [k, v] of Object.entries(keptEntries("declaredRoles", pb.declaredRoles))) {
    if (v === "letter" || v === "mark") declaredRoles[k] = v;
    else orphan(`declaredRoles.${k}`, v);
  }
  const invisibleDecisions: Record<string, InvisibleDecision> = {};
  for (const [k, v] of Object.entries(keptEntries("invisibleDecisions", pb.invisibleDecisions))) {
    if (v === "accepted" || v === "declined") invisibleDecisions[k] = v;
    else orphan(`invisibleDecisions.${k}`, v);
  }
  if (pb.alphabetEvidenceKey !== undefined && typeof pb.alphabetEvidenceKey !== "string") {
    orphan("alphabetEvidenceKey", pb.alphabetEvidenceKey);
  }
  if (pb.selectedFont !== undefined && !isPhaseBFontValue(pb.selectedFont)) {
    orphan("selectedFont", pb.selectedFont);
  }
  return {
    orphans,
    snapshot: {
      chars: keptStrings("chars", pb.chars),
      declaredRoles,
      // Provenance values are an open string union at the storage boundary; the
      // store only ever compares them against "author", so an unknown origin
      // simply renders as a proposal from an unnamed source rather than being
      // dropped and silently re-attributed to the author.
      provenance: keptEntries("provenance", pb.provenance) as Record<string, DraftProvenance>,
      // Kept OUT of `chars` on the way back in, exactly as on the way out — the
      // clusters' constituent letters are the alphabet; the clusters are a note
      // about it.
      exemplarDigraphs: keptStrings("exemplarDigraphs", pb.exemplarDigraphs),
      // Loanword-tier letters: also kept out of `chars`, for the same reason —
      // they are needed, but they are not the alphabet.
      loanwordChars: keptStrings("loanwordChars", pb.loanwordChars),
      rejected: keptStrings("rejected", pb.rejected),
      proposalConfidence: keptEntries("proposalConfidence", pb.proposalConfidence),
      proposalRelease: keptEntries("proposalRelease", pb.proposalRelease),
      exemplarMethodDeclined: pb.exemplarMethodDeclined === true,
      // spec 075 sticky fields — same tolerant treatment, same reason.
      seededProposals: keptStrings("seededProposals", pb.seededProposals),
      invisibleDecisions,
      // spec 079 R-07: a non-string key is dropped, never coerced — an absent
      // key reads as "not yet stamped", which the prefill confirm handles.
      ...(typeof pb.alphabetEvidenceKey === "string" ? { alphabetEvidenceKey: pb.alphabetEvidenceKey } : {}),
      selectedFont: isPhaseBFontValue(pb.selectedFont) ? pb.selectedFont : DEFAULT_PHASE_B_FONT,
    },
  };
}

function isSavedValue(value: unknown): value is SavedAnswer["value"] {
  return (
    typeof value === "string" ||
    typeof value === "boolean" ||
    (Array.isArray(value) && value.every((v) => typeof v === "string"))
  );
}

/**
 * A stored answer's pre-filled proposal, or `undefined` when it is absent or
 * malformed. Dropping a bad proposal keeps the answer itself: the value is what
 * the author has, and losing the proposal only loses the "kept the default"
 * reading of it.
 */
function restoreAnswerProposal(raw: unknown): SavedAnswer["proposal"] {
  if (!isPlainRecord(raw) || !isSavedValue(raw.value)) return undefined;
  if (raw.source === undefined) return { value: raw.value };
  const source = DecisionProposalSourceSchema.safeParse(raw.source);
  return source.success ? { value: raw.value, source: source.data } : undefined;
}

/** One stored answer, or `null` when any field is malformed — never a guess. */
function restoreSavedAnswer(raw: unknown): SavedAnswer | null {
  if (!isPlainRecord(raw)) return null;
  const { value, answerType, origin, stage, evidenceKey, screenId, savedAt } = raw;
  if (!isSavedValue(value)) return null;
  // Bound to AnswerTypeSchema so a new AnswerType can't silently desync here.
  if (!AnswerTypeSchema.safeParse(answerType).success) return null;
  if (
    origin !== "proposed" &&
    origin !== "confirmed" &&
    origin !== "overturned" &&
    origin !== "migrated-from-guard" &&
    origin !== "imported"
  )
    return null;
  if (stage !== "draft" && stage !== "confirmed") return null;
  if (evidenceKey !== null && typeof evidenceKey !== "string") return null;
  if (typeof screenId !== "string") return null;
  const proposal = restoreAnswerProposal(raw.proposal);
  return {
    value,
    answerType: answerType as SavedAnswer["answerType"],
    origin,
    ...(proposal !== undefined ? { proposal } : {}),
    stage,
    evidenceKey,
    screenId,
    savedAt: typeof savedAt === "number" ? savedAt : 0,
  };
}

function restoreStepStatus(raw: unknown): StepStatus {
  if (isPlainRecord(raw)) {
    if (raw.kind === "finished") return { kind: "finished" };
    if (
      raw.kind === "not-asked" &&
      isPlainRecord(raw.reason) &&
      typeof raw.reason.code === "string" &&
      typeof raw.evidenceKey === "string"
    ) {
      return { kind: "not-asked", reason: { code: raw.reason.code }, evidenceKey: raw.evidenceKey };
    }
  }
  return { kind: "in-progress" };
}

/**
 * Rebuild the {@link SurveyAnswerSnapshot} a stored envelope carries, modelled
 * on {@link parsePhaseBDraftSlice} (spec 079 FR-032): an unknown step id is
 * kept verbatim (forward-compat), a malformed answer is DROPPED so that one
 * question shows its proposal, and a missing field yields an empty store.
 */
export function restoreSurveyAnswerSnapshot(raw: unknown): SurveyAnswerSnapshot {
  const sa = isPlainRecord(raw) ? raw : {};
  const steps: Record<string, StepAnswers> = {};
  if (isPlainRecord(sa.steps)) {
    for (const [stepId, rawStep] of Object.entries(sa.steps)) {
      if (!isPlainRecord(rawStep)) continue;
      const answers: Record<string, SavedAnswer> = {};
      if (isPlainRecord(rawStep.answers)) {
        for (const [answerId, rawAnswer] of Object.entries(rawStep.answers)) {
          const answer = restoreSavedAnswer(rawAnswer);
          if (answer !== null) answers[answerId] = answer;
        }
      }
      steps[stepId] = {
        answers,
        position: typeof rawStep.position === "string" ? rawStep.position : null,
        status: restoreStepStatus(rawStep.status),
        lastRecorded: stringEntries(rawStep.lastRecorded),
      };
    }
  }
  return { steps, recordedScreenOf: stringEntries(sa.recordedScreenOf) };
}

/**
 * Spec 088 FR-006 (T015): the draft writer's `surveyAnswers` slice keeps
 * within-step position, step status, and GALLERY-step answers (spec 090
 * retires those); survey-question answers are removed — their only saved
 * record is the envelope's `decisions` slice. An answer counts as a
 * survey-question answer iff its id is a question-registry module id.
 */
export function filterSurveyAnswersForDraft(snapshot: SurveyAnswerSnapshot): SurveyAnswerSnapshot {
  const steps: Record<string, StepAnswers> = {};
  for (const [stepId, step] of Object.entries(snapshot.steps)) {
    const answers: Record<string, SavedAnswer> = {};
    for (const [answerId, answer] of Object.entries(step.answers)) {
      if (questionRegistry[answerId] === undefined) answers[answerId] = answer;
    }
    steps[stepId] = { ...step, answers };
  }
  return { steps, recordedScreenOf: snapshot.recordedScreenOf };
}

/** decision id → the question id that provides it (087: exactly one provider per decision). */
function questionIdByDecisionId(): Map<string, string> {
  const map = new Map<string, string>();
  for (const [questionId, mod] of Object.entries(questionRegistry)) {
    for (const id of answerFilledIds(mod)) {
      if (!map.has(id)) map.set(id, questionId);
    }
  }
  return map;
}

const PROPOSAL_SOURCE_LABELS: ReadonlySet<string> = new Set([
  "langtags", "cldr", "corpus", "axis-fill", "base", "identity", "region", "derived-from-axis", "analysis",
]);

/**
 * Spec 088 (T018): rebuild the survey-answer store's question answers from
 * the restored decision records, so a reload shows the author the answers
 * they gave (SC-001) even though the persisted `surveyAnswers` slice no
 * longer carries them. The decision store remains the only SAVED record;
 * this is a load-time projection into the runner's working state, exactly
 * as `restoreSurveyAnswerSnapshot` is for the persisted slice. Records
 * without a `step`, or whose decision no live question provides, are not
 * projected (they stay visible in the decision trail). A persisted answer
 * already present for the same question wins.
 */
export function rehydrateAnswersFromDecisions(
  decisions: DecisionSet,
  base: SurveyAnswerSnapshot,
  savedAt: number,
): SurveyAnswerSnapshot {
  const byDecision = questionIdByDecisionId();
  const steps: Record<string, StepAnswers> = { ...base.steps };
  for (const record of Object.values(decisions)) {
    if (record === undefined || record.step === undefined) continue;
    const questionId = byDecision.get(record.id);
    if (questionId === undefined) continue;
    const stepId = record.step;
    const existing = steps[stepId];
    if (existing !== undefined && existing.answers[questionId] !== undefined) continue;
    const value = record.value as SavedAnswer["value"];
    let answer: SavedAnswer;
    if (record.offered !== undefined) {
      answer = {
        value,
        answerType: typeof value === "boolean" ? "boolean" : Array.isArray(value) ? "char-list" : "text",
        origin: "overturned",
        proposal: {
          value: record.offered as SavedAnswer["value"],
          ...(record.provenance === "extracted" ? { source: "base" as const } : {}),
        },
        stage: "confirmed",
        evidenceKey: null,
        screenId: questionId,
        savedAt,
      };
    } else if (record.provenance === "extracted" || record.provenance === "default") {
      const proposalSource =
        record.provenance === "extracted"
          ? ("base" as const)
          : record.source !== undefined && PROPOSAL_SOURCE_LABELS.has(record.source)
            ? (record.source as NonNullable<SavedAnswer["proposal"]>["source"])
            : undefined;
      answer = {
        value,
        answerType: typeof value === "boolean" ? "boolean" : Array.isArray(value) ? "char-list" : "text",
        origin: "proposed",
        proposal: proposalSource !== undefined ? { value, source: proposalSource } : { value },
        stage: "confirmed",
        evidenceKey: null,
        screenId: questionId,
        savedAt,
      };
    } else {
      answer = {
        value,
        answerType: typeof value === "boolean" ? "boolean" : Array.isArray(value) ? "char-list" : "text",
        origin: "confirmed",
        stage: "confirmed",
        evidenceKey: null,
        screenId: questionId,
        savedAt,
      };
    }
    steps[stepId] = {
      answers: { ...(existing?.answers ?? {}), [questionId]: answer },
      position: existing?.position ?? null,
      status: existing?.status ?? { kind: "in-progress" },
      lastRecorded: existing?.lastRecorded ?? {},
    };
  }
  return { steps, recordedScreenOf: base.recordedScreenOf };
}

