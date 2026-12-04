// Display and keystroke-label helpers for carve cards and the studio panels
// that render a glyph, a modifier layer, or a virtual key by name. Pure string
// work over IR rule shapes: no carve-rail, removal-recommendation or
// producer logic lives here (that stays in irToCarveNodes.ts).

import type { IRRule } from '@keyboard-studio/contracts';
import { ruleContextElements } from '@keyboard-studio/contracts';
import { isCombiningMarkChar } from '@keyboard-studio/engine';
import { lowerBareLetter } from './keyCasing.ts';
import { isFormatChar } from '../survey/charNormUtils.ts';

// ---------------------------------------------------------------------------
// ModifierLayer — which modifier bucket a rule belongs to
// ---------------------------------------------------------------------------

export type ModifierLayer = 'base' | 'shift' | 'ralt' | 'ctrl' | 'other';

/**
 * Classify the modifier set of an IRRule into a ModifierLayer bucket.
 * // parallels touchLayerOfRule() in the engine ir-query area — keep buckets in sync
 *
 * DISPLAY-ONLY classification, deliberately NOT routed through
 * `modifierCombos.ts`'s `canonicalizeCombo` (chirality unification: e.g.
 * `CTRL+RALT` and `CTRL+LALT` both demote to generic `[CTRL ALT]`; also no
 * LCTRL handling here). This function — along with `prettyMod` and
 * `modifierLabel` below — feeds only `CarveGlyph.modifierLayer` /
 * `modifierLabel`, render-only fields bucketed for a fixed 4-bucket display
 * (base/shift/altgr/other) — read by no live surface since the v1 rule/node
 * carve gallery was removed. Nothing here reaches emitted
 * `.kmn`, the VFS, or the S-08 combo-authoring path (that path canonicalizes
 * via `MechanismGallery.tsx`, which does use `canonicalizeCombo`). This
 * mirrors the same already-documented decision for `scaffoldTouchLayout.ts`'s
 * `classifyModifiers` (see the module doc header of
 * `packages/engine/src/pattern-apply/modifierCombos.ts`).
 *
 * Known cosmetic limitation from the naive per-token check: a bare
 * `[NCAPS K_X]` rule (no other modifiers) buckets to `'other'` here rather
 * than `'base'`, since `canonicalizeCombo`'s NCAPS-collapse isn't applied.
 * Low-severity — left as a future follow-up rather than pulled in now.
 */
export function ruleModifier(rule: IRRule): ModifierLayer {
  const vkeyEl = ruleContextElements(rule).find((el) => el.kind === 'vkey');
  if (!vkeyEl || vkeyEl.kind !== 'vkey') return 'base';

  const mods = new Set(vkeyEl.modifiers.map((m) => m.toUpperCase()));
  if (mods.size === 0) return 'base';

  const hasShift = mods.has('SHIFT') || mods.has('RSHIFT');
  const hasRalt = mods.has('RALT') || mods.has('RIGHTALT');
  const hasCtrl = mods.has('CTRL') || mods.has('LCTRL') || mods.has('RCTRL');
  const hasAlt = mods.has('ALT') || mods.has('LALT');
  const hasCaps = mods.has('CAPS') || mods.has('NCAPS');

  if (hasCaps) return 'other';
  if (hasRalt && !hasShift && !hasCtrl && !hasAlt) return 'ralt';
  if (hasShift && !hasRalt && !hasCtrl && !hasAlt) return 'shift';
  if (hasCtrl && !hasShift && !hasRalt && !hasAlt) return 'ctrl';
  if (!hasShift && !hasRalt && !hasCtrl && !hasAlt && !hasCaps) return 'base';
  return 'other';
}

/** Map a raw modifier token to a friendly display name. */
function prettyMod(token: string): string {
  switch (token.toUpperCase()) {
    case 'SHIFT':
    case 'RSHIFT': return 'Shift';
    case 'RALT':
    case 'RIGHTALT': return 'AltGr';
    case 'CTRL':
    case 'LCTRL':
    case 'RCTRL': return 'Ctrl';
    case 'ALT':
    case 'LALT': return 'Alt';
    case 'CAPS': return 'Caps';
    case 'NCAPS': return 'NCaps';
    default: return token;
  }
}

/**
 * Return the display prefix for a rule's modifier layer.
 * Base rules return '' (no prefix); others return a friendly label like 'Shift', 'AltGr',
 * or a '+'-joined combo for 'other'.
 */
export function modifierLabel(rule: IRRule): string {
  const vkeyEl = ruleContextElements(rule).find((el) => el.kind === 'vkey');
  if (!vkeyEl || vkeyEl.kind !== 'vkey' || vkeyEl.modifiers.length === 0) return '';

  const layer = ruleModifier(rule);
  switch (layer) {
    case 'base': return '';
    case 'shift': return 'Shift';
    case 'ralt': return 'AltGr';
    case 'ctrl': return 'Ctrl';
    case 'other': {
      // Deduplicate friendly names, preserve canonical order from token list
      const seen = new Set<string>();
      const parts: string[] = [];
      for (const tok of vkeyEl.modifiers) {
        const pretty = prettyMod(tok);
        if (!seen.has(pretty)) { seen.add(pretty); parts.push(pretty); }
      }
      return parts.join('+');
    }
  }
}

// ---------------------------------------------------------------------------
// isCombining — true for the full Unicode Mark category (Mn/Mc/Me, all
// scripts). General_Category M is the correct test (km-domain, spec 071
// follow-up): many Mc marks (e.g. Devanagari vowel signs) have canonical
// combining class (ccc) 0, so a ccc-based test under-detects — General_Category
// is required, not ccc. Sk "modifier symbol" characters (U+00B4 ACUTE ACCENT,
// U+02DC SMALL TILDE, etc.) are DELIBERATELY EXCLUDED: they are free-standing
// spacing characters, not marks that attach to a base, and must never get a
// dotted-circle prefix. (U+02CA MODIFIER LETTER ACUTE ACCENT is General_Category
// Lm, not Sk, but is excluded from \p{M} for the same reason: it's a
// free-standing letter, not an attaching mark.)
//
// Thin alias over the engine's isCombiningMarkChar (characterMap.ts) — both
// predicates test the same \p{M} class, so there is no reason to keep a
// separate studio-local regex. Kept as a local name (rather than updating
// every call site to import isCombiningMarkChar directly) to minimize churn.
// ---------------------------------------------------------------------------

export const isCombining = (ch: string) => {
  return isCombiningMarkChar(ch ?? '');
};

// Double-span combining marks (U+0360-0362) visually span TWO base
// characters (e.g. U+0361 COMBINING DOUBLE INVERTED BREVE ties two letters
// together) — a single leading dotted circle misrepresents them, since the
// mark has nothing to "attach to" on its right. Rendered standalone as
// circle + mark + circle instead (km-domain guidance).
const DOUBLE_SPAN_MARKS = new Set(['͠', '͡', '͢']);

// Prefix a combining mark with U+25CC DOTTED CIRCLE so it's visible standalone
// (Unicode's standard convention for showing a combining mark in isolation).
// Double-span marks (see DOUBLE_SPAN_MARKS) get a circle on BOTH sides.
// Parameterized on the caller's own combining-ness test rather than computing
// it internally: displayChar() keys off isCombining() (now a thin alias for
// the engine's isCombiningMarkChar), and the character-map pane keys off its
// cell.isCombiningMark (also isCombiningMarkChar, computed engine-side) — both
// callers agree on the same \p{M} test today; the parameter is kept so a
// caller could still special-case it without touching this helper.
export function prefixCombiningMark(ch: string, isCombiningMark: boolean): string {
  if (!isCombiningMark) return ch;
  return DOUBLE_SPAN_MARKS.has(ch) ? '◌' + ch + '◌' : '◌' + ch;
}

// Render-ready character: prefix combining marks with a dotted circle so they're visible standalone.
export function displayChar(ch: string): string {
  return prefixCombiningMark(ch, isCombining(ch));
}

const INVISIBLE_CHAR_LABELS: Record<string, string> = {
  ' ': 'SPACE',
  '​': 'ZERO WIDTH SPACE',
  '‌': 'ZERO WIDTH NON-JOINER',
  '‍': 'ZERO WIDTH JOINER',
  '﻿': 'ZERO WIDTH NO-BREAK SPACE',
  '­': 'SOFT HYPHEN',
  '͏': 'COMBINING GRAPHEME JOINER',
  '᠎': 'MONGOLIAN VOWEL SEPARATOR',
  // spec 075 — the invisible-characters step offers these by name (FR-015).
  '\u2060': 'WORD JOINER',
  '\u200E': 'LEFT-TO-RIGHT MARK',
  '\u200F': 'RIGHT-TO-LEFT MARK',
  '\u202A': 'LEFT-TO-RIGHT EMBEDDING',
  '\u202B': 'RIGHT-TO-LEFT EMBEDDING',
  '\u202C': 'POP DIRECTIONAL FORMATTING',
  '\u202D': 'LEFT-TO-RIGHT OVERRIDE',
  '\u202E': 'RIGHT-TO-LEFT OVERRIDE',
  '\u2066': 'LEFT-TO-RIGHT ISOLATE',
  '\u2067': 'RIGHT-TO-LEFT ISOLATE',
  '\u2068': 'FIRST STRONG ISOLATE',
  '\u2069': 'POP DIRECTIONAL ISOLATE',
  '\u061C': 'ARABIC LETTER MARK',
  // #1794 — the invisibles gallery's full format-character inventory: the
  // Arabic number signs and the invisible math operators have no
  // "you need this if…" statement, but they still need a real name
  // (verified against the pinned Unicode table, @keyboard-studio/contracts/unicode).
  '\u0600': 'ARABIC NUMBER SIGN',
  '\u0601': 'ARABIC SIGN SANAH',
  '\u0602': 'ARABIC FOOTNOTE MARKER',
  '\u0603': 'ARABIC SIGN SAFHA',
  '\u0604': 'ARABIC SIGN SAMVAT',
  '\u0605': 'ARABIC NUMBER MARK ABOVE',
  '\u06DD': 'ARABIC END OF AYAH',
  '\u2061': 'FUNCTION APPLICATION',
  '\u2062': 'INVISIBLE TIMES',
  '\u2063': 'INVISIBLE SEPARATOR',
  '\u2064': 'INVISIBLE PLUS',
};

/** Returns a short label if the character is invisible/non-printing, otherwise null. */
export function invisibleCharLabel(ch: string): string | null {
  const known = INVISIBLE_CHAR_LABELS[ch];
  if (known) return known;
  // Any Unicode combining mark not in the explicit map
  if (/^\p{M}/u.test(ch)) {
    const cp = ch.codePointAt(0)!;
    return `COMBINING MARK (U+${cp.toString(16).toUpperCase().padStart(4, '0')})`;
  }
  // Any other format character (Cf) — a code-point entry can reach one the
  // map does not name; it still needs a non-empty label (spec 075 FR-015).
  if (isFormatChar(ch)) {
    const cp = ch.codePointAt(0)!;
    return `FORMAT CHARACTER (U+${cp.toString(16).toUpperCase().padStart(4, '0')})`;
  }
  return null;
}

// ---------------------------------------------------------------------------
// vkeyLabel — human-readable label for a virtual key name
// ---------------------------------------------------------------------------

/**
 * Maps a KMN virtual-key name (e.g. "K_BKSP") to a short human-readable label
 * (e.g. "Backspace"). Special/control keys get named labels; ordinary letter/
 * digit/symbol keys are derived by stripping the "K_" prefix.
 * Returns undefined when the name is blank or unrecognisable.
 */
export function vkeyLabel(name: string): string | undefined {
  if (!name) return undefined;
  const upper = name.toUpperCase();
  // Named special keys
  const SPECIAL: Record<string, string> = {
    K_BKSP:   'Backspace',
    K_ENTER:  'Enter',
    K_TAB:    'Tab',
    K_ESC:    'Escape',
    K_SPACE:  'Space',
    K_DEL:    'Delete',
    K_INS:    'Insert',
    K_HOME:   'Home',
    K_END:    'End',
    K_PGUP:   'Page Up',
    K_PGDN:   'Page Down',
    K_LEFT:   'Left',
    K_RIGHT:  'Right',
    K_UP:     'Up',
    K_DOWN:   'Down',
    K_SHIFT:  'Shift',
    K_CTRL:   'Ctrl',
    K_ALT:    'Alt',
    K_CAPS:   'Caps Lock',
    K_LBRKT:  '[',
    K_RBRKT:  ']',
    K_BKQUOTE: '`',
    K_COLON:  ';',
    K_QUOTE:  "'",
    K_SLASH:  '/',
    K_BKSLASH: '\\',
    K_COMMA:  ',',
    K_PERIOD: '.',
    K_HYPHEN: '-',
    K_EQUAL:  '=',
  };
  if (upper in SPECIAL) return SPECIAL[upper];
  // Function keys F1–F24
  const fMatch = /^K_F(\d+)$/.exec(upper);
  if (fMatch) return `F${fMatch[1]}`;
  // Ordinary letter/digit: K_A → A, K_0 → 0, K_NP0 → Numpad 0
  const npMatch = /^K_NP(\d+)$/.exec(upper);
  if (npMatch) return `Numpad ${npMatch[1]}`;
  const simpleMatch = /^K_([A-Z0-9])$/.exec(upper);
  if (simpleMatch) return simpleMatch[1];
  // Unknown: strip the K_ prefix and return the bare name as-is
  const stripped = upper.startsWith('K_') ? upper.slice(2) : upper;
  return stripped || undefined;
}

/**
 * True for a Keyman virtual-key name that only exists on the on-screen touch
 * layout (the `T_xxxx` custom-VK namespace a `.kmn` can bind rules against
 * directly, e.g. `+ [T_003B] > U+003B`) — it has no physical desktop key
 * behind it. "How it's typed" is a DESKTOP keystroke reconstruction; a touch
 * key id is a different input modality and must never be presented as one of
 * its steps (#1399 follow-on).
 */
export function isTouchOnlyVkeyName(name: string): boolean {
  return /^T_/i.test(name);
}

/**
 * Desktop-safe vkey label: same resolution as `vkeyLabel`, but returns
 * `undefined` (rather than falling back to the raw name) for a touch-only
 * vkey — the one case where "just show the raw name" would leak a
 * non-physical key id into a desktop keystroke step. Every call site that
 * previously did `vkeyLabel(name) ?? name` for a context/store-item vkey
 * feeding a rendered "how it's typed" step or floor uses this instead.
 *
 * Applies the lowercase-letter keycap convention (`lowerBareLetter`, the
 * shared `keyCasing.ts` leaf) on top of `vkeyLabel`'s resolution — this is
 * the ONE choke point every
 * "how it's typed" desktop label (`triggerKeyLabel`, `primaryChordLabel`,
 * `slotItemLabel`/`storeTriggerFloorLabel`, `sequenceShapeCells`'s
 * `baseSlotLabel`, `crossPairTrigger`) resolves a vkey through, so fixing it
 * here is sufficient — `vkeyLabel` itself is untouched and stays the shared,
 * unlowered resolver other (non-desktop-label) call sites still rely on.
 */
export function desktopVkeyLabel(name: string): string | undefined {
  if (isTouchOnlyVkeyName(name)) return undefined;
  return lowerBareLetter(vkeyLabel(name) ?? name);
}

