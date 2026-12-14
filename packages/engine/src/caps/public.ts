// Public surface of the caps area: exactly the names the engine root
// (../index.ts) re-exports from it. Add a new public name here, not in
// ../index.ts. This area's index.ts stays its internal barrel.

export {
  replaceCapsRules,
  writeCasedKeysStore,
  removeCasedKeysStore,
  syncTouchCapsLayerRaw,
} from "./index.js";
