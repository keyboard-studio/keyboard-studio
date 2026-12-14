// Public surface of the layout-attribution area: exactly the names the engine root
// (../index.ts) re-exports from it. Add a new public name here, not in
// ../index.ts. This area's index.ts stays its internal barrel.

// Spec 117 (Layout tab): per-key attribution and the kmn-edits operations.
export {
  attributeLayer,
  findShadowedRules,
  isContextReachable,
  isMnemonic,
  listContexts,
  listLayers,
  verifyCells,
} from "./index.js";
export type {
  CellStep,
  FiredRuleCheck,
  KeyCellAttribution,
  ReadOnlyReason,
  RowAttribution,
  RowShape,
} from "./index.js";
