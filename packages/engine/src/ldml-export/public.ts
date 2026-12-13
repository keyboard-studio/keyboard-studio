// Public surface of the ldml-export area: exactly the names the engine root
// (../index.ts) re-exports from it. Add a new public name here, not in
// ../index.ts. This area's index.ts stays its internal barrel.

// LDML keyboard export (spec 108). The barrel exposes the public API only; it
// exposes no test tooling (`ldml-export/__testing__` is never re-exported).
export type {
  CompatibilityItem,
  LdmlBaseLayout,
  LdmlBaseLayoutId,
  LdmlBaseLayoutSource,
  LdmlClassification,
  LdmlCode,
  LdmlExportInput,
  LdmlExportMetadata,
  LdmlPackageBinaryFile,
  LdmlPackageFiles,
  LdmlProfileId,
} from "./index.js";
export {
  buildLdmlExport,
  buildLdmlInBrowser,
  buildLdmlKmp,
  classifyForLdml,
  compareToKeymanGaps,
  compileLdmlInBrowser,
  listLdmlProfiles,
  renderCompileReport,
  resolveLdmlProfile,
} from "./index.js";
export type {
  KeymanCompileResult,
  KeymanGapComparison,
  KeymanMessage,
} from "./index.js";
export type { ClassifyOptions, TargetProfile } from "./index.js";
