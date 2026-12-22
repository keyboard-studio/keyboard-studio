// row-metrics — the ONE statement of what a touch-layout row measures, and the ONE table of how
// many interactive keys a platform's row may carry (spec 065 T019; FR-013, FR-014, research D6).
//
// It lives in contracts, not engine (tasks.md T019 names the engine path, T022 asks
// keyboard-lint's check 18.3 to read the table): `.dependency-cruiser.cjs`'s
// `lint-not-to-engine` rule forbids Layer C importing engine. The engine's
// `pattern-apply/rowMetrics.ts` re-exports every symbol here. A third copy of the threshold
// table inside the edit-time diagnostic is what research D6 set out to prevent.
//
// The phone-10 / tablet-13 pair had two copies: check-18-3-keys-per-row.ts (the original, the
// calibrated one, and the reason the numbers are what they are) and the studio's
// `keyGrid/RemoveKeyDialog.tsx` (restated with a comment asking a reader to keep them in sync by
// hand). Both now import from here, so "the thresholds the hygiene check uses" and "the thresholds
// the editor complains at" are the same two numbers by construction rather than by diligence.
//
// Declared widths, not rendered ones (FR-015): every total sums a key's DECLARED `width`/`pad`
// (defaulted), never the stretched width the last key of a row renders at. That distinction is
// the whole of FR-015: a readout quietly reporting the rendered figure would make the declared width
// look wrong, and the AUTHOR's written figure is the only one an author can act on.

import { isSpacerKeyClass } from "./touch-key-ids.js";

// The studio's `keyGridViewModel.ts` originated these two constants and re-exports them under the
// same names. They live here because the engine-side appliers (spec 065 T021) must write the same
// defaults a newly added key is measured against, and an applier cannot import the studio.
/** Default key width (percent-like units) when `TouchKeyIR.width` is absent. */
export const DEFAULT_KEY_WIDTH_PCT = 100;

/** Default left padding (percent-like units) when `TouchKeyIR.pad` is absent. */
export const DEFAULT_KEY_PAD_PCT = 15;

/**
 * Maximum interactive keys per row by touch platform id: the single source for check 18.3
 * (`KM_WARN_TOUCH_KEYS_PER_ROW`), the edit-time `TOUCH_KEY_ROW_CROWDED` finding, and the remove
 * dialog's crowding proposal. `desktop` has no entry on purpose, not Infinity: check 18.3 has no rule
 * for it, and an absent platform is unruled; a sentinel number would make "no rule" and "a very
 * large rule" indistinguishable at every call site. Read it through `platformMaxKeysPerRow` so an
 * unknown platform id resolves to "unruled" in one place.
 */
export const PLATFORM_MAX_KEYS_PER_ROW: Readonly<Record<string, number>> = {
  phone: 10,
  tablet: 13,
};

/** `undefined` when the platform is unruled. */
export function platformMaxKeysPerRow(platform: string): number | undefined {
  return PLATFORM_MAX_KEYS_PER_ROW[platform];
}

/**
 * Satisfied by both `TouchKeyIR` and the studio's grid cell view model, deliberately, so the
 * engine-side diagnostic and the studio-side readout measure through one function.
 */
export interface RowMetricKey {
  readonly sp?: number | undefined;
  readonly width?: number | undefined;
  readonly pad?: number | undefined;
}

/**
 * Keys other than the blank (`sp:9`) and spacer (`sp:10`) classes, via the canonical
 * `isSpacerKeyClass`, never a local literal set. A row of nothing but spacers counts zero, so it can
 * never exceed any maximum without a special case.
 */
export function countInteractiveRowKeys(keys: readonly RowMetricKey[]): number {
  let count = 0;
  for (const key of keys) if (!isSpacerKeyClass(key.sp)) count++;
  return count;
}

/**
 * What one row measures. `platformMaxKeys` and `overMaximumBy` are both absent on an unruled
 * platform, and `overMaximumBy` is absent on a ruled platform the row is within, so
 * `overMaximumBy !== undefined` asks exactly "is this row crowded" with no threshold arithmetic.
 */
export interface RowMetrics {
  /** Non-spacer keys: the count the platform maximum applies to. */
  readonly interactiveKeyCount: number;
  /** Sum of declared `width` across every key, spacers included. */
  readonly keyWidthTotal: number;
  readonly padTotal: number;
  /** `keyWidthTotal + padTotal`. */
  readonly rowTotal: number;
  /** Absent when the platform is unruled. */
  readonly platformMaxKeys?: number;
  /** `interactiveKeyCount - platformMaxKeys` when positive; absent otherwise. */
  readonly overMaximumBy?: number;
}

// Pure and single-pass, no I/O, no throw, so it is safe inside the studio's existing 300 ms
// validation `useMemo` (decision D3, FR-039) without introducing a timer of its own.
export function computeRowMetrics(
  keys: readonly RowMetricKey[],
  platform: string,
): RowMetrics {
  const keyWidthTotal = keys.reduce((sum, key) => sum + (key.width ?? DEFAULT_KEY_WIDTH_PCT), 0);
  const padTotal = keys.reduce((sum, key) => sum + (key.pad ?? DEFAULT_KEY_PAD_PCT), 0);
  const interactiveKeyCount = countInteractiveRowKeys(keys);
  const platformMaxKeys = platformMaxKeysPerRow(platform);
  const metrics: { -readonly [K in keyof RowMetrics]: RowMetrics[K] } = {
    interactiveKeyCount,
    keyWidthTotal,
    padTotal,
    rowTotal: keyWidthTotal + padTotal,
  };
  if (platformMaxKeys !== undefined) {
    metrics.platformMaxKeys = platformMaxKeys;
    if (interactiveKeyCount > platformMaxKeys) {
      metrics.overMaximumBy = interactiveKeyCount - platformMaxKeys;
    }
  }
  return metrics;
}
