// Public surface of the ldml-export area: exactly the names the engine root
// (../index.ts) re-exports from it. Add a new public name here, not in
// ../index.ts. This area's index.ts stays its internal barrel.

// LDML keyboard export (spec 108). The barrel exposes the public API only; it
// exposes no test tooling (`ldml-export/__testing__` is never re-exported).
export type {
  CompatibilityItem,
  LdmlBaseLayout,
  LdmlBaseLayoutId,
  LdmlBaseLayoutLayerName,
  LdmlBaseLayoutSource,
  LdmlClassification,
  LdmlClassifyInput,
  LdmlCode,
  LdmlExportInput,
  LdmlExportMetadata,
  LdmlExportResult,
  LdmlPackageBinaryFile,
  LdmlPackageFiles,
  LdmlProfileId,
  LdmlSeverity,
  LdmlSide,
  LdmlStatus,
  LdmlVKey,
  RowId,
} from "./index.js";
export {
  buildLdmlExport,
  buildLdmlInBrowser,
  buildLdmlKmp,
  classifyForLdml,
  compareToKeymanGaps,
  compileLdmlInBrowser,
  initLdmlCompiler,
  listLdmlProfiles,
  renderCompileReport,
  renderReport,
  resolveLdmlProfile,
} from "./index.js";
export type {
  BuildLdmlKmpOptions,
  BuildLdmlKmpResult,
  ExpectedKeymanError,
  KeymanBuildResult,
  KeymanCompileResult,
  KeymanGapComparison,
  KeymanMessage,
} from "./index.js";
export type { ClassifyOptions, ProfileRow, ProfileRowStatus, ReportContext, RowDelta, TargetProfile } from "./index.js";
