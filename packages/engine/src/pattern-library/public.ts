// Public surface of the pattern-library area: exactly the names the engine root
// (../index.ts) re-exports from it. Add a new public name here, not in
// ../index.ts. This area's index.ts stays its internal barrel.

// Pattern-library loader.
export {
  loadPatterns,
  getPatterns,
  getById,
  toPattern,
} from "./index.js";
export type { PatternFilter, LoadReport } from "./index.js";

// toPattern/rankPatterns have no node:fs/node:path dependency (unlike
// loadPatterns, whose fs/path use is behind a dynamic import()), so they are
// safe to bundle for the browser — the studio's browser pattern library
// reuses them instead of re-implementing the RawPattern->Pattern mapping and
// the strategy-partition ranking.
export { filterFor, rankPatterns } from "./index.js";
