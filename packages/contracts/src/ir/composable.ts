/**
 * Canonical-NFD components of `ch` when there are at least two and all are in `produced`;
 * otherwise `undefined`. NFD only (never NFKD), one level, order-independent.
 */
export function composableComponentsFor(
  produced: ReadonlySet<string>,
  ch: string,
): { components: string[] } | undefined {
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
