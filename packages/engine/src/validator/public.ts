// Public surface of the validator area: exactly the names the engine root
// (../index.ts) re-exports from it. Add a new public name here, not in
// ../index.ts. This area's index.ts stays its internal barrel.

export {
  runAllChecks,
} from "./index.js";

// Layer A′ import-fidelity checks (I1–I6). Deliberately NOT part of the
// runAllChecks path above: they run once at import time, outside the 300 ms
// debounce cycle (see validator/index-import-fidelity.ts). The studio's live
// import path invokes both stages when it parses a base keyboard.
export {
  runImportFidelityParseChecks,
  runImportFidelityEmitChecksSync,
  runImportFidelityRoundTripCheck,
} from "./index-import-fidelity.js";
export type {
  RoundTripDeps,
} from "./index-import-fidelity.js";

// WASM oracle public surface.
export {
  validateWithOracle,
} from "./oracle.js";

