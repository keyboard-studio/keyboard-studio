// Encoding classifier (spec 041 US1, T013) — rule-structure archetype, `set`
// valueType with per-role sub-profiles.
//
// The codec normalizes literals (`'a'` and `U+0061` both parse to the same IR
// char node), so SOURCE SPELLING is not in the IR — it must be read from the
// `.kmn` text. We anchor to the IR rule population (each rule's `sourceLine`)
// for determinism, then classify that source line's spelling:
//
//   - Input LHS key-refs: `bare-vk` (`[K_A]`), `named-modifier` (`[SHIFT K_A]`),
//     `split-modifier` (2+ modifiers, e.g. `[NCAPS SHIFT K_A]`);
//   - Output/base/combining literals: `quoted-literal` (`'x'`/`"x"`) vs
//     `u-notation` (`U+XXXX` / `\uXXXX` / `dNNN`).
//
// The **match-kind axis** (key-ref vs char-ref vs mixed) is recorded distinctly
// in `subProfile` and is NEVER auto-normalized (it is semantic, not a
// behaviour-preserving spelling choice — FR-012). The distribution is the share
// of each concrete spelling tag over all classified tokens; minority spellings
// therefore show up as small distribution shares (AS-2).

import { ImportStatus, type KeyboardIR } from "@keyboard-studio/contracts";
import { mapImportStatus, computeAnalyzedCoverage } from "./outcome.js";
import { undeterminedFallback } from "./measurement.js";
import { eachRule } from "./ir-scan.js";
import type { Categorization, FacetDefinition } from "./types.js";
import type { ScannedKeyboard } from "./scan.js";

// Patterns are global and used only via `match`/`matchAll`, which are stateless
// per call (`lastIndex` never leaks across lines).
const KEY_GROUP = /\[([^\]]*)\]/g;
const U_NOTATION = /(?:U\+[0-9A-Fa-f]{4,6}|\\u[0-9A-Fa-f]{4}|\bd\d{2,6}\b)/g;
const QUOTED_LITERAL = /'[^']*'|"[^"]*"/g;
/** Named modifiers that may precede the vkey inside `[...]`. */
const MODIFIERS = ["SHIFT", "CTRL", "LCTRL", "RCTRL", "ALT", "LALT", "RALT", "ALTGR", "CAPS", "NCAPS", "LSHIFT", "RSHIFT"];
// Indexed by the number of modifier tokens in a `[...]` key reference, capped at 2.
const KEY_REF_SPELLINGS = ["bare-vk", "named-modifier", "split-modifier"];

const countOf = (text: string, pattern: RegExp): number => text.match(pattern)?.length ?? 0;

export function classifyEncoding(ir: KeyboardIR, def: FacetDefinition, kb: ScannedKeyboard): Categorization | null {
  void def;
  if (kb.kmnText === null) return null;
  const lines = kb.kmnText.split(/\r?\n/);
  // Tallied by spelling tag; iterated in sorted-tag order so any dominant pick
  // uses the same lexicographic tie-break as the rest of the tool (FR-006), not
  // the literal declaration order.
  const tally: Record<string, number> = {
    "bare-vk": 0,
    "named-modifier": 0,
    "quoted-literal": 0,
    "split-modifier": 0,
    "u-notation": 0,
  };
  let keyRefs = 0;
  let charRefInputs = 0;
  for (const { rule } of eachRule(ir)) {
    const line = rule.sourceLine === undefined ? undefined : lines[rule.sourceLine - 1];
    const arrow = line?.indexOf(">") ?? -1;
    if (line === undefined || arrow < 0) continue;
    const lhs = line.slice(0, arrow);
    const rhs = line.slice(arrow + 1);
    // Input LHS: key-references and their modifier spelling.
    const groups = [...lhs.matchAll(KEY_GROUP)];
    for (const [, inner] of groups) {
      const modifiers = inner!.trim().split(/\s+/).filter((token) => MODIFIERS.includes(token.toUpperCase()));
      tally[KEY_REF_SPELLINGS[Math.min(modifiers.length, 2)]!]! += 1;
    }
    keyRefs += groups.length;
    // Char-reference input (mnemonic): a literal on the LHS, not a [...] key.
    if (groups.length === 0 && countOf(lhs, QUOTED_LITERAL) + countOf(lhs, U_NOTATION) > 0) charRefInputs += 1;
    // Output RHS literal spelling.
    tally["quoted-literal"]! += countOf(rhs, QUOTED_LITERAL);
    tally["u-notation"]! += countOf(rhs, U_NOTATION);
  }

  let total = 0;
  for (const count of Object.values(tally)) total += count;
  if (total === 0) return null;
  const distribution: Record<string, number> = {};
  let dominantShare = 0;
  for (const [spelling, count] of Object.entries(tally)) {
    if (count === 0) continue;
    distribution[spelling] = count / total;
    dominantShare = Math.max(dominantShare, count / total);
  }
  return {
    value: Object.keys(distribution).sort(),
    distribution,
    confidence: null,
    confidenceClass: dominantShare >= 0.8 ? "confident" : "mixed",
    provenanceTier: "content-derived",
    evidenceSize: total,
    analyzedCoverage: computeAnalyzedCoverage(ir),
    analysisOutcome: mapImportStatus(ir.raw.length > 0 ? ImportStatus.CleanWithOpaque : ImportStatus.Clean),
    subProfile: { input: { matchKind: charRefInputs === 0 ? "key-ref" : keyRefs > 0 ? "mixed" : "char-ref" } },
  };
}

export function encodingFallback(kb: ScannedKeyboard, def: FacetDefinition): Categorization {
  void kb;
  void def;
  return undeterminedFallback("no classifiable encoding tokens; encoding undetermined");
}
