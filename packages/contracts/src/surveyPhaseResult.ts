// spec.md section 8: data flow (Phases A..G; "C-prime" is the reorder phase)

import type { AnswerType } from "./pattern";
import type { DiscoveryAxisVector } from "./axes";
import type { KeyboardIdentity } from "./keyboardIdentity";
import type { MechanismAssignment } from "./assignmentMap";
import type {
  BackspaceBehaviour,
  ConfirmedAlphabet,
  OutputForm,
  PlacementWorklist,
} from "./confirmedAlphabet";

/**
 * Survey phase identifiers per spec §8. "C-prime" is the ASCII form of the spec's `C'`; UI labels render `C'`.
 * @see spec.md §8 (data flow — Phases A..G with C-prime reorder)
 */
export type SurveyPhase = "A" | "B" | "C" | "C-prime" | "D" | "E" | "F" | "G";

// A missing entry gives that AnswerType the value type `never`, which flags the omission.
type AnswerValueMap = {
  "char-list": string[];
  "char-single": string;
  "key-name": string;
  "store-content": string;
  "boolean": boolean;
  "select": string;
  "text": string;
};

/** Narrow on `answerType` to get the typed `value`. @see spec.md §8 */
export type SurveyAnswer = {
  [K in AnswerType]: {
    questionId: string;
    answerType: K;
    value: K extends keyof AnswerValueMap ? AnswerValueMap[K] : never;
  };
}[AnswerType];

/** Optional fields are `undefined` for phases that do not produce them; `mergePhaseResults` (surveySession.ts) merges across phases. */
export interface SurveyPhaseResult {
  phase: SurveyPhase;
  answers: SurveyAnswer[];
  /** Resolved in Phase A. */
  identity?: KeyboardIdentity;
  computedAxes?: Partial<DiscoveryAxisVector>;
  selectedPatternIds?: string[];
  /**
   * Scoped, multi-valued mechanism assignments of the gallery (spec §7.7). Additive (issue #368):
   * carried beside `selectedPatternIds`; collapsing the two is the #5b joint-session deliverable.
   * Merged with `mergeAssignments` (last-wins per modality+scope+target).
   */
  assignments?: MechanismAssignment[];
  /**
   * NFC graphemes the keyboard must produce, from character discovery (spec §8 step 4). Additive.
   * Merged as a deduped, NFC-normalised union in first-appearance order, empties dropped.
   */
  confirmedInventory?: string[];
  /**
   * Multi-letter units the exemplar source wrote as `{..}` clusters (Ewondo's `dz`, `kp`). Not part
   * of `confirmedInventory`: a digraph is typed by its letters and needs no key of its own.
   * Additive; merged as a deduped union in first-appearance order.
   */
  attestedDigraphs?: string[];
  /**
   * Letters added from the exemplar auxiliary (loanword) tier, case pairs included. Part of
   * `confirmedInventory`, so never offered for removal, but not of `alphabet`. Additive; the
   * build-list screen always emits it (`[]` when none). Merged as a deduped NFC union.
   */
  loanwordChars?: string[];
  /**
   * Three-store confirmed alphabet (bases / marks / attested stacks, spec 071): the canonical model
   * `confirmedInventory` is derived from (`deriveConfirmedInventory`). Additive. Merged store-wise:
   * deduped union, order-preserving stacks, last-wins declared roles.
   */
  alphabet?: ConfirmedAlphabet;
  /** Marks-series exit state (spec 071) the mechanism gallery consumes. Additive; the last phase carrying one wins. */
  marksWorklist?: PlacementWorklist;
  /**
   * The S4 whole-keyboard output-form decision (spec 071), "ready-made" or "base-plus-mark".
   * Additive: promoted to the contract so carve's needed-set derivation reads it off the merged
   * session. The last phase carrying one wins.
   */
  marksOutputForm?: OutputForm;
  /**
   * The S4 backspace decision (issue #2302): "peel" (one mark at a time) or "whole-stack";
   * independent of `marksOutputForm`. Additive; the last phase carrying one wins.
   */
  marksBackspace?: BackspaceBehaviour;
  /**
   * Base-keyboard characters the author keeps though the orthography does not use them (loanwords,
   * e-mail and web addresses). Not part of `confirmedInventory`: they are only shielded from carve.
   * Additive; `[]` records an author who kept none. Merged as a deduped NFC union.
   */
  retainedConvenienceChars?: string[];
  /**
   * The context-tolerance station's decision (spec 078), the marks series' only write for the
   * station (FR-005a). Additive; the last phase carrying one wins.
   */
  marksContextTolerance?: MarksContextToleranceDecision;
}

/**
 * The context-tolerance station's decision (spec 078 data-model.md "Tolerance decision"). A stale
 * re-run shows as `fingerprint` differing from `appliedFingerprint`.
 */
export interface MarksContextToleranceDecision {
  decision: "accept" | "partial" | "decline";
  /** `[]` for "decline"; all of `proposedSiteIds` for "accept". */
  acceptedSiteIds: string[];
  proposedSiteIds: string[];
  /** Digest of the fixable rule ids at decision time (`toleranceFingerprint`). */
  fingerprint: string;
  /** Set by the apply effect after a successful write. */
  appliedFingerprint?: string;
  /**
   * How the decision was reached (spec 106 FR-060): "default" when the author continued with the
   * pre-accepted normalization, "asked" when they chose at the station. Absent before US6.
   */
  origin?: "default" | "asked";
}
