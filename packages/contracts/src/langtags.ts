// SIL langtags-derived language defaults: the data source for specs/002-defaults-engine and
// specs/068-langtags-defaults. Additive, not part of the locked Pattern/Criterion contract.

/** @see specs/068-langtags-defaults/data-model.md */
export interface LanguageDefaults {
  code: string;
  iso639_3?: string;
  defaultScript?: string;
  defaultRegion?: string;
  regions: readonly string[];
  autonym?: string;
  englishName?: string;
  /** Powers the English-name autocomplete (spec 030 FR-001). */
  englishNames?: readonly string[];
  /**
   * Frequently ABSENT — only ~40% of langtags subtags carry any local name — so Q2 must degrade to
   * free text when this is empty (spec 030 FR-004/FR-005).
   */
  localNames?: readonly string[];
  /** Region-distinct resolutions of this language (spec 030 FR-014). */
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

/** @see specs/068-langtags-defaults/data-model.md */
export interface LanguageSummary {
  code: string;
  englishName: string;
  autonym?: string;
  defaultScript?: string;
  /** Disambiguates homonym languages: a name alone does not tell two suggestions apart (spec 030 T008 finding). */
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

/** How a chooser result was reached other than by the language's own name; `source: "typed"` holds a pending dialect name. */
export interface SearchMatch {
  name: string;
  /** `variety`: registered variants and langtags variant tagsets; `dialect`: Glottolog dialects and langtags `-x-` tagsets; `alias`: alternate name of the language itself. */
  relation: "alias" | "dialect" | "variety";
  source: "langtags" | "glottolog" | "iana" | "typed";
  glottocode?: string;
  dialectTag?: string;
  countries?: string[];
}

export interface DialectTagset {
  tag: string;
  full: string;
  language: string;
  dialectSubtag: string;
  names: string[];
  localNames: string[];
  variants: string[];
  windows: string;
}

export interface VariantEntry {
  subtag: string;
  descriptions: string[];
  /** Tags the variant may follow; empty means allowed anywhere. */
  prefixes: string[];
  deprecated: boolean;
}

export interface RegisteredLanguage {
  subtag: string;
  description: string;
  scope?: string;
  macrolanguage?: string;
}
