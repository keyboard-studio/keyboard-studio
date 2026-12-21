// see spec.md section 8 step 4 (Phase B — character coverage) — character discovery: deriving the
// target-character inventory by several methods
// Every method feeds the SAME confirmed inventory; the strategy selector (§7.2) then runs over it
// exactly as if the user had typed the list by hand.
// How the keyboard normalizes its OUTPUT (e.g. the NFD reorder auto-emitted for Latin groups in
// Phase C', §8) is a separate, later concern.
// Out of scope (§16): none of these methods build a wordlist or prediction model.

import type { StartKeyboard } from "./startKeyboard";
import type { LinguistInventory } from "./linguistInventory";

/** @see spec.md §8 step 4 */
export type DiscoveryMethod = "manual" | "text-sample" | "linguist" | "picker";

/**
 * Frequency is ADVISORY only — it may hint key placement (a frequent character deserves an easier
 * key) but the studio derives no wordlist or prediction model from it (§16).
 * @see spec.md §8 step 4
 */
export interface InventoryChar {
  /** A single Unicode grapheme cluster. */
  char: string;
  /** Occurrences in the source corpus; `text-sample` method only. */
  count?: number;
  /** True when the chosen base keyboard already produces this character. */
  inBaseOutput: boolean;
  method?: DiscoveryMethod;
}

/**
 * Results are ADVISORY input to the Phase B inventory — the user confirms which new characters to
 * support and how, and the strategy selector (§7.2) runs over the confirmed set.
 * Out of scope (§16): no method builds a wordlist, frequency model, or predictive-text artifact.
 * @see spec.md §8 step 4 (Phase B)
 * @see spec.md §16 (predictive text / wordlists are post-v1)
 */
export interface CharacterDiscoveryService {
  /** @see spec.md §8 step 4 */
  harvestFromText(sample: string, base: StartKeyboard): Promise<InventoryChar[]>;

  /** @see spec.md §8 step 4 */
  synthesizeInventory(
    languageName: string,
    bcp47: string,
    orthographyUrl?: string
  ): Promise<LinguistInventory>;

  /** @see spec.md §8 step 4 */
  pickerCandidates(
    base: StartKeyboard,
    bcp47?: string
  ): Promise<InventoryChar[]>;
}
