// buildProducedSet — canonical utility for extracting the set of glyphs a keyboard can statically
// produce, derived from its KeyboardIR. The single shared implementation consumed by both the §8
// inventory diff (engine) and the §18.6 coverage check (keyboard-lint); both depend on
// @keyboard-studio/contracts, and keyboard-lint cannot import engine.
//
// Run-merge: a keyboard that emits a base letter then a combining mark as two consecutive
// {kind:"char"} elements (NFD/decomposed style, common in S-06/S-07 deadkey layouts) must produce
// the NFC-precomposed codepoint — NOT the two raw codepoints independently.
//   Wrong (per-char NFC):  ["e", U+0301] -> set contains "e" and U+0301
//   Correct (run-merge):   ["e", U+0301] -> flush -> "é" (U+00E9)
// Consecutive char elements in one rule output accumulate into a run, flushed (joined then
// NFC-normalized, each resulting codepoint added individually) at a non-char element or the end.
//
// Store resolution: index(storeRef, n) and outs(storeRef) both expand every char item of the
// referenced store. Store items are treated individually (no cross-item run merging — a store is a
// lookup table, not a linear output sequence). Missing stores are skipped without throwing.
//
// Filtering: always excluded are deadkey, beep and raw elements, C0 controls U+0000–U+001F and DEL
// U+007F; U+0020 SPACE is excluded by default (`includeSpace: true` keeps it).
//
// Opaque fragments: `ir.raw` fragments carrying a codec-extracted `producedOutput` sketch (the
// output side of an opaque rule, e.g. one guarded by `if(...)`) contribute through the same element
// walk. Fragments without the field (non-rule fragments, older parses) are skipped.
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
//
// Pure, browser-safe, no I/O.

import type { KeyboardIR, IRStore, OutputElement } from "../keyboard-ir.js";
import { contextHasDirectBackspace } from "./backspaceContext.js";
import { ruleContextElements } from "../rule-shape.js";
import { storeHasOuts } from "./outsStores.js";

export interface BuildProducedSetOptions {
  /** Keep U+0020 SPACE (excluded by default: it is not a language character). */
  includeSpace?: boolean;
  /**
   * OPT-IN, default false (preserves prior behavior for every existing caller — facet-index, Layer
   * C `keyboard-lint`, and all current tests).
   *
   * When true, a rule whose CONTEXT directly contains a `{kind:"vkey", name:"K_BKSP"}` element (the
   * diacritic-removal / correction shape, e.g. `any(composed) + [K_BKSP] > index(comp-dia,1)`)
   * contributes NOTHING to the produced set. Such a rule CORRECTS a prior mistake (typed é then
   * backspace -> e); it does not PRODUCE the char in its output store, so counting it there let a
   * backspace-only "correction" store item wrongly mark a char (e.g. Â) as directly produced and
   * suppress its real composition method.
   *
   * Uses the SAME direct-context predicate ({@link contextHasDirectBackspace}) that
   * `collectCharContributors` (`@keyboard-studio/engine`) applies when skipping a whole
   * backspace-context rule, so the two can't diverge. Only the DIRECT-context shape is checked; the
   * STORE-RESOLVED variant (an `any()`-consumed store's aligned item resolving to `K_BKSP`) is
   * per-slot and stays local to `collectCharContributors`.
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
 * Adds the glyphs one output-element sequence (a typed rule's output or an opaque fragment's
 * producedOutput sketch) produces.
 *
 * Exported beyond this module's own `buildProducedSet` use so a caller that needs to test a SINGLE
 * output-element sequence in isolation (e.g. the engine's `collectCharContributors`, checking
 * whether one opaque fragment's sketch produces a target character) reuses the exact same run-merge
 * + store-resolution walk rather than re-deriving a second copy.
 *
 * Consecutive `char` elements are joined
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
    // Non-char elements flush the run: deadkey/namedDeadkey (#2238) state tokens, beep, nul,
    // useGroup, `context` references (matched-context content cannot be determined statically)
    // and `raw` are not glyphs.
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

/**
 * Distinct NFC code points the keyboard's rules (and opaque fragments' `producedOutput`) emit.
 * Store refs resolve against the live store map, so a store referenced only by an opaque rule still
 * expands to its current items.
 *
 * @example
 * const missing = alphabetChars.filter((ch) => !buildProducedSet(ir).has(ch));
 */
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
