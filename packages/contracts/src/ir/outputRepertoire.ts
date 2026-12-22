// buildOutputRepertoire -- the static set of character clusters a keyboard can produce, derived
// from its `KeyboardIR` alone (spec 086 research R1). Unlike the frozen `buildProducedSet` it
// keeps the exact code-point form of every cluster and closes the set over rules that rewrite
// the tail of the text. The result is deliberately a SUPERSET: an extra cluster is harmless, a
// missing one could make normalization rewrite the keyboard's own output (an extra cluster only
// adds a harmless map). The closure covers "postfix" rules: a rule whose context consumes a letter
// or mark and whose output re-emits it plus another mark.
//
// Pure, browser-safe, no I/O, deterministic.

import type {
  ContextElement,
  IRRule,
  KeyboardIR,
  OutputElement,
  StoreItem,
  TouchKeyIR,
} from "../keyboard-ir.js";
import { assertNever } from "../assert-never.js";
import type { OutputRepertoire } from "../toleranceReport.js";
import {
  ruleConditions,
  ruleExtraKeystrokeElements,
  ruleHasNulContext,
  ruleKeystroke,
  ruleLhsKind,
  rulePreContext,
} from "../rule-shape.js";
import { decodeUnicodeKeyId } from "../touch-key-ids.js";
import { US_BASE_LAYOUT } from "./usBaseLayout.js";
import { storeHasOuts } from "./outsStores.js";
import { resolveStoreItems } from "./resolveStoreItems.js";

export interface BuildOutputRepertoireOptions {
  /** Polled during the closure; when it returns true the closure stops early. */
  shouldStop?: () => boolean;
}

/** Literal text, or the index of a matched pattern element to echo. */
type OutPart = string | number;

/** One reading of a rule with its store selections resolved. */
interface Instance {
  /** Text consumed from the end of the text; `null` matches any one code point. */
  pat: (string | null)[];
  out: OutPart[];
}

type Stores = Map<string, StoreItem[]>;

const MAX_SELECTIONS = 5000;
const MAX_ALTERNATIVES = 256;
const MAX_CLUSTERS = 400000;
// Context-free mark appends (`+ [K_X] > U+0301`) extend only clusters holding fewer marks than
// this. Unbounded stacking of every standalone mark on every base multiplies the repertoire (60
// bases x 9 marks x 3 deep is ~43,000 clusters on one corpus keyboard) with clusters nobody types;
// two marks is the reach of a two-key sequence, and patterned rules still extend further (R10).
// When some atom itself holds three marks, a cluster typed one key at a time (base, then mark,
// mark, mark) needs the third append too, so the cap follows the depth up to 3.
const APPEND_STACK_CAP = 2;

const isMark = (cp: string): boolean => /^\p{M}/u.test(cp);
const markCount = (text: string): number => text.match(/\p{M}/gu)?.length ?? 0;
// One non-mark code point with its trailing marks; leading marks form a run of their own.
const runsOf = (text: string): string[] => text.match(/\P{M}\p{M}*|\p{M}+/gu) ?? [];
const lastCodePoint = (text: string): string => Array.from(text).pop() ?? "";
const charOf = (item: StoreItem | undefined): string => (item?.kind === "char" ? item.value : "");

/** Code-point-wise string order; the one comparator every repertoire and map ordering shares. */
export function cpCompare(a: string, b: string): number {
  const left = Array.from(a, (ch) => ch.codePointAt(0) as number);
  const right = Array.from(b, (ch) => ch.codePointAt(0) as number);
  const at = left.findIndex((cp, i) => cp !== right[i]);
  return at < 0 || at >= right.length
    ? left.length - right.length
    : (left[at] as number) - (right[at] as number);
}

// Lower-cased store name → items by position. A store holding `outs()` maps to its expansion,
// which is what its pre-spec-116 opaque fragment carried as `storeSketch`; as in that sketch, a
// reference that cannot expand contributes nothing.
function buildStoreMap(ir: KeyboardIR): Stores {
  const stores: Stores = new Map();
  for (const store of ir.stores) {
    const items = storeHasOuts(store)
      ? resolveStoreItems(ir, store.name).filter(
          (item) => !(item.kind === "raw" && item.text.startsWith("outs(")),
        )
      : store.items;
    stores.set(store.name.toLowerCase(), items);
  }
  for (const fragment of ir.raw) {
    if (fragment.storeSketch === undefined) continue;
    const name = /^\s*store\s*\(\s*([^)\s]+)\s*\)/i.exec(fragment.sourceText)?.[1]?.toLowerCase();
    if (name !== undefined && !stores.has(name)) stores.set(name, fragment.storeSketch);
  }
  return stores;
}

interface Slot {
  el: ContextElement;
  isKey: boolean;
}

// Context in offset order (`[nul?, ...conditions, ...preContext, keystroke?, ...extras]`); only
// the keystroke part counts as key, the rest as text.
function contextSlots(rule: IRRule, usingKeys: boolean): Slot[] {
  const group = { usingKeys };
  const text: ContextElement[] = [...ruleConditions(rule), ...rulePreContext(rule, group)];
  if (ruleHasNulContext(rule)) text.unshift({ kind: "raw", text: "nul" });
  const keystroke = ruleKeystroke(rule, group);
  const keys = [...(keystroke ? [keystroke] : []), ...ruleExtraKeystrokeElements(rule, group)];
  return [
    ...text.map((el) => ({ el, isKey: false })),
    ...keys.map((el) => ({ el, isKey: true })),
  ];
}

interface Sinks {
  stores: Stores;
  /** Lower-cased name → spelling of each referenced store that is not defined. */
  unresolved: Map<string, string>;
  truncation: Set<string>;
}

function expandRule(slots: Slot[], output: readonly OutputElement[], sinks: Sinks): Instance[] {
  const { stores, unresolved, truncation } = sinks;
  const storeOf = (ref: string): StoreItem[] | undefined => {
    const items = stores.get(ref.toLowerCase());
    if (items === undefined) unresolved.set(ref.toLowerCase(), ref);
    return items;
  };

  // One dimension per any() over a non-empty store; a selection picks one item in each, keyed by
  // the any()'s 1-based context offset.
  const dims: { pos: number; size: number }[] = [];
  slots.forEach(({ el }, i) => {
    const size = el.kind === "any" ? (stores.get(el.storeRef.toLowerCase())?.length ?? 0) : 0;
    if (size > 0) dims.push({ pos: i + 1, size });
  });
  const total = dims.reduce((n, dim) => Math.min(n * dim.size, MAX_SELECTIONS + 1), 1);
  const selections: Map<number, number>[] = [];
  if (total > MAX_SELECTIONS) {
    truncation.add("selections");
    selections.push(new Map());
  } else {
    for (let n = 0; n < total; n++) {
      const selection = new Map<number, number>();
      let rest = n;
      for (const { pos, size } of [...dims].reverse()) {
        selection.set(pos, rest % size);
        rest = Math.floor(rest / size);
      }
      selections.push(selection);
    }
  }

  const instances: Instance[] = [];
  for (const selection of selections) {
    const pat: (string | null)[] = [];
    const patIndexAt = new Map<number, number>();
    slots.forEach(({ el, isKey }, i) => {
      if (isKey) return;
      let text: string | null;
      if (el.kind === "char") text = el.value;
      else if (el.kind === "notany") text = null;
      else if (el.kind === "index") {
        const prior = patIndexAt.get(el.offset);
        text = prior === undefined ? null : (pat[prior] as string | null);
      } else if (el.kind === "any") {
        const picked = selection.get(i + 1);
        const item = picked === undefined ? undefined : stores.get(el.storeRef.toLowerCase())?.[picked];
        if (item?.kind === "vkey") return; // a key store used outside the key region
        text = item?.kind === "char" ? item.value : null;
      } else return; // deadkey / vkey / baselayout / raw / context: no text
      patIndexAt.set(i + 1, pat.length);
      pat.push(text);
    });

    // Each output part with its alternatives (an unpaired index() offers every store item).
    const parts: OutPart[][] = [];
    const echo = (index: number): void => {
      parts.push([pat[index] ?? index]);
    };
    for (const el of output) {
      switch (el.kind) {
        case "char":
          parts.push([el.value]);
          break;
        case "outs": {
          const items = storeOf(el.storeRef);
          if (items !== undefined) parts.push([items.map(charOf).join("")]);
          break;
        }
        case "index": {
          const items = storeOf(el.storeRef);
          if (items === undefined) break;
          const picked = selection.get(el.offset);
          parts.push(picked === undefined ? [...new Set(items.map(charOf))] : [charOf(items[picked])]);
          break;
        }
        case "context": {
          if (el.offset === 0) pat.forEach((_, index) => echo(index));
          else {
            const index = patIndexAt.get(el.offset);
            if (index !== undefined) echo(index);
          }
          break;
        }
        case "deadkey":
        case "namedDeadkey":
        case "beep":
        case "nul":
        case "useGroup":
        case "layer":
        case "set":
        case "save":
        case "reset":
        case "call":
        case "return":
        case "raw":
          break;
        default:
          assertNever(el, "output element");
      }
    }

    const combinations = parts.reduce(
      (n, alternatives) => Math.min(n * Math.max(alternatives.length, 1), MAX_ALTERNATIVES + 1),
      1,
    );
    if (combinations > MAX_ALTERNATIVES) {
      // Too many to cross: fall back to each alternative as an output of its own.
      truncation.add("alternatives");
      for (const alternatives of parts) for (const part of alternatives) instances.push({ pat, out: [part] });
      continue;
    }
    let outs: OutPart[][] = [[]];
    for (const alternatives of parts) {
      const choices: OutPart[] = alternatives.length > 0 ? alternatives : [""];
      outs = outs.flatMap((out) => choices.map((part) => [...out, part]));
    }
    for (const out of outs) instances.push({ pat, out });
  }
  return instances;
}

function touchAtoms(ir: KeyboardIR, add: (text: string) => void): void {
  const visit = (key: TouchKeyIR): void => {
    const decoded = decodeUnicodeKeyId(key.id);
    if (decoded !== undefined) add(decoded);
    if (key.output) add(key.output);
    const flick = (key.flick ?? {}) as Record<string, TouchKeyIR | undefined>;
    const subs = [...(key.sk ?? []), ...(key.multitap ?? []), ...Object.keys(flick).sort().map((dir) => flick[dir])];
    for (const sub of subs) if (sub !== undefined) visit(sub);
  };
  for (const platform of ir.touchLayout?.platforms ?? []) {
    for (const layer of platform.layers) for (const row of layer.rows) row.keys.forEach(visit);
  }
}

// Base-layout keys (as `K_X` / `S+K_X` / `char:x`) that an unconditional rule always consumes.
function boundKeys(ir: KeyboardIR, stores: Stores): Set<string> {
  const bound = new Set<string>();
  for (const group of ir.groups) {
    if (!group.usingKeys) continue;
    for (const rule of group.rules) {
      if (ruleLhsKind(rule) !== "input") continue;
      const slots = contextSlots(rule, true);
      // Any preceding context is a condition: without it the key falls through to its base character.
      if (slots.some((slot) => !slot.isKey)) continue;
      for (const { el } of slots) {
        if (el.kind === "vkey") {
          const mods = el.modifiers.map((mod) => mod.toUpperCase()).filter((mod) => !/^N?CAPS$|^$/.test(mod));
          if (mods.length === 0) bound.add(el.name);
          else if (mods.length === 1 && mods[0] === "SHIFT") bound.add(`S+${el.name}`);
        } else if (el.kind === "char") bound.add(`char:${el.value}`);
        else if (el.kind === "any") {
          for (const item of stores.get(el.storeRef.toLowerCase()) ?? []) {
            if (item.kind === "vkey") bound.add(item.name);
            else if (item.kind === "char") bound.add(`char:${item.value}`);
          }
        }
      }
    }
  }
  return bound;
}

export function buildOutputRepertoire(
  ir: KeyboardIR,
  options?: BuildOutputRepertoireOptions,
): OutputRepertoire {
  const sinks: Sinks = { stores: buildStoreMap(ir), unresolved: new Map(), truncation: new Set() };
  const { stores, truncation } = sinks;
  const instances: Instance[] = [];
  const seenInstances = new Set<string>();
  const addInstances = (found: Instance[]): void => {
    for (const instance of found) {
      const key = JSON.stringify([instance.pat, instance.out]);
      if (!seenInstances.has(key)) instances.push(instance);
      seenInstances.add(key);
    }
  };
  for (const group of ir.groups) {
    for (const rule of group.rules) {
      if (ruleLhsKind(rule) !== "input") continue;
      addInstances(expandRule(contextSlots(rule, group.usingKeys), rule.output, sinks));
    }
  }
  for (const fragment of ir.raw) {
    if (fragment.producedOutput !== undefined) addInstances(expandRule([], fragment.producedOutput, sinks));
  }

  const clusters = new Set<string>();
  const queue: string[] = [];
  const addCluster = (run: string): void => {
    if (!clusters.has(run)) queue.push(run);
    clusters.add(run);
  };
  let depth = 1;
  const seed = (text: string): void => {
    for (const run of runsOf(text)) {
      depth = Math.max(depth, markCount(run));
      addCluster(run);
    }
  };
  for (const { pat, out } of instances) {
    for (const text of pat) if (text !== null) depth = Math.max(depth, markCount(text));
    seed(out.filter((part) => typeof part === "string").join(""));
  }
  touchAtoms(ir, seed);
  const bound = boundKeys(ir, stores);
  for (const [key, ch] of US_BASE_LAYOUT) {
    if (ch !== " " && !bound.has(key) && !bound.has(`char:${ch}`)) seed(ch);
  }
  const stackDepth = Math.min(depth, 3) as 1 | 2 | 3;

  // Sort the instances by how they act on an existing cluster.
  const appends: string[] = [];
  const literalByLast = new Map<string, { consumed: string; out: OutPart[] }[]>();
  const wildcard: Instance[] = [];
  for (const instance of instances) {
    const { pat, out } = instance;
    if (pat.length === 0) {
      const text = out.every((part) => typeof part === "string") ? out.join("") : "";
      if (isMark(text)) appends.push(text);
    } else if (pat.includes(null)) {
      wildcard.push(instance);
    } else {
      const consumed = pat.join("");
      if (consumed === "") continue;
      const last = lastCodePoint(consumed);
      const sameLast = literalByLast.get(last) ?? [];
      literalByLast.set(last, sameLast);
      sameLast.push({ consumed, out });
    }
  }
  appends.sort(cpCompare);

  const render = (out: OutPart[], matched: string[]): string =>
    out.map((part) => (typeof part === "string" ? part : (matched[part] ?? ""))).join("");

  // Replaces the last `consumedLength` UTF-16 units of `cluster` and adds the runs that changed.
  const rewrite = (cluster: string, consumedLength: number, replacement: string): void => {
    const kept = cluster.length - consumedLength;
    let end = 0;
    for (const run of runsOf(cluster.slice(0, kept) + replacement)) {
      end += run.length;
      if (end > kept && markCount(run) <= stackDepth) addCluster(run);
    }
  };

  const appendCap = stackDepth === 3 ? 3 : APPEND_STACK_CAP;
  for (let at = 0; at < queue.length; at++) {
    if (clusters.size >= MAX_CLUSTERS) {
      truncation.add("clusters");
      break;
    }
    if ((at + 1) % 512 === 0 && options?.shouldStop?.() === true) {
      truncation.add("stopped");
      break;
    }
    const cluster = queue[at] as string;
    if (markCount(cluster) < appendCap) for (const mark of appends) rewrite(cluster, 0, mark);
    for (const { consumed, out } of literalByLast.get(lastCodePoint(cluster)) ?? []) {
      if (cluster.endsWith(consumed)) rewrite(cluster, consumed.length, render(out, []));
    }
    const cps = Array.from(cluster);
    for (const { pat, out } of wildcard) {
      // Match the pattern against the end of the cluster, last element first.
      let pos = cps.length;
      const matched: string[] = [];
      for (let k = pat.length - 1; k >= 0 && pos >= 0; k--) {
        const want = pat[k] as string | null;
        const length = want === null ? 1 : Array.from(want).length;
        const got = cps.slice(Math.max(pos - length, 0), pos).join("");
        pos = pos >= length && (want === null || got === want) ? pos - length : -1;
        matched[k] = got;
      }
      if (pos >= 0) rewrite(cluster, cps.slice(pos).join("").length, render(out, matched));
    }
  }

  const sorted = [...clusters].sort(cpCompare);
  const marks = new Set<string>();
  const bases = new Set<string>();
  const addMarks = (text: string): void => {
    for (const cp of text) if (isMark(cp)) marks.add(cp);
  };
  for (const cluster of sorted) {
    const first = Array.from(cluster)[0] as string;
    if (!isMark(first)) bases.add(first);
    addMarks(cluster);
  }
  for (const { pat } of instances) for (const text of pat) if (text !== null) addMarks(text);

  const truncatedBy = [...truncation].sort();
  return {
    ...(truncatedBy.length > 0 ? { truncated: true, truncatedBy } : {}),
    clusters: new Set(sorted),
    marks: [...marks].sort(cpCompare),
    bases: [...bases].sort(cpCompare),
    stackDepth,
    unresolved: [...sinks.unresolved.values()]
      .sort()
      .map((storeName) => ({ storeName, reason: "store is not defined and has no storeSketch" })),
  };
}
