// Public surface of the validator area: exactly the names the engine root
// (../index.ts) re-exports from it. Add a new public name here, not in
// ../index.ts. This area's index.ts stays its internal barrel.

export {
  runLexicalChecks,
  runReferenceChecks,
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
  ROUND_TRIP_DIVERGENCE_CODE,
} from "./index-import-fidelity.js";
export type {
  RoundTripDeps,
  RoundTripSourceFile,
} from "./index-import-fidelity.js";

// WASM oracle public surface.
export {
  validateWithOracle,
  oracle,
  _createOracle,
} from "./oracle.js";
export { OracleLoadError } from "./OracleLoadError.js";
export type { OracleLoadReason } from "./OracleLoadError.js";
export type { GroupName, LintOptions } from "./types.js";
export { ALL_GROUPS, TS_GROUPS, WASM_GROUPS } from "./types.js";
export type {
  WasmOracleHandle,
  RawWasmFinding,
} from "./wasmLoader.js";
export { loadWasmOracle } from "./wasmLoader.js";
export {
  CODE_MAP,
  translatePassthrough,
  translateWasmFinding,
} from "./codeMap.js";
export type { CodeMapEntry } from "./codeMap.js";
