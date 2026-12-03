// Public surface of the kmn-diff area: exactly the names the engine root
// (../index.ts) re-exports from it. Add a new public name here, not in
// ../index.ts. This area's index.ts stays its internal barrel.

// Spec 117 US8: the Code tab's structural IR diff (contracts/code-edits.md).
export { applyIRChanges, diffIR, findOwners, invertChanges } from "./index.js";
export type { ApplyIRChangesResult } from "./index.js";
