import { stripUndefined } from "./utils/charUtils";
import { defined } from "./utils/defined";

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

export function makeLinguistInventory(init: LinguistInventoryInit): LinguistInventory {
  const { language, script, alphabetCore, mandatoryDiacriticsAndLigatures, languageSpecificPunctuation, numerals } = init;
  return stripUndefined({
    language,
    script,
    alphabetCore,
    mandatoryDiacriticsAndLigatures,
    languageSpecificPunctuation,
    numerals,
    ...defined({
      alphabetAuxiliary: init.alphabetAuxiliary && stripUndefined(init.alphabetAuxiliary),
      digraphsAsPhonemeUnits: init.digraphsAsPhonemeUnits,
      nuktaAndBorrowedSoundMarkers: init.nuktaAndBorrowedSoundMarkers,
      independentVowels: init.independentVowels,
      directionControlChars: init.directionControlChars,
      syllabicFinalMarkers: init.syllabicFinalMarkers,
      flags: init.flags,
      sources: init.sources,
    }),
  });
}

// Deduplicated, first appearance wins; direction control characters are not part of the result.
export function linguistInventoryChars(inv: LinguistInventory): string[] {
  return [
    ...new Set(
      [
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
      ].flatMap((chars) => chars ?? []),
    ),
  ];
}
