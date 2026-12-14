// Public surface of the package-descriptor area: exactly the names the engine root
// (../index.ts) re-exports from it. Add a new public name here, not in
// ../index.ts. This area's index.ts stays its internal barrel.

// spec 059 — the single package-descriptor writer. Both authoring tracks reach
// `source/<id>.kps` through this module and nowhere else (FR-005).
export {
  applyIdentityToKps,
  patchOpenKpsInfo,
  addOpenKpsFile,
  parseTargetTokens,
  KMW_JS_TARGETS,
} from "./index.js";
export type {
  PackageDescriptorIdentity,
  OpenKpsOptions,
  OpenKpsInfoPatch,
  OpenKpsOptionTag,
} from "./index.js";
