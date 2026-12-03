// Public surface of the deadkey-lifecycle area: exactly the names the engine root
// (../index.ts) re-exports from it. Add a new public name here, not in
// ../index.ts. This area's index.ts stays its internal barrel.

// Deadkey lifecycle mutations (spec 083, Phase 2): IR-to-IR
// define / rename / delete / retarget with explicit (never silent) conflicts.
export {
  defineDeadkey,
  renameDeadkey,
  deleteDeadkey,
  retargetDeadkey,
  setDeadkeyDisplay,
} from "./index.js";
export type {
  DeadkeyConflict,
  DeadkeyConflictKind,
  DeadkeyMutationResult,
  DefineDeadkeyOptions,
  DeleteDeadkeyOptions,
  RenameDeadkeyOptions,
  RetargetDeadkeyOptions,
  SetDeadkeyDisplayOptions,
} from "./index.js";
