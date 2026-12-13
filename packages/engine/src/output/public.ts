// Public surface of the output area: exactly the names the engine root
// (../index.ts) re-exports from it. Add a new public name here, not in
// ../index.ts. This area's index.ts stays its internal barrel.

// output service (zip download + GitHub OAuth fork+PR).
export {
  toZip,
  createGitHubOutputService,
} from "./index.js";
export type {
  ToZipOptions,
} from "./index.js";

// Option B (org-mediated PR) output service.
export { createManagedPROutputService } from "./index.js";

// Track 2 adapt-staging helpers (output-only; not used in the OSK preview path).
export { bumpKeyboardVersion } from "./index.js";

// The one place the output release version is decided (spec 094).
export { resolvePublishVersion, resolveTestBuildVersion } from "./index.js";

// Installable package (.kmp) — the primary download (spec §12). `buildKmp`
// lazily imports @keymanapp/kmc-package on first call, so naming it here does
// not pull jszip/marked into a consumer's entry chunk.
export {
  buildKmp,
  ensurePackageFiles,
} from "./index.js";
export type {
  BuildKmpResult,
  BuildKmpOptions,
  KmpBuildArtifacts,
} from "./index.js";
