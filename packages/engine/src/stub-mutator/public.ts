// Public surface of the stub-mutator area: exactly the names the engine root
// (../index.ts) re-exports from it. Add a new public name here, not in
// ../index.ts. This area's index.ts stays its internal barrel.

// Sprint-1 identity stub mutator.
export { applyIdentityStubMutation, applyTargetsAnyMutation } from "./index.js";
