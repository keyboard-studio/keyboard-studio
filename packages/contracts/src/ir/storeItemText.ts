import { assertNever } from "../assert-never";
import type { StoreItem } from "../keyboard-ir";

/**
 * The literal text a store item contributes when a store is read as a string: a `char` contributes
 * its value and a `raw` item its verbatim text. Every other kind (`vkey`, `deadkey`,
 * `namedDeadkey`, `any`, `outs`) contributes no text and yields `nonText` (default `""`). The
 * chain ends in `assertNever`, so a new `StoreItem` kind is a compile error here rather than a
 * silent fall-through at every caller. An `outs` item is a reference, not text: callers holding the
 * IR expand it with resolveStoreItems.
 */
export function storeItemText(item: StoreItem, nonText = ""): string {
  if (item.kind === "char") return item.value;
  if (item.kind === "raw") return item.text;
  if (
    item.kind === "outs" ||
    item.kind === "vkey" ||
    item.kind === "deadkey" ||
    item.kind === "namedDeadkey" ||
    item.kind === "any"
  ) {
    return nonText;
  }
  return assertNever(item, "storeItemText");
}
