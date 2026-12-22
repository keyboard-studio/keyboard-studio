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
 * Survey phase identifiers per spec §8. The literal "C-prime" is the ASCII-safe programmatic form of
 * the spec's `C'` notation (pronounced "C prime"), so grep and TS string narrowing don't have to
 * deal with the apostrophe character. User-facing UI labels should render it as `C'` to match the
 * spec.
 * @see spec.md §8 (data flow — Phases A..G with C-prime reorder)
 */
export type SurveyPhase = "A" | "B" | "C" | "C-prime" | "D" | "E" | "F" | "G";

// Maps each AnswerType to its runtime value shape. SurveyAnswer is derived by iterating over
// AnswerType so new members added to AnswerType automatically appear in SurveyAnswer. A missing
// entry gives that AnswerType the value type `never`, making that variant impossible to construct
// and flagging the omission.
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
  /** Typed identity fields resolved from Phase A; undefined for phases B..G. */
  identity?: KeyboardIdentity;
  /** Axes resolved at this phase; `mergePhaseResults` builds the full merged vector across phases. */
  computedAxes?: Partial<DiscoveryAxisVector>;
  selectedPatternIds?: string[];
  /**
   * Scoped, multi-valued mechanism assignments of the gallery (spec §7.7). Additive (issue #368):
   * carried beside `selectedPatternIds`; collapsing the two is the #5b joint-session deliverable.
   * Merged with `mergeAssignments` (last-wins per modality+scope+target). `undefined` for phases
   * that produce no assignments (A/F and any gallery-free phase).
   */
  assignments?: MechanismAssignment[];
  /**
   * NFC graphemes the keyboard must produce, from character discovery (spec §8 step 4). Additive.
   * Populated by Phase B from manual-flow answers and other discovery methods. Merged as a deduped,
   * NFC-normalised union in first-appearance order, empties dropped. `undefined` for phases that do
   * not run character discovery (A, C..G).
   */
  confirmedInventory?: string[];
  /**
   * Multi-letter units the exemplar source wrote as `{..}` clusters — Ewondo's `dz`, `kp`, `ng`,
   * `nk`, `ts`; Hausa's `sh`, `ts`, `ny`.
   *
   * Deliberately NOT part of `confirmedInventory`. A digraph is not a character to type: the
   * keyboard produces it by typing its constituent letters, which the exemplar parse already
   * contributes individually (`parseUnicodeSet` folds a `{dz}` cluster's `d` and `z` into `used`
   * while recording the cluster only here). Folding clusters into the inventory would put "dz" on
   * the placement worklist as if it needed a key of its own.
   *
   * Recorded because it is a real orthographic signal downstream operations want and cannot
   * recover once the parse is discarded — collation order, the S-01 digraph strategy path
   * (`LinguistInventory.digraphsAsPhonemeUnits` is its author-declared counterpart), and any "is
   * this two keystrokes or one unit?" question. Nothing consumes it yet.
   *
   * Additive; `undefined` for phases that run no character discovery and for a run whose source
   * attested no clusters. Merged as a deduped union in first-appearance order.
   */
  attestedDigraphs?: string[];
  /**
   * Letters the author added from the exemplar AUXILIARY (loanword) tier: characters the language's
   * sources list for borrowed words, which are not part of its alphabet (Bafut's c p q v x). Case
   * pairs are included.
   *
   * Part of `confirmedInventory`, NOT part of `alphabet`. They are needed — carve and the
   * convenience question must never offer them for removal, and the inventory is what makes them
   * so — but they are not the language's own letters, so the alphabet model (and everything built
   * on it: the marks series, the placement worklist) leaves them out. This list is the record that
   * tells them apart: placement proposes them after the alphabet's letters, and the galleries
   * label them as loanword letters.
   *
   * Additive; `undefined` for phases that run no character discovery. The build-list screen always
   * emits it (`[]` when none were added), so a re-run replaces rather than keeps stale letters.
   * Merged as a deduped NFC union.
   */
  loanwordChars?: string[];
  /**
   * Three-store confirmed alphabet (bases / marks / attested stacks, spec 071): the canonical model
   * `confirmedInventory` is derived from (`deriveConfirmedInventory`, confirmedAlphabet.ts) and
   * never edited independently. Additive; `undefined` for phases that run no character discovery.
   * Merged store-wise:
   * deduped union, order-preserving stacks, last-wins declared roles.
   */
  alphabet?: ConfirmedAlphabet;
  /** Marks-series exit state (spec 071) the mechanism gallery consumes. Additive; the last phase carrying one wins. */
  marksWorklist?: PlacementWorklist;
  /**
   * The S4 whole-keyboard output-form decision (spec 071), "ready-made" or "base-plus-mark".
   * Additive: previously a studio-local payload extension (`MarksCompleteResult.marksOutputForm` in
   * steps/reducer.ts); promoted to the contract so carve's needed-set derivation
   * (`deriveCarveNeededSet`, engine/src/marks/carve-needed-set.ts) can read it off the merged
   * session rather than a studio-only shape. The last phase carrying one wins (mirrors
   * `marksWorklist`). `undefined` for phases that do not run the series, or before the series'
   * output-form station has been confirmed.
   */
  marksOutputForm?: OutputForm;
  /**
   * The S4 backspace decision (issue #2302): "peel" (one mark at a time) or "whole-stack" (the
   * letter and all its marks in one press), recorded as its own answer alongside `marksOutputForm`
   * — interrelated with composition yet independent of it (either behaviour is choosable under
   * either form). Additive; the last phase carrying one wins. `undefined` for phases that do not
   * run the series, for a series completed before this answer existed, or before the output-form
   * station has been confirmed.
   */
  marksBackspace?: BackspaceBehaviour;
  /**
   * Base-keyboard characters the author keeps though the orthography does not use them (loanwords,
   * e-mail and web addresses; the pre-carve convenience question).
   *
   * Deliberately NOT part of `confirmedInventory`. These are not the language's characters and must
   * not become placement work: they are already on keys the base keyboard provides, and folding
   * them into the inventory would put them on the mechanism gallery's worklist and inside the
   * Phase F "every character implemented" gate as if the author had declared them part of the
   * orthography. Their one job is to be shielded from carve — the carve gallery unions this list
   * into its needed-set so the characters stop being proposed for removal.
   *
   * Additive; `undefined` for phases that do not run the convenience question. A run that retained
   * nothing records `[]`, not absent: an author who deliberately kept none is a different state
   * from a question never asked. Merged as a deduped NFC union.
   */
  retainedConvenienceChars?: string[];
  /**
   * The context-tolerance station's decision (spec 078), the marks series' only write for the
   * station (FR-005a): whether the author accepted, partially accepted, or declined the tool's
   * proposed context/mnemonic-fallback variant sites. Additive; `undefined` for phases that do not
   * run it. The last phase carrying one wins (mirrors `marksOutputForm`).
   */
  marksContextTolerance?: MarksContextToleranceDecision;
}

/**
 * The context-tolerance station's decision (spec 078 data-model.md "Tolerance decision").
 * `fingerprint` is the digest of the fixable rule ids at decision time (`toleranceFingerprint`);
 * `appliedFingerprint` is set by the apply effect only after a successful write, so a stale
 * re-run (rules changed since the decision) is detectable by comparing the two.
 */
export interface MarksContextToleranceDecision {
  decision: "accept" | "partial" | "decline";
  /** `[]` for "decline"; all of `proposedSiteIds` for "accept". */
  acceptedSiteIds: string[];
  /** What the tool offered. */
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
