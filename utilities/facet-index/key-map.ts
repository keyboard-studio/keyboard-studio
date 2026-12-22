// handles (spec 041). Keyboards match a keystroke three ways — a positional
import type { ContextElement, IRStore, StoreItem } from "@keyboard-studio/contracts";

const keyed = (chars: string, key: (c: string, i: number) => string) =>
  [...chars].map((c, i) => [c, `K_${key(c, i)}`] as const);

export const US_CHAR_TO_KEY: ReadonlyMap<string, string> = new Map([
  ...keyed("abcdefghijklmnopqrstuvwxyz", (c) => c.toUpperCase()),
  ...keyed("ABCDEFGHIJKLMNOPQRSTUVWXYZ1234567890", (c) => c),
  ...keyed("!@#$%^&*()", (_, i) => String((i + 1) % 10)),
  ...Object.entries({
    BKQUOTE: "`~",
    HYPHEN: "-_",
    EQUAL: "=+",
    LBRKT: "[{",
    RBRKT: "]}",
    BKSLASH: "\\|",
    COLON: ";:",
    QUOTE: "'\"",
    COMMA: ",<",
    PERIOD: ".>",
    SLASH: "/?",
  }).flatMap(([name, chars]) => keyed(chars, () => name)),
]);

function directKeys(el: StoreItem | ContextElement): string[] {
  if (el.kind === "vkey") return [el.name];
  const key = el.kind === "char" ? US_CHAR_TO_KEY.get(el.value) : el.kind === "raw" ? /\bK_[A-Z0-9_]+/.exec(el.text)?.[0] : undefined;
  return key ? [key] : [];
}

export function physicalKeysForRuleKey(
  key: ContextElement | undefined,
  stores: ReadonlyMap<string, IRStore>,
): string[] {
  if (!key || key.kind === "raw") return [];
  return key.kind === "any" ? (stores.get(key.storeRef)?.items.flatMap(directKeys) ?? []) : directKeys(key);
}
