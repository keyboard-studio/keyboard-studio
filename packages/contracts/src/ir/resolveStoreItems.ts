import type { KeyboardIR, StoreItem } from "../keyboard-ir";

/**
 * The items of a named store with every `outs(other)` item replaced by that store's own
 * (recursively expanded) items. `StoreItem.outs` is a reference, not an expansion; analyses that
 * need the expansion resolve it here. Store names compare case-insensitively, as Keyman does. Two
 * cases cannot expand and yield a single `raw` marker item holding the original `outs(name)` text
 * in place of the reference, so the caller sees an unresolvable spot rather than a silently shorter
 * store: a cycle (the store is already being expanded), and a reference to a store the IR does not
 * hold as a typed store. An unknown `storeName` yields an empty list.
 */
export function resolveStoreItems(ir: KeyboardIR, storeName: string): StoreItem[] {
  return resolveStoreItemsIn(ir.stores, storeName);
}

/** {@link resolveStoreItems} over a bare list of stores, for callers that hold no whole IR. */
export function resolveStoreItemsIn(
  stores: Iterable<{ name: string; items: StoreItem[] }>,
  storeName: string,
): StoreItem[] {
  const itemsOf = new Map<string, StoreItem[]>();
  for (const { name, items } of stores) {
    const key = name.toLowerCase();
    if (!itemsOf.has(key)) itemsOf.set(key, items);
  }
  const visit = (name: string, open: readonly string[]): StoreItem[] => {
    const key = name.toLowerCase();
    const path = [...open, key];
    return (itemsOf.get(key) ?? []).flatMap((item): StoreItem[] => {
      if (item.kind !== "outs") return [item];
      const ref = item.storeRef.toLowerCase();
      return path.includes(ref) || !itemsOf.has(ref)
        ? [{ kind: "raw", text: `outs(${item.storeRef})` }]
        : visit(item.storeRef, path);
    });
  };
  return visit(storeName, []);
}
