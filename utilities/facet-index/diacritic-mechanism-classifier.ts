// Diacritic-mechanism classifier (spec 043 US2, T029) — rule-structure archetype.
//
// Axis A4 (how the base applies diacritics): value ∈ {stacking-combining,
// replacing-cycling, multi-family, none} (FR-020, data-model). A4 is a
// BEHAVIOURAL distinction — does applying a mark ADD to a plain base, or REPLACE
// the mark already on it (tone-cycling)? — not a syntactic one. Real corpus
// keyboards implement both almost entirely through `any(base) + markKey >
// index(accentedStore)` table-lookup composition (el_pasifika, vietnamese_telex),
// with raw combining-mark output and `dk()` deadkeys as minority idioms. So the
// classifier reads each diacritic-producing rule behaviourally:
//
//   A rule is a diacritic SITE when its output is diacritic-bearing — a raw
//   Unicode combining mark (\p{M}), or an accented character (NFD-decomposes to
//   base + combining mark), whether emitted directly or via `index()/outs()` into
//   a store of accented characters.
//
//   - "add" site (→ stacking)  — a raw combining-mark output (it stacks onto the
//     preceding base), OR an accented output over a PLAIN matched base (a plain
//     letter gains a mark).
//   - "replace" site (→ cycling) — an accented output over a base that is ALREADY
//     accented (a `dk()` deadkey compose, or a matched `any(accentedStore)`): the
//     mark on the base is swapped, the tone-cycling behaviour.
//   A precomposed accented character on a plain key with NO matched base context
//   is a direct character placement, not a mechanism, and contributes no site.
//
// Keyboard value: `none` when no site; otherwise the plurality of add vs replace
// sites, with `multi-family` when BOTH mechanisms are substantially present (the
// minority is at least MULTI_FAMILY_MIN_SHARE of all sites) — a base that both
// adds and cycles marks. The share boundary is the deterministic, auditable
// tie-break, validated against the three spec §7.5 A4 exemplars (el_pasifika →
// stacking-combining, vietnamese_telex → replacing-cycling, sil_euro_latin →
// multi-family).
import type { DiacriticBehavior, IRRule, KeyboardIR } from "@keyboard-studio/contracts";
import { computeAnalyzedCoverage } from "./outcome.js";
import { undeterminedFallback } from "./measurement.js";
import { eachRule, ruleContextPrefix } from "./ir-scan.js";
import type { Categorization, FacetDefinition } from "./types.js";
import type { ScannedKeyboard } from "./scan.js";

const COMBINING_MARK = /\p{M}/u;
// When both add and replace sites are present, the keyboard reads `multi-family`
// only if the minority mechanism is at least this share of all sites; below it,
// the plurality wins (so a tone keyboard with a few plain→toned first-application
// rules amid many toned→toned cycle rules still reads `replacing-cycling`).
// Tuned against the §7.5 exemplars.
const MULTI_FAMILY_MIN_SHARE = 0.25;

// A character is diacritic-bearing when its NFD form carries a combining mark.
const isAccented = (ch: string): boolean => COMBINING_MARK.test(ch.normalize("NFD"));

// The characters of a store, following `outs(name)` references in its raw items; `seen` breaks cycles.
// The concrete character members of a store, expanding `outs(other)` composition
// (which the codec preserves as `raw` items) transitively. Non-character members
// (vkey/deadkey/any) are ignored — only literal characters matter for the
// accented/plain test. Cycle-safe via `seen`.
function storeChars(ir: KeyboardIR, name: string, seen: Set<string>): string[] {
  const store = seen.has(name) ? undefined : ir.stores.find((s) => s.name === name);
  seen.add(name);
  return (store?.items ?? []).flatMap((item) => {
    if (item.kind === "char") return [item.value];
    if (item.kind !== "raw") return [];
    return [...item.text.matchAll(/outs\(\s*([A-Za-z0-9_]+)\s*\)/g)].flatMap((m) => storeChars(ir, m[1]!, seen));
  });
}

/**
 * A rule is an "add" site when it outputs a combining mark, or an accented character after an
 * unaccented base; a "replace" site when the base it follows is a deadkey or already accented.
 */
export function classifyDiacriticMechanism(ir: KeyboardIR, def: FacetDefinition): Categorization | null {
  void def;
  const rules = eachRule(ir);
  if (rules.length === 0) return null;

  const accentedStores = new Map<string, boolean>();
  const storeHasAccented = (name: string): boolean => {
    if (!accentedStores.has(name)) accentedStores.set(name, storeChars(ir, name, new Set()).some(isAccented));
    return accentedStores.get(name)!;
  };
  const siteKind = (rule: IRRule): "add" | "replace" | null => {
    if (rule.output.some((el) => el.kind === "char" && COMBINING_MARK.test(el.value))) return "add";
    const diacriticOutput = rule.output.some(
      (el) =>
        (el.kind === "char" && isAccented(el.value)) ||
        ((el.kind === "index" || el.kind === "outs") && storeHasAccented(el.storeRef)),
    );
    const prefix = ruleContextPrefix(rule);
    const hasBase = prefix.some((el) => ["char", "any", "index", "deadkey"].includes(el.kind));
    if (!diacriticOutput || !hasBase) return null;
    const accentedBase = prefix.some(
      (el) =>
        el.kind === "deadkey" ||
        (el.kind === "char" && isAccented(el.value)) ||
        ((el.kind === "any" || el.kind === "index") && storeHasAccented(el.storeRef)),
    );
    return accentedBase ? "replace" : "add";
  };

  const kinds = rules.map(({ rule }) => siteKind(rule));
  const add = kinds.filter((kind) => kind === "add").length;
  const replace = kinds.filter((kind) => kind === "replace").length;
  const total = add + replace;
  const base = {
    confidence: null,
    provenanceTier: "content-derived",
    analyzedCoverage: computeAnalyzedCoverage(ir),
    analysisOutcome: ir.raw.length > 0 ? "partially" : "fully",
  } as const;
  if (total === 0) {
    return {
      ...base,
      value: "none",
      confidenceClass: "confident",
      evidenceSize: 0,
      consistency: 1,
      notes: "no combining-mark, deadkey-compose, or table-composition diacritic rule; no diacritic mechanism",
    };
  }
  const minorityShare = Math.min(add, replace) / total;
  const dominantShare = Math.max(add, replace) / total;
  const multiFamily = add > 0 && replace > 0 && minorityShare >= MULTI_FAMILY_MIN_SHARE;
  // Axis-A4 value domain, aliased to the canonical `DiacriticBehavior` (spec 045)
// rather than independently redeclared, so this classifier cannot drift from
// the shared discovery-axis vocabulary.
  const value: DiacriticBehavior = multiFamily ? "multi-family" : add > replace ? "stacking-combining" : "replacing-cycling";
  return {
    ...base,
    value,
    confidenceClass: !multiFamily && dominantShare >= 0.8 ? "confident" : "mixed",
    evidenceSize: total,
    consistency: multiFamily ? minorityShare : dominantShare,
    notes: `${add} add-site(s), ${replace} replace-site(s) over ${total} diacritic rule(s)`,
  };
}

// Fallback: reached when the base has no rule surface (empty/opaque-only) or
// `parse()` threw. No declared-metadata source names a diacritic mechanism, so
// this is an honest `undetermined` at the fallback tier.
export function diacriticMechanismFallback(kb: ScannedKeyboard, def: FacetDefinition): Categorization {
  void kb;
  void def;
  return undeterminedFallback("no rule surface (empty/opaque-only or parse failure); diacritic mechanism undetermined");
}
