// Desktop combo-mechanism classifier (spec 041 US1, T012) — rule-structure,
// histogram archetype (like `strategy-fingerprint`, it carries a `distribution`,
// not a single-value consistency).
//
// Distribution over {direct-key, modifier-key, deadkey, context-match,
// os-compose} — each mechanism's share of the keyboard's keystroke rules
// (FR-011). Per rule, first matching mechanism wins:
//   - `deadkey`       — a deadkey appears in the rule's context or output;
//   - `modifier-key`  — the matched key carries a chord modifier (CTRL/ALT/…),
//                       i.e. a modifier-key combination (SHIFT/CAPS excluded —
//                       those are base/shift layers, not compose chords);
//   - `context-match` — the rule matches prior context (`context`/`any`/
//                       `index`/`notany`);
//   - `direct-key`    — a plain key producing output directly.
// `os-compose` has no rule-structure signal (delegation is invisible to the
// .kmn), so it simply never appears in the distribution.
import { ImportStatus, type KeyboardIR, type IRRule } from "@keyboard-studio/contracts";
import { mapImportStatus, computeAnalyzedCoverage } from "./outcome.js";
import { undeterminedFallback } from "./measurement.js";
import { eachRule, isKeystrokeRule } from "./ir-scan.js";
import type { Categorization, FacetDefinition } from "./types.js";
import type { ScannedKeyboard } from "./scan.js";

const CHORD_MODIFIERS = ["CTRL", "LCTRL", "RCTRL", "ALT", "LALT", "RALT", "ALTGR"];
const CONFIDENT_DOMINANT_SHARE = 0.8;

// context-match: the rule matches something BEFORE the struck key — a
// preceding char/deadkey literal, a context()/any()/index()/notany() ref. The
// struck key is the last context element (the token after the final `+`), so
// the "context prefix" is every earlier element. A `baselayout(...)` element is
// layout-scoping, not a compose context, so it alone does not make a rule
// context-match. This handles both `"x" + [K_Y]` (vkey key) and `";" +
// any(store)` (store-driven key) uniformly.
function mechanismOf({ context, output }: IRRule): string {
  const isDeadkey = (el: { kind: string }) => el.kind === "deadkey";
  if (context.some(isDeadkey) || output.some(isDeadkey)) return "deadkey";
  if (context.some((el) => el.kind === "vkey" && el.modifiers.some((m) => CHORD_MODIFIERS.includes(m)))) {
    return "modifier-key";
  }
  return context.slice(0, -1).some((el) => el.kind !== "baselayout") ? "context-match" : "direct-key";
}

export function classifyDesktopComboMechanism(ir: KeyboardIR, def: FacetDefinition): Categorization | null {
  void def;
  const mechanisms = eachRule(ir)
    .filter(({ rule, group }) => isKeystrokeRule(rule, group))
    .map(({ rule }) => mechanismOf(rule));
  const total = mechanisms.length;
  if (total === 0) return null;

  const distribution: Record<string, number> = {};
  let value = "";
  let dominantShare = 0;
  for (const mechanism of [...new Set(mechanisms)].sort()) {
    const share = mechanisms.filter((m) => m === mechanism).length / total;
    distribution[mechanism] = share;
    if (share > dominantShare) [value, dominantShare] = [mechanism, share];
  }
  return {
    value,
    distribution,
    confidence: null,
    confidenceClass: dominantShare >= CONFIDENT_DOMINANT_SHARE ? "confident" : "mixed",
    provenanceTier: "content-derived",
    evidenceSize: total,
    analyzedCoverage: computeAnalyzedCoverage(ir),
    analysisOutcome: mapImportStatus(ir.raw.length > 0 ? ImportStatus.CleanWithOpaque : ImportStatus.Clean),
  };
}

// No keystroke rules to analyze, so there is no honest value: `undetermined`.
export function desktopComboMechanismFallback(kb: ScannedKeyboard, def: FacetDefinition): Categorization {
  void kb;
  void def;
  return undeterminedFallback("no keystroke rules; desktop-combo-mechanism undetermined");
}
