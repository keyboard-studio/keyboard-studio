// Extracted from touch-coverage.ts (spec 104 integration fix): the production resolver
// (touchProduction.ts) needs decodeUnicodeKeyId and isSpacerKeyClass, and coverage needs the
// resolver, which was a dependency cycle. This module imports nothing from contracts' touch
// modules; touch-coverage.ts re-exports every symbol here, so existing import paths are unchanged
// (dependency-cruiser no-circular).

// CORRECTED from `{8, 10}` (spec 063 FR-012). The upstream `TouchLayoutKeySp` enum's tail is
// `deadkey = 8, blank = 9, spacer = 10` — 8 is a deadkey-STYLED key, which is interactive and
// can produce output. The old set mishandled both ends of the blank/spacer idiom: it treated
// interactive deadkey-styled keys as inert while crediting blank keys as producing their keycap
// text (Cameroon's `T_BLANK` sites carry `" "`, so a space was spuriously credited as covered).
const NON_INTERACTIVE_SP = [9, 10];
// 1 = special (inactive), 2 = specialActive.
const FRAME_SP = [1, 2];

/**
 * True for the non-interactive `sp` classes: 9 (blank) and 10 (spacer). Such keys occupy horizontal
 * space but are neither char producers nor interactive, so both touch-coverage and the keys-per-row
 * crowding check must exclude them. Canonical predicate: do not re-derive the literal set elsewhere.
 * The name is kept (not renamed `isNonInteractiveKeyClass`) because it is the established predicate
 * across three packages; the SET was what was wrong.
 */
export function isSpacerKeyClass(sp: number | undefined): boolean {
  return sp !== undefined && NON_INTERACTIVE_SP.includes(sp);
}

/**
 * sp 8 is a presentation class only (the renderer styles the key like a deadkey): the key stays
 * interactive and may produce output, so it must NOT be excluded from coverage or the keys-per-row
 * count. Lets callers such as the dead-`T_`-key check (which runs only on `sp` in {absent, 0, 8})
 * name the class instead of writing the literal `8`.
 */
export function isDeadkeyStyledKeyClass(sp: number | undefined): boolean {
  return sp === 8;
}

/**
 * True for a FRAME key (sp 1 or 2): the keyboard's chrome (layer switches, `K_BKSP`, `K_ENTER`, the
 * globe key). Canonical predicate; do not re-derive the literal set elsewhere.
 * - Alternation between 1 and 2 across a layer family is correct design, not drift
 *   (`layerFamilies.ts`'s FR-068 property split), so a frame key must be correlated across siblings
 *   by something other than the properties that legitimately vary.
 * - Crossing into or out of the pair changes which correlation namespace the key belongs to, which
 *   is why it is the one `sp` change that still counts as a family-parallelism concern
 *   (`keyEditAffectsFamilyParallelism`).
 * A claim about `sp` alone; a key with a `nextlayer` is a layer switch whatever its `sp` (see
 * `layerFamilies.ts`'s `isFrameOrLayerSwitchKey`).
 */
export function isFrameKeyClass(sp: number | undefined): boolean {
  return sp !== undefined && FRAME_SP.includes(sp);
}

/**
 * Character(s) a `U_<HEX>[_<HEX>]*` key id encodes; undefined unless every group is 4-6 hex
 * digits naming a Unicode scalar value (surrogates are not, and `String.fromCodePoint` would emit
 * an ill-formed UTF-16 unit). Inverse of `charToUnicodeKeyId` in `engine/src/shared/touch-ids.ts`
 * for the single-codepoint case (the encoder stays single-codepoint-only); several groups are
 * Keyman 15+ multi-codepoint ids, e.g. base+combining sequences.
 */
export function decodeUnicodeKeyId(id: string): string | undefined {
  if (!id.startsWith("U_")) return undefined;
  let text = "";
  for (const group of id.slice(2).split("_")) {
    if (!/^[0-9A-Fa-f]{4,6}$/.test(group)) return undefined;
    const cp = parseInt(group, 16);
    if (cp > 0x10ffff || (cp >= 0xd800 && cp <= 0xdfff)) return undefined;
    text += String.fromCodePoint(cp);
  }
  return text;
}

/**
 * U+25CC DOTTED CIRCLE, the conventional combining-mark placeholder on a keycap. Exported because
 * engine's `keycapRelatedness.ts` needs the same literal for a different question (does a keycap
 * still stand for what the key types?); the logic stays separate but the character gets no second
 * spelling.
 */
export const DOTTED_CIRCLE = "◌";

/**
 * The U+25CC-stripped form of a keycap label, or `undefined` when the strip does not apply
 * (spec 063 FR-006): it applies only when the remainder, after removing EVERY U+25CC, is non-empty
 * and all combining marks (Mn/Mc/Me). Each condition is load-bearing:
 * - `"◌̀"` gives `"̀"`, so a mark key labelled with the placeholder credits U+0300 even before the
 *   rule index is threaded.
 * - A bare `"◌"` is NOT stripped to empty: `sil_cameroon_qwerty`'s `store(letter)` ends in a literal
 *   `◌`, making U+25CC a real inventory character there; stripping it would make a covered
 *   character read as uncovered.
 * - `"a◌b"` is untouched: a keycap mixing letters and a placeholder is not a mark keycap.
 * Callers credit it IN ADDITION to the original text, never instead of it, which bounds the
 * false-positive risk to nil: if the key really emits U+25CC+U+0300 as a unit, its `output` or id
 * already credits that literal.
 */
export function stripDottedCircle(text: string): string | undefined {
  if (!text.includes(DOTTED_CIRCLE)) return undefined;
  const rest = text.split(DOTTED_CIRCLE).join("");
  return /^[\p{Mn}\p{Mc}\p{Me}]+$/u.test(rest) ? rest : undefined;
}
