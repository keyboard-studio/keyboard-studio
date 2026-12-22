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
  /**
   * Keyman modifier tokens (`SHIFT`, `CTRL`, `LCTRL`, `RCTRL`, `ALT`, `LALT`, `RALT`, `CAPS`,
   * `NCAPS`); `[]` is unmodified. Order is not significant: `collisions` sorts them, so
   * `["SHIFT", "RALT"]` and `["RALT", "SHIFT"]` are the same slot.
   */
  modifiers: string[];
  /**
   * Non-"direct" candidates carry no rule-reconstruction data (no store ref, no deadkey id): a known
   * forward-compatibility seam, to be filled when the kbgen TS port or engine wiring needs to promote
   * a non-direct candidate into a Pattern.
   */
  mechanism: PlacementMechanism;
  priorSource: PriorSource;
  /**
   * Independent keyboards (fork-copy trees count once) that chose this placement; 0 for non-corpus sources.
   * @see spec.md §7.6 ("weight … by the number of independent keyboards")
   */
  priorCount: number;
  /**
   * In [0, 1]: an editable pre-fill above the UI's threshold, an advisory chip below it. An explicit
   * number, not a tier enum, so callers can apply their own threshold.
   * @see spec.md §8 §1096
   */
  confidence: number;
  /**
   * Corpus-attested base character of a "deadkey" / "store-index" candidate (e.g. "f" for ƒ);
   * present iff the corpus attested a base letter for this exact codepoint, otherwise omitted rather
   * than guessed from NFD decomposition or script-level statistics (consumer:
   * `getRankedSuggestionsForChar` in the studio's `placementSeeds.ts`). Always absent for "direct"
   * and "opaque".
   * @see spec.md §7.3 (S-02 deadkey strategy card)
   */
  baseLetter?: string;
}

/**
 * Candidates for one character, ranked best-first.
 *
 * Ordering invariant: `candidates[0]` is the highest-confidence proposal; candidates are sorted
 * descending by `confidence`, with ties broken by `priorCount` (higher wins), then by
 * `priorSource` priority ("corpus" > "manual" > "unicode-decomp" > "phonetic" > "confusable").
 * Consumers must assume no order beyond best-first (see `topCandidate`: no re-sort).
 * @see spec.md §7.6 ("ranked candidate list, not a single answer")
 */
export interface PlacementEntry {
  /** "U+XXXX", uppercase hex; not the raw character, to avoid JSON encoding issues. */
  codepoint: string;
  /** May be empty when the seeder found no viable placement. */
  candidates: PlacementCandidate[];
}

/**
 * The context fields sit on the map, not on each entry, because the seeder runs once per keyboard,
 * so they are uniform across entries; the §7.6 tuple describes extraction inputs, not per-entry
 * storage.
 * @see spec.md §7.6 (corpus-derived placement priors)
 * @see spec.md §8 §1096 (Phase B placement proposals)
 */
export interface PlacementMap {
  entries: PlacementEntry[];
  /** e.g. "fr-Latn-CI"; lets Phase B surface contextually relevant corpus citations. Absent without a language context. */
  bcp47Context?: string;
  /** e.g. "QWERTY", "AZERTY". Priors never cross base families (§7.6): AZERTY conventions must not bleed into QWERTY recommendations. Stored so consumers can verify the family before applying proposals. */
  baseLayoutFamily?: string;
  /** Version of the `placement-priors.json` snapshot the map was built from; lets the survey warn about a stale snapshot. */
  pinnedPriorsVersion?: string;
  /** The `touch` field of `placement-priors.json` (placement-priors v2), verbatim. */
  touch?: TouchPlacementEntry[];
}

// Touch (longpress) placement priors, placement-priors v2: a deliberately separate vocabulary from
// PlacementMechanism (§7.6 physical-key mechanisms). Touch mining asks which sub-key host(s) the
// corpus uses for a character's longpress, and must never be folded into PlacementMechanism, which
// only describes physical-key output mechanisms.

/**
 * A corpus-mined longpress host. `layerClass` buckets the host key's own top-level `.keyman-touch-layout`
 * layer id into "default" / "shift" / any other id folds to "other", since raw layer ids are
 * keyboard-idiosyncratic (see spec.md §7.6). Deliberately not derived from a sub-key's free-text
 * `layer` annotation (e.g. "rightalt"), which is applied inconsistently across the corpus and names
 * layers that do not always exist top-level.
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

/** Identical to PlacementMap, named separately to match the `XInit` factory convention (see `provenance.ts`). */
export type PlacementMapInit = PlacementMap;

/**
 * Drops top-level `undefined` keys only (clean under `exactOptionalPropertyTypes`); nothing is
 * validated (that belongs to the validator layer) and nested objects are shared by reference, so
 * producers must omit `baseLetter` entirely rather than set it to `undefined`.
 * Producer contracts trusted at call time: `confidence` in [0, 1]; `priorCount` >= 0 (0 for any
 * non-corpus `priorSource`); `codepoint` uppercase "U+XXXX"; `candidates` best-first in the §7.6
 * blending-precedence order (see `topCandidate`).
 * @see spec.md §7.6
 */
export function makePlacementMap(init: PlacementMapInit): PlacementMap {
  return stripUndefined({ ...init });
}

/**
 * `candidates[0]`, which also makes the access safe under `noUncheckedIndexedAccess`. Best-first is
 * the producer's §7.6 blending-precedence order, not confidence-descending: deliberately no re-sort
 * here, which would corrupt the precedence the seeder computed. If a sort by confidence is wanted,
 * it belongs in the producer. The top candidate drives the Phase B pre-fill; the rest are alternatives.
 * @see spec.md §7.6 (§7.6 blending-precedence order)
 * @see spec.md §8 §1096 (Phase B — pre-fill vs. advisory-chip threshold)
 */
export function topCandidate(entry: PlacementEntry): PlacementCandidate | undefined {
  return entry.candidates[0];
}

/**
 * Groups of two or more entries whose top candidates share a vkey + modifier set, in order of each
 * group's first member. Phase B surfaces a collision as one "resolve one" question rather than two
 * silent pre-fills, so only each entry's top candidate (the pre-fill proposal) is compared; lower
 * alternatives and entries with no candidates cannot collide.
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
