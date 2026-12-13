// Public surface of the marks area: exactly the names the engine root
// (../index.ts) re-exports from it. Add a new public name here, not in
// ../index.ts. This area's index.ts stays its internal barrel.

// Marks question series (spec 071): pure engine functions behind the S0-S5
// stations — the shared posture table is the single source the facet, the S4
// proposal, the unwrap stores, and the blocking rules all read.
export {
  nfcPostureOfInventory,
} from "./nfc-posture-of-inventory.js";
export type {
  PosturePair,
} from "./nfc-posture-of-inventory.js";
export {
  groupMarkClasses,
  attestedBasesOf,
  buildAttestationFold,
  marksLackingPairingEvidence,
} from "./mark-classes.js";
export type { AttestationCaseFold, MarkClass } from "./mark-classes.js";
export {
  proposeAttachments,
} from "./attachment-proposals.js";

export type {
  AttachmentProposal,
} from "./attachment-proposals.js";
export {
  resolveOutputFormProposal,
  resolveBackspaceProposal,
  hasDecidablePairs,
  normalizationFormForOutputForm,
} from "./output-form-policy.js";
export type {
  BackspaceProposal,
  OutputForm,
  OutputFormProposal,
} from "./output-form-policy.js";

// The S2 answer (spec 052): treatment + promotion + input order, replacing the
// single "own letter of the alphabet" enum. See specs/052-marks-treatment-question.
export {
  treatmentFor,
} from "./treatment.js";
export type {
  MarkTreatment,
  MarkTreatmentAnswer,
  PromotedComposedCharacter,
} from "./treatment.js";
export {
  promotableCharacters,
  expandCaseCounterpartPromotions,
  prunePromotions,
} from "./promotion.js";
export {
  computeMarkTreatmentPrefills,
  detectStartMarkMechanism,
} from "./treatment-prefill.js";
export type {
  MarkTreatmentPrefill,
} from "./treatment-prefill.js";
export {
  deriveMarksComputedAxes,
} from "./strategy-reconcile.js";
export type {
  MarksComputedAxes,
} from "./strategy-reconcile.js";
export {
  buildPlacementWorklist,
} from "./worklist.js";

export { expandCaseCounterpartAttachments } from "./case-fold.js";
export { deriveCarveNeededSet } from "./carve-needed-set.js";

// the per-mark "start of line" sentinel lives on the attachment
// row; the worklist builder reads it into `bareMarkAllowed`. Re-exported so
// the survey layer uses this exact value instead of redefining it.
export { ATTACHMENT_START_OF_LINE } from "./worklist.js";
