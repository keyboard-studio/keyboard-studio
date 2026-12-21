// see spec.md section 8 step 4 (Phase B — character discovery via the linguist agent) — structured
// character inventory synthesized from authoritative sources
// The studio realizes this as an LLM "linguist agent" (the orthography discovery method, §8 Phase
// B).
// This NFC form is for character IDENTIFICATION and display; how the keyboard normalizes its
// OUTPUT (e.g. the NFD reorder auto-emitted for Latin groups in Phase C', §8) is a separate, later
// concern and is not constrained by the inventory's NFC form.
// The inventory is ALWAYS presented to the user for confirmation before it drives Phase B — never
// trusted silently (consistent with the §8 discovery principle).

import { stripUndefined } from "./utils/charUtils";

/** @see spec.md §8 step 4 */
export interface CasedLetters {
  lowercase: string[];
  uppercase: string[];
}

/** @see spec.md §8 step 4 */
export interface AuxiliaryLetters extends CasedLetters {
  note?: string;
}

/** @see spec.md §8 step 4 */
export type InventoryFlagIssue =
  | "not-attested" // agent included a char absent from CLDR exemplars + orthography
  | "cldr-omitted"; // CLDR exemplars attest a char the agent left out

/** @see spec.md §8 step 4 */
export interface InventoryFlag {
  char: string;
  issue: InventoryFlagIssue;
  note?: string;
}

/** @see spec.md §8 step 4 */
export interface InventorySource {
  title: string;
  url?: string;
  kind?: "cldr" | "orthography" | "language-academy" | "corpus" | "other";
}

/**
 * Structured, NFC-normalized character inventory for a language, synthesized by the linguist agent
 * (§8 Phase B, the orthography discovery method) from CLDR exemplarCharacters cross-referenced
 * with orthography references.
 * @see spec.md §8 step 4
 */
export interface LinguistInventory {
  language: string;
  script: string;
  alphabetCore: CasedLetters;
  alphabetAuxiliary?: AuxiliaryLetters;
  mandatoryDiacriticsAndLigatures: string[];
  languageSpecificPunctuation: string[];
  numerals: string[];
  /** Digraphs that function as single phoneme units (e.g. "sh", "ny");
   *  intended as an S-01 placement signal — engine adapter to implement
   *  (see utilities/kbgen/INTEGRATION.md). Latin scripts only.
   *  TODO: wire axis-accumulation in the engine adapter so this field
   *  actually adjusts A1/S-01 before relying on it. */
  digraphsAsPhonemeUnits?: string[];
  nuktaAndBorrowedSoundMarkers?: string[];
  independentVowels?: string[];
  directionControlChars?: string[];
  syllabicFinalMarkers?: string[];
  flags?: InventoryFlag[];
  sources?: InventorySource[];
}

export type LinguistInventoryInit = {
  language: string;
  script: string;
  alphabetCore: CasedLetters;
  alphabetAuxiliary?: AuxiliaryLetters;
  mandatoryDiacriticsAndLigatures: string[];
  languageSpecificPunctuation: string[];
  numerals: string[];
  digraphsAsPhonemeUnits?: string[];
  nuktaAndBorrowedSoundMarkers?: string[];
  independentVowels?: string[];
  directionControlChars?: string[];
  syllabicFinalMarkers?: string[];
  flags?: InventoryFlag[];
  sources?: InventorySource[];
};

// In the key order of a constructed inventory.
const INVENTORY_KEYS: readonly (keyof LinguistInventoryInit)[] = [
  "language",
  "script",
  "alphabetCore",
  "mandatoryDiacriticsAndLigatures",
  "languageSpecificPunctuation",
  "numerals",
  "alphabetAuxiliary",
  "digraphsAsPhonemeUnits",
  "nuktaAndBorrowedSoundMarkers",
  "independentVowels",
  "directionControlChars",
  "syllabicFinalMarkers",
  "flags",
  "sources",
];

/** @see spec.md §8 step 4 */
export function makeLinguistInventory(
  init: LinguistInventoryInit
): LinguistInventory {
  const inventory: Partial<Record<keyof LinguistInventoryInit, unknown>> = {};
  for (const key of INVENTORY_KEYS) {
    if (init[key] !== undefined) inventory[key] = init[key];
  }
  if (init.alphabetAuxiliary !== undefined) {
    inventory.alphabetAuxiliary = stripUndefined(init.alphabetAuxiliary);
  }
  return inventory as LinguistInventory;
}

/** @see spec.md §8 step 4 */
export function linguistInventoryChars(inv: LinguistInventory): string[] {
  const groups = [
    inv.alphabetCore.lowercase,
    inv.alphabetCore.uppercase,
    inv.alphabetAuxiliary?.lowercase,
    inv.alphabetAuxiliary?.uppercase,
    inv.mandatoryDiacriticsAndLigatures,
    inv.languageSpecificPunctuation,
    inv.numerals,
    inv.digraphsAsPhonemeUnits,
    inv.nuktaAndBorrowedSoundMarkers,
    inv.independentVowels,
    inv.syllabicFinalMarkers,
  ];
  return [...new Set(groups.flatMap((group) => group ?? []))];
}
