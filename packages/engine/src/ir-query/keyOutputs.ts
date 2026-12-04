/**
 * Key -> output per layer: "what does the rule on this vkey, in this
 * modifier state, emit?".
 *
 * Two consumers ask this question with different rules, and both are existing
 * behaviour, so each is a named query rather than one blended answer:
 *
 * | rule                 | `touchKeyOutputs` (touch layout scaffold)          | `kvksKeyOutputs` (.kvks generator)               |
 * |----------------------|----------------------------------------------------|--------------------------------------------------|
 * | groups walked        | skips `readonly` groups                            | every group                                      |
 * | keystroke reader     | strict (`ruleKeystroke`, honours `usingKeys`)      | loose (`ruleKeystrokeLoose`, ignores the flag)   |
 * | layer of a rule      | default / shift / rightalt / rightalt-shift; a rule with a CAPS or NCAPS modifier is dropped | .kvks shift code (S/C/A combos); CAPS and NCAPS count as S |
 * | output of a rule     | the LEADING RUN of literal chars (stops at the first non-char) | ALL char elements joined; a deadkey element wins over chars and yields a label |
 * | duplicates           | first rule wins per (vkey, layer)                  | first rule wins per (shift code, vkey)           |
 *
 * Not the same question as contracts' `buildTouchKeyRuleIndex`
 * (touch-key-rule-join.ts): that indexes TOUCH key ids (`T_`/`U_`/...) to the
 * rules bound to them, with store fan-out and a role per binding. `touchKeyOutputs`
 * maps DESKTOP vkeys and modifier layers to the literal text they emit, for
 * deriving a phone layout from the desktop rules; it neither expands stores nor
 * reads touch ids.
 *
 * Which of these is right (kmcmplib: is a readonly group still compiled; does
 * the `using keys` flag decide whether a vkey is a keystroke) is an owner
 * question; this module only keeps both answers in one place.
 */

import type { IRGroup, IRRule, KeyboardIR } from "@keyboard-studio/contracts";
import { ruleKeystroke, ruleKeystrokeLoose } from "../shared/rule-shape.js";

/** Modifier buckets the touch scaffold tracks from the desktop rules. */
export type TouchKeyLayer = "default" | "shift" | "rightalt" | "rightalt-shift";

/** vkey -> layer -> the text that key emits in that layer. */
export type TouchKeyOutputs = Map<string, Map<TouchKeyLayer, string>>;

/** The label (and literal chars, when there are some) a .kvks key shows. */
export interface KvksKeyOutput {
  readonly vkey: string;
  readonly label: string;
  readonly chars?: string;
}

/** shift code ("", "S", "C", "A", "SC", ...) -> vkey -> output. */
export type KvksKeyOutputs = Map<string, Map<string, KvksKeyOutput>>;

// ---------------------------------------------------------------------------
// Touch variant
// ---------------------------------------------------------------------------

/**
 * Classify the modifier set of a rule into a touch layer, or null when the
 * modifiers make the rule irrelevant to touch (CAPS / NCAPS).
 */
export function touchLayerOfRule(rule: IRRule, group: IRGroup): TouchKeyLayer | null {
  let hasShift = false;
  let hasRalt = false;
  let hasCaps = false;

  const keystroke = ruleKeystroke(rule, group);
  if (keystroke?.kind === "vkey") {
    for (const mod of keystroke.modifiers) {
      if (mod === "SHIFT") hasShift = true;
      if (mod === "RALT" || mod === "RIGHTALT") hasRalt = true;
      if (mod === "CAPS" || mod === "NCAPS") hasCaps = true;
    }
  }

  if (hasCaps) return null;
  if (hasRalt && !hasShift) return "rightalt";
  if (hasShift && !hasRalt) return "shift";
  if (!hasRalt && !hasShift) return "default";
  return "rightalt-shift";
}

/**
 * The leading run of consecutive literal chars of a rule's output, joined
 * as-is (no normalisation); stops at the first non-char element. Null when the
 * rule has no leading literal char.
 */
export function leadingCharRunOfRule(rule: IRRule): string | null {
  let text = "";
  for (const el of rule.output) {
    if (el.kind !== "char") break;
    text += el.value;
  }
  return text.length > 0 ? text : null;
}

/** The vkey name of a rule's strict keystroke, or null. */
export function strictVkeyOfRule(rule: IRRule, group: IRGroup): string | null {
  const keystroke = ruleKeystroke(rule, group);
  return keystroke?.kind === "vkey" ? keystroke.name : null;
}

/** See the module header: the touch variant of "key -> output per layer". */
export function touchKeyOutputs(ir: KeyboardIR): TouchKeyOutputs {
  const map: TouchKeyOutputs = new Map();

  for (const group of ir.groups) {
    if (group.readonly) continue;
    for (const rule of group.rules) {
      const vkey = strictVkeyOfRule(rule, group);
      if (!vkey) continue;

      const layer = touchLayerOfRule(rule, group);
      if (!layer) continue;

      const char = leadingCharRunOfRule(rule);
      if (!char) continue;

      if (!map.has(vkey)) map.set(vkey, new Map());
      const layerMap = map.get(vkey)!;
      if (!layerMap.has(layer)) layerMap.set(layer, char);
    }
  }

  return map;
}

// ---------------------------------------------------------------------------
// .kvks variant
// ---------------------------------------------------------------------------

/** IR modifier -> .kvks shift-code fragment ("" when it has none). */
export function modifierToShiftCode(mod: string): string {
  switch (mod.toUpperCase()) {
    case "SHIFT":
    case "RSHIFT":
    case "CAPS":
    case "NCAPS":
      return "S";
    case "CTRL":
    case "LCTRL":
    case "RCTRL":
      return "C";
    case "ALT":
    case "LALT":
    case "RALT":
      return "A";
    default:
      return "";
  }
}

function deadkeyLabel(name: string): string {
  const clean = name.replace(/^dk\((.*)\)$/i, "$1");
  return clean.charAt(0).toUpperCase() + clean.slice(1);
}

/**
 * What a .kvks key shows for a rule: the deadkey's capitalised name when the
 * output has a deadkey element (the last one wins), else every char element
 * joined. Never the raw `dk(...)` form. Null when the rule emits neither.
 */
export function kvksOutputOfRule(rule: IRRule): { label: string; chars?: string } | null {
  const chars: string[] = [];
  let deadkeyName: string | null = null;

  for (const el of rule.output) {
    if (el.kind === "char") chars.push(el.value);
    else if (el.kind === "deadkey") deadkeyName = `deadkey${el.id}`;
    else if (el.kind === "namedDeadkey") deadkeyName = el.name;
  }

  if (deadkeyName) return { label: deadkeyLabel(deadkeyName) };
  if (chars.length > 0) {
    const text = chars.join("");
    return { label: text, chars: text };
  }
  return null;
}

/** See the module header: the .kvks variant of "key -> output per layer". */
export function kvksKeyOutputs(ir: KeyboardIR): KvksKeyOutputs {
  const layers: KvksKeyOutputs = new Map();

  for (const group of ir.groups) {
    for (const rule of group.rules) {
      const vkeyEl = ruleKeystrokeLoose(rule);
      if (!vkeyEl || vkeyEl.kind !== "vkey") continue;

      const shiftCode = vkeyEl.modifiers
        .map(modifierToShiftCode)
        .filter((c) => c !== "")
        .join("");
      // Dedupe: S+S -> S (e.g. SHIFT+RSHIFT).
      const deduped = [...new Set(shiftCode.split(""))].join("");

      const output = kvksOutputOfRule(rule);
      if (!output) continue;

      if (!layers.has(deduped)) layers.set(deduped, new Map());
      const layerKeys = layers.get(deduped)!;
      if (!layerKeys.has(vkeyEl.name)) {
        layerKeys.set(vkeyEl.name, {
          vkey: vkeyEl.name,
          label: output.label,
          ...(output.chars ? { chars: output.chars } : {}),
        });
      }
    }
  }

  return layers;
}
