// SIL langtags-derived language defaults.
//
// These types are additive: they are NOT part of the locked Pattern/Criterion contract and do
// not require a joint session to extend. They supply the data source for
// specs/002-defaults-engine and specs/068-langtags-defaults.
//
// No zod schemas are provided — these are not data-file boundary types; they are produced only
// by the checked-in codegen artifact and the engine lookup functions, which are TS-typed
// end-to-end.

/**
 * Default orthography record for a single language, derived from the bare-subtag tagset in
 * silnrsi/langtags (`source/langtags.json`). Returned by `getLanguageDefaults(subtag)` in
 * `@keyboard-studio/engine/langtags`.
 *
 * All optional fields reflect genuine absence in the upstream data and are never fabricated.
 * Callers must guard each optional before using it as a proposal.
 *
 * @see specs/068-langtags-defaults/data-model.md
 */
export interface LanguageDefaults {
  /** Canonical bare language subtag (lowercased), e.g. `"ha"`, `"hi"`. */
  code: string;
  /** ISO 639-3 three-letter code, e.g. `"hau"`. Present for most languages. */
  iso639_3?: string;
  /** Default script subtag (ISO 15924), e.g. `"Latn"`. Derived from the `full` tag. */
  defaultScript?: string;
  /** Default region subtag (ISO 3166-1 alpha-2 or UN M.49), e.g. `"NG"`. Derived from the `full` tag. */
  defaultRegion?: string;
  /** Additional regions that share this orthography. May be empty; never undefined. */
  regions: readonly string[];
  /** Language name in its own script (autonym), e.g. `"हिन्दी"`. */
  autonym?: string;
  englishName?: string;
  /**
   * All recorded English/alternate names (langtags `name` + `names[]`), de-duplicated, primary
   * (`englishName`) first; absent when the source has no names. Powers the English-name
   * autocomplete (spec 030 FR-001).
   */
  englishNames?: readonly string[];
  /**
   * All recorded own-script names (langtags `localname` + `localnames[]`), de-duplicated, primary
   * (`autonym`) first. Frequently ABSENT — only ~40% of langtags subtags carry any local name —
   * so Q2 must degrade to free text when this is empty (spec 030 FR-004/FR-005).
   */
  localNames?: readonly string[];
  /**
   * Region-distinct resolutions of this language (spec 030 FR-014): one entry per region that
   * carries its own orthography/names. `length > 1` is the region-disambiguation trigger; rare
   * (~2.6% of subtags). Absent/length-1 means the language is unambiguous by region.
   */
  regionVariants?: readonly RegionVariant[];
}

/**
 * A region-distinct resolution of a language (spec 030 FR-014 / data-model).
 * @see specs/030-langtags-identity-autocomplete/data-model.md
 */
export interface RegionVariant {
  region: string;
  regionName?: string;
  defaultScript?: string;
  autonym?: string;
  localNames: readonly string[];
}

/**
 * Lightweight language entry backing the searchable language list. Returned by `listLanguages()`
 * and `lookupByName()` in `@keyboard-studio/engine/langtags`.
 *
 * @see specs/068-langtags-defaults/data-model.md
 */
export interface LanguageSummary {
  code: string;
  englishName: string;
  autonym?: string;
  defaultScript?: string;
  /**
   * Region display name. Lets the picker disambiguate homonym languages: ~98 English names in
   * langtags map to >1 distinct language (e.g. "Ainu" → aib/ain), so a name alone does not tell
   * two suggestions apart (spec 030 T008 finding). Absent when unknown.
   */
  regionName?: string;
  /**
   * True when this language's bare subtag resolves to more than one region variant — i.e. a
   * region-disambiguation step will follow (spec 030 FR-014).
   */
  hasRegionVariants?: boolean;
  /**
   * Why this row matched, when the query hit a dialect or variety name rather than the language
   * itself (spec 115).
   */
  match?: SearchMatch;
}

/**
 * Proposal-level provenance marker for values seeded from the langtags dataset.
 *
 * Shared primitive between specs/023 and specs/002-defaults-engine; this is NOT the full
 * `axisFills` record (which is deferred to specs/002 US5).
 * @see specs/068-langtags-defaults/data-model.md
 */
export interface LangtagsProvenance {
  /** Literal discriminator in specs/002's provenance vocabulary. */
  source: "langtags";
  caption: string;
}

// Dialect / variety search types (spec 115, data-model.md).

/**
 * Attached to a chooser result when it was reached through something other than the language's
 * own name (a Glottolog dialect or langtags variety), or holding the pending dialect name typed
 * by the author (`source: "typed"`).
 */
export interface SearchMatch {
  name: string;
  /** `variety`: registered variants and langtags variant tagsets; `dialect`: Glottolog dialects and langtags `-x-` tagsets; `alias`: alternate name of the language itself. */
  relation: "alias" | "dialect" | "variety";
  source: "langtags" | "glottolog" | "iana" | "typed";
  glottocode?: string;
  /** Set when langtags or the registry already gives a dialect tag, e.g. `oc-gascon`. */
  dialectTag?: string;
  /** From the parent when the dialect has none, e.g. `["ES","FR"]`. */
  countries?: string[];
}

/** One generated row per langtags variant or `-x-` tagset. */
export interface DialectTagset {
  /** e.g. `acr-x-rabinal` */
  tag: string;
  /** e.g. `acr-Latn-GT-x-rabinal` */
  full: string;
  language: string;
  /** e.g. `x-rabinal` */
  dialectSubtag: string;
  names: string[];
  localNames: string[];
  /** langtags `variants`. */
  variants: string[];
  /** langtags `windows`, e.g. `acr-Latn-x-rabinal`. */
  windows: string;
}

/** One row of the IANA registry's variant subtags. */
export interface VariantEntry {
  subtag: string;
  descriptions: string[];
  /** Tags the variant may follow; empty means allowed anywhere. */
  prefixes: string[];
  deprecated: boolean;
}

/** One row of the IANA registry's language subtags. */
export interface RegisteredLanguage {
  subtag: string;
  description: string;
  scope?: string;
  macrolanguage?: string;
}
