// Public surface of the strategy-selector area: exactly the names the engine root
// (../index.ts) re-exports from it. Add a new public name here, not in
// ../index.ts. This area's index.ts stays its internal barrel.

// §7.2 decision tree as data — drives both selectStrategy and the studio Flow Map.
export {
  PRIMARY_RULES,
  SECONDARY_RULES,
  STRATEGY_LABELS,
} from "./rules.js";
export type {
  ConditionalSecondary,
} from "./rules.js";

// §7.2 script-class default-fill prior — pre-fill step run before selectStrategy().
export { defaultFillAxes } from "./default-fill.js";

// §7.2 rule 3a — base-derived A3a detection on the Track 2 import path.
export { detectMarkInputOrderFromImport } from "./import-mark-order.js";

// §7.2 rule 8 — derived A7a (remap posture) detection from target identity + base IR.
export { deriveRemapPosture } from "./derive-remap-posture.js";

// GC -> SS re-resolve edge — strategy re-selection when a two-phase axis
// (A4-cycling/A5/A6/A2a/A7a) resolves or changes at the gallery.
export { reResolveStrategy } from "./re-resolve.js";
export type {
  StrategyReResolveRecord,
  TwoPhaseAxisChange,
} from "./re-resolve.js";
