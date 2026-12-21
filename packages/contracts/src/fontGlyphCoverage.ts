// fontGlyphCoverage — the shared audit core for issue #2593: does each packaged font have a glyph
// for every character the keyboard can type?
// The produced set is the REACHABILITY-AWARE view (buildReachableProducedSet — the same view
// criterion 18.6 uses), split into codepoints; every codepoint must be in the font's cmap.
// KNOWN LIMITATION (ruling R1, ~/workspace/keyboard-studio-notes/2593-ruling.md): cmap presence
// is not shaping.

import type { KeyboardIR } from "./keyboard-ir.js";
import { buildReachableProducedSet } from "./ir/reachableProducedSet.js";
import { toHex4 } from "./utils/charUtils.js";

/** One inclusive codepoint interval a font's cmap covers. */
export interface CodepointRange {
  start: number;
  end: number;
}

export interface FontCoverage {
  ref: string;
  /** Sorted, non-overlapping inclusive codepoint ranges the cmap covers. */
  covered: readonly CodepointRange[];
}

export interface FontGlyphGap {
  fontRef: string;
  /** Missing codepoints, ascending. */
  missing: number[];
}

/** `covered` must be sorted: the scan stops at the first range starting past `cp`. */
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

export function producedCodepoints(ir: KeyboardIR): number[] {
  const codepoints = new Set<number>();
  for (const entry of buildReachableProducedSet(ir).reachable) {
    for (const ch of entry) codepoints.add(ch.codePointAt(0)!);
  }
  return [...codepoints].sort((a, b) => a - b);
}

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

export function formatCodepoint(cp: number): string {
  return `U+${toHex4(cp)}`;
}
