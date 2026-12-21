export type Scale = "tiny" | "small" | "medium" | "large" | "massive";
export type ScriptClass =
  | "alphabetic"
  | "abugida"
  | "abjad"
  | "syllabary"
  | "logographic";
export type PhoneticIntuition = "strong" | "weak";
export type DiacriticBehavior =
  | "none"
  | "stacking-combining"
  | "replacing-cycling"
  | "multi-family";
export type MultiMode = "single" | "two-orthography";
export type ConstraintEnforcement = "none" | "soft" | "loud";
// Display strings from the spec, not identifiers.
export type SpareKeyAvailability = "many" | "RAlt only" | "fully booked";
export type RemapPosture = "addition" | "full-remap";
export type MarkInputOrder = "prefix" | "postfix";

// On the optional sub-axes, an absent key means "not elicited yet", distinct from any elicited value.
export interface DiscoveryAxisVector {
  scale: Scale;
  scriptClass: ScriptClass;
  clusterSensitivity?: boolean;
  phoneticIntuition: PhoneticIntuition;
  markInputOrder?: MarkInputOrder;
  diacriticBehavior: DiacriticBehavior;
  multiMode: MultiMode;
  constraintEnforcement: ConstraintEnforcement;
  spareKeyAvailability: SpareKeyAvailability;
  remapPosture?: RemapPosture;
}
