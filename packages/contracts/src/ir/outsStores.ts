import type { IRStore, KeyboardIR } from "../keyboard-ir";

export function storeHasOuts(store: Pick<IRStore, "items">): boolean {
  return store.items.some((item) => item.kind === "outs");
}

// Before spec 116 typed `StoreItem.outs`, the codec kept such a store as an opaque
// `outs-expansion` fragment, so it was never in `ir.stores`. Analyses that pair stores by
// position read this view to keep their pre-spec-116 result (a typed `outs` item fills one
// slot where Keyman expands many); those needing the expansion use `resolveStoreItems`.
/** `ir` without the stores holding an `outs()` reference; `ir` itself when there are none. */
export function withoutOutsStores(ir: KeyboardIR): KeyboardIR {
  const stores = ir.stores.filter((store) => !storeHasOuts(store));
  return stores.length === ir.stores.length ? ir : { ...ir, stores };
}
