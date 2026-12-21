// Extracted from touch-coverage.ts (spec 104 integration fix): the production resolver
// (touchProduction.ts) needs decodeUnicodeKeyId and isSpacerKeyClass, and coverage needs the
// resolver, which was a dependency cycle. This module imports nothing from contracts' touch
// modules; touch-coverage.ts re-exports every symbol here.

// CORRECTED from `{8, 10}` (spec 063 FR-012). The upstream `TouchLayoutKeySp` enum's tail is
// `deadkey = 8, blank = 9, spacer = 10` — 8 is a deadkey-STYLED key, which is interactive and
// can produce output; blank keys must not be credited as producing their keycap text.
const NON_INTERACTIVE_SP = [9, 10];
// 1 = special (inactive), 2 = specialActive.
const FRAME_SP = [1, 2];

/** True for the non-interactive `sp` classes: 9 (blank) and 10 (spacer). */
export function isSpacerKeyClass(sp: number | undefined): boolean {
  return sp !== undefined && NON_INTERACTIVE_SP.includes(sp);
}

/** sp 8 is a presentation class only: the key stays interactive and may produce output. */
export function isDeadkeyStyledKeyClass(sp: number | undefined): boolean {
  return sp === 8;
}

// Alternation between 1 and 2 across a layer family is correct design, not drift
// (`layerFamilies.ts`'s FR-068 property split).
/** A claim about `sp` alone; a key with a `nextlayer` is a layer switch whatever its `sp`. */
export function isFrameKeyClass(sp: number | undefined): boolean {
  return sp !== undefined && FRAME_SP.includes(sp);
}

/**
 * Character(s) a `U_<HEX>[_<HEX>]*` key id encodes; undefined unless every group is 4-6 hex
 * digits naming a Unicode scalar value.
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

/** U+25CC, the conventional combining-mark placeholder on a keycap. */
export const DOTTED_CIRCLE = "◌";

/**
 * The U+25CC-stripped form of a keycap label, or `undefined` when the strip does not apply
 * (spec 063 FR-006): it applies only when the remainder is non-empty and all combining marks
 * (Mn/Mc/Me). Callers credit it in addition to the original text.
 */
export function stripDottedCircle(text: string): string | undefined {
  if (!text.includes(DOTTED_CIRCLE)) return undefined;
  const rest = text.split(DOTTED_CIRCLE).join("");
  return /^[\p{Mn}\p{Mc}\p{Me}]+$/u.test(rest) ? rest : undefined;
}
