// Public surface of the osk area: exactly the names the engine root
// (../index.ts) re-exports from it. Add a new public name here, not in
// ../index.ts. This area's index.ts stays its internal barrel.

// OSK (visual keyboard) generation from KeyboardIR.
export { generateKvksFromIR } from "./generate-kvks.js";
export { oskContinueResult } from "./complete-osk-step.js";
export type { OskContinueResult } from "./complete-osk-step.js";
