// Documentation forms (spec 102): one fill-in form per shipped documentation file plus the shared
// welcome/help body, and the explanatory paragraph for each input mechanism, loaded from
// `packages/contracts/data/doc-forms.json`.

import { z } from "zod";
import data from "../data/doc-forms.json" with { type: "json" };

export type DocFormId = "readmeMd" | "readmeHtm" | "welcome" | "help" | "body" | "history" | "license";

export type DocMechanismId = "deadkeys" | "rightAlt" | "repeatToCycle" | "combiningOrder";

/** The variable sentences of README.md / readme.htm (spec 110). */
export type DocReadmePhraseId =
  | "languageLine"
  | "languageLineNoScript"
  | "basedOn"
  | "basedOnWithLayout"
  | "useCaseLiteracy"
  | "useCaseMessaging"
  | "useCaseOfficial"
  | "compositionPrecomposed"
  | "compositionDecomposed"
  | "compositionMixed"
  | "fontGeneric"
  | "removedFrom"
  | "noteStartedFrom"
  | "noteAdaptedFrom"
  | "noteMethods"
  | "methodRightAlt"
  | "methodSequence"
  | "methodTouch"
  | "noteMarksPrefix"
  | "noteMarksPostfix"
  | "noteTouchFromDesktop"
  | "noteTouchAdapted"
  | "noteRemovedSwallow"
  | "noteRemovedPassThrough"
  | "noteRationale";

export interface DocForms {
  /** Each form joined from its JSON line array with "\n". */
  forms: Record<DocFormId, string>;
  mechanisms: Record<DocMechanismId, string>;
  readmePhrases: Record<DocReadmePhraseId, string>;
}

/** Fills `{key}` placeholders; one without a value is left as written. */
export function fillDocPhrase(phrase: string, values: Readonly<Record<string, string>>): string {
  return phrase.replace(/\{(\w+)\}/g, (placeholder, key: string) => values[key] ?? placeholder);
}

export const DOC_MECHANISM_ORDER: readonly DocMechanismId[] = ["deadkeys", "rightAlt", "repeatToCycle", "combiningOrder"];

const lines = z.array(z.string());
const text = z.string().min(1);

export const DocFormsSchema = z
  .object({
    forms: z
      .object({
        readmeMd: lines,
        readmeHtm: lines,
        welcome: lines,
        help: lines,
        body: lines,
        history: lines,
        license: lines,
      })
      .strict(),
    mechanisms: z
      .object({ deadkeys: text, rightAlt: text, repeatToCycle: text, combiningOrder: text })
      .strict(),
    readmePhrases: z
      .object({
        languageLine: text,
        languageLineNoScript: text,
        basedOn: text,
        basedOnWithLayout: text,
        useCaseLiteracy: text,
        useCaseMessaging: text,
        useCaseOfficial: text,
        compositionPrecomposed: text,
        compositionDecomposed: text,
        compositionMixed: text,
        fontGeneric: text,
        removedFrom: text,
        noteStartedFrom: text,
        noteAdaptedFrom: text,
        noteMethods: text,
        methodRightAlt: text,
        methodSequence: text,
        methodTouch: text,
        noteMarksPrefix: text,
        noteMarksPostfix: text,
        noteTouchFromDesktop: text,
        noteTouchAdapted: text,
        noteRemovedSwallow: text,
        noteRemovedPassThrough: text,
        noteRationale: text,
      })
      .strict(),
  })
  .strict();

const parsed = DocFormsSchema.parse(data);

export const DOC_FORMS: DocForms = {
  ...parsed,
  forms: Object.fromEntries(
    Object.entries(parsed.forms).map(([id, formLines]) => [id, formLines.join("\n")]),
  ) as Record<DocFormId, string>,
};
