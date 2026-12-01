// Public surface of the loader area: exactly the names the engine root
// (../index.ts) re-exports from it. Add a new public name here, not in
// ../index.ts. This area's index.ts stays its internal barrel.

// release-tree source loader (proxy + VFS hydration).
export { fetchKeyboardSourceToVfs, rewriteKpsBuildEntries } from "./fetchKeyboardSourceToVfs.js";
export type {
  FetchFn,
  FetchKeyboardSourceOptions,
  FetchKeyboardSourceResult,
  KpsFontEntry,
  KpsStylesheetEntry,
  StartDocCssText,
} from "./fetchKeyboardSourceToVfs.js";
