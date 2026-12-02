// Public surface of the shared area: exactly the names the engine root
// (../index.ts) re-exports from it. Add a new public name here, not in
// ../index.ts. This area's index.ts stays its internal barrel.

// spec 065 — help-docs rendering. The one implementation both the output
// projection and the in-studio preview (Story 2) render from (FR-005/FR-010).
export {
  buildDocSections,
  renderReadmeMd,
  renderReadmeHtm,
  renderWelcomeHtm,
  type FreshPageOptions,
  renderHelpPhp,
  // spec 080 FR-003 — the standard help-site header a fresh help page opens with.
  helpSiteHeader,
  leadingPhpBlock,
  helpSitePageName,
  helpPhpStub,
  // spec 080 FR-004/FR-006 — the welcome page's layout section and the pure
  // `<img src>` extractor the projection diffs carried images against.
  renderWelcomeLayoutSection,
  extractWelcomeImageRefs,
  README_HTM_ADDS_CAP,
} from "./helpDocsRender.js";
export type {
  DocSection,
  GeneratedDocSlots,
  HelpDocsRenderInput,
} from "./helpDocsRender.js";

// spec 110 — the facts README.md and readme.htm are both rendered from.
export { extractReadmeDescription } from "./readmeFacts.js";
export type {
  ReadmeCharacterGroup,
  ReadmeCharacterKind,
  ReadmeComposition,
  ReadmeFacts,
  ReadmeLanguage,
  ReadmeTypingRow,
} from "./readmeFacts.js";

// spec 102 — documentation forms: the renderer, the slot vocabulary, the
// per-file escapers and the markers around Track 2's generated sections.
export { renderDocForm, parseDocForm, DocFormParseError } from "./renderDocForm.js";

// spec 064 FR-004 / serialize step 5d — the LICENSE.md body
// `ensurePackageFiles` writes when the package has none; the Documentation
// step's read-only preview renders the same text (holder-less MIT body)
// instead of showing an empty preview.
export { licenseMd } from "./packageDocs.js";
export {
  DOC_SLOT_IDS,
  DOC_GENERATED_START,
  DOC_GENERATED_END,
  stripGeneratedBlocks,
  replaceGeneratedBlock,
  escapeDocHtml,
  escapeDocMarkdown,
} from "./docSlots.js";
export type { DocSlotModel, DocSlotId } from "./docSlots.js";

// spec 080 FR-022 — the one derivation of each documentation member's source
// tier + placeholder state (research R5); the Output checklist and the
// upstream-finding rule both read it.
export {
  deriveDocMemberStates,
  docMemberPath,
  historyEntryShips,
  DOC_FILL_STEP_HELP,
  DOC_FILL_STEP_LICENSE,
} from "./deriveDocMemberStates.js";
export type { DeriveDocMemberStatesInput } from "./deriveDocMemberStates.js";
// spec 080 FR-010..012 — the one HISTORY.md renderer both tracks write through
// (research R6); the proposal it renders is built in decision-audit.
export {
  renderHistoryMd,
  HISTORY_INITIAL_RELEASE_BULLET,
  adaptedFromBullet,
  createdFromBullet,
  splitHistoryPreamble,
} from "./renderHistoryMd.js";
export type { HistoryLineage, RenderHistoryMdOptions } from "./renderHistoryMd.js";
