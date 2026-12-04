// projectStores — the ONE registry of the SPA's project-scoped zustand stores.
//
// A store is project-scoped when its state belongs to the keyboard being
// authored: abandon the keyboard and the state must go; reload the page and
// (for the persisted ones) it must come back. Each store declares here, once:
//
//   - how it resets             (`reset`)
//   - whether and how it is saved, restored and rolled back
//                               (`persistence`, `revision`)
//   - whether its changes schedule a save (derived: every persisted store does)
//
// and every lifecycle operation iterates the list instead of keeping its own:
//
//   resetSession (freshSession.ts)       reset every entry
//   saveDraft / loadDraft                capture / restore every draft slice
//   captureRevisionSnapshot / restore    every entry with a revision codec
//   installDraftAutosave, startCloudSync subscribe to every persisted entry
//
// ADR 0004's rule applied to stores: declare it once; derive the lists. A store
// added to the product is registered here or named in NOT_PROJECT_SCOPED with
// its reason; projectStores.test.ts fails on a store that is neither.
//
// A leaf of the lifecycle code: it imports stores and codecs, never
// draftPersistence or freshSession, so both can import it.
//
// Not covered, deliberately:
//   - resets that workingCopyStore performs from the inside (`setIR` resets the
//     guard intent, the instantiate actions reset the phase-B decision records,
//     `reset` clears the open session) are scoped to the working copy's IR or
//     instantiation, not to the project, and stay where the state they guard
//     is written.
//   - `resetRebuildTrail` (decisions/rebuildWorkingCopy.ts) is module state, not
//     a store; freshSession.ts still calls it.

import { parseDecisionRecord } from "@keyboard-studio/engine";
import {
  applyWorkingCopySnapshotToStores,
  prepareWorkingCopySnapshot,
  snapshotWorkingCopyData,
} from "./persistWorkingCopy.ts";
import {
  filterSurveyAnswersForDraft,
  migratePhaseBDraftSlice,
  rehydrateAnswersFromDecisions,
  restoreSurveyAnswerSnapshot,
  stampPre079Alphabet,
} from "./draftSliceCodecs.ts";
import type { DurableDraft, MigrationOrphan } from "./draftTypes.ts";
import { useWorkingCopyStore } from "../stores/workingCopyStore.ts";
import { useGuardIntentStore } from "../stores/guardIntentStore.ts";
import { useOpenUndoStore, type OpenUndoRecord } from "../stores/openUndoStore.ts";
import { useOpenAssignStore } from "../stores/openAssignStore.ts";
import { useOpenRemovalStore } from "../stores/openRemovalStore.ts";
import { useTestingStore } from "../stores/testingStore.ts";
import { applyTraversalSnapshot, snapshotTraversal, useSurveySessionStore } from "../stores/surveySessionStore.ts";
import {
  applySurveyAnswerSnapshot,
  getSurveyAnswerSnapshot,
  useSurveyAnswerStore,
  type SurveyAnswerSnapshot,
} from "../stores/surveyAnswerStore.ts";
import { applyDecisionRecordSnapshot, snapshotDecisionRecord, useDecisionLogStore } from "../decisions/decisionLogStore.ts";
import { applyDecisionSnapshot, getDecisionSnapshot, useDecisionStore } from "../stores/decisionStore.ts";
import {
  applyCriteriaRecordSnapshot,
  EMPTY_CRITERIA_RECORD,
  getCriteriaRecordSnapshot,
  useCriteriaRecordStore,
} from "../stores/criteriaRecordStore.ts";
import { useSuggestedFixesStore } from "../stores/suggestedFixesStore.ts";
import { useRulesStepUiStore } from "../stores/rulesStepUiStore.ts";
import { useReproposalNoticeStore } from "../stores/reproposalNoticeStore.ts";
import { useViewStateStore } from "../stores/viewStateStore.ts";
import { useStepWalkStore } from "../stores/stepWalkStore.ts";
import { useStepNavStore } from "../stores/stepNavStore.ts";
import type { DecisionSet } from "../decisions/decisionTypes.ts";

// ---------------------------------------------------------------------------
// Draft slices
// ---------------------------------------------------------------------------

/** The envelope keys that hold a store's state. */
export type DraftSliceKey =
  | "workingCopy"
  | "traversal"
  | "decisionRecord"
  | "surveyAnswers"
  | "decisions"
  | "testing"
  | "criteriaRecord";

/** What a draft restore reads: the working copy is required, every other slice is tolerant. */
export type DraftSource = Pick<DurableDraft, "workingCopy"> &
  Partial<Omit<DurableDraft, "workingCopy">> & {
    /** A slice only a pre-090 build wrote; migrated into the decision values, never re-saved. */
    phaseBDraft?: unknown;
  };

/** The slices a draft save must produce: the two a restore refuses to run without are required. */
export type DraftSlices = Pick<DurableDraft, "workingCopy" | "traversal"> &
  Partial<Pick<DurableDraft, DraftSliceKey>>;

/** What a draft restore shares between slices. */
export interface DraftRestoreContext {
  /** A submitted project restores read-only. */
  readonly frozen: boolean;
  /** When the draft was saved, for answers rebuilt from decisions. */
  readonly savedAt: number;
  /**
   * Values a legacy migration could not map. Appended to the decision trail by
   * the caller AFTER every slice is restored, because restoring the decision
   * record replaces the log.
   */
  readonly orphans: MigrationOrphan[];
}

/** One store's envelope slice: how it is written and how it is read back. */
export interface DraftSlice {
  readonly key: DraftSliceKey;
  /** The slice as saved. Absent keys are omitted from the envelope. */
  readonly capture: () => Partial<DurableDraft>;
  /** Put the slice back. Tolerant of a missing slice unless said otherwise. */
  readonly restore: (source: DraftSource, ctx: DraftRestoreContext) => void;
}

// ---------------------------------------------------------------------------
// Revision slices
// ---------------------------------------------------------------------------

/**
 * Everything a revision from Output can change, taken in memory when the
 * author arrives at the step: the same stores a draft restore covers, minus
 * the traversal (the return jump owns where the author lands). A pane step
 * writes its decisions, survey answers and the decision record as well as the
 * working copy, so a working-copy-only snapshot would leave those behind on
 * Discard. Since spec 090 the decision store also holds what the phase-B draft
 * used to (the character and invisibles inventories).
 *
 * Never persisted. It is the same in-memory form the autosave already takes,
 * restored into the SAME stores: a rollback of the one working copy, not a
 * second copy (Article III).
 */
export interface RevisionSnapshot {
  workingCopy: DurableDraft["workingCopy"];
  decisions: DecisionSet;
  surveyAnswers: SurveyAnswerSnapshot;
  decisionRecord: NonNullable<DurableDraft["decisionRecord"]>;
  /**
   * The Open undo log on arrival (spec 111 FR-045). Discard restores the file
   * text and puts the log back to exactly this: its depth at arrival, and the
   * same steps even if some were undone meanwhile, so no step can be undone onto
   * text it no longer matches. In memory only; not in the draft.
   */
  openUndo: OpenUndoRecord[];
}

/** A store's part of a revision snapshot. */
export interface RevisionSlice {
  /** Cloned, so a later in-place mutation of a live object never reaches the snapshot. */
  /** Absent when the store only restores (its state was captured inside another slice). */
  readonly capture?: () => Partial<RevisionSnapshot>;
  readonly restore: (snapshot: RevisionSnapshot) => void;
}

// ---------------------------------------------------------------------------
// The entry
// ---------------------------------------------------------------------------

/**
 * How a store relates to the saved draft.
 *   draft      its changes are saved. `slice` is the envelope slice it owns, or
 *              null when its state is written inside another store's slice (the
 *              guard intent rides the working-copy slice, whose codec saves it).
 *   transient  never saved, with the reason.
 */
export type StorePersistence =
  | { readonly kind: "draft"; readonly slice: DraftSlice | null }
  | { readonly kind: "transient"; readonly why: string };

export interface ProjectStoreEntry {
  /** The store's hook name, as exported (projectStores.test.ts matches it against the source). */
  readonly id: string;
  readonly subscribe: (listener: () => void) => () => void;
  /** Back to the state of a keyboard not yet started. */
  readonly reset: () => void;
  readonly persistence: StorePersistence;
  /** Part of a revision snapshot, or null with the reason it is not. */
  readonly revision: RevisionSlice | null;
  /** Why `revision` is null; documentation the type forces to be written. */
  readonly noRevisionBecause?: string;
}

/** Whether a change to the store should schedule a save: every persisted store does. */
export function schedulesSave(entry: ProjectStoreEntry): boolean {
  return entry.persistence.kind !== "transient";
}

// Registry order is the order the envelope's keys are written in, which the cloud
// sync hashes, and the order revision slices restore in. Draft slices restore in
// DRAFT_RESTORE_ORDER below; order is behaviour, so neither list is incidental.
export const PROJECT_STORES: readonly ProjectStoreEntry[] = [
  {
    id: "useWorkingCopyStore",
    subscribe: (l) => useWorkingCopyStore.subscribe(l),
    reset: () => useWorkingCopyStore.getState().reset(),
    persistence: {
      kind: "draft",
      slice: {
        key: "workingCopy",
        capture: () => ({ workingCopy: snapshotWorkingCopyData() }),
        // The shared working-copy restore also empties the applied-change session
        // and restores the guard intent that rides this slice.
        restore: (src) => applyWorkingCopySnapshotToStores(src.workingCopy),
      },
    },
    revision: {
      capture: () => ({ workingCopy: structuredClone(snapshotWorkingCopyData()) }),
      restore: (snapshot) => useWorkingCopyStore.setState(prepareWorkingCopySnapshot(snapshot.workingCopy)),
    },
  },
  {
    id: "useOpenUndoStore",
    subscribe: (l) => useOpenUndoStore.subscribe(l),
    reset: () => useOpenUndoStore.getState().clear(),
    persistence: {
      kind: "transient",
      why: "memory only: the undo log of the applied changes this session; files are the record",
    },
    revision: {
      // The records are immutable once pushed: copy the array, keep them by reference.
      capture: () => ({ openUndo: [...useOpenUndoStore.getState().records] }),
      // Not a clear: the steps from before the revision stay undoable. The caches
      // (Removed list, assignment session) are rebuilt from the log.
      restore: (snapshot) => useOpenUndoStore.getState().replace(snapshot.openUndo),
    },
  },
  {
    id: "useOpenAssignStore",
    subscribe: (l) => useOpenAssignStore.subscribe(l),
    reset: () => useOpenAssignStore.getState().clear(),
    persistence: {
      kind: "transient",
      why: "a cache rebuilt from the undo log on every change",
    },
    revision: null,
    noRevisionBecause: "rebuilt from the undo log, which the revision restores",
  },
  {
    id: "useOpenRemovalStore",
    subscribe: (l) => useOpenRemovalStore.subscribe(l),
    reset: () => useOpenRemovalStore.getState().clear(),
    persistence: {
      kind: "transient",
      why: "a cache rebuilt from the undo log on every change",
    },
    revision: null,
    noRevisionBecause: "rebuilt from the undo log, which the revision restores",
  },
  {
    id: "useGuardIntentStore",
    subscribe: (l) => useGuardIntentStore.subscribe(l),
    // Spec 082 FR-020: dispositions name the abandoned keyboard's rules.
    reset: () => useGuardIntentStore.getState().reset(),
    // The kept / dismissed / narrowed dispositions are written inside the
    // working-copy slice (so `slice` is null: that slice's codec saves and restores
    // them, in applyWorkingCopySnapshotToStores). The opened and edited family ids, the bundle flag and
    // the Narrow undo stack are session signals and are never saved.
    persistence: { kind: "draft", slice: null },
    revision: {
      // The Narrow undo stack is not touched: the session continues past a revision.
      restore: (snapshot) =>
        useGuardIntentStore.setState({
          keptGuardRuleIds: new Set(snapshot.workingCopy.keptGuardRuleIds ?? []),
          dismissedMissingGroups: new Set(snapshot.workingCopy.dismissedMissingGroups ?? []),
          narrowedGuardQuestions: new Set(snapshot.workingCopy.narrowedGuardQuestions ?? []),
        }),
    },
  },
  {
    id: "useSurveySessionStore",
    subscribe: (l) => useSurveySessionStore.subscribe(l),
    reset: () => useSurveySessionStore.getState().reset(),
    persistence: {
      kind: "draft",
      slice: {
        key: "traversal",
        capture: () => ({ traversal: snapshotTraversal() }),
        // The shape check (VR-3) runs before any slice restores.
        restore: (src) => {
          if (src.traversal !== undefined) applyTraversalSnapshot(src.traversal);
        },
      },
    },
    revision: null,
    noRevisionBecause: "the return jump owns where the author lands",
  },
  {
    id: "useDecisionLogStore",
    subscribe: (l) => useDecisionLogStore.subscribe(l),
    // Spec 053: the decision trail and its source baseline go too, so the next
    // keyboard's first boundary establishes a fresh baseline.
    reset: () => useDecisionLogStore.getState().reset(),
    persistence: {
      kind: "draft",
      slice: {
        key: "decisionRecord",
        capture: () => ({ decisionRecord: snapshotDecisionRecord() }),
        // Optional and additive (spec 053 FR-005): a record written before the field
        // existed, or by a build whose entry shape this one does not recognise,
        // restores as far as it validates and never discards an otherwise good draft.
        // Routed through the engine's `parseDecisionRecord`, the one place the
        // contract's version-tolerance table is implemented; it takes text.
        restore: (src) => {
          if (src.decisionRecord === undefined) return;
          const parsed = parseDecisionRecord(JSON.stringify(src.decisionRecord));
          if (!parsed.unreadable) applyDecisionRecordSnapshot(parsed.record, parsed.droppedCount);
        },
      },
    },
    revision: {
      capture: () => ({ decisionRecord: structuredClone(snapshotDecisionRecord()) }),
      restore: (snapshot) => applyDecisionRecordSnapshot(snapshot.decisionRecord),
    },
  },
  {
    id: "useSurveyAnswerStore",
    subscribe: (l) => useSurveyAnswerStore.subscribe(l),
    // Spec 080 FR-033: saved answers belong to the abandoned project.
    reset: () => useSurveyAnswerStore.getState().reset(),
    persistence: {
      kind: "draft",
      slice: {
        key: "surveyAnswers",
        // Spec 088 FR-006: survey-question answers are not saved here; the decisions
        // slice is their only record. Position, status and gallery answers are.
        capture: () => ({ surveyAnswers: filterSurveyAnswersForDraft(getSurveyAnswerSnapshot()) }),
        // Applied even when absent, so a pre-079 draft (or a project switch) starts
        // from an empty store. The question answers are projected back from the
        // draft's decisions.
        restore: (src, ctx) =>
          applySurveyAnswerSnapshot(
            rehydrateAnswersFromDecisions(
              src.decisions ?? {},
              restoreSurveyAnswerSnapshot(src.surveyAnswers),
              ctx.savedAt,
            ),
          ),
      },
    },
    revision: {
      // Unfiltered: the revision keeps every answer, in memory.
      capture: () => ({ surveyAnswers: structuredClone(getSurveyAnswerSnapshot()) }),
      restore: (snapshot) => applySurveyAnswerSnapshot(snapshot.surveyAnswers),
    },
  },
  {
    id: "useDecisionStore",
    subscribe: (l) => useDecisionStore.subscribe(l),
    // Spec 088 FR-007: decision records reset with the answers.
    reset: () => useDecisionStore.getState().reset(),
    persistence: {
      kind: "draft",
      slice: {
        key: "decisions",
        capture: () => ({ decisions: getDecisionSnapshot() }),
        // Applied even when absent ({}), so a project switch never inherits another
        // project's decisions. Then the legacy migrations that read the restored
        // decisions and traversal.
        restore: (src, ctx) => {
          applyDecisionSnapshot(src.decisions ?? {});
          // Before spec 090 the phase-B draft was its own slice. When the decisions
          // already carry the inventory records they are canonical (the slice was
          // folded from them at save time) and the slice is a stale duplicate;
          // otherwise it holds the only copy and migrates into the values.
          const carriesInventory =
            src.decisions?.["character-inventory"] !== undefined ||
            src.decisions?.["invisibles-inventory"] !== undefined;
          if (!carriesInventory) ctx.orphans.push(...migratePhaseBDraftSlice(src.phaseBDraft));
          stampPre079Alphabet();
        },
      },
    },
    revision: {
      capture: () => ({ decisions: structuredClone(getDecisionSnapshot()) }),
      restore: (snapshot) => applyDecisionSnapshot(snapshot.decisions),
    },
  },
  {
    id: "useTestingStore",
    subscribe: (l) => useTestingStore.subscribe(l),
    // Spec 094 FR-015: the draft's test builds and reports.
    reset: () => useTestingStore.getState().reset(),
    persistence: {
      kind: "draft",
      slice: {
        key: "testing",
        // Omitted until there is a build or a report.
        capture: () => {
          const testing = useTestingStore.getState().snapshot();
          return testing !== undefined ? { testing } : {};
        },
        // Applied even when absent, so a project switch never inherits another
        // project's builds. A submitted project restores read-only.
        restore: (src, ctx) => useTestingStore.getState().hydrate(src.testing, { frozen: ctx.frozen }),
      },
    },
    revision: null,
    noRevisionBecause: "test builds are not authoring state a pane step changes",
  },
  {
    id: "useCriteriaRecordStore",
    subscribe: (l) => useCriteriaRecordStore.subscribe(l),
    // Spec 084 D5: criteria attestations and confirmations.
    reset: () => useCriteriaRecordStore.getState().reset(),
    persistence: {
      kind: "draft",
      slice: {
        key: "criteriaRecord",
        capture: () => ({ criteriaRecord: getCriteriaRecordSnapshot() }),
        // Applied even when absent (the empty record): a pre-084 draft or a project
        // switch starts empty rather than inheriting another project's attestations.
        restore: (src) => applyCriteriaRecordSnapshot(src.criteriaRecord ?? EMPTY_CRITERIA_RECORD),
      },
    },
    revision: null,
    noRevisionBecause: "attestations are made on the criteria page, not by a pane step",
  },
  {
    id: "useSuggestedFixesStore",
    subscribe: (l) => useSuggestedFixesStore.subscribe(l),
    // Offers dedupe against the ids already offered, so one keyboard's fixes would
    // suppress the next keyboard's offers of the same id.
    reset: () => useSuggestedFixesStore.getState().clear(),
    persistence: { kind: "transient", why: "recomputed from the working copy; only dispositions persist, in the decision record" },
    revision: null,
    noRevisionBecause: "transient",
  },
  {
    id: "useRulesStepUiStore",
    subscribe: (l) => useRulesStepUiStore.subscribe(l),
    reset: () => useRulesStepUiStore.getState().reset(),
    persistence: { kind: "transient", why: "which rule family is selected; the families belong to the keyboard" },
    revision: null,
    noRevisionBecause: "transient",
  },
  {
    id: "useReproposalNoticeStore",
    subscribe: (l) => useReproposalNoticeStore.subscribe(l),
    reset: () => useReproposalNoticeStore.getState().clear(),
    persistence: { kind: "transient", why: "a one-line notice pinned to a step of the current keyboard" },
    revision: null,
    noRevisionBecause: "transient",
  },
  {
    id: "useViewStateStore",
    subscribe: (l) => useViewStateStore.subscribe(l),
    // Spec 057 FR-052: view state clears with the session it belongs to.
    reset: () => useViewStateStore.getState().reset(),
    persistence: { kind: "transient", why: "pane splits, scroll positions and the like: a view, not the keyboard" },
    revision: null,
    noRevisionBecause: "transient",
  },
  {
    id: "useStepWalkStore",
    subscribe: (l) => useStepWalkStore.subscribe(l),
    // Within-step positions belong to the abandoned walk.
    reset: () => useStepWalkStore.getState().reset(),
    persistence: { kind: "transient", why: "republished by each step as it mounts" },
    revision: null,
    noRevisionBecause: "transient",
  },
  {
    id: "useStepNavStore",
    subscribe: (l) => useStepNavStore.subscribe(l),
    // Footer nav buttons belong to the abandoned project's steps (spec 081).
    reset: () => useStepNavStore.getState().reset(),
    persistence: { kind: "transient", why: "the mounted step's footer buttons, with handlers" },
    revision: null,
    noRevisionBecause: "transient",
  },
];

/**
 * Stores that are NOT project-scoped, each with its reason. A store reaches this
 * list only on purpose: projectStores.test.ts fails on a store that is in
 * neither list. These are not reset when a keyboard is abandoned today; if one
 * holds state that names the keyboard, move it into PROJECT_STORES.
 */
export const NOT_PROJECT_SCOPED: readonly { readonly id: string; readonly why: string }[] = [
  { id: "useJourneyContentsStore", why: "open state of the narrow-viewport contents sheet" },
  { id: "useProjectSwitchStore", why: "a remount counter; it is bumped by a project switch, not reset by one" },
  { id: "useRulesDemoArtifactStore", why: "a projection of the live compile artifact, republished on every build" },
  { id: "useStartOverStore", why: "the Start over handler SurveyView publishes up to the NavBar" },
  { id: "useStartPreviewStatusStore", why: "a projection of the live compile status of the previewed base" },
  { id: "useUnappliedTextStore", why: "the leave-guard handle table; handles register while a code view is mounted" },
  { id: "useLastPickStore", why: "the just-added highlight in the inventory renderer (not exported)" },
];

// ---------------------------------------------------------------------------
// Lifecycle operations
// ---------------------------------------------------------------------------

/** Reset every project store. */
export function resetProjectStores(): void {
  for (const entry of PROJECT_STORES) entry.reset();
}

/**
 * Call `onChange` whenever a store that is written into the draft changes.
 * Autosave and cloud sync both use this, each with its own timer, so a change to
 * any persisted store schedules a save and none can be forgotten. Returns the
 * unsubscribe.
 */
export function subscribeToPersistedStores(onChange: () => void): () => void {
  const unsubscribes = PROJECT_STORES.filter(schedulesSave).map((entry) => entry.subscribe(onChange));
  return () => {
    for (const unsubscribe of unsubscribes) unsubscribe();
  };
}

/** The slices of the current state, in envelope order. */
export function captureDraftSlices(): DraftSlices {
  const slices: Partial<DurableDraft> = {};
  for (const entry of PROJECT_STORES) {
    if (entry.persistence.kind === "draft" && entry.persistence.slice !== null) {
      Object.assign(slices, entry.persistence.slice.capture());
    }
  }
  const { workingCopy, traversal } = slices;
  if (workingCopy === undefined || traversal === undefined) {
    throw new Error("projectStores: the working-copy and traversal slices must both be registered");
  }
  return { ...slices, workingCopy, traversal };
}

/**
 * The order draft slices restore in. It is its own list, not the registry's,
 * because it is not the order they are written in (the envelope's key order,
 * which the cloud sync hashes): the survey answers are projected back from the
 * decisions, and the decisions slice runs the legacy migrations that read the
 * restored traversal, so
 *   - the working copy goes first (it also restores the guard intent and empties
 *     the applied-change session);
 *   - the traversal precedes the decisions;
 *   - the decisions precede the survey answers and the decision record.
 * That is the order before the registry existed; projectStores.test.ts checks
 * the list names every registered slice exactly once.
 */
export const DRAFT_RESTORE_ORDER: readonly DraftSliceKey[] = [
  "workingCopy",
  "traversal",
  "decisions",
  "criteriaRecord",
  "surveyAnswers",
  "decisionRecord",
  "testing",
];

/**
 * Restore every draft slice from `source`, in {@link DRAFT_RESTORE_ORDER}. The
 * caller has validated the envelope (version, working copy and traversal shape)
 * and owns what follows: appending `ctx.orphans` to the decision trail.
 */
export function restoreDraftSlices(source: DraftSource, ctx: DraftRestoreContext): void {
  for (const key of DRAFT_RESTORE_ORDER) {
    for (const entry of PROJECT_STORES) {
      if (entry.persistence.kind === "draft" && entry.persistence.slice?.key === key) {
        entry.persistence.slice.restore(source, ctx);
      }
    }
  }
}

/** Take the in-memory snapshot a revision rolls back to. */
export function captureRevision(): RevisionSnapshot {
  const parts: Partial<RevisionSnapshot> = {};
  for (const entry of PROJECT_STORES) {
    if (entry.revision?.capture !== undefined) Object.assign(parts, entry.revision.capture());
  }
  const { workingCopy, decisions, surveyAnswers, decisionRecord, openUndo } = parts;
  if (
    workingCopy === undefined ||
    decisions === undefined ||
    surveyAnswers === undefined ||
    decisionRecord === undefined ||
    openUndo === undefined
  ) {
    throw new Error("projectStores: a revision slice is not registered");
  }
  return { workingCopy, decisions, surveyAnswers, decisionRecord, openUndo };
}

/**
 * Put every store back as `captureRevision` found it. The one fallible step
 * (`prepareWorkingCopySnapshot`, inside the working-copy entry) runs first, before
 * any store is touched. Records no decision.
 */
export function restoreRevision(snapshot: RevisionSnapshot): void {
  for (const entry of PROJECT_STORES) entry.revision?.restore(snapshot);
}
