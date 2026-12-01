// Public surface of the package-descriptor area: exactly the names the engine root
// (../index.ts) re-exports from it. Add a new public name here, not in
// ../index.ts. This area's index.ts stays its internal barrel.

// spec 059 — the single package-descriptor writer. Both authoring tracks reach
// `source/<id>.kps` through this module and nowhere else (FR-005).
export {
  buildKpsContent,
  buildLanguageElement,
  buildLanguagesBlock,
  applyIdentityToKps,
  patchOpenKpsInfo,
  addOpenKpsFile,
  DESCRIPTOR_CONSUMED_FIELDS,
  parseTargetTokens,
  KMW_JS_TARGETS,
  kpsMemberRef,
  normaliseKpsFontEntries,
  // spec 080 FR-002 — the welcome page's folder-convention member reference.
  WELCOME_PAGE_KPS_REF,
  welcomeFolderKpsRef,
} from "./index.js";
export type {
  PackageDescriptorIdentity,
  ApplyIdentityToKpsResult,
  KpsFontDescriptorEntry,
  OpenKpsOptions,
  OpenKpsInfoPatch,
  OpenKpsFileEntry,
  OpenKpsOptionTag,
  KpsLanguageEntry,
} from "./index.js";
