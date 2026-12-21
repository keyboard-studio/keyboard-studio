/** Top-level only: drops keys whose value is `undefined`, for `exactOptionalPropertyTypes`. */
export function stripUndefined<T extends object>(obj: T): T {
  return Object.fromEntries(
    Object.entries(obj).filter(([, value]) => value !== undefined)
  ) as T;
}

/** Uppercase hex padded to at least 4 digits. */
export function toHex4(codePoint: number): string {
  return codePoint.toString(16).toUpperCase().padStart(4, "0");
}

/** `U+XXXX` of the first code point of a non-empty `char`. */
export function toUPlusNotation(char: string): string {
  return "U+" + toHex4(char.codePointAt(0)!);
}

/** Every code point of `s` as space-separated `U+XXXX`. */
export function toUPlusSequence(s: string): string {
  return Array.from(s, toUPlusNotation).join(" ");
}

/**
 * True when `NFD(char)` is a letter followed by one or more Mn marks.
 *
 * Script-neutral; broadenings, all domain-ruled: `\p{Mn}` rather than the
 * U+0300–036F block, and stacks of several marks.
 *
 * NARROWED (abugida-safe fix, km-domain ruling) from the full combining-mark
 * class (`\p{M}` = Mn/Mc/Me) down to Mn only, so a matra (Mc) syllable does
 * not match. Consonant+virama still matches (virama IS Mn); callers gate on
 * `axes.scriptClass !== "abugida"` for that.
 */
export function isDecomposableAccented(char: string): boolean {
  return /^\p{L}\p{Mn}+$/u.test(char.normalize("NFD"));
}

/**
 * U+FDD0–U+FDEF and the last two code points of every plane. The Layer A
 * codepoint-format lint check keeps a narrower BMP-only test on purpose.
 */
export function isNoncharacterCodePoint(cp: number): boolean {
  return (cp >= 0xfdd0 && cp <= 0xfdef) || (cp & 0xfffe) === 0xfffe;
}

/**
 * Character for `U+XXXX`, `u+XXXX` or bare hex (4–6 digits); `null` when
 * malformed, a surrogate, above U+10FFFF or a noncharacter. Private-use code
 * points are accepted.
 */
export function parseUPlusNotation(s: string): string | null {
  const hex = /^(?:[Uu]\+)?([0-9A-Fa-f]{4,6})$/.exec(s)?.[1];
  if (hex === undefined) return null;
  const cp = parseInt(hex, 16);
  const invalid =
    (cp >= 0xd800 && cp <= 0xdfff) || cp > 0x10ffff || isNoncharacterCodePoint(cp);
  return invalid ? null : String.fromCodePoint(cp);
}
