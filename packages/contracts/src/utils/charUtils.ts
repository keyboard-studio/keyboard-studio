// Shared Unicode codepoint utilities: a single canonical place for U+XXXX parsing so every
// consumer (engine, studio) uses the same logic.

/**
 * Top-level only: drops keys whose value is `undefined`, so the result satisfies
 * `exactOptionalPropertyTypes` (an explicit `key: undefined` is not assignable to an optional
 * field; an absent key is).
 *
 * Shared by the package's several `makeX` factories (see provenance.ts, placementMap.ts,
 * linguistInventory.ts), which each previously defined an identical private copy.
 */
export function stripUndefined<T extends object>(obj: T): T {
  return Object.fromEntries(
    Object.entries(obj).filter(([, value]) => value !== undefined)
  ) as T;
}

/** Uppercase hex padded to at least 4 digits; the pad is a minimum, so 5-6 digit astral code points pass through unpadded. */
export function toHex4(codePoint: number): string {
  return codePoint.toString(16).toUpperCase().padStart(4, "0");
}

/** `U+XXXX` of the first code point of a non-empty `char`. */
export function toUPlusNotation(char: string): string {
  return "U+" + toHex4(char.codePointAt(0)!);
}

/**
 * Every code point of `s` as space-separated `U+XXXX`: a rule output that is a base plus its marks
 * keeps all of them (`a` U+030C gives `U+0061 U+030C`).
 */
export function toUPlusSequence(s: string): string {
  return Array.from(s, toUPlusNotation).join(" ");
}

/**
 * True when `NFD(char)` is a letter (General_Category Lu/Ll/Lo/Lt/Lm) followed by one or more Mn
 * (Nonspacing_Mark) marks.
 *
 * Script-neutral (shaped-bug fix: the predicate used to be Latin-only, NFD length exactly 2 with
 * the second code point hardcoded to U+0300–036F). Broadenings, all domain-ruled:
 *   - `\p{Mn}` rather than a fixed block range: Hebrew niqqud and Arabic marks live outside
 *     U+0300–036F and would otherwise be silently excluded.
 *   - NFD length >= 2, not === 2: multi-mark stacks (e.g. Vietnamese "ệ" = e + circumflex +
 *     dot-below) are legitimate single "accented letter" units, not a decomposition failure.
 *
 * NARROWED (abugida-safe fix, km-domain ruling) from the full combining-mark class (`\p{M}` =
 * Mn/Mc/Me) down to Mn only. An abugida's dependent vowel sign (matra), e.g. Devanagari U+093E (Mc)
 * in "का", is General_Category Mc, not Mn, so it does not match: a matra syllable is not an
 * "accented letter" in the sense this predicate exists to detect (a deadkey/longpress candidate
 * for a missing precomposed character); matra placement is an abugida-specific mechanism, gated
 * separately at the call sites (see MechanismGallery.tsx/TouchGallery.tsx). Consonant+virama (e.g.
 * Devanagari क + U+094D) still matches: virama IS Mn, General_Category-universal, not
 * abugida-specific, so callers that need to exclude it gate on `axes.scriptClass !== "abugida"`.
 *
 * Hangul needs no carve-out: a precomposed syllable's NFD is a sequence of jamo, which are
 * General_Category Lo (letter), not marks.
 *
 * The name is kept (existing callers depend on it) even though the semantics broadened beyond
 * "accented" in the diacritic sense; no caller assumes the old NFD-length-2/U+0300-036F boundary.
 */
export function isDecomposableAccented(char: string): boolean {
  return /^\p{L}\p{Mn}+$/u.test(char.normalize("NFD"));
}

/**
 * True when `cp` is a Unicode noncharacter: the last two code points of every plane (…FFFE/…FFFF,
 * via the `(cp & 0xfffe) === 0xfffe` bit test, which covers planes 0-16, not just the BMP) plus
 * the reserved range U+FDD0–U+FDEF. These are permanently reserved by the Unicode standard and
 * never valid for open interchange. Single canonical definition, shared by parseUPlusNotation()
 * and the character-map guardrail (characterMap.ts), where it was previously duplicated.
 *
 * The Layer A codepoint-format lint check (validator/checks/codepointFormat.ts) intentionally
 * keeps a NARROWER, non-equivalent check (BMP-only 0xFFFE/0xFFFF special-case, matching kmcmplib)
 * and must NOT be swapped onto this all-plane helper.
 */
export function isNoncharacterCodePoint(cp: number): boolean {
  return (cp >= 0xfdd0 && cp <= 0xfdef) || (cp & 0xfffe) === 0xfffe;
}

/**
 * Character for `U+XXXX`, `u+XXXX` (lowercase prefix) or bare hex (4–6 digits); `null` when
 * malformed, a surrogate (U+D800–U+DFFF, not a valid scalar value), above U+10FFFF or a
 * noncharacter. Private-use code points (e.g. U+E000) ARE accepted: PUA is a legitimate escape
 * hatch for authors, not a malformed input.
 */
export function parseUPlusNotation(s: string): string | null {
  const hex = /^(?:[Uu]\+)?([0-9A-Fa-f]{4,6})$/.exec(s)?.[1];
  if (hex === undefined) return null;
  const cp = parseInt(hex, 16);
  const invalid =
    (cp >= 0xd800 && cp <= 0xdfff) || cp > 0x10ffff || isNoncharacterCodePoint(cp);
  return invalid ? null : String.fromCodePoint(cp);
}
