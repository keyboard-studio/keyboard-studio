// Public surface of the start-browser area: exactly the names the engine root
// (../index.ts) re-exports from it. Add a new public name here, not in
// ../index.ts. This area's index.ts stays its internal barrel.

// base-browser GitHub API client.
export { createStartBrowser } from "./index.js";
export type { StartBrowserConfig } from "./index.js";

// spec 080 FR-008/FR-009 — base documentation classification (research R4).
export {
  classifyStartDocumentation,
  extractUsableBaseDescription,
} from "./index.js";

// spec 084 Batch 1 — .kps metadata extraction for the criteria assembly
// (the studio parses the judged .kps with these and hands the facts to
// keyboard-lint via contracts' CriteriaLintInput; keyboard-lint itself
// must not import the engine).
export {
  parseKps,
  parseKpsLanguages,
  parseKpsFiles,
  parseKpsFontRefs,
  parseKpsPackageDetails,
} from "./kps-parser.js";
export type {
  KpsMetadata,
  KpsLanguage,
  KpsFileEntry,
  KpsFontRefs,
  KpsPackageDetails,
} from "./kps-parser.js";
export type { StartBrowserServiceWithDocProfile } from "./index.js";
