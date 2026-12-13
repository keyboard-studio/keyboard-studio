// Public surface of the inventory area: exactly the names the engine root
// (../index.ts) re-exports from it. Add a new public name here, not in
// ../index.ts. This area's index.ts stays its internal barrel.

// Inventory diff (spec §8): needed-vs-produced coverage delta.
//
// First production caller: the studio's punctuation step (spec 075 FR-011)
// shows the missing-side count of the chosen punctuation before Done.
// `hasUnaccountedOpaqueFragment` is the shared "is the base's output fully
// known?" predicate the delta and `startPunctuationCoverage` both derive from.
export {
  computeInventoryDelta,
} from "./computeInventoryDelta.js";

