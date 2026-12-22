// Per-keyboard decision audit (specs/053-decision-audit).
export {
  buildDecisionSummaryBlock,
  diffLines,
  diffMagnitude,
  normalizeDecisionRecord,
  parseDecisionRecord,
  shedDecisionDetail,
} from "./index.js";

// spec 080 FR-010..012: the HISTORY proposal built from the decision record (research R6).
export {
  buildHistoryProposal,
  historyEntryHeading,
} from "./index.js";
export type { HistoryProposalSeed } from "./index.js";
