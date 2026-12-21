// spec.md §7.2 (script-class default-fill prior): provenance of an axis value that was filled, not elicited.
import type { DiscoveryAxisVector } from "./axes";

/**
 * - "script-class-prior": the default-fill prior (spec §7.2); never emits a rule-triggering value.
 * - "import-derived": structural evidence in an imported base's `KeyboardIR` (e.g. postfix
 *   mark-input order, spec §7.2 rule 3a); may emit a marked value.
 * - "ir-derived": derived in the studio from target identity plus the base IR (e.g. remap posture,
 *   spec §7.2 rule 8), once the identity lands; may emit a marked value.
 */
export type AxisFillSource = "script-class-prior" | "import-derived" | "ir-derived";

/**
 * The prior that produces these must never emit a rule-triggering axis value.
 * @see spec.md §7.2
 */
export interface AxisFill {
  axis: keyof DiscoveryAxisVector;
  value: DiscoveryAxisVector[keyof DiscoveryAxisVector];
  source: AxisFillSource;
}
