// spec.md §7.6 "Corpus-derived placement priors" (v1.1.1, 2026-06-11).
// The PlacementMap is the seeder's per-keyboard output, consumed by the survey as §8 Phase B
// placement proposals. Each entry is a ranked candidate list, not a single answer (§7.6).
// Blending priority (§7.6): corpus prior (≥3 independent sources) → phonetic anchor →
// shift-pair consistency → visual/NFD anchor → base-key preservation → ergonomics tiebreak.
// Not a Pattern (§5) extension: the v1.1.1 amendment foreclosed that ("No §5 change"), and it
// never round-trips through Pattern.kmnFragment. See D-INT-1 in utilities/kbgen/INTEGRATION.md.

import { stripUndefined } from "./utils/charUtils";

/**
 * How a character reaches the output: a plain key rule ("direct", the only one the v1 seeder emits,
 * for S-01 and S-08), a deadkey sequence, an `index()` into a store, or anything else ("opaque").
 * @see spec.md §7.6
 * @see spec.md §7.3 (S-01, S-02, S-08 strategy cards)
 */
export type PlacementMechanism = "direct" | "deadkey" | "store-index" | "opaque";

/**
 * "corpus": ≥3 independent keyboards agree; "unicode-decomp": NFD anchor; "confusable": visual
 * anchor; "phonetic": IPA / supplement.json hint; "manual": curated `data/supplement.json` entry,
 * which outranks the algorithmic sources.
 * @see spec.md §7.6 ("anchor cascade: NFD → name → confusable → visual → phonetic")
 */
export type PriorSource = "corpus" | "unicode-decomp" | "confusable" | "phonetic" | "manual";

/**
 * `vkey` / `modifiers` are `KeyChord`'s fields.
 * @see spec.md §7.6 (blending / ranking)
 * @see spec.md §8 §1096 (Phase B pre-fill / advisory-chip rendering)
 */
export interface PlacementCandidate {
  /** Keyman `K_*` constant. */
  vkey: string;
  /** Keyman modifier tokens; order is not significant (`collisions` sorts them). */
  modifiers: string[];
  /** Non-"direct" candidates carry no rule-reconstruction data yet. */
  mechanism: PlacementMechanism;
  priorSource: PriorSource;
  /**
   * Independent keyboards (fork-copy trees count once) that chose this placement; 0 for non-corpus sources.
   * @see spec.md §7.6 ("weight … by the number of independent keyboards")
   */
  priorCount: number;
  /**
   * In [0, 1]: an editable pre-fill above the UI's threshold, an advisory chip below it.
   * @see spec.md §8 §1096
   */
  confidence: number;
  /**
   * Corpus-attested base character of a "deadkey" / "store-index" candidate (e.g. "f" for ƒ);
   * omitted, never guessed, without attestation.
   * @see spec.md §7.3 (S-02 deadkey strategy card)
   */
  baseLetter?: string;
}

/**
 * Candidates for one character, best-first; consumers must assume no other order.
 * @see spec.md §7.6 ("ranked candidate list, not a single answer")
 */
export interface PlacementEntry {
  /** "U+XXXX", uppercase hex. */
  codepoint: string;
  /** May be empty. */
  candidates: PlacementCandidate[];
}

/**
 * The context fields sit on the map, not on each entry, because the seeder runs once per keyboard.
 * @see spec.md §7.6 (corpus-derived placement priors)
 * @see spec.md §8 §1096 (Phase B placement proposals)
 */
export interface PlacementMap {
  entries: PlacementEntry[];
  /** e.g. "fr-Latn-CI". */
  bcp47Context?: string;
  /** e.g. "QWERTY". Priors never cross base families (§7.6). */
  baseLayoutFamily?: string;
  /** Version of the `placement-priors.json` snapshot the map was built from. */
  pinnedPriorsVersion?: string;
  /** The `touch` field of `placement-priors.json` (placement-priors v2), verbatim. */
  touch?: TouchPlacementEntry[];
}

// Touch (longpress) placement priors, placement-priors v2: a vocabulary kept apart from
// PlacementMechanism (§7.6 physical-key mechanisms) and never to be merged into it.

/**
 * A corpus-mined longpress host. `layerClass` buckets the host key's own outer layer id (see
 * spec.md §7.6), not a sub-key's free-text `layer` annotation.
 */
export interface TouchPlacementBase {
  /** The main key the longpress hangs off. */
  vkey: string;
  layerClass: "default" | "shift" | "other";
  priorCount: number;
}

/** @see spec.md §7.6 (corpus-derived placement priors, placement-priors v2) */
export interface TouchPlacementEntry {
  /** "U+XXXX". */
  codepoint: string;
  /** Descending `priorCount`. */
  hosts: TouchPlacementBase[];
}

export type PlacementMapInit = PlacementMap;

/**
 * Drops top-level `undefined` keys only; nothing is validated and nested objects are shared.
 * Producers keep `candidates` in the §7.6 blending-precedence order.
 * @see spec.md §7.6
 */
export function makePlacementMap(init: PlacementMapInit): PlacementMap {
  return stripUndefined({ ...init });
}

/**
 * `candidates[0]`: best-first is the producer's §7.6 blending-precedence order, which re-sorting by
 * confidence here would corrupt.
 * @see spec.md §7.6 (§7.6 blending-precedence order)
 * @see spec.md §8 §1096 (Phase B — pre-fill vs. advisory-chip threshold)
 */
export function topCandidate(entry: PlacementEntry): PlacementCandidate | undefined {
  return entry.candidates[0];
}

/**
 * Groups of two or more entries whose top candidates share a vkey + modifier set, in order of each
 * group's first member.
 * @see spec.md §8 §1096 ("Collisions … surfaced as a single resolve-one question")
 */
export function collisions(map: PlacementMap): PlacementEntry[][] {
  const bySlot = new Map<string, PlacementEntry[]>();
  for (const entry of map.entries) {
    const top = topCandidate(entry);
    if (!top) continue;
    const slot = `${top.vkey}|${[...top.modifiers].sort().join(",")}`;
    const group = bySlot.get(slot);
    if (group) group.push(entry);
    else bySlot.set(slot, [entry]);
  }
  return [...bySlot.values()].filter((group) => group.length > 1);
}
