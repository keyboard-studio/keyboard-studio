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
 * Provenance record for one axis value filled by a default-fill prior rather than elicited from
 * the survey or derived from an imported `KeyboardIR`. Lets consumers (e.g. a future "why did we
 * pick this strategy" UI) tell "the user told us" from "we assumed the unmarked default".
 *
 * The prior that produces these MUST NEVER emit a rule-triggering / marked axis value — see
 * `packages/contracts/data/axis-priors.json` and
 * `packages/engine/src/strategy-selector/default-fill.ts`.
 * @see spec.md §7.2
 */
export interface AxisFill {
  axis: keyof DiscoveryAxisVector;
  /** The filled value (the "off/unmarked" state for that axis). */
  value: DiscoveryAxisVector[keyof DiscoveryAxisVector];
  source: AxisFillSource;
}
