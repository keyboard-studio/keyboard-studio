// Public surface of the recognizer area: exactly the names the engine root
// (../index.ts) re-exports from it. Add a new public name here, not in
// ../index.ts. This area's index.ts stays its internal barrel.

// pattern recognizer public surface.
export {
  recognizePatterns,
  classifyRemovalCapabilities,
} from "./index.js";
export type {
  RecognizerRule,
  MatchResult,
  RecognizeResult,
} from "./index.js";
export { isParallelIndexFanOut } from "./rules/parallel-index-fanout.js";
