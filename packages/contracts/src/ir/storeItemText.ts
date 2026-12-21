import { assertNever } from "../assert-never";
import type { StoreItem } from "../keyboard-ir";

/** Text a store item contributes when its store is read as a string; non-text kinds give `nonText`. */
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
