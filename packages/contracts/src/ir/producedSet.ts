// The single shared implementation consumed by both the §8 inventory diff (engine) and the
// §18.6 coverage check (keyboard-lint); keyboard-lint cannot import engine.
//
// THIS VIEW IS FROZEN (spec 063 FR-008/FR-010)
// `buildProducedSet` answers "what do this keyboard's rules emit?" — including a rule keyed on
// a touch key id that no key anywhere carries. Its semantics MUST NOT change. The
// reachability-aware question lives in the sibling `buildReachableProducedSet`
// (reachableProducedSet.ts), deliberately a separate function rather than an option, so nobody
// can flip a default and silently move the committed `docs/keyboard-facet-index.json` or the
// §18.6 denominator. A regression test pins that this function STILL COUNTS an orphan `T_` rule.
//
// Adopter list — NORMATIVE (contract §4.4). Mirrored in reachableProducedSet.ts.
//
// | Consumer | View | Why |
// |---|---|---|
// | Facet-transform propose / verify | **plain (this one)** | "Did my transform change what the rules emit" is a rules-only question. Making it reachability-dependent would make a no-regression assertion flaky whenever the layout is edited in the same session. |
// | All `utilities/facet-index` classifiers | **plain** | Committed `docs/keyboard-facet-index.json` + corpus-calibrated tests. |
// | `producedGlyphs`, char-contributor attribution, character-discovery, mechanism gallery, character-map tinting, convenience-chars gate, carve nodes, desktop-modification derivation | **plain** | None asks a reachability question; several run before any touch layout exists. |
// | Layer C inventory-coverage check, the orphan-rule check | reachability-aware | See the sibling module. |
// | Studio inventory diff | neither — it gains a third `producedButUnreachable` array | Switching would silently increase author workload. |

import type { KeyboardIR, IRStore, OutputElement } from "../keyboard-ir.js";
import { contextHasDirectBackspace } from "./backspaceContext.js";
import { ruleContextElements } from "../rule-shape.js";
import { storeHasOuts } from "./outsStores.js";

export interface BuildProducedSetOptions {
  /** Keep U+0020 SPACE (excluded by default). */
  includeSpace?: boolean;
  /**
   * Skip rules whose context directly holds `[K_BKSP]` (correction rules, which do not
   * produce their output). Same predicate as the engine's `collectCharContributors`.
   */
  excludeBackspaceCorrections?: boolean;
}

// NFC-normalizes `text` and adds its code points, minus C0 controls, DEL and (by default) space.
function addGlyphs(text: string, collector: Set<string>, includeSpace: boolean): void {
  for (const ch of text.normalize("NFC")) {
    const cp = ch.codePointAt(0) as number;
    if (cp > 0x1f && cp !== 0x7f && (includeSpace || cp !== 0x20)) collector.add(ch);
  }
}

/**
 * Adds the glyphs one output-element sequence produces. Consecutive `char` elements are joined
 * before NFC so base + combining mark yields the precomposed code point; `index`/`outs`
 * contribute each `char` item of the named store on its own (unknown stores are skipped).
 */
export function collectFromElements(
  output: readonly OutputElement[],
  storeMap: Map<string, IRStore>,
  collector: Set<string>,
  includeSpace: boolean,
): void {
  let run = "";
  for (const el of output) {
    if (el.kind === "char") {
      run += el.value;
      continue;
    }
    // Layer switch, store statement, call/return (spec 116): control or state, not a glyph.
    // They were `raw` elements before they were typed, and `raw` flushes the run, so they do too.
    addGlyphs(run, collector, includeSpace);
    run = "";
    if (el.kind !== "index" && el.kind !== "outs") continue;
    const store = storeMap.get(el.storeRef);
    // A store holding `outs(other)` was an opaque fragment before spec 116 typed it, so
    // this walk never expanded it. THIS VIEW IS FROZEN (see the header): it still does not.
    if (store === undefined || storeHasOuts(store)) continue;
    for (const item of store.items) {
      if (item.kind === "char") addGlyphs(item.value, collector, includeSpace);
    }
  }
  addGlyphs(run, collector, includeSpace);
}

/** Distinct NFC code points the keyboard's rules (and opaque fragments' `producedOutput`) emit. */
export function buildProducedSet(
  ir: KeyboardIR,
  options?: BuildProducedSetOptions,
): Set<string> {
  const includeSpace = options?.includeSpace === true;
  const skipCorrections = options?.excludeBackspaceCorrections === true;
  const storeMap = new Map<string, IRStore>(ir.stores.map((store) => [store.name, store]));
  const produced = new Set<string>();
  const sequences: Array<readonly OutputElement[] | undefined> = [];
  for (const group of ir.groups) {
    for (const rule of group.rules) {
      if (!skipCorrections || !contextHasDirectBackspace(ruleContextElements(rule))) {
        sequences.push(rule.output);
      }
    }
  }
  for (const fragment of ir.raw) sequences.push(fragment.producedOutput);
  for (const sequence of sequences) {
    if (sequence !== undefined) collectFromElements(sequence, storeMap, produced, includeSpace);
  }
  return produced;
}
