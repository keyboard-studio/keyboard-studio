/**
 * Unicode-composability "available" rule shared by the desktop and touch galleries.
 *
 * A target char a keyboard does not directly produce is still effectively available if it
 * is COMPOSABLE: canonical-NFD-decomposing it yields code points that are EVERY ONE already
 * in the produced set (e.g. "Û" decomposes to "U" + U+0302 COMBINING CIRCUMFLEX ACCENT; if
 * the keyboard separately produces both, "Û" is composable even though it never appears as
 * a single produced glyph).
 *
 * Rules (per km-domain):
 *   - Canonical NFD only, never NFKD (compatibility decomposition would fold in unrelated
 *     formatting distinctions this rule must not use).
 *   - Order-independent: every decomposed code point must be present, in any order.
 *   - ONE LEVEL only: every NFD component must be DIRECTLY in the produced set. No
 *     recursion (a component that is itself only composable from more basic parts does not
 *     count).
 *   - NFD-stable chars (decomposition length < 2) are unaffected: nothing to compose.
 *   - No composition-exclusion special-casing: NFD is unaffected by that table (it only
 *     governs NFC/re-composition).
 *   - Bounded by the target inventory, never the whole Unicode range.
 *
 * Returns the components in NFD order, or `undefined` when `ch` is NFD-stable or a
 * component is missing from `produced`. Shared by {@link augmentWithComposable} and the
 * engine's `collectCompositionMethod` (the "Existing methods" composition-row synthesizer),
 * so the decompose-and-check rule lives here once. `produced` must never itself be augmented
 * (ONE LEVEL rule above). Pure, browser-safe, no I/O.
 */
export function composableComponentsFor(
  produced: ReadonlySet<string>,
  ch: string,
): { components: string[] } | undefined {
  // Array.from iterates code points (not UTF-16 units) so astral characters decompose correctly.
  const components = Array.from(ch.normalize("NFD"));
  return components.length >= 2 && components.every((part) => produced.has(part))
    ? { components }
    : undefined;
}

/** `produced` plus each `targetInventory` char composable from the set built so far. */
export function augmentWithComposable(
  produced: ReadonlySet<string>,
  targetInventory: readonly string[],
): Set<string> {
  const result = new Set(produced);
  for (const ch of targetInventory) {
    if (!result.has(ch) && composableComponentsFor(result, ch)) result.add(ch);
  }
  return result;
}
