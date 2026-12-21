import type { StartKeyboard } from "@keyboard-studio/contracts";

export type Glottocode = string;
/** Lowercased ISO 639-3. */
export type Iso639P3 = string;
/** ISO 15924 subtag, e.g. "Latn". */
export type Script = string;
export type LanguoidLevel = "family" | "language" | "dialect";

/** Compact entry of the generated index; {@link Languoid} is its resolved form. */
export interface LanguoidRecord {
  name: string;
  level: LanguoidLevel;
  iso639p3?: Iso639P3;
  /** Absent on a family root. */
  parentId?: Glottocode;
  /** Absent when the languoid is its own family root. */
  familyId?: Glottocode;
}

export interface GlottologDialectRow {
  kind: "dialect" | "uncoded-language" | "uncoded-dialect";
  name: string;
  /** NFD, combining marks removed, lowercased. */
  folded: string;
  glottocode: Glottocode;
  /** kind "dialect": ISO 639-3 of the language it belongs to. */
  parentIso?: Iso639P3;
  /** kind "uncoded-dialect": its language, which has no ISO code. */
  parentGlottocode?: Glottocode;
  parentName?: string;
  /** The language's countries when the row has none of its own. */
  countries: string[];
}

export interface Languoid extends Omit<LanguoidRecord, "familyId"> {
  glottocode: Glottocode;
  familyId: Glottocode;
  /** Members of a pseudo-family have no genealogical relatives. */
  isPseudoFamily: boolean;
}

export interface RelatednessOptions {
  maxResults?: number;
  /** Keeps results whose sharedSubgroupDepth is at least this. */
  minSharedDepth?: number;
  levels?: ReadonlyArray<LanguoidLevel>;
}

export interface RelatednessResult {
  languoid: Languoid;
  /** Number of leading ancestors shared with the target; larger is closer. */
  sharedSubgroupDepth: number;
  /** Edges between target and languoid through their nearest common ancestor. */
  pathLength: number;
}

export interface KeyboardStartCandidate {
  keyboardId: string;
  tier: "genealogical" | "script-fallback" | "direct";
  /** Always the target's script. */
  script: Script;
  /** The target itself for "direct", null for "script-fallback". */
  closestRelative: {
    iso639p3: Iso639P3;
    glottocode: Glottocode;
    distance: number;
  } | null;
  alsoSupports: readonly Iso639P3[];
  base?: StartKeyboard;
}
