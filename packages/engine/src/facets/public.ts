// Public surface of the facets area: exactly the names the engine root
// (../index.ts) re-exports from it. Add a new public name here, not in
// ../index.ts. This area's index.ts stays its internal barrel.

// Base-keyboard facets baked into the working-copy IR (spec 048) — the single
// shared casing derivation (FR-008) plus the read/override/clear accessors
// (FR-004/FR-005/FR-006).

export {
  CASING_FACET_ID,
  deriveFacets,
  getEffectiveFacet,
  scriptOf,
  scriptExtensionsOf,
  outputScriptProfile,
} from "./index.js";

