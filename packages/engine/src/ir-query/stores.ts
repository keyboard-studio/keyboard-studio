/**
 * Store lookup by name — the one place the engine answers "which store does
 * this name refer to?".
 *
 * The engine's callers do NOT agree on how a store name is compared, and each
 * disagreement is existing behaviour that a refactor must not flatten. This
 * module therefore makes every variant an explicit, named option rather than
 * choosing one rule:
 *
 * | `match`        | comparison                                    | typical caller                                   |
 * |----------------|-----------------------------------------------|--------------------------------------------------|
 * | `"exact"`      | `s.name === name`                             | recognizer, placement, strategy-selector, scaffolder |
 * | `"fold-lower"` | `s.name.toLowerCase() === name.toLowerCase()` | user-store lookups (layout-attribution, LDML export, base-fallback, kmn-diff) |
 * | `"fold-upper"` | `s.name.toUpperCase() === name.toUpperCase()` | system-store lookups (`&VERSION`, `&TARGETS`, ...) |
 *
 * | `scope`    | restriction                  |
 * |------------|------------------------------|
 * | `"any"`    | none (default)               |
 * | `"user"`   | `!s.isSystem`                |
 * | `"system"` | `s.isSystem`                 |
 *
 * `ignoreLeadingAmpersand` drops one leading `&` from the STORED name before
 * comparing (system store names are sometimes recorded as `&NAME`).
 *
 * Which comparison matches kmcmplib is an open owner question; this module
 * preserves each caller's current answer.
 *
 * The first matching store in `stores` order wins, exactly as `Array.find` did.
 */

import type { IRStore } from "@keyboard-studio/contracts";

export type StoreNameMatch = "exact" | "fold-lower" | "fold-upper";
export type StoreScope = "any" | "user" | "system";

export interface StoreLookupOptions {
  /** How the name is compared. Default `"exact"`. */
  readonly match?: StoreNameMatch;
  /** Restrict to user or system stores. Default `"any"`. */
  readonly scope?: StoreScope;
  /** Ignore one leading `&` on the stored name. Default false. */
  readonly ignoreLeadingAmpersand?: boolean;
}

/** Anything carrying a store list: a `KeyboardIR`, or a bare `{ stores }`. */
export interface HasStores {
  readonly stores: readonly IRStore[];
}

function foldFor(match: StoreNameMatch): ((s: string) => string) | undefined {
  if (match === "fold-lower") return (s) => s.toLowerCase();
  if (match === "fold-upper") return (s) => s.toUpperCase();
  return undefined;
}

function scopeAdmits(scope: StoreScope, s: IRStore): boolean {
  return scope === "any" || (scope === "system" ? s.isSystem : !s.isSystem);
}

/** The first store of `source` named `name` under the given variant, or undefined. */
export function findStore(
  source: HasStores,
  name: string,
  options: StoreLookupOptions = {},
): IRStore | undefined {
  const fold = foldFor(options.match ?? "exact");
  const scope = options.scope ?? "any";
  const stripAmp = options.ignoreLeadingAmpersand === true;
  const want = fold === undefined ? name : fold(name);
  for (const s of source.stores) {
    if (!scopeAdmits(scope, s)) continue;
    const stored = stripAmp ? s.name.replace(/^&/, "") : s.name;
    if ((fold === undefined ? stored : fold(stored)) === want) return s;
  }
  return undefined;
}

/**
 * Exact-name index over a store list, first store wins on a duplicate name.
 * For callers that look up many names. Same answer as `findStore(source, name)`.
 */
export function indexStoresByName(source: HasStores): ReadonlyMap<string, IRStore> {
  const out = new Map<string, IRStore>();
  for (const s of source.stores) if (!out.has(s.name)) out.set(s.name, s);
  return out;
}
