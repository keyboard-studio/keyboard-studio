// fontGlyphCoverage — the shared audit core for issue #2593: does each packaged font have a glyph
// for every character the keyboard can type?
// One implementation, two consumers (the keyboard-lint Layer C check and the studio's
// Output-step hook call the same check, which calls this), so the two surfaces cannot diverge.
//
// The produced set is the REACHABILITY-AWARE view (buildReachableProducedSet — the same view
// criterion 18.6 uses): a rule keyed on a touch key id no key carries produces nothing an
// author can type, so its characters are not the font's business. Each produced entry is
// split into its codepoints; every codepoint must be in the font's cmap. (A keyboard emitting
// precomposed é needs é in the cmap even when the font carries e + U+0301 — the emitted text
// is the single codepoint é. Conversely a keyboard emitting e then a separate combining
// acute needs both codepoints.)
//
// Coverage is expressed as codepoint RANGES, not a materialised set: a cmap format-12 group
// can span thousands of codepoints, and the audit only ever asks membership questions. Ranges
// come from the studio's cmap reader (packages/studio/src/criteria/fontCmap.ts); only the
// ranges cross the lint boundary (CriteriaLintInput.kpsFontCoverage).
//
// KNOWN LIMITATION (ruling R1, ~/workspace/keyboard-studio-notes/2593-ruling.md): cmap presence
// is not shaping. A combining mark that is IN the cmap is counted covered even though correct
// rendering also needs mark attachment (GPOS/GSUB); that check needs a shaping engine and is
// out of scope for v1.

import type { KeyboardIR } from "./keyboard-ir.js";
import { buildReachableProducedSet } from "./ir/reachableProducedSet.js";
import { toHex4 } from "./utils/charUtils.js";

/** One inclusive codepoint interval a font's cmap covers. */
export interface CodepointRange {
  start: number;
  end: number;
}

/** A packaged font's cmap coverage, as read by the studio's cmap reader. */
export interface FontCoverage {
  /** The font reference as written in the .kps (or the VFS path). */
  ref: string;
  /** Sorted, non-overlapping inclusive codepoint ranges the cmap covers. */
  covered: readonly CodepointRange[];
}

/** The gap for one font: the typed codepoints its cmap lacks. */
export interface FontGlyphGap {
  fontRef: string;
  /** Missing codepoints, ascending. */
  missing: number[];
}

/**
 * True when `cp` falls in any of the (sorted) covered ranges. `covered` must be sorted: the
 * scan stops at the first range starting past `cp`. Linear scan is fine: a cmap has tens of
 * ranges, the produced set hundreds of codepoints at most.
 */
export function coversCodepoint(
  covered: readonly CodepointRange[],
  cp: number,
): boolean {
  for (const { start, end } of covered) {
    if (cp < start) break;
    if (cp <= end) return true;
  }
  return false;
}

/**
 * Every codepoint the keyboard can type, from the reachable produced set, split per
 * codepoint. Space and C0 controls never reach here: buildProducedSet excludes them by default.
 */
export function producedCodepoints(ir: KeyboardIR): number[] {
  const codepoints = new Set<number>();
  for (const entry of buildReachableProducedSet(ir).reachable) {
    for (const ch of entry) codepoints.add(ch.codePointAt(0)!);
  }
  return [...codepoints].sort((a, b) => a - b);
}

/**
 * For each font, the typed codepoints its cmap lacks. Fonts with no gaps are omitted. A font
 * whose cmap could not be read contributes no coverage entry at all (the reader yields
 * undefined there), so it never produces a false "missing glyph" finding.
 */
export function auditFontGlyphCoverage(
  produced: Iterable<number>,
  fonts: readonly FontCoverage[],
): FontGlyphGap[] {
  const typed = [...produced];
  return fonts
    .map(({ ref, covered }) => ({
      fontRef: ref,
      missing: typed.filter((cp) => !coversCodepoint(covered, cp)),
    }))
    .filter((gap) => gap.missing.length > 0);
}

/** `U+` + uppercase hex, minimum 4 digits (e.g. U+025B, U+1D400) — via the canonical toHex4 primitive. */
export function formatCodepoint(cp: number): string {
  return `U+${toHex4(cp)}`;
}
