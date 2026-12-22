// Shared BCP47 helpers: a single canonical place for tag parsing so engine and studio consumers use
// the same logic instead of near-identical private copies (see scriptSubtagOf's docstring).

import type { LanguageDefaults } from "../langtags";

const partsOf = (tag: string): Bcp47Parts | undefined => {
  const result = parseBcp47(tag);
  return result.ok ? result.parts : undefined;
};

/**
 * Explicit ISO 15924 script subtag of a BCP47 tag (e.g. the "Latn" in "az-Latn"), title-cased, read
 * via `parseBcp47`. The script is only ever read from its grammatical slot (after the language and
 * any extlang, before the region), never past a variant, extension singleton or private-use
 * subtag, so "lif-x-Deva" and "en-u-co-phon" yield `undefined`. Malformed tags yield `undefined`.
 *
 * Single canonical implementation; it replaced near-identical loops in the engine's characterMap.ts
 * and suggestMissing.ts and the studio's suggestStart.ts.
 */
export function scriptSubtagOf(tag: string): string | undefined {
  return partsOf(tag)?.script;
}

/**
 * The region subtag of a BCP47 tag (alpha-2 or 3-digit M.49), uppercased, read via `parseBcp47`.
 * Never read past a variant, extension or private-use subtag, so "en-x-001" yields `undefined`.
 * Malformed tags yield `undefined`.
 */
export function regionSubtagOf(tag: string): string | undefined {
  return partsOf(tag)?.region;
}

/**
 * Resolves the ISO 15924 script code for a BCP47 tag: an explicit script subtag
 * (`scriptSubtagOf`) wins; otherwise falls back to the langtags default script for the tag's
 * primary language subtag.
 *
 * The langtags lookup is a caller-supplied accessor rather than a direct import, because callers
 * reach that data through very different paths — engine's characterMap.ts imports it eagerly; the
 * studio lazy-loads a separate chunk it deliberately keeps out of the initial bundle
 * (FR-011/SC-005) — and this helper must not force either loading strategy. Pass `null`/`undefined`
 * from the accessor to mean "unknown or not yet loaded"; this function does not distinguish the
 * two, since neither can contribute a script.
 *
 * Single canonical algorithm: it was previously duplicated (explicit-wins-else-langtags-default) in
 * engine's characterMap.ts (`resolveScript`) and studio's irToCarveNodes.ts
 * (`targetScriptIsLatin`). Callers that need a Latin/non-Latin verdict rather than the raw script
 * code (e.g. studio's fail-open-to-Latin behavior on an absent tag or an unloaded module) apply that
 * interpretation on top of this result themselves: it is caller-specific, not part of the shared
 * algorithm.
 *
 * @param bcp47 Full BCP47 tag, or null/undefined/empty for "no tag known".
 * @param getLanguageDefaults Accessor returning the langtags default record for a primary subtag
 *   (case-insensitive), or null/undefined if unknown or not yet loaded.
 * @returns The ISO 15924 script code, or undefined if it cannot be resolved.
 */
export function resolveEffectiveScript(
  bcp47: string | null | undefined,
  getLanguageDefaults: (primarySubtag: string) => LanguageDefaults | null | undefined,
): string | undefined {
  if (!bcp47) return undefined;
  return (
    scriptSubtagOf(bcp47) ?? getLanguageDefaults(bcp47.split("-")[0] ?? "")?.defaultScript
  );
}

// Structured BCP47 tag types (spec 115, data-model.md "Bcp47Parts").

/** One extension: a singleton (not `x`) and its subtags (each 2-8 alphanumerics). */
export interface Bcp47Extension {
  singleton: string;
  subtags: string[];
}

/** The parsed form of a BCP47 tag. Produced by `parseBcp47`, consumed by `formatBcp47`. */
export interface Bcp47Parts {
  /** 2-3 letters, or 4-8 (registered long form); lowercase on format. */
  language: string;
  /** Up to 3 extlang subtags, 3 letters each. */
  extlang: string[];
  /** 4 letters; title case on format. */
  script?: string;
  /** 2 letters or 3 digits; uppercase on format. */
  region?: string;
  /** Each 5-8 alphanumerics or a digit + 3 alphanumerics; no case-insensitive duplicates; lowercase. */
  variants: string[];
  /** Extensions; no repeated singleton. */
  extensions: Bcp47Extension[];
  /** Subtags after `-x-`; each 1-8 alphanumerics; lowercase. */
  privateUse: string[];
  /** Set only for the irregular registered tags (e.g. `i-klingon`). */
  grandfathered?: string;
}

export type Bcp47ParseErrorReason =
  | "empty"
  | "bad-language"
  | "bad-subtag"
  | "out-of-order"
  | "duplicate-variant"
  | "duplicate-singleton"
  | "empty-extension"
  | "bad-private-use";

/** Failure branch of `parseBcp47`'s result. `at` is the offending subtag index. */
export interface Bcp47ParseError {
  ok: false;
  reason: Bcp47ParseErrorReason;
  at: number;
}

export type Bcp47ParseResult = { ok: true; parts: Bcp47Parts } | Bcp47ParseError;

// Parser (spec 115, contracts/bcp47-parser.md, research R1). Pure functions, no data imports, so
// this module stays safe for /api bundling.

/** Irregular grandfathered tags (RFC 5646 section 2.2.8), lowercase. */
const IRREGULAR_GRANDFATHERED: ReadonlySet<string> = new Set([
  "en-gb-oed", "i-ami", "i-bnn", "i-default", "i-enochian", "i-hak", "i-klingon",
  "i-lux", "i-mingo", "i-navajo", "i-pwn", "i-tao", "i-tay", "i-tsu",
  "sgn-be-fr", "sgn-be-nl", "sgn-ch-de",
]);

const sized = (pattern: RegExp) => (s: string, min: number, max = min) =>
  s.length >= min && s.length <= max && pattern.test(s);
const isAlpha = sized(/^[A-Za-z]+$/);
const isAlnum = sized(/^[A-Za-z0-9]+$/);
const isRegion = (s: string) => isAlpha(s, 2) || /^[0-9]{3}$/.test(s);
const isVariant = (s: string) => isAlnum(s, 5, 8) || /^[0-9][A-Za-z0-9]{3}$/.test(s);
const isSingleton = (s: string) => /^[a-wyz0-9]$/.test(s.toLowerCase());
const lowerCase = (s: string) => s.toLowerCase();
const titleCase = (s: string) => s.charAt(0).toUpperCase() + s.slice(1).toLowerCase();

function fail(reason: Bcp47ParseErrorReason, at: number): Bcp47ParseError {
  return { ok: false, reason, at };
}

/**
 * Parses a BCP47 tag into its parts, or reports why it is not well-formed. Syntax only (RFC 5646
 * section 2.1): no registry lookup. Language, script, region, variants, extensions and private use
 * are normalized to their canonical case; variant order is kept as written. `at` is the index of
 * the offending hyphen-separated subtag.
 */
export function parseBcp47(tag: string): Bcp47ParseResult {
  if (tag === "") return fail("empty", 0);
  const parts: Bcp47Parts = { language: "", extlang: [], variants: [], extensions: [], privateUse: [] };
  const lower = tag.toLowerCase();
  if (IRREGULAR_GRANDFATHERED.has(lower)) {
    return { ok: true, parts: { ...parts, grandfathered: lower } };
  }

  const subtags = tag.split("-");
  let i = 0;
  // Consumes the next subtag, lowercased, when it has the wanted shape.
  const take = (accept: (s: string) => boolean): string | undefined => {
    const s = subtags[i];
    if (s === undefined || !accept(s)) return undefined;
    i++;
    return s.toLowerCase();
  };
  let taken: string | undefined;

  const first = subtags[0] ?? "";
  if (first.toLowerCase() !== "x") {
    if (!isAlpha(first, 2, 8)) return fail("bad-language", 0);
    parts.language = first.toLowerCase();
    i = 1;
    // Extlang follows only a 2-3 letter language.
    while (
      first.length <= 3 &&
      parts.extlang.length < 3 &&
      (taken = take((s) => isAlpha(s, 3))) !== undefined
    ) {
      parts.extlang.push(taken);
    }
    if ((taken = take((s) => isAlpha(s, 4))) !== undefined) parts.script = titleCase(taken);
    if ((taken = take(isRegion)) !== undefined) parts.region = taken.toUpperCase();
    while ((taken = take(isVariant)) !== undefined) {
      if (parts.variants.includes(taken)) return fail("duplicate-variant", i - 1);
      parts.variants.push(taken);
    }
    while ((taken = take(isSingleton)) !== undefined) {
      const singleton = taken;
      const at = i - 1;
      if (parts.extensions.some((e) => e.singleton === singleton)) {
        return fail("duplicate-singleton", at);
      }
      const extension: Bcp47Extension = { singleton, subtags: [] };
      while ((taken = take((s) => isAlnum(s, 2, 8))) !== undefined) {
        extension.subtags.push(taken);
      }
      if (extension.subtags.length === 0) return fail("empty-extension", at);
      parts.extensions.push(extension);
    }
  }

  const rest = subtags[i];
  if (rest !== undefined) {
    // A region-shaped subtag that arrives after the region slot (or after variants) is out of
    // order; anything else is simply not a valid subtag.
    if (rest.toLowerCase() !== "x") return fail(isRegion(rest) ? "out-of-order" : "bad-subtag", i);
    if (++i === subtags.length) return fail("bad-private-use", i - 1);
    while (i < subtags.length) {
      if ((taken = take((s) => isAlnum(s, 1, 8))) === undefined) return fail("bad-private-use", i);
      parts.privateUse.push(taken);
    }
  }

  return { ok: true, parts };
}

/**
 * Canonical string form of parsed parts: language lowercase, script title case, region uppercase,
 * everything else lowercase, in grammar order. Only changes case; never reorders variants or drops
 * a subtag.
 */
export function formatBcp47(parts: Bcp47Parts): string {
  if (parts.grandfathered !== undefined) return parts.grandfathered;
  const { language, script, region, privateUse } = parts;
  return [
    language === "" ? undefined : language.toLowerCase(),
    ...parts.extlang.map(lowerCase),
    script === undefined ? undefined : titleCase(script),
    region?.toUpperCase(),
    ...parts.variants.map(lowerCase),
    ...parts.extensions.flatMap((e) => [e.singleton, ...e.subtags]).map(lowerCase),
    ...(privateUse.length > 0 ? ["x", ...privateUse.map(lowerCase)] : []),
  ]
    .filter((subtag) => subtag !== undefined)
    .join("-");
}

/** True exactly when `parseBcp47(tag)` succeeds. */
export function isWellFormedBcp47(tag: string): boolean {
  return parseBcp47(tag).ok;
}
