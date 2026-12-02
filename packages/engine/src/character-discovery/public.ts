// Public surface of the character-discovery area: exactly the names the engine root
// (../index.ts) re-exports from it. Add a new public name here, not in
// ../index.ts. This area's index.ts stays its internal barrel.

// character discovery service (Phase B).
// Public surface: factory + injectable types only.
// Internal helpers (buildLinguistPrompt, parseLinguistJson, cldrCrossCheck,
// parseUnicodeSet, loadExemplars, SCRIPT_BLOCKS) are NOT re-exported here;
// tests import them directly from the module file.
export {
  createCharacterDiscoveryService,
  isBidiControlCodePoint,
} from "./CharacterDiscoveryServiceImpl.js";
export type { LLMCompleter } from "./CharacterDiscoveryServiceImpl.js";
export type {
  CldrLoader,
  CldrFullLoader,
  ExemplarResult,
} from "./cldr.js";

// The live-CLDR fetch path. NOT the authoring path since spec 044 — authoring
// reads the committed offline CLDR+SLDR index via sourceExemplars below. These
// stay exported unchanged as the opt-in live-refresh route and the injection
// seam every existing test uses.
export {
  createFetchCldrLoader,
  createFetchCldrFullLoader,
  compareCldrVersions,
  latestStableCldrVersion,
  LEGACY_FETCH_CLDR_VERSION,
} from "./cldr.js";

// Opt-in live refresh of exemplar data: author-initiated only,
// version-guarded, installed inside the single sourcing path above.
export {
  refreshExemplars,
  pinnedCldrRelease,
} from "./exemplarRefresh.js";
export type { ExemplarRefreshResult } from "./exemplarRefresh.js";

// The single exemplar-sourcing path (spec 044 FR-015): offline, deterministic,
// version-pinned, covering both CLDR and SLDR with per-character attribution.
export {
  loadExemplarSource,
  sourceExemplars,
  sourceExemplarsBoth,
  exemplarLocaleCandidates,
  isGatedTag,
  charactersInTier,
} from "./exemplarSource.js";
export type {
  ExemplarTier,
  ExemplarSource,
  TextSampleSource,
  ExemplarConfidence,
  SourcedCharacter,
  SourcedInventory,
  ExemplarInventory,
} from "./exemplarTypes.js";

// Phase B high-confidence missing-character suggestions, now CLDR+SLDR-grounded.
export {
  suggestMissingCharacters,
  neededCharsForLanguage,
  isCharCoveredForLocale,
} from "./suggestMissing.js";
export type {
  MissingCharSuggestions,
  CharNormalizationForm,
} from "./suggestMissing.js";

// Case-pair proposal helper for the shift-layer studio feature (bidirectional;
// distinct from suggestMissing's isCovered coverage check — see casePair.ts docstring).
export { caseCounterpart, confirmedCaseCounterpart } from "./casePair.js";

// Pre-carve "keep these for convenience?" candidates: basic-Latin letters the
// base produces that the orthography does not use (loanwords / email / URLs).
export {
  surplusBasicLatinCandidates,
  candidateChars,
} from "./convenienceChars.js";
export type {
  ConvenienceCandidate,
  SurplusBasicLatinArgs,
} from "./convenienceChars.js";

// Punctuation defaults (spec 075): the CLDR-tier + base-produced proposal the
// punctuation step seeds on arrival, and the fixed basic-ASCII floor that
// stands in for base output when opaque fragments make it unknowable.
export {
  ASCII_PUNCTUATION_FLOOR,
  startPunctuationCoverage,
  buildPunctuationProposal,
} from "./punctuationProposal.js";
export type {
  StartPunctuationCoverage,
  CldrAbsentReason,
  PunctuationProposalInput,
  PunctuationProposal,
} from "./punctuationProposal.js";

// Phase B tiered/browsable character-map candidate builder (right pane).
// Reuses the cldr.ts exemplar-loading path; CHARACTER_MAP_BLOCKS is a
// SEPARATE, multi-block-per-script table from cldr.ts's calibrated SCRIPT_BLOCKS.
export {
  buildCharacterMap,
  CHARACTER_MAP_BLOCKS,
  isCombiningMarkChar,
  isPrivateUseCodePoint,
} from "./characterMap.js";
export type {
  CharacterMapTier,
  CharacterMapCell,
  CharacterMapGroup,
} from "./characterMap.js";

// Whole-grapheme decomposition for the three-store confirmed alphabet (spec 071):
// one base + ordered combining marks; null for PUA / plain letters / digraphs.
export { decomposeGrapheme } from "./decompose.js";
export type { GraphemeDecomposition } from "./decompose.js";

// spec 047 — pure Unicode General-Category classifier for the inventory breakdown.
export { glyphCategory } from "./glyphCategory.js";
export type { GlyphCategory } from "./glyphCategory.js";

// Per-character Unicode facts for the character map's
// hover/focus info popover. Pure + dependency-free: the pinned table is
// injected by the caller (dynamically imported in the studio) so this adds
// nothing to any bundle statically.
export { describeCharacter } from "./describeCharacter.js";
export type {
  CharacterDescription,
  DescribedCodePoint,
  UnicodeCharacterLookups,
} from "./describeCharacter.js";
