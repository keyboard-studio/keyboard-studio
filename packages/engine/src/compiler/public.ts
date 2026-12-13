// Public surface of the compiler area: exactly the names the engine root
// (../index.ts) re-exports from it. Add a new public name here, not in
// ../index.ts. This area's index.ts stays its internal barrel.

// Compiler service public surface (in-browser kmcmplib WASM).
export { compile, init, isReady } from "./index.js";
export {
  stripDanglingAssetStores,
  dropUnbackedBitmapStore,
} from "./stripDanglingAssetStores.js";
export { parseKmnHeaderStores } from "./parseKmnHeaderStores.js";

