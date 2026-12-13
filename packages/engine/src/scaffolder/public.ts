// Public surface of the scaffolder area: exactly the names the engine root
// (../index.ts) re-exports from it. Add a new public name here, not in
// ../index.ts. This area's index.ts stays its internal barrel.

// scaffolder (template-cleanup pipeline).
export {
  createScaffolderService,
  renameFilesInVfs,
  rewriteKmwKeyboardSelectors,
  generateStubs,
  resolveInheritedHolders,
  packageAttributionFields,
} from "./index.js";
export { resetIdentity, casedKeysFloor } from "./scaffold-ir.js";
export {
  scaffoldTouchLayout,
  scaffoldTouchLayoutWithDiagnostics,
} from "./index.js";

