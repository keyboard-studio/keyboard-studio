// Documentation forms (spec 102): one fill-in form per shipped documentation file plus the shared
// welcome/help body, and the explanatory paragraph for each input mechanism, loaded from
// `packages/contracts/data/doc-forms.json`: content-owned data; this module is its type, schema and
// loader, mirroring axisPriors.ts.
// A form is plain text with two constructs, `{{id}}` and `{{#id}}…{{/id}}`. The engine renders them
// (`renderDocForm`) and its forms check test verifies that every slot a form names exists.

import { z } from "zod";
import data from "../data/doc-forms.json" with { type: "json" };

export type DocFormId = "readmeMd" | "readmeHtm" | "welcome" | "help" | "body" | "history" | "license";

export type DocMechanismId = "deadkeys" | "rightAlt" | "repeatToCycle" | "combiningOrder";

/** The variable sentences of README.md / readme.htm (spec 110); `{name}`-style placeholders are filled by the caller. */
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
  /** One paragraph per mechanism, rendered in DOC_MECHANISM_ORDER for the mechanisms a keyboard uses. */
  mechanisms: Record<DocMechanismId, string>;
  readmePhrases: Record<DocReadmePhraseId, string>;
}

/** Fills `{key}` placeholders; one without a value is left as written, so a missing value shows in review rather than vanishing. */
export function fillDocPhrase(phrase: string, values: Readonly<Record<string, string>>): string {
  return phrase.replace(/\{(\w+)\}/g, (placeholder, key: string) => values[key] ?? placeholder);
}

/** The fixed order mechanism paragraphs appear in. */
export const DOC_MECHANISM_ORDER: readonly DocMechanismId[] = ["deadkeys", "rightAlt", "repeatToCycle", "combiningOrder"];

const lines = z.array(z.string());
const text = z.string().min(1);

/** The on-disk shape of doc-forms.json. Every form and mechanism key is required; any other key fails. */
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

// Parsed at module load: a malformed data file throws here.
const parsed = DocFormsSchema.parse(data);

export const DOC_FORMS: DocForms = {
  ...parsed,
  forms: Object.fromEntries(
    Object.entries(parsed.forms).map(([id, formLines]) => [id, formLines.join("\n")]),
  ) as Record<DocFormId, string>,
};
