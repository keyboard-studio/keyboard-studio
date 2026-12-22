// storeOutsRefs — the one place store-body `outs()` traversal lives.
//
// A store body can expand another store: `store(charlower)
// outs(alphalower) outs(digitlower)` (typed as `StoreItem.outs`). The
// composite's expanded positions are its constituents' positions
// concatenated, so every consumer that reasons about store references —
// slot-removal analysis, its emptied-store cleanup, whole-node carve
// deletion, touch-rule removal — must see the composite -> constituent
// edges the same way, or one path leaves a dangling `outs(constituent)`
// behind (KMCMP "Store referenced does not exist") while another protects
// it. Internal to pattern-apply: deliberately NOT re-exported from the
// engine root (public-surface gate).

import type { IRStore, KeyboardIR } from "@keyboard-studio/contracts";

/**
 * Store names compare case-insensitively (contracts resolveStoreItems); a
 * storeRef keeps its as-written spelling. Returns a canonicalizer mapping
 * any spelling to the declared store's spelling (`outs(DigitLower)` reaches
 * the declared `digitlower`); unknown names pass through unchanged.
 */
export function canonicalStoreName(ir: Pick<KeyboardIR, "stores">): (name: string) => string {
  const canonicalByLower = new Map<string, string>();
  for (const store of ir.stores) {
    const lower = store.name.toLowerCase();
    if (!canonicalByLower.has(lower)) canonicalByLower.set(lower, store.name);
  }
  return (name: string): string => canonicalByLower.get(name.toLowerCase()) ?? name;
}

/** The as-written store names a store body expands via `outs()`, in order. */
export function storeBodyOutsRefs(store: Pick<IRStore, "items">): string[] {
  return store.items.filter((item) => item.kind === "outs").map((item) => item.storeRef);
}

/**
 * Composite store name -> its constituent store names (canonical spelling),
 * for every store whose body holds an `outs()` item. A constituent may
 * itself be a composite; callers that need transitive reachability iterate
 * to a fixpoint over this map.
 */
export function compositeConstituents(
  ir: Pick<KeyboardIR, "stores">,
  canon: (name: string) => string = canonicalStoreName(ir),
): Map<string, string[]> {
  const constituentsOf = new Map<string, string[]>();
  for (const store of ir.stores) {
    const refs = storeBodyOutsRefs(store).map(canon);
    if (refs.length > 0) constituentsOf.set(store.name, refs);
  }
  return constituentsOf;
}

/**
 * Lowercased identifiers appearing anywhere in the surviving opaque
 * fragments' source text. Deliberately over-matches: it also hits names
 * inside fragment comments/strings, unlike emit's token-bounded
 * storeNameInText — acceptable wherever the consumer fails closed on a hit,
 * because a fragment's use of a store cannot be traced.
 */
export function fragmentNamedIdentifiers(ir: Pick<KeyboardIR, "raw">): Set<string> {
  const names = new Set<string>();
  for (const frag of ir.raw) {
    for (const m of frag.sourceText.matchAll(/[A-Za-z_][A-Za-z0-9_]*/g)) {
      names.add(m[0].toLowerCase());
    }
  }
  return names;
}

/**
 * Remove `outs(<doomed>)` items from a composite store's body. `doomed`
 * holds canonical store names; refs are canonicalized before comparing.
 * Returns the original store object when nothing was stripped, plus the
 * as-written refs that were removed (for notices).
 */
export function stripStoreBodyOutsRefs(
  store: IRStore,
  doomed: ReadonlySet<string>,
  canon: (name: string) => string,
): { store: IRStore; strippedRefs: string[] } {
  const strippedRefs: string[] = [];
  const kept = store.items.filter((item) => {
    if (item.kind !== "outs" || !doomed.has(canon(item.storeRef))) return true;
    strippedRefs.push(item.storeRef);
    return false;
  });
  if (strippedRefs.length === 0) return { store, strippedRefs };
  return { store: { ...store, items: kept }, strippedRefs };
}

/**
 * True when a store body holds nothing but `nul` padding (or nothing at
 * all) — the "emptied" shape that must not be emitted as a bare store.
 */
export function storeBodyIsEmpty(store: Pick<IRStore, "items">): boolean {
  return store.items.every(
    (it) => it.kind === "raw" && it.text.trim().toLowerCase() === "nul",
  );
}
