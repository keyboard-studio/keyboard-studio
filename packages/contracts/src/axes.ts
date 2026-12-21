// spec.md section 7.1: discovery axes A1..A7 plus sub-axes A2a, A3a, A7a

export type Scale = "tiny" | "small" | "medium" | "large" | "massive";
export type ScriptClass = "alphabetic" | "abugida" | "abjad" | "syllabary" | "logographic";
export type PhoneticIntuition = "strong" | "weak";
export type DiacriticBehavior = "none" | "stacking-combining" | "replacing-cycling" | "multi-family";
export type MultiMode = "single" | "two-orthography";
export type ConstraintEnforcement = "none" | "soft" | "loud";

/**
 * A7 is a projection, not a measurement (spec 052 FR-016): it is derived from the `KeyBudgetBand` of
 * `keyBudget.ts` through the bijective `keyBudgetToSpareKeyAvailability`, so §7.2 decision rule 10
 * (`"fully booked"` appends S-08) fires on the same inputs as before. Never compute key availability
 * apart from `measureKeyBudget`: SC-008 requires every report of it to agree.
 * The values are spec §7.1 display strings, unsafe as map keys; key by `KeyBudgetBand` instead.
 */
export type SpareKeyAvailability = "many" | "RAlt only" | "fully booked";

/** A7a, alphabetic-only sub-axis added in v1.0.1 (spec section 7.1). */
export type RemapPosture = "addition" | "full-remap";

/** A3a, mark-input order (alphabetic scripts only). */
export type MarkInputOrder = "prefix" | "postfix";

export interface DiscoveryAxisVector {
  /** @see spec.md §7.1 A1 */
  scale: Scale;
  /** @see spec.md §7.1 A2 */
  scriptClass: ScriptClass;
  /**
   * `undefined` = not elicited or N/A, which survey state must tell apart from an elicited `false`.
   * §7.2 decision rule 2 (`A2=abjad OR (A2=abugida AND cluster sensitivity=yes)`) fires only on `true`.
   * @see spec.md §7.1 A2a
   */
  clusterSensitivity?: boolean;
  /** @see spec.md §7.1 A3 */
  phoneticIntuition: PhoneticIntuition;
  /**
   * Asked only when A2=alphabetic and A3=strong; `undefined` = not elicited or N/A.
   * "postfix" fires decision-tree rule 3a before rules 5 and 7 and routes primary to S-03 + S-04,
   * which closes the §7.5 IPA mismatch.
   * @see spec.md §7.1 A3a
   * @see spec.md §7.2 rule 3a
   */
  markInputOrder?: MarkInputOrder;
  /** @see spec.md §7.1 A4 */
  diacriticBehavior: DiacriticBehavior;
  /** @see spec.md §7.1 A5 */
  multiMode: MultiMode;
  /** @see spec.md §7.1 A6 */
  constraintEnforcement: ConstraintEnforcement;
  /** @see spec.md §7.1 A7 */
  spareKeyAvailability: SpareKeyAvailability;
  /**
   * `undefined` = not elicited or N/A (non-alphabetic), distinct from an elicited "addition".
   * §7.2 decision rule 8 (`A2=alphabetic AND A7a=full-remap`) fires only on "full-remap".
   * @see spec.md §7.1 A7a
   */
  remapPosture?: RemapPosture;
  /**
   * Context-tolerance write-back choice (spec 062 FR-007): "echo" emits the form found in context,
   * "own-form" rewrites the touched cluster to the keyboard's own form (disclosed by the
   * facet-transform preview before commit, FR-008). `undefined` behaves as "echo".
   * @see spec.md §7 (spec 062 context tolerance)
   */
  contextToleranceWriteBack?: "echo" | "own-form";
}
