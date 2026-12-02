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
export { scaffoldIR, resetIdentity, casedKeysFloor } from "./scaffold-ir.js";
export {
  scaffoldTouchLayout,
  scaffoldTouchLayoutWithDiagnostics,
  buildMinimalPhoneTouchLayout,
} from "./index.js";
export type { ScaffoldTouchLayoutResult } from "./index.js";
export type { ScaffolderServiceOptions } from "./index.js";
export type {
  ScaffoldIROptions,
  ScaffoldIRIdentity,
} from "./scaffold-ir.js";
