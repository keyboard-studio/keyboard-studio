// Public surface of the strategy-selector area: exactly the names the engine root
// (../index.ts) re-exports from it. Add a new public name here, not in
// ../index.ts. This area's index.ts stays its internal barrel.

// Strategy selector: §7.2 decision tree.
export { selectStrategy } from "./index.js";

// §7.2 decision tree as data — drives both selectStrategy and the studio Flow Map.
export {
  PRIMARY_RULES,
  SECONDARY_RULES,
  STRATEGY_LABELS,
} from "./rules.js";
export type {
  PrimaryRuleDef,
  SecondaryRuleDef,
  SecondaryRuleId,
  ConditionalSecondary,
} from "./rules.js";

// §7.2 script-class default-fill prior — pre-fill step run before selectStrategy().
export { defaultFillAxes } from "./default-fill.js";
export type { DefaultFillResult } from "./default-fill.js";

// §7.2 rule 3a — base-derived A3a detection on the Track 2 import path.
export { detectMarkInputOrderFromImport } from "./import-mark-order.js";

// §7.2 rule 8 — derived A7a (remap posture) detection from target identity + base IR.
export { deriveRemapPosture } from "./derive-remap-posture.js";
