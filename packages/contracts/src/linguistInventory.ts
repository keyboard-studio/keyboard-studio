import { stripUndefined } from "./utils/charUtils";

export interface CasedLetters {
  lowercase: string[];
  uppercase: string[];
}

export interface AuxiliaryLetters extends CasedLetters {
  note?: string;
}

export type InventoryFlagIssue = "not-attested" | "cldr-omitted";

export interface InventoryFlag {
  char: string;
  issue: InventoryFlagIssue;
  note?: string;
}

export interface InventorySource {
  title: string;
  url?: string;
  kind?: "cldr" | "orthography" | "language-academy" | "corpus" | "other";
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

export interface LinguistInventory extends LinguistInventoryInit {}

// Reads a set field twice (test, then copy), as callers that pass accessors have always seen.
const optional = <T extends object, K extends keyof T>(init: T, key: K) =>
  (init[key] !== undefined ? { [key]: init[key] } : {}) as unknown as { [P in K]?: Exclude<T[P], undefined> };

export function makeLinguistInventory(init: LinguistInventoryInit): LinguistInventory {
  return stripUndefined({
    language: init.language,
    script: init.script,
    alphabetCore: init.alphabetCore,
    mandatoryDiacriticsAndLigatures: init.mandatoryDiacriticsAndLigatures,
    languageSpecificPunctuation: init.languageSpecificPunctuation,
    numerals: init.numerals,
    ...(init.alphabetAuxiliary !== undefined ? { alphabetAuxiliary: stripUndefined(init.alphabetAuxiliary) } : {}),
    ...optional(init, "digraphsAsPhonemeUnits"),
    ...optional(init, "nuktaAndBorrowedSoundMarkers"),
    ...optional(init, "independentVowels"),
    ...optional(init, "directionControlChars"),
    ...optional(init, "syllabicFinalMarkers"),
    ...optional(init, "flags"),
    ...optional(init, "sources"),
  });
}

// Deduplicated, first appearance wins; direction control characters are not part of the result.
export function linguistInventoryChars(inv: LinguistInventory): string[] {
  return [
    ...new Set([
      ...inv.alphabetCore.lowercase,
      ...inv.alphabetCore.uppercase,
      ...(inv.alphabetAuxiliary?.lowercase ?? []),
      ...(inv.alphabetAuxiliary?.uppercase ?? []),
      ...inv.mandatoryDiacriticsAndLigatures,
      ...inv.languageSpecificPunctuation,
      ...inv.numerals,
      ...(inv.digraphsAsPhonemeUnits ?? []),
      ...(inv.nuktaAndBorrowedSoundMarkers ?? []),
      ...(inv.independentVowels ?? []),
      ...(inv.syllabicFinalMarkers ?? []),
    ]),
  ];
}
