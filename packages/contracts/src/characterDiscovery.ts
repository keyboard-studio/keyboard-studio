// see spec.md section 8 step 4 (Phase B — character coverage) — character discovery: deriving the
// target-character inventory by several methods.
// No single on-ramp can be assumed available (a requester may have no machine-readable text), so
// discovery is a menu of methods with a visual picker as the always-available fallback:
//   1. manual      — the user lists characters directly (no service needed).
//   2. text-sample — paste a corpus; harvest the distinct graphemes used.
//   3. linguist    — the orthography / authoritative-source method, an LLM linguist agent: given the
//                    language name + BCP47 it synthesizes a structured, NFC-normalized inventory from
//                    CLDR exemplarCharacters cross-referenced with orthography references, then a
//                    deterministic CLDR cross-check flags divergences. Returns a LinguistInventory
//                    (not a flat list) for the rich confirmation UI; usually the most reliable signal.
//   4. picker      — browse a script-scoped grid (CLDR exemplars for the language, falling back to
//                    the script's Unicode block); the fallback when the author has neither text nor
//                    a language the agent can resolve.
// Every method feeds the SAME confirmed inventory; the strategy selector (§7.2) then runs over it
// exactly as if the user had typed the list by hand. Sibling to the kbgen placement seeder
// (utilities/kbgen), which derives a starting inventory from Unicode/CLDR; the picker and the
// linguist cross-check reuse the same pinned signal.
// The linguist inventory is NFC (for character identification and display).
// How the keyboard normalizes its OUTPUT (e.g. the NFD reorder auto-emitted for Latin groups in
// Phase C', §8) is a separate, later concern.
// Out of scope (§16): none of these methods build a wordlist or prediction model.

import type { StartKeyboard } from "./startKeyboard";
import type { LinguistInventory } from "./linguistInventory";

/**
 * Which Phase B method surfaced a character. Carried on InventoryChar so the gallery can show
 * provenance ("you picked this" vs. "from the linguist inventory") and so re-running one method does
 * not clobber characters added by another.
 * @see spec.md §8 step 4
 */
export type DiscoveryMethod = "manual" | "text-sample" | "linguist" | "picker";

/**
 * One distinct character, a single grapheme cluster (a base letter plus its combining marks is one
 * entry, matching how a typist thinks of it). The user confirms or edits the inventory before it
 * drives Phase B; nothing here is authoritative.
 * Frequency is ADVISORY only — it may hint key placement (a frequent character deserves an easier
 * key) but the studio derives no wordlist or prediction model from it (§16).
 * @see spec.md §8 step 4
 */
export interface InventoryChar {
  /**
   * A single Unicode grapheme cluster.
   * @example "é"
   * @example "ng̃"
   */
  char: string;
  /** Occurrences in the source corpus; `text-sample` method only (no corpus to count for manual, linguist, picker). Advisory; never gating. */
  count?: number;
  /** True when the chosen base keyboard already produces this character in its default output set, so it is not new. Discovery diffs against the base so the gallery can grey out characters the user has for free. */
  inBaseOutput: boolean;
  method?: DiscoveryMethod;
}

/**
 * Results are ADVISORY input to the Phase B inventory — the user confirms which new characters to
 * support and how, and the strategy selector (§7.2) runs over the confirmed set. Each result is
 * tagged with its originating DiscoveryMethod and diffed against the base.
 * Out of scope (§16): no method builds a wordlist, frequency model, or predictive-text artifact.
 * @see spec.md §8 step 4 (Phase B)
 * @see spec.md §16 (predictive text / wordlists are post-v1)
 */
export interface CharacterDiscoveryService {
  /**
   * Distinct characters of a pasted `sample`, by descending frequency (ties by ascending code point,
   * for stable output), diffed against `base`. Whitespace and control characters are excluded and
   * grapheme segmentation makes a combining sequence one entry. An empty sample gives `[]`. Results
   * carry `method: "text-sample"`.
   * @see spec.md §8 step 4
   */
  harvestFromText(sample: string, base: StartKeyboard): Promise<InventoryChar[]>;

  /**
   * The linguist agent method. Orchestrates internally what were once separate steps (web search
   * for orthographies, document parse), which are not public methods. The result is ALWAYS presented
   * to the user for confirmation, never trusted silently; `flags` records CLDR cross-check
   * divergences (agent-added-but-unattested, or CLDR-attested-but-omitted). On confirmation, flatten
   * with `linguistInventoryChars` and merge into the inventory as `method: "linguist"`.
   * @param bcp47 - From Phase A (e.g. "tyv", "bm-Latn").
   * @param orthographyUrl - Optional verified orthography reference from Phase A; anchors the LLM
   *   prompt as a primary grounding signal rather than general knowledge alone.
   * @see spec.md §8 step 4
   * @see docs/prompts/character-inventory-linguist.md
   */
  synthesizeInventory(
    languageName: string,
    bcp47: string,
    orthographyUrl?: string
  ): Promise<LinguistInventory>;

  /**
   * Candidates for the visual picker, the always-available method for authors with neither text nor
   * orthography. Seeded from CLDR exemplars for `bcp47` when known (the authoritative "characters
   * this language uses"), else the Unicode block(s) of `base.script`. Diffed against `base` via
   * `inBaseOutput`; `count` is omitted; selections become inventory with `method: "picker"`.
   * @see spec.md §8 step 4
   */
  pickerCandidates(
    base: StartKeyboard,
    bcp47?: string
  ): Promise<InventoryChar[]>;
}
