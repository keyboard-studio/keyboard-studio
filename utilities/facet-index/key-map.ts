// US-QWERTY character → physical-key mapping and rule-key resolution, shared by
// the construction classifiers that reason about which PHYSICAL keys a rule
// handles (spec 041). Keyboards match a keystroke three ways — a positional
// `[vkey]`, a character literal (`+ "a"`, matching the key that produces 'a'),
// or a store match `any(store)` (matching every key the store enumerates) — and
// for a per-physical-key facet (fallback-posture) all three must resolve to the
// same physical-key vocabulary. Shift state is irrelevant: `[SHIFT K_1]` and
// `K_1` are the same physical key, so shifted chars fold onto the base key.
import type { ContextElement, IRStore, StoreItem } from "@keyboard-studio/contracts";

const keyed = (chars: string, key: (c: string, i: number) => string) =>
  [...chars].map((c, i) => [c, `K_${key(c, i)}`] as const);

// US-QWERTY character (unshifted or shifted) → physical vkey name. Covers the
// standard character-producing keys (the fall-through universe). Both glyphs on
// a key fold onto the one physical key (lower/upper letters, digit row and its
// shifted symbols, punctuation keys and their shifted forms).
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

// The physical key a single element names directly: a `[vkey]` is itself, a
// char literal resolves via {@link US_CHAR_TO_KEY}, and a raw token (modified
// vkeys like `[SHIFT K_1]` parse to raw) yields its base `K_…` key. Anything else
// (deadkey / any) is not a physical-key enumeration.
function directKeys(el: StoreItem | ContextElement): string[] {
  if (el.kind === "vkey") return [el.name];
  const key = el.kind === "char" ? US_CHAR_TO_KEY.get(el.value) : el.kind === "raw" ? /\bK_[A-Z0-9_]+/.exec(el.text)?.[0] : undefined;
  return key ? [key] : [];
}

// The physical keys a rule's struck key matches. `key` is the last context
// element. Resolves a `[vkey]` to itself, a char literal via
// {@link US_CHAR_TO_KEY}, and `any(store)` by enumerating the store's items.
// `notany(store)` matches the complement (every key NOT in the store) — too
// broad to enumerate as "handled", so it contributes nothing (conservative:
// under-counts blocking rather than over-claiming it).
export function physicalKeysForRuleKey(
  key: ContextElement | undefined,
  stores: ReadonlyMap<string, IRStore>,
): string[] {
  if (!key || key.kind === "raw") return [];
  return key.kind === "any" ? (stores.get(key.storeRef)?.items.flatMap(directKeys) ?? []) : directKeys(key);
}
