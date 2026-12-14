// Public surface of the facet-transform area: exactly the names the engine root
// (../index.ts) re-exports from it. Add a new public name here, not in
// ../index.ts. This area's index.ts stays its internal barrel.

// Facet-transform (spec 039): switch a base's source-construction facet value on
// the working copy — propose-then-confirm, KeyboardIR copy-return, gated commit.
export {
  applyFacetTransform,
} from "./index.js";
export type {
  UserDisposition,
  TransformProposal,
} from "./index.js";
