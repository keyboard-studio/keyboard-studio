// The pure half of the per-keyboard decision record (specs/053-decision-audit).

export { diffLines, diffMagnitude } from "./lineDiff.js";
export {
  parseDecisionRecord,
  serializeDecisionRecord,
  serializedRecordBytes,
} from "./record.js";
export type { ParseDecisionRecordResult } from "./record.js";
export { normalizeDecisionRecord } from "./recordMigration.js";
export type { PreMigrationDecisionRecord, PreMigrationEntry } from "./recordMigration.js";
export { shedDecisionDetail } from "./shed.js";
export { buildDecisionSummaryBlock, PR_SUMMARY_MAX_ENTRIES } from "./prSummary.js";
export type { DecisionSummaryOptions } from "./prSummary.js";
export {
  addDecisionRecordSidecar,
  DECISION_RECORD_VFS_PATH,
  STUDIO_METADATA_PREFIX,
} from "./sidecar.js";
export { buildHistoryProposal, historyEntryHeading } from "./historyProposal.js";
export type { HistoryProposalSeed } from "./historyProposal.js";
