// Public surface of the layout-ops area: exactly the names the engine root
// (../index.ts) re-exports from it. Add a new public name here, not in
// ../index.ts. This area's index.ts stays its internal barrel.

export {
  applyLayoutOp,
  clearKeyLive,
  invertEffect,
  normaliseKmnEdits,
  replayKmnEdits,
  sameRuleIdentity,
  supersededChangeIndexes,
} from "./index.js";
export type {
  ApplyLayoutOpResult,
  KmnEditEffect,
  ReplayMiss,
  ReplayResult,
  ReplayScope,
} from "./index.js";
