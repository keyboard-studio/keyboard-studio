// touchProduction — the ONE production resolver (spec 104 FR-003) and the key-id destination
// decision (FR-005/FR-010).
//
// Normative sources: specs/104-touch-key-id-criteria/contracts/key-id-criteria.md §1 (the
// resolver) and §2 (the decision table), and data-model.md §1. Where this module and those
// documents differ in substance, the documents win and this module is the defect.
//
// Every consumer named in FR-003 (coverage, enumeration, carve, placement replay, propagation,
// scaffolder, the proposer inherit gate, diagnostics) takes production from here. It is built
// ON the spec 063 rule-join (`buildTouchKeyRuleIndex`). Readings of §1 pinned here:
//   - Producing binding. §1's "producing" is the join's `produces` role PLUS a `transitions`
//     binding whose rule emits a deadkey (§1's record has a `deadkey(name)` output kind for
//     them). useGroup-only and beep-only transitions remain non-producing.
//   - Ruled U_ fall-through. For a decodable `U_` id the keystrokes no rule matches fall
//     through to the U_ decode (§1: "its U_ decode is the production only for keystrokes no
//     rule matches"), appended as an entry marked `viaFallback: true`.
//   - State matching is RAW: binding modifier words are the join's upper-cased words (the
//     canonical vocabulary lives in engine). CAPS/CAPITAL/NCAPS are Lstate words matched
//     against `TouchKeyState.caps`; a binding naming none is not Lstate-gated.
//
// `decideKeyIdForm` is contracts §2 as a pure function: first matching arm wins, tested
// against the key's full role set (FR-006).

import type { KeyboardIR, OutputElement, TouchKeyIR } from "./keyboard-ir.js";
import { listDeadkeys } from "./ir/deadkeys.js";
import { US_BASE_LAYOUT } from "./ir/usBaseLayout.js";
import { decodeUnicodeKeyId, isSpacerKeyClass } from "./touch-key-ids.js";
import { ruleLhsKind } from "./rule-shape.js";
import { bindingsForKeyId } from "./touch-key-rule-join.js";
import type { TouchKeyRuleBinding, TouchKeyRuleIndex } from "./touch-key-rule-join.js";

// The production record (contracts §1 / data-model.md §1)

/** The six §1 sources. */
export type TouchProductionSource =
  | "rule"
  | "u-decode"
  | "k-fallback"
  | "emulation"
  | "none"
  | "unclassified";

export type TouchProductionOutput =
  | { readonly kind: "text"; readonly text: string }
  | { readonly kind: "deadkey"; readonly name: string }
  | { readonly kind: "layerSwitch"; readonly layerId: string }
  | { readonly kind: "none" }
  | { readonly kind: "unknown" };

export interface TouchProductionEntry {
  readonly output: TouchProductionOutput;
  /**
   * Context this production holds under. `"otherwise"` marks the default a guard carve-out
   * excepts from; `"no rule matches"` marks the ruled-U_ decode fall-through.
   */
  readonly condition?: string;
  /** Set only on a ruled `U_` key's decode fall-through entry. */
  readonly viaFallback?: true;
}

export interface TouchKeyProduction {
  readonly productions: readonly TouchProductionEntry[];
  readonly source: TouchProductionSource;
  /** True when production depends on context: consumers must handle the whole set. */
  readonly contextConditional: boolean;
  /** Node ids of all bindings of this id in this state, any role. */
  readonly ruleRefs: readonly string[];
  // False in exactly one case (data-model.md §1): presumptive u-decode (a `nomatch` rule exists,
  // or any rule binds the id). Caps-state K_ fallback is certain since the T022 probe
  // (contracts §5).
  readonly fallbackCertain: boolean;
}

/**
 * The modifier state a layer's name encodes (FR-001). `modifiers` are raw upper-case words in
 * the join's vocabulary, caps-family words excluded.
 */
export interface TouchKeyState {
  readonly modifiers: readonly string[];
  /** True on a caps layer (CAPITAL Lstate). */
  readonly caps?: boolean;
}

export interface ResolveTouchProductionInputs {
  readonly ir: KeyboardIR;
  readonly ruleIndex: TouchKeyRuleIndex;
}

// FR-001: the layer name IS the modifier state on touch. Mirrors the substring grammar of
// KeymanWeb's `Codes.getModifierState` + `Codes.getStateFromLayer`: chiral words win over the
// generic `ctrl`/`alt`.
export function touchKeyStateFromLayerId(layerId: string): TouchKeyState {
  const id = layerId.toLowerCase();
  const modifiers = id.includes("shift") ? ["SHIFT"] : [];
  for (const [word, left, right] of [
    ["ctrl", "LCTRL", "RCTRL"],
    ["alt", "LALT", "RALT"],
  ] as const) {
    const chiral: string[] = [];
    if (id.includes(`left${word}`)) chiral.push(left);
    if (id.includes(`right${word}`)) chiral.push(right);
    if (chiral.length === 0 && id.includes(word)) chiral.push(word.toUpperCase());
    modifiers.push(...chiral);
  }
  return { modifiers, caps: id.includes("caps") };
}

function sortedWords(words: readonly string[]): string[] {
  return [...new Set(words.map((word) => word.trim().toUpperCase()).filter(Boolean))].sort();
}

function appliesInState(binding: TouchKeyRuleBinding, state: TouchKeyState): boolean {
  const words = sortedWords(binding.modifiers);
  const wantsCaps = words.includes("CAPS") || words.includes("CAPITAL");
  const plain = words.filter((word) => word !== "CAPS" && word !== "CAPITAL" && word !== "NCAPS");
  const stateWords = sortedWords(state.modifiers);
  const caps = state.caps === true;
  return (
    plain.length === stateWords.length &&
    plain.every((word, i) => word === stateWords[i]) &&
    (!wantsCaps || caps) &&
    !(words.includes("NCAPS") && caps)
  );
}

function guardCondition(binding: TouchKeyRuleBinding): string {
  return binding.storeRefs?.length
    ? `context: any(${binding.storeRefs.join(", ")})`
    : "guarded context";
}

type Outputs = readonly OutputElement[];

// Deadkey outputs of a `transitions` binding's rule; the join's binding keeps no output elements.
function deadkeyOutputs(binding: TouchKeyRuleBinding, maps: IrMaps): TouchProductionOutput[] {
  const outputs: TouchProductionOutput[] = [];
  if (binding.role !== "transitions") return outputs;
  for (const el of maps.outputByNodeId.get(binding.ruleNodeId) ?? []) {
    if (el.kind === "namedDeadkey") outputs.push({ kind: "deadkey", name: el.name });
    else if (el.kind === "deadkey") {
      outputs.push({ kind: "deadkey", name: maps.deadkeyNames.get(el.id) ?? `deadkey(${el.id})` });
    }
  }
  return outputs;
}

// A store-driven `produces` binding has no single string: one output per alternative character.
function bindingOutputs(binding: TouchKeyRuleBinding, maps: IrMaps): TouchProductionOutput[] {
  if (binding.role !== "produces") return deadkeyOutputs(binding, maps);
  const texts: readonly string[] =
    binding.producedText !== undefined ? [binding.producedText] : binding.produced;
  return texts.map((text): TouchProductionOutput => ({ kind: "text", text }));
}

// Engine-defined special-function K_ ids produce through KMW's emulation / command / numpad
// handling, not through rules or the base table (contracts §1). Deliberately conservative.
const EMULATION_KEY_IDS = ["K_BKSP", "K_ENTER", "K_TAB", "K_LOPT", "K_ROPT"];

export function isEmulationKeyId(id: string): boolean {
  const upper = id.toUpperCase();
  return EMULATION_KEY_IDS.includes(upper) || upper.startsWith("K_NP");
}

interface IrMaps {
  readonly outputByNodeId: ReadonlyMap<string, Outputs>;
  readonly deadkeyNames: ReadonlyMap<number, string>;
}

// Memoised per IR object (plan.md Performance Goals: the resolver must stay linear in
// rules-per-key). Sound because a KeyboardIR is immutable once built: every edit makes a new IR.
const irMapsCache = new WeakMap<KeyboardIR, IrMaps>();

function irMapsFor(ir: KeyboardIR): IrMaps {
  let maps = irMapsCache.get(ir);
  if (maps === undefined) {
    const outputByNodeId = new Map<string, Outputs>();
    // A partial IR built for inspection may lack `groups`.
    for (const group of ir.groups ?? []) {
      for (const rule of group.rules) outputByNodeId.set(rule.nodeId, rule.output);
    }
    const deadkeyNames = new Map<number, string>();
    for (const { id, name } of listDeadkeys(ir)) {
      if (id !== null && name !== undefined) deadkeyNames.set(id, name);
    }
    maps = { outputByNodeId, deadkeyNames };
    irMapsCache.set(ir, maps);
  }
  return maps;
}

/**
 * What one key occurrence produces in one layer-state. Order (contracts §1): rules first for
 * every id family, then the family fallback (U_ decode; the US base table for K_ in state 0 /
 * SHIFT), then the key's own layer switch (which also rides along a rule or fallback
 * production), spacer class, emulation, and nothing.
 */
export function resolveTouchProduction(
  inputs: ResolveTouchProductionInputs,
  key: TouchKeyIR,
  state: TouchKeyState,
): TouchKeyProduction {
  const { ir, ruleIndex } = inputs;
  const upperId = key.id.toUpperCase();
  const family = ["K_", "T_", "U_"].find((prefix) => upperId.startsWith(prefix));
  let ruleRefs: string[] = [];
  const record = (
    source: TouchProductionSource,
    productions: TouchProductionEntry[],
    fallbackCertain = true,
  ): TouchKeyProduction => ({ productions, source, contextConditional: false, ruleRefs, fallbackCertain });

  // Unclassified: no criterion may consume this production (data-model.md §1).
  if (family === undefined) return record("unclassified", [{ output: { kind: "unknown" } }]);

  const allBindings = bindingsForKeyId(ruleIndex, key.id);
  const applicable = allBindings.filter((binding) => appliesInState(binding, state));
  ruleRefs = applicable.map((binding) => binding.ruleNodeId);
  const maps = irMapsFor(ir);
  const layerSwitch: TouchProductionEntry[] = key.nextlayer
    ? [{ output: { kind: "layerSwitch", layerId: key.nextlayer } }]
    : [];
  const decoded = family === "U_" ? decodeUnicodeKeyId(upperId) : undefined;

  // 1. Rules first: any production-bearing binding applicable in this state.
  const entries: TouchProductionEntry[] = [];
  let producing = 0;
  for (const binding of applicable) {
    const outputs = bindingOutputs(binding, maps);
    if (binding.role !== "produces" && outputs.length === 0) continue;
    producing++;
    for (const output of outputs) {
      entries.push(binding.contextGuarded ? { output, condition: guardCondition(binding) } : { output });
    }
  }
  if (producing > 0) {
    // A context-guarded guard/suppresses binding in the same state means the production does
    // not hold in its context (the Cameroon idiom: the mark is swallowed).
    const carveOuts = applicable.filter(
      (binding) => (binding.role === "guard" || binding.role === "suppresses") && binding.contextGuarded,
    );
    const productions = entries.map(
      (entry): TouchProductionEntry =>
        carveOuts.length > 0 && entry.condition === undefined
          ? { output: entry.output, condition: "otherwise" }
          : entry,
    );
    for (const binding of carveOuts) {
      productions.push({ output: { kind: "none" }, condition: guardCondition(binding) });
    }
    // Ruled U_ fall-through (§1): keystrokes no rule matches reach the U_ decode.
    if (decoded !== undefined) {
      productions.push({
        output: { kind: "text", text: decoded },
        condition: "no rule matches",
        viaFallback: true,
      });
    }
    // Conditional when the outcome varies by context: a conditioned entry (carve-out, decode
    // fall-through, guarded production) or more than one distinct character/deadkey outcome.
    const outcomes = productions.filter(
      (entry) => entry.output.kind === "text" || entry.output.kind === "deadkey",
    );
    const contextConditional =
      carveOuts.length > 0 ||
      outcomes.some((entry) => entry.condition !== undefined) ||
      new Set(outcomes.map((entry) => JSON.stringify(entry.output))).size > 1;
    return { ...record("rule", [...layerSwitch, ...productions]), contextConditional };
  }

  // 2. U_ decode — a presumption, not a certainty, when a nomatch rule exists or any rule binds
  // the id in any role or state (§1). The layer switch rides alongside the decode.
  if (decoded !== undefined) {
    const presumptive =
      allBindings.length > 0 ||
      (ir.groups ?? []).some((group) => group.rules.some((rule) => ruleLhsKind(rule) === "nomatch"));
    return record("u-decode", [...layerSwitch, { output: { kind: "text", text: decoded } }], !presumptive);
  }

  // 3. K_ fallback: the US base table, state 0 / SHIFT only. CAPITAL is an Lstate, not a
  // modifier, and the fallback does not inspect it (T022 probe, contracts §5).
  const emulation = family === "K_" && isEmulationKeyId(key.id);
  if (family === "K_" && !emulation) {
    const words = sortedWords(state.modifiers).join(" ");
    const base =
      words === "" ? US_BASE_LAYOUT.get(upperId) : words === "SHIFT" ? US_BASE_LAYOUT.get(`S+${upperId}`) : undefined;
    if (base !== undefined) {
      return record("k-fallback", [...layerSwitch, { output: { kind: "text", text: base } }]);
    }
  }

  // 4. The key's own layer switch, when nothing produces.
  if (layerSwitch.length > 0) return record("none", layerSwitch);
  // 5-7. Spacer class is inert; emulation ids produce through the engine; otherwise no fallback
  // applies. For a producing-class T_ key this record IS the FR-009/FR-023 dead-key finding.
  if (emulation && !isSpacerKeyClass(key.sp)) return record("emulation", []);
  return record("none", [{ output: { kind: "none" } }]);
}

// The destination decision (contracts §2 / FR-005)

/** The roles a key fills (FR-006). Only `"producer"` produces. */
export type TouchKeyRole =
  | "producer"
  | "layer-switch"
  | "subkey-host"
  | "frame"
  | "navigation"
  | "spacer";

/** The contracts §2 arms, spelled as the contract table spells them. */
export type KeyIdArm = "0" | "a" | "b" | "c" | "c′" | "d" | "d′" | "d″" | "e";

export type KeyIdDestination =
  | { readonly form: "K_"; readonly action: "keep" }
  | { readonly form: "T_"; readonly action: "mint-with-rules" }
  | { readonly form: "T_"; readonly action: "keep-with-rules"; readonly id: string }
  | { readonly form: "U_"; readonly action: "keep-with-rules"; readonly id: string }
  | { readonly form: "U_"; readonly action: "mint"; readonly output: string }
  | { readonly form: "T_"; readonly action: "frame" };

export interface KeyIdDecision {
  readonly arm: KeyIdArm;
  readonly destination: KeyIdDestination;
  /** Why this arm fired, in terms an FR-025 surface can show verbatim. */
  readonly reason: string;
}

export interface ExistingKeyIdentity {
  readonly id: string;
  readonly form: "K_" | "T_" | "U_";
  /** True when at least one rule names this id. */
  readonly ruled: boolean;
}

export interface KeyIdFormInput {
  /** The key's full role set (FR-006). */
  readonly roles: readonly TouchKeyRole[];
  /**
   * FR-002 equality against the linked physical key, host rider included. `"undecidable"`
   * defaults to keep-K_ (non-interference, FR-004). Absent: `"undecidable"` when an existing
   * K_ identity is present, else `"no-physical-key"`.
   */
  readonly behaviourVsPhysical?: "equal" | "differs" | "undecidable" | "no-physical-key";
  /** The desired behaviour needs rule logic (guard, context, deadkey, per-state outputs, store effects). */
  readonly ruleLogicRequired?: boolean;
  readonly existingIdentity?: ExistingKeyIdentity;
  /** The fixed character or string the key should type when no rule logic is involved. */
  readonly plainOutput?: string;
  readonly isCombiningMark?: boolean;
  /** The mark is the output of a deadkey composition (arm d″). */
  readonly deadkeyComposedMark?: boolean;
  // Per-mark "start of line" box (#2374, replacing spec 104 FR-013's keyboard-wide guard
  // specification): `true` when ticked (the bare mark may appear at buffer start). Unticked or
  // absent mints guarded `T_`.
  readonly bareMarkAllowed?: boolean;
  /** The keyboard's `&VERSION`, e.g. `"15.0"`. Absent reads as below every floor. */
  readonly keyboardVersion?: string;
}

/** Decide a key's destination id form — contracts §2, first matching arm wins. */
export function decideKeyIdForm(input: KeyIdFormInput): KeyIdDecision {
  const existing = input.existingIdentity;
  const behaviour =
    input.behaviourVsPhysical ?? (existing?.form === "K_" ? "undecidable" : "no-physical-key");
  const ruledT = existing?.form === "T_" && existing.ruled;
  // Where a rule-logic route (arm a, and the arms that fall to it) sends the key.
  let byRules: KeyIdDestination = { form: "T_", action: "mint-with-rules" };
  if (existing?.form === "U_") byRules = { form: "U_", action: "keep-with-rules", id: existing.id };
  else if (existing?.form === "T_" && existing.ruled) {
    byRules = { form: "T_", action: "keep-with-rules", id: existing.id };
  }
  const decision = (
    arm: KeyIdArm,
    reason: string,
    destination: KeyIdDestination = byRules,
  ): KeyIdDecision => ({
    arm,
    destination,
    reason,
  });

  // Arm 0 — keep K_ (FR-002), judged only for a K_-linked key (re-linking a severed key is
  // FR-029's question). Undecidable equality keeps the link: non-interference (FR-004).
  if (
    (behaviour === "equal" || behaviour === "undecidable") &&
    (existing === undefined || existing.form === "K_")
  ) {
    return decision(
      "0",
      behaviour === "equal"
        ? "Desired behaviour equals the linked physical key's in every exercised state (FR-002, host rider included)."
        : "Equality with the physical key is undecidable; the link is kept (non-interference, FR-004).",
      { form: "K_", action: "keep" },
    );
  }

  if (input.ruleLogicRequired === true) {
    if (existing?.form === "U_") {
      return decision(
        "b",
        "Rule logic is required and the key already carries a U_ identity; the rules are written against the U_ id. Fail-open rider: removing those rules later revives the U_ decode — rule removal is not key removal.",
      );
    }
    return decision(
      "a",
      ruledT
        ? "Rule logic is required and the key already carries a ruled T_ identity; the rules are written against it."
        : "Rule logic is required and there is no existing ruled identity to write against; a T_ id is minted and its rules created atomically with it.",
    );
  }

  const output = input.plainOutput;
  if (output !== undefined) {
    const mint: KeyIdDestination = { form: "U_", action: "mint", output };
    // Combining marks divert before the plain-output arm.
    if (input.isCombiningMark === true) {
      if (input.deadkeyComposedMark === true) {
        return decision(
          "d″",
          "The mark is the output of a deadkey composition; it routes to arm (a) as a deadkey output rule. The mark's guard is irrelevant to this route.",
        );
      }
      return input.bareMarkAllowed === true
        ? decision(
            "d",
            "The mark's \"start of line\" box is ticked, so the bare mark may appear at buffer start; it decodes directly from a U_ id.",
            mint,
          )
        : decision(
            "d′",
            "The mark's \"start of line\" box is unticked, so the mark is blocked at buffer start; it mints a guarded T_ id with the guard taken from the per-mark rule.",
          );
    }

    const codePoints = Array.from(output, (ch) => ch.codePointAt(0) as number);
    // The runtime decoder silently skips C0 (U+0000–U+001F) and C1 (U+0080–U+009F) segments.
    const decodable = codePoints.every((cp) => cp > 0x1f && (cp < 0x80 || cp > 0x9f));
    const single = codePoints.length === 1;
    const major = /^(\d+)(?:\.\d+)?/.exec(input.keyboardVersion?.trim() ?? "")?.[1];
    if (decodable && (single || (major !== undefined && Number.parseInt(major, 10) >= 15))) {
      return decision(
        "c",
        single
          ? "A plain character with no rule logic decodes directly from a U_ id."
          : "A fixed string with no rule logic decodes from a multi-segment U_ id at &VERSION 15.0+.",
        mint,
      );
    }
    return decision(
      "c′",
      decodable
        ? "A multi-codepoint string below &VERSION 15.0 cannot ride a U_ id; it falls to arm (a). Raising &VERSION is the author's separate decision, never a minting side effect."
        : "The output contains a C0/C1 segment the runtime decoder silently skips, so it cannot ride a U_ id; it falls to arm (a).",
    );
  }

  if (!input.roles.includes("producer")) {
    return decision(
      "e",
      "All roles are non-producing (frame / navigation / spacer); the key is a T_ frame-class key and carries no rules.",
      { form: "T_", action: "frame" },
    );
  }
  return decision(
    "a",
    "The key has a producing role but no fixed output was specified; its production must be defined by rules (arm a).",
  );
}
