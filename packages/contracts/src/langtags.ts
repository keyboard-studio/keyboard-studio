export interface LanguageDefaults {
  code: string;
  iso639_3?: string;
  defaultScript?: string;
  defaultRegion?: string;
  regions: readonly string[];
  autonym?: string;
  englishName?: string;
  englishNames?: readonly string[];
  localNames?: readonly string[];
  regionVariants?: readonly RegionVariant[];
}

export interface RegionVariant {
  region: string;
  regionName?: string;
  defaultScript?: string;
  autonym?: string;
  localNames: readonly string[];
}

export interface LanguageSummary {
  code: string;
  englishName: string;
  autonym?: string;
  defaultScript?: string;
  regionName?: string;
  hasRegionVariants?: boolean;
}

export interface LangtagsProvenance {
  source: "langtags";
  caption: string;
}
