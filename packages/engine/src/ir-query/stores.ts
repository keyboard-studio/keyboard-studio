/**
 * Store lookup by name — the one place the engine answers "which store does
 * this name refer to?".
 *
 * The engine's callers do NOT agree on how a store name is compared, and each
 * disagreement is existing behaviour that a refactor must not flatten. Every
 * combination a caller actually uses is therefore its own named lookup:
 *
 * | lookup                                        | comparison                                          | callers |
 * |-----------------------------------------------|-----------------------------------------------------|---------|
 * | `findStoreExact`                              | `s.name === name`, any scope                        | recognizer, placement, strategy-selector, scaffolder, modifierCombos |
 * | `findUserStoreIgnoringCase`                   | lower-cased both sides, `!isSystem`                 | layout-attribution, LDML export, base-fallback |
 * | `findStoreOfKindIgnoringCase`                 | lower-cased both sides, `isSystem === kind`         | kmn-diff findOwners |
 * | `findSystemStoreIgnoringCase`                 | upper-cased both sides, `isSystem`                  | caps, scaffold-ir, context-variants |
 * | `findSystemStoreIgnoringCaseAndAmpersand`     | as above, one leading `&` dropped from the stored name | LDML header, layout-ops mnemonic check |
 * | `findSystemStoreByUppercaseName`              | stored name upper-cased, the argument is NOT folded | shiftRules, carveFilterIr |
 *
 * Which comparison matches kmcmplib is an open owner question; this module
 * preserves each caller's current answer. The first matching store in
 * `stores` order wins, exactly as `Array.find` did. (Callers that build
 * `new Map(ir.stores.map(...))` resolve a duplicate name to the LAST store;
 * that idiom is a different variant and is not routed through here.)
 */

import type { IRStore } from "@keyboard-studio/contracts";

/** Anything carrying a store list: a `KeyboardIR`, or a bare `{ stores }`. */
export interface HasStores {
  readonly stores: readonly IRStore[];
}

type Fold = "exact" | "lower" | "upper";
type Scope = "any" | "user" | "system";

interface LookupSpec {
  readonly fold: Fold;
  readonly scope: Scope;
  /** Drop one leading `&` from the stored name before comparing. */
  readonly stripAmpersand?: boolean;
  /** Fold only the stored name; the argument is compared as given. */
  readonly foldStoredOnly?: boolean;
}

function lookup(source: HasStores, name: string, spec: LookupSpec): IRStore | undefined {
  const fold: (s: string) => string =
    spec.fold === "lower" ? (s) => s.toLowerCase() : spec.fold === "upper" ? (s) => s.toUpperCase() : (s) => s;
  const want = spec.foldStoredOnly === true ? name : fold(name);
  for (const s of source.stores) {
    if (spec.scope === "user" && s.isSystem) continue;
    if (spec.scope === "system" && !s.isSystem) continue;
    const stored = spec.stripAmpersand === true ? s.name.replace(/^&/, "") : s.name;
    if (fold(stored) === want) return s;
  }
  return undefined;
}

/** Exact, case-sensitive name match across user and system stores. */
export function findStoreExact(source: HasStores, name: string): IRStore | undefined {
  return lookup(source, name, { fold: "exact", scope: "any" });
}

/** Case-insensitive (lower-cased) match over user stores only. */
export function findUserStoreIgnoringCase(source: HasStores, name: string): IRStore | undefined {
  return lookup(source, name, { fold: "lower", scope: "user" });
}

/** Case-insensitive (lower-cased) match over the stores whose `isSystem` equals `isSystem`. */
export function findStoreOfKindIgnoringCase(
  source: HasStores,
  name: string,
  isSystem: boolean,
): IRStore | undefined {
  return lookup(source, name, { fold: "lower", scope: isSystem ? "system" : "user" });
}

/** Case-insensitive (upper-cased) match over system stores only. */
export function findSystemStoreIgnoringCase(source: HasStores, name: string): IRStore | undefined {
  return lookup(source, name, { fold: "upper", scope: "system" });
}

/** As {@link findSystemStoreIgnoringCase}, ignoring one leading `&` on the stored name. */
export function findSystemStoreIgnoringCaseAndAmpersand(
  source: HasStores,
  name: string,
): IRStore | undefined {
  return lookup(source, name, { fold: "upper", scope: "system", stripAmpersand: true });
}

/**
 * System store whose upper-cased name equals `upperName`. The argument is not
 * folded, so a caller passing a non-uppercase name never matches.
 */
export function findSystemStoreByUppercaseName(
  source: HasStores,
  upperName: string,
): IRStore | undefined {
  return lookup(source, upperName, { fold: "upper", scope: "system", foldStoredOnly: true });
}
