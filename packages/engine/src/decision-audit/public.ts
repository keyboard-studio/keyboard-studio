// Public surface of the decision-audit area: exactly the names the engine root
// (../index.ts) re-exports from it. Add a new public name here, not in
// ../index.ts. This area's index.ts stays its internal barrel.

// Per-keyboard decision audit (specs/053-decision-audit) — the pure differ,
// serializer, tolerant reader, save-budget shed pass, and the two evidence
// surfaces the record ships through (the pull-request block and the packaged
// `.studio/` sidecar). The recording seam itself is a studio concern
// (packages/studio/src/decisions/).
export {
  addDecisionRecordSidecar,
  buildDecisionSummaryBlock,
  DECISION_RECORD_VFS_PATH,
  diffLines,
  diffMagnitude,
  normalizeDecisionRecord,
  parseDecisionRecord,
  PR_SUMMARY_MAX_ENTRIES,
  serializeDecisionRecord,
  serializedRecordBytes,
  shedDecisionDetail,
  STUDIO_METADATA_PREFIX,
} from "./index.js";
export type {
  DecisionSummaryOptions,
  ParseDecisionRecordResult,
  PreMigrationDecisionRecord,
  PreMigrationEntry,
} from "./index.js";

// spec 080 FR-010..012 — the HISTORY proposal built from the decision record
// (research R6); shared/renderHistoryMd renders it.
export {
  buildHistoryProposal,
  historyEntryHeading,
} from "./index.js";
export type { HistoryProposalSeed } from "./index.js";
