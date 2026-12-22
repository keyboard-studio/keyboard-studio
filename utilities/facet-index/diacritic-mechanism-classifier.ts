// Diacritic-mechanism classifier (spec 043 US2, T029) — rule-structure archetype.
// replacing-cycling, multi-family, none} (FR-020, data-model). A4 is a
// tie-break, validated against the three spec §7.5 A4 exemplars (el_pasifika →
import type { DiacriticBehavior, IRRule, KeyboardIR } from "@keyboard-studio/contracts";
import { computeAnalyzedCoverage } from "./outcome.js";
import { undeterminedFallback } from "./measurement.js";
import { eachRule, ruleContextPrefix } from "./ir-scan.js";
import type { Categorization, FacetDefinition } from "./types.js";
import type { ScannedKeyboard } from "./scan.js";

const COMBINING_MARK = /\p{M}/u;
const MULTI_FAMILY_MIN_SHARE = 0.25;

const isAccented = (ch: string): boolean => COMBINING_MARK.test(ch.normalize("NFD"));

// The characters of a store, following `outs(name)` references in its raw items; `seen` breaks cycles.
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

export function diacriticMechanismFallback(kb: ScannedKeyboard, def: FacetDefinition): Categorization {
  void kb;
  void def;
  return undeterminedFallback("no rule surface (empty/opaque-only or parse failure); diacritic mechanism undetermined");
}
