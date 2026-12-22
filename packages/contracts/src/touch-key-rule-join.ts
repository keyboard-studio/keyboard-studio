// touch-key-rule-join — the canonical join between a touch layout's keys and the `.kmn` rules
// keyed on them (spec 063 FR-001…FR-004,
// specs/063-touch-key-editor/contracts/touch-key-rule-join.md).
//
// Why this primitive exists: a `T_XXXX` touch key has no intrinsic output. It produces only via a
// `.kmn` rule keyed on it. The repo's two producibility calculations each know one half of that
// relation and never meet, so one over-credits and the other under-credits the same keyboard:
//   - `buildProducedSet` walks rules and credits everything they emit — including a rule keyed on
//     an id no key carries, which nothing can actually type.
//   - `computeTouchCoverage` walks the layout and credits keycaps and `U_` ids — so a `T_0300`
//     key labelled `◌̀`, whose output lives entirely in a rule, reads as producing nothing.
// This module is the missing relation. It is deliberately a *primitive*: it classifies and
// indexes, and takes no position on what any consumer should do with the result. The per-consumer
// view assignments are normative and live in §4.4 of the contract and in
// `ir/reachableProducedSet.ts`'s header.
//
// Why it lives in contracts: placement is forced, not stylistic. `@keymanapp/keyboard-lint` must
// use it and cannot import engine (dependency-cruiser's `lint-not-to-engine` rule, spec §10);
// `buildProducedSet` and `computeTouchCoverage` set the same precedent. Two deliberate
// consequences:
//   - Modifiers are returned RAW, not canonical. The modifier-combo vocabulary (chirality
//     unification, the NCAPS case-pair fold) lives in engine; duplicating it here would create a
//     second source of truth for a convention that has already gone stale once. Engine callers
//     canonicalize themselves; see `TouchKeyRuleBinding.modifiers`.
//   - Production is collected ONLY through `collectFromElements`, the walk `buildProducedSet`
//     itself uses, so store expansion, NFC run-merging and the control-character filters cannot
//     drift between the two.
//
// Pure, browser-safe, no I/O.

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

// Normalize a key id for joining: upper-case. This matches what the compiler does — the join must
// find the rule the compiler will find. The case-insensitivity has two distinct sources: an
// unknown/custom name (`T_…`, `U_…`) is interned into the VKDictionary case-insensitively
// (`Compiler.cpp`'s `GetVKCode`/`BuildVKDictionary`), while a `K_` name resolves against a
// compiled-in keyword table (`VKeyNames` / `KeymanWebTouchStandardKeyNames` /
// `KMWAdditionalKeyNames`), not the interning path. Upper-casing is correct for both.
//
// Every as-written spelling is retained in `TouchKeyRuleIndex.spellings`: a key whose layout id
// and rule id differ only by case JOINS here (correct for our arithmetic) while staying
// REPORTABLE, since Keyman Developer's validator compares case-sensitively and warns on a file
// our compile accepts. That asymmetry is the entire reason the case hint exists.
export function normalizeTouchKeyId(id: string): NormalizedTouchKeyId {
  return id.toUpperCase();
}

function hasPrefix(id: string, prefixes: readonly string[]): boolean {
  const upper = normalizeTouchKeyId(id);
  return prefixes.some((prefix) => upper.startsWith(prefix));
}

/**
 * True for the `T_`, `U_` and `K_` ids the join indexes. Including `K_` is the larger win, not an
 * afterthought: `sil_cameroon_qwerty.kmn` carries `+ [K_QUOTE] > U+0300` under a `◌̀` keycap — the
 * identical under-credit shape as `T_0300`, and equally invisible before the join.
 */
export function isJoinableKeyId(id: string): boolean {
  return hasPrefix(id, ["T_", "U_", "K_"]);
}

/** True for a custom (non-`K_`) key id — the 0x092-parity dead-key scope. */
export function isCustomTouchKeyId(id: string): boolean {
  return hasPrefix(id, ["T_", "U_"]);
}

/**
 * True when `id` is an identifier `kmcmplib` accepts for a touch-layout key id (spec 063 FR-040's
 * `0x05A`, `ERROR_TouchLayoutInvalidIdentifier`): a leading letter or underscore followed by word
 * characters, the same shape `KMN_IDENT` enforces elsewhere in the codec.
 *
 * ONE grammar, two very different consumers, which is why it lives here rather than beside either:
 *   - imported content — `checkTouchLayoutIdentifiers` (engine's `layer-a-prime.ts`, T043) reports
 *     every existing id the compiler would reject, as a Layer A′ import-fidelity *finding*;
 *   - author input — `checkKeyEditRejections` (engine's `keyEditOps.ts`, T118) *refuses the
 *     mutation* and emits no finding, because the invalid state never comes into existence (FR-045).
 * FR-040 requires both to agree on what "invalid" means; a second copy in the edit path is exactly
 * the drift this predicate prevents.
 */
export function isValidTouchKeyIdentifier(id: string): boolean {
  return id.length > 0 && /^[A-Za-z_][A-Za-z0-9_]*$/.test(id);
}

/**
 * What a rule keyed on a touch key actually does. Only `produces` credits production. The other
 * four all mean "this key is WIRED" — equally important, because it is what keeps
 * `+ [T_CAM] > nul` from being reported as a dead key.
 */
export type TouchKeyRuleRole =
  /** Emits characters. */
  | "produces"
  /** `> context` — re-emits the pre-context; produces nothing. */
  | "guard"
  /** `> nul`, or an empty output. */
  | "suppresses"
  /** Only useGroup / deadkey / beep — wired, produces nothing. */
  | "transitions"
  /** Unclassifiable raw output — wired, production unknown. */
  | "opaque";

// `context`, `context(1)` and `context(N)` for N >= 2 all re-emit context exactly as the bare
// spelling does and produce nothing, so they classify as a guard rather than falling through to
// `opaque` (which would silently demote Cameroon-style guards and take the dead-key check's
// downgrade path with them).
const WIRING_KINDS = ["useGroup", "deadkey", "namedDeadkey", "beep"];
const OPAQUE_KINDS = ["raw", "layer", "set", "save", "reset", "call", "return"];

/**
 * Role of a rule's output, tested in this FIXED order (the order is the specification, not an
 * implementation detail): empty or lone `nul` → suppresses; lone `context`/`context(N)` → guard;
 * all wiring → transitions; any opaque element → opaque; otherwise produces.
 *
 * This is what makes Cameroon's guard-first idiom correct WITHOUT special-casing the store name:
 *
 *     any(diablock) + [T_0300] > context     → guard,    produces nothing
 *     + [T_0300] > U+0300                    → produces, U+0300
 *
 * A typed `layer` and the option-store / call statements were raw elements or whole-rule
 * fragments before they were typed; they still classify as opaque.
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
  /** Id exactly as spelled in the `.kmn` (case preserved) — feeds the case diagnostic. */
  readonly keyIdAsWritten: string;
  /**
   * Modifier words from the vkey element: uppercased, deduped, sorted. NOT chirality-unified and
   * NOT narrowed to `ModifierToken`: the canonical combo vocabulary lives in engine, which
   * contracts cannot import (see the header). Callers needing canonical combos must canonicalize
   * these themselves. If they are ever needed *inside* contracts, the clean fix is a pure move of
   * the combo module into contracts, re-exported from its engine home — a separate mechanical
   * change, not something to approximate here.
   */
  readonly modifiers: readonly string[];
  readonly role: TouchKeyRuleRole;
  /** NFC, one code point per entry. Non-empty only when `role === "produces"`. */
  readonly produced: readonly string[];
  /**
   * Verbatim leading char-run, unsplit: `T_FCFA` → `"FCFA"`. Absent when the output is
   * store-driven: such a key has no single keycap string, and the coverage consumer needs to KNOW
   * that rather than guess at one. Computed separately from `produced` (the per-codepoint,
   * store-expanded, run-merged set) because this is the literal text a keycap could show.
   */
  readonly producedText?: string;
  /** True when the context carries pre-context beyond the struck key (a `nul`, a head `if()` guard, pre-context, or extra keystroke elements). */
  readonly contextGuarded: boolean;
  /** Stores this rule reads from, in first-seen order. */
  readonly storeRefs?: readonly string[];
}

export interface TouchKeyRuleIndex {
  /** Every binding, grouped by normalized struck-key id. */
  readonly byId: ReadonlyMap<NormalizedTouchKeyId, readonly TouchKeyRuleBinding[]>;
  /** As-written spellings per normalized id, in first-seen order. */
  readonly spellings: ReadonlyMap<NormalizedTouchKeyId, readonly string[]>;
  /** Ids with at least one binding that produces something. */
  readonly producingIds: ReadonlySet<NormalizedTouchKeyId>;
  /**
   * `ir.raw.length`. Consumers MUST degrade when this is above zero: an opaque fragment can hold a
   * rule for any key, so the join cannot prove a key is unwired or that an equivalent rule does
   * not already exist. Whole-IR scope, not per-group: a fragment's group attribution is precisely
   * what the codec failed to recover when it fell back to `RawKmnFragment`.
   */
  readonly opaqueFragmentCount: number;
}

export interface BuildTouchKeyRuleIndexOptions {
  /** Include U+0020 in `produced`. Default false, matching `buildProducedSet`. */
  readonly includeSpace?: boolean;
  /** Index only `T_`/`U_` ids, skipping `K_`. For the 0x092-parity dead-key check. */
  readonly customIdsOnly?: boolean;
}

// The leading run of literal `char` output elements, verbatim; `undefined` when the output leads
// with anything else — most importantly when it is store-driven (`index()` / `outs()`), where there
// is no single keycap string to show.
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

// Key-position any() expansion (spec 104 foundation gap): a struck key may arrive through a
// key-position `any(store)` instead of a literal vkey — the fv_ fan shape:
//     store(fanHkeys) [T_H] [T_HI] [T_HU]
//     store(fanH) "ᐸᐱᐲ"
//     + any(fanHkeys) > index(fanH,1)
// Real KeymanWeb produces ᐸ/ᐱ/ᐲ from the T_H/T_HI/T_HU touch keys, but a join that only indexes
// literal vkeys sees no rule for them: the spec 104 resolver reports production `none`, coverage
// under-credits, diagnostics can call the keys dead, and carve of a fan character silently no-ops.
//
// Resolution is positional, which is the fan semantics: when the struck key matched the
// `itemIndex`-th item of the key store, an output `index(outStore, n)` whose `n` is the struck
// `any()`'s context position yields the `itemIndex`-th item of `outStore`. Every other element is
// deterministic per key and passes through unchanged (a literal output applies to every expanded
// key; `outs()` expands its store as the shared walk already does). An `index()` at any other
// offset (a pre-context position, most often) is undeterminable for the key and contributes
// NOTHING rather than the whole store: inventing the aligned output would over-credit exactly as
// the pre-expansion join under-credited. The binding still stands (the key is wired), with only
// the determinable outputs in `produced`. A vkey/any item in an output store is likewise not a
// determinable output.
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

// The struck key(s) of a rule: its keystroke vkey, or each vkey item of a key-position `any()`.
// Only the keystroke counts: an `any()` in pre-context is a condition, never the struck key, and
// never expands. The keystroke is the element after the `+` separator (or the last element when
// there is none), only in a `using keys` group; the separator is never an element of any part.
function struckKeys(rule: IRRule, group: RuleGroupLike, storeMap: Map<string, IRStore>): Struck[] {
  const keystroke: ContextElement | undefined = ruleKeystroke(rule, group);
  if (keystroke?.kind === "vkey") {
    const words = keystroke.modifiers.map((word) => word.trim().toUpperCase()).filter(Boolean);
    return [
      { name: keystroke.name, modifiers: [...new Set(words)].sort(), output: rule.output, storeDriven: false },
    ];
  }
  // Store items that are characters match typed context, not struck keys, and never expand; a
  // missing store expands nothing.
  if (keystroke?.kind !== "any") return [];
  // 1-based offset of the keystroke over `[nul?, ...conditions, ...preContext, keystroke]` — the
  // offset an output `index(store, n)` uses to refer to it (as `elementAtOffset` resolves). The
  // synthetic `+` separator is not a Keyman context element and does not count; every other
  // element (including an `if()` guard, per spec 103) does.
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
 * Build the touch key ↔ rule index for a keyboard: one pass over every rule of every group, indexed
 * by its struck key (the keystroke vkey, or each vkey item of a key-position `any(store)`). Rules
 * whose struck key is out of scope (no vkey and no key-position `any()`, or an id outside the
 * indexed prefixes) are skipped silently — this is an index, not a validator.
 *
 * Opaque fragments are NOT walked for bindings: a fragment by definition has no recoverable struck
 * key. Their existence is reported through {@link TouchKeyRuleIndex.opaqueFragmentCount} so every
 * consumer can degrade instead of trusting an index that cannot see inside them.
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
        // Production is collected ONLY through the shared walk (a fresh collector per binding) —
        // which is why `collectFromElements` is exported. Anything else would fork store
        // expansion, NFC run-merging and the control-character filters away from `buildProducedSet`.
        const produced = new Set<string>();
        if (produces) collectFromElements(struck.output, storeMap, produced, includeSpace);
        if (produced.size > 0) producingIds.add(id);
        // An aligned index() makes the output store-driven for this key, so there is no single
        // keycap string; a purely literal output keeps its verbatim leading run.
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

// Convenience readers, so consumers do not each re-implement the same lookups.

/** Every binding for a key id, or an empty array. Case-insensitive. */
export function bindingsForKeyId(
  index: TouchKeyRuleIndex,
  keyId: string,
): readonly TouchKeyRuleBinding[] {
  return index.byId.get(normalizeTouchKeyId(keyId)) ?? [];
}

/**
 * The characters a key's PRODUCING bindings emit, deduped. This is the credit touch coverage adds.
 * Guard, suppresses, transitions and opaque bindings contribute nothing by construction
 * (`produced` is empty for all four), so a caller cannot accidentally credit a guard rule's
 * re-emitted context as production.
 */
export function producedByKeyId(index: TouchKeyRuleIndex, keyId: string): readonly string[] {
  return [...new Set(bindingsForKeyId(index, keyId).flatMap((binding) => binding.produced))];
}

/**
 * True when a key has at least one binding of ANY role — i.e. it is wired. This, not
 * `producingIds`, is the dead-key question: a key whose only bindings are
 * guard/suppresses/transitions/opaque is wired; only *zero bindings at all* means dead.
 */
export function hasAnyBinding(index: TouchKeyRuleIndex, keyId: string): boolean {
  return bindingsForKeyId(index, keyId).length > 0;
}
