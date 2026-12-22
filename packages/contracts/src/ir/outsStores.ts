import type { IRStore, KeyboardIR } from "../keyboard-ir";

/** True when a store body holds an `outs(other)` reference (`StoreItem.outs`). */
export function storeHasOuts(store: Pick<IRStore, "items">): boolean {
  return store.items.some((item) => item.kind === "outs");
}

// Before spec 116 typed `StoreItem.outs`, the codec kept such a store as an opaque
// `outs-expansion` fragment, so it was never in `ir.stores`. A typed store with an `outs` item
// occupies ONE slot where Keyman expands it to many, so reading it by position (`any(a)` against
// `index(b, n)`) would mis-pair every item after the reference. Analyses that pair stores by
// position read this view to keep their pre-spec-116 result; those needing the expansion use
// `resolveStoreItems`. A new consumer picks one: this view only when it must keep a pre-spec-116
// result where the old fragment carried no `storeSketch`; otherwise the expansion (as
// `buildOutputRepertoire` does, because its fragment input did carry the expanded sketch).
/**
 * `ir` without the stores holding an `outs()` reference, as position-pairing analyses have always
 * seen it; `ir` itself when there are none, so the common case costs nothing.
 */
export function withoutOutsStores(ir: KeyboardIR): KeyboardIR {
  const stores = ir.stores.filter((store) => !storeHasOuts(store));
  return stores.length === ir.stores.length ? ir : { ...ir, stores };
}
