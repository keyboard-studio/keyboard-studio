// Public surface of the base-fallback area: exactly the names the engine root
// (../index.ts) re-exports from it. Add a new public name here, not in
// ../index.ts. This area's index.ts stays its internal barrel.

// Spec 109 FR-040: the shared enumerator of unhandled key positions (also used by spec 108's fill).
export { enumerateUnhandledPositions } from "./unhandledPositions.js";
export type { PositionState, UnhandledPosition } from "./unhandledPositions.js";
