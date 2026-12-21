import type { KeyboardIR, StoreItem } from "../keyboard-ir";

/**
 * Items of the named store with each `outs(other)` replaced by that store's expanded items.
 * Names compare case-insensitively. A cyclic or unknown reference becomes one `raw`
 * `outs(name)` marker item; an unknown `storeName` yields `[]`.
 */
export function resolveStoreItems(ir: KeyboardIR, storeName: string): StoreItem[] {
  return resolveStoreItemsIn(ir.stores, storeName);
}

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
