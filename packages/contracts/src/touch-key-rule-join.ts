// The canonical join between a touch layout's keys and the `.kmn` rules keyed on them (spec 063
// FR-001…FR-004, specs/063-touch-key-editor/contracts/touch-key-rule-join.md). The per-consumer
// view assignments are normative and live in §4.4 of the contract and in
// `ir/reachableProducedSet.ts`'s header.
// It lives in contracts because `@keymanapp/keyboard-lint` must use it and cannot import engine
// (dependency-cruiser's `lint-not-to-engine` rule, spec §10).

import type {
  ContextElement,
  IRRule,
  IRStore,
  KeyboardIR,
  OutputElement,
} from "./keyboard-ir.js";
import { collectFromElements } from "./ir/producedSet.js";
import {
  ruleConditions,
  ruleContextElements,
  ruleExtraKeystrokeElements,
  ruleHasNulContext,
  ruleKeystroke,
  rulePreContext,
} from "./rule-shape.js";
import type { RuleGroupLike } from "./rule-shape.js";

/** Upper-cased key id — the kmcmplib interning/lookup key. */
export type NormalizedTouchKeyId = string;

// Upper-casing matches the compiler for both custom ids (VKDictionary interning) and `K_`
// names (keyword table). As-written spellings are kept in `TouchKeyRuleIndex.spellings`
// because Keyman Developer's validator compares case-sensitively.
export function normalizeTouchKeyId(id: string): NormalizedTouchKeyId {
  return id.toUpperCase();
}

function hasPrefix(id: string, prefixes: readonly string[]): boolean {
  const upper = normalizeTouchKeyId(id);
  return prefixes.some((prefix) => upper.startsWith(prefix));
}

/** True for the `T_`, `U_` and `K_` ids the join indexes. */
export function isJoinableKeyId(id: string): boolean {
  return hasPrefix(id, ["T_", "U_", "K_"]);
}

/** True for a custom (non-`K_`) key id — the 0x092-parity dead-key scope. */
export function isCustomTouchKeyId(id: string): boolean {
  return hasPrefix(id, ["T_", "U_"]);
}

/**
 * True when `id` is an identifier the compiler will accept (spec 063 FR-040's `0x05A`).
 * FR-040 requires the Layer A′ import finding and the key-edit rejection (FR-045) to agree
 * on what "invalid" means, so both read this one grammar.
 */
export function isValidTouchKeyIdentifier(id: string): boolean {
  return id.length > 0 && /^[A-Za-z_][A-Za-z0-9_]*$/.test(id);
}

/** Only `produces` credits production; the other four still mean the key is wired. */
export type TouchKeyRuleRole =
  | "produces"
  /** `> context` — re-emits the pre-context; produces nothing. */
  | "guard"
  /** `> nul`, or an empty output. */
  | "suppresses"
  /** Only useGroup / deadkey / beep. */
  | "transitions"
  /** Unclassifiable output — production unknown. */
  | "opaque";

const WIRING_KINDS = ["useGroup", "deadkey", "namedDeadkey", "beep"];
const OPAQUE_KINDS = ["raw", "layer", "set", "save", "reset", "call", "return"];

/**
 * Role of a rule's output, tested in this fixed order: empty or lone `nul` → suppresses; lone
 * `context`/`context(N)` → guard; all wiring → transitions; any opaque element → opaque;
 * otherwise produces.
 */
export function classifyTouchRuleRole(output: readonly { kind: string; text?: string }[]): TouchKeyRuleRole {
  if (output.length === 0) return "suppresses";
  const only = output.length === 1 ? output[0] : undefined;
  if (only !== undefined) {
    // 076 FR-004: the codec now types `nul` / `context` / `context(N)` in output position
    // instead of leaving them raw; both spellings classify alike.
    const text = only.kind === "raw" ? (only.text?.trim() ?? "") : undefined;
    if (only.kind === "nul" || (text !== undefined && /^nul$/i.test(text))) return "suppresses";
    if (only.kind === "context" || (text !== undefined && /^context(?:\(\s*\d+\s*\))?$/i.test(text))) {
      return "guard";
    }
  }
  if (output.every((el) => WIRING_KINDS.includes(el.kind))) return "transitions";
  return output.some((el) => OPAQUE_KINDS.includes(el.kind)) ? "opaque" : "produces";
}

export interface TouchKeyRuleBinding {
  readonly ruleNodeId: string;
  readonly groupName: string;
  readonly usingKeys: boolean;
  /** Id as spelled in the `.kmn` (case preserved). */
  readonly keyIdAsWritten: string;
  /** Raw modifier words: uppercased, deduped, sorted — not chirality-unified (that lives in engine). */
  readonly modifiers: readonly string[];
  readonly role: TouchKeyRuleRole;
  /** NFC, one code point per entry. Non-empty only when `role === "produces"`. */
  readonly produced: readonly string[];
  /** Verbatim leading char run (`T_FCFA` → `"FCFA"`); absent when the output is store-driven. */
  readonly producedText?: string;
  /** True when the rule only fires in some context beyond the struck key. */
  readonly contextGuarded: boolean;
  /** Stores this rule reads from, in first-seen order. */
  readonly storeRefs?: readonly string[];
}

export interface TouchKeyRuleIndex {
  readonly byId: ReadonlyMap<NormalizedTouchKeyId, readonly TouchKeyRuleBinding[]>;
  /** As-written spellings per normalized id, in first-seen order. */
  readonly spellings: ReadonlyMap<NormalizedTouchKeyId, readonly string[]>;
  /** Ids with at least one binding that produces something. */
  readonly producingIds: ReadonlySet<NormalizedTouchKeyId>;
  /** `ir.raw.length`. Above zero consumers must degrade: a fragment may hold a rule for any key. */
  readonly opaqueFragmentCount: number;
}

export interface BuildTouchKeyRuleIndexOptions {
  /** Include U+0020 in `produced`. Default false, matching `buildProducedSet`. */
  readonly includeSpace?: boolean;
  /** Index only `T_`/`U_` ids, skipping `K_`. For the 0x092-parity dead-key check. */
  readonly customIdsOnly?: boolean;
}

function leadingCharRun(output: readonly OutputElement[]): string | undefined {
  let text = "";
  for (const el of output) {
    if (el.kind !== "char") break;
    text += el.value;
  }
  return text === "" ? undefined : text;
}

function storeRefsOf(rule: IRRule): string[] {
  const refs = new Set<string>();
  for (const el of ruleContextElements(rule)) {
    if (el.kind === "any" || el.kind === "notany" || el.kind === "index") refs.add(el.storeRef);
  }
  for (const el of rule.output) {
    if (el.kind === "index" || el.kind === "outs") refs.add(el.storeRef);
  }
  return [...refs];
}

// Key-position any() expansion (spec 104 foundation gap): `+ any(keys) > index(chars,1)` strikes
// each vkey item of `keys`; without it the spec 104 resolver reports production `none` for them.
// An output `index()` at the struck `any()`'s offset resolves to the same-position item of its
// store; an `index()` at any other offset is undeterminable for the key and contributes nothing
// (rather than the whole store).
function alignOutput(
  output: readonly OutputElement[],
  itemIndex: number,
  struckOffset: number,
  storeMap: Map<string, IRStore>,
): OutputElement[] {
  return output.flatMap((el): OutputElement[] => {
    if (el.kind !== "index") return [el];
    const item = el.offset === struckOffset ? storeMap.get(el.storeRef)?.items[itemIndex] : undefined;
    if (item?.kind === "char") return [{ kind: "char", value: item.value }];
    if (item?.kind === "deadkey") return [{ kind: "deadkey", id: item.id }];
    if (item?.kind === "namedDeadkey") return [{ kind: "namedDeadkey", name: item.name }];
    return [];
  });
}

interface Struck {
  name: string;
  modifiers: readonly string[];
  /** The output this key sees, with fan `index()` elements resolved. */
  output: readonly OutputElement[];
  storeDriven: boolean;
}

function struckKeys(rule: IRRule, group: RuleGroupLike, storeMap: Map<string, IRStore>): Struck[] {
  const keystroke: ContextElement | undefined = ruleKeystroke(rule, group);
  if (keystroke?.kind === "vkey") {
    const words = keystroke.modifiers.map((word) => word.trim().toUpperCase()).filter(Boolean);
    return [
      { name: keystroke.name, modifiers: [...new Set(words)].sort(), output: rule.output, storeDriven: false },
    ];
  }
  if (keystroke?.kind !== "any") return [];
  // 1-based offset of the keystroke over `[nul?, ...conditions, ...preContext, keystroke]`; the
  // `+` separator does not count, every other element (including an `if()` guard, per spec 103) does.
  const offset =
    Number(ruleHasNulContext(rule)) + ruleConditions(rule).length + rulePreContext(rule, group).length + 1;
  const storeDriven = rule.output.some((el) => el.kind === "index" && el.offset === offset);
  const struck: Struck[] = [];
  (storeMap.get(keystroke.storeRef)?.items ?? []).forEach((item, itemIndex) => {
    if (item.kind !== "vkey") return;
    struck.push({
      name: item.name,
      modifiers: [],
      output: alignOutput(rule.output, itemIndex, offset, storeMap),
      storeDriven,
    });
  });
  return struck;
}

/**
 * Index every rule by its struck key: the keystroke vkey, or each vkey item of a key-position
 * `any(store)`. Opaque fragments are not walked, only counted in `opaqueFragmentCount`.
 */
export function buildTouchKeyRuleIndex(
  ir: KeyboardIR,
  options: BuildTouchKeyRuleIndexOptions = {},
): TouchKeyRuleIndex {
  const includeSpace = options.includeSpace === true;
  const inScope = options.customIdsOnly === true ? isCustomTouchKeyId : isJoinableKeyId;
  const storeMap = new Map<string, IRStore>(ir.stores.map((store) => [store.name, store]));
  const byId = new Map<NormalizedTouchKeyId, TouchKeyRuleBinding[]>();
  const spellings = new Map<NormalizedTouchKeyId, string[]>();
  const producingIds = new Set<NormalizedTouchKeyId>();

  for (const group of ir.groups) {
    for (const rule of group.rules) {
      const role = classifyTouchRuleRole(rule.output);
      const produces = role === "produces";
      const storeRefs = storeRefsOf(rule);
      const contextGuarded =
        ruleHasNulContext(rule) ||
        ruleConditions(rule).length > 0 ||
        rulePreContext(rule, group).length > 0 ||
        ruleExtraKeystrokeElements(rule, group).length > 0;

      for (const struck of struckKeys(rule, group, storeMap)) {
        if (!inScope(struck.name)) continue;
        const id = normalizeTouchKeyId(struck.name);
        // Production goes only through the walk `buildProducedSet` uses, so the two cannot drift.
        const produced = new Set<string>();
        if (produces) collectFromElements(struck.output, storeMap, produced, includeSpace);
        if (produced.size > 0) producingIds.add(id);
        const producedText = produces && !struck.storeDriven ? leadingCharRun(rule.output) : undefined;

        const binding: TouchKeyRuleBinding = {
          ruleNodeId: rule.nodeId,
          groupName: group.name,
          usingKeys: group.usingKeys,
          keyIdAsWritten: struck.name,
          modifiers: struck.modifiers,
          role,
          produced: [...produced],
          ...(producedText !== undefined ? { producedText } : {}),
          contextGuarded,
          ...(storeRefs.length > 0 ? { storeRefs } : {}),
        };
        const bindings = byId.get(id) ?? [];
        byId.set(id, bindings);
        bindings.push(binding);
        const seen = spellings.get(id) ?? [];
        spellings.set(id, seen);
        if (!seen.includes(struck.name)) seen.push(struck.name);
      }
    }
  }
  return { byId, spellings, producingIds, opaqueFragmentCount: ir.raw.length };
}

/** Case-insensitive; `[]` for an unbound key. */
export function bindingsForKeyId(
  index: TouchKeyRuleIndex,
  keyId: string,
): readonly TouchKeyRuleBinding[] {
  return index.byId.get(normalizeTouchKeyId(keyId)) ?? [];
}

/** Deduped characters the key's bindings produce (empty for non-`produces` roles). */
export function producedByKeyId(index: TouchKeyRuleIndex, keyId: string): readonly string[] {
  return [...new Set(bindingsForKeyId(index, keyId).flatMap((binding) => binding.produced))];
}

/** True when the key is wired: it has a binding of any role. */
export function hasAnyBinding(index: TouchKeyRuleIndex, keyId: string): boolean {
  return bindingsForKeyId(index, keyId).length > 0;
}
