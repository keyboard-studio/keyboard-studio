// Check 18.6 — KM_LINT_INVENTORY_UNCOVERED: every confirmed inventory
// character is produced by some reachable input sequence.
//
// RUN CONDITION (spec 084 Batch 4): runs when called with an inventory
// (lintWithContext requires keyboard IR + inventory) and the IR has no
// RawKmnFragments — opaque content the produced-set analysis cannot see
// through is the one real failure mode a guard protects against. No origin
// condition: the old `origin !== "scaffolded"` guard was unsatisfiable
// (every IR birth stamps "imported") and was deleted with the value.
//
// REACHABILITY-AWARE (spec 058 FR-007/008): a character produced only by an
// unreachable rule (e.g. orphan T_ rule) reports uncovered — nobody can type
// it. Safe here because no corpus surface supplies an inventory; the plain
// buildProducedSet view stays frozen for other consumers. Caveat: raw store
// items ({kind:"raw"}) are skipped by expansion, so a finding there may be a
// false positive — stated in every hint.

import {
  buildReachableProducedSet, linguistInventoryChars, type KeyboardIR, type LinguistInventory,
  type LintFinding,
} from "@keyboard-studio/contracts";

export function checkInventoryCoverage(ir: KeyboardIR, inventory: LinguistInventory, kmnPath: string): LintFinding[] {
  if (ir.raw.length > 0) return [];
  const { reachable: emittable } = buildReachableProducedSet(ir);
  // Composed/decomposed equivalence: a precomposed é covers U+0301, and
  // e + combining acute covers é — count every decomposition code point.
  const producible = new Set<string>(emittable);
  for (const p of emittable) for (const cp of p.normalize("NFD")) producible.add(cp);

  return linguistInventoryChars(inventory).flatMap((ch) => {
    const chNFC = ch.normalize("NFC");
    const covered = producible.has(chNFC) || [...chNFC.normalize("NFD")].every((cp) => producible.has(cp));
    if (covered) return [];
    const codePoint = chNFC.codePointAt(0)?.toString(16).toUpperCase().padStart(4, "0") ?? "?";
    return [{
      code: "KM_LINT_INVENTORY_UNCOVERED",
      severity: "warning",
      layer: "C",
      message: `Inventory character U+${codePoint} "${chNFC}" is not produced by any reachable rule in the keyboard.`,
      location: { file: kmnPath, line: 0 },
      hint: `Add an output rule that emits "${chNFC}" (U+${codePoint}), or verify it is covered via an ` +
        `opaque/raw fragment (static analysis does not see those). If your keyboard emits this character ` +
        `as a base codepoint followed by a combining mark (NFD/decomposed form), confirm that sequence ` +
        `normalizes to the expected NFC-precomposed codepoint — or mark the keyboard as having a raw ` +
        `fragment to suppress this check for abugida/abjad layouts where opaque store content handles composition.`,
    } satisfies LintFinding];
  });
}
