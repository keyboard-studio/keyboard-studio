// The loaded data tables: the criteria catalog and its per-band index, the
// script-class axis priors, and the readme phrases with their placeholders
// filled.

import { describe, expect, it } from "vitest";

import { AXIS_PRIORS } from "../../axisPriors";
import { ALL_CRITERIA, CRITERIA_BY_BAND } from "../../criteriaData";
import { DOC_FORMS, fillDocPhrase } from "../../docForms";

const BANDS = ["scaffolder-bake", "layer-c-enforce", "yellow-survey", "red-checklist"] as const;

const HOOK_OF_BAND = {
  "scaffolder-bake": "scaffolderRule",
  "layer-c-enforce": "lintRuleId",
  "yellow-survey": "surveyQuestionId",
  "red-checklist": "preSubmitChecklistText",
} as const;

const SCRIPT_CLASSES = ["alphabetic", "abugida", "abjad", "syllabary", "logographic"] as const;
const SCALES = ["tiny", "small", "medium", "large", "massive"] as const;

describe("ALL_CRITERIA", () => {
  it("is an array of criteria with unique ids, none dropped from the catalog", () => {
    expect(Array.isArray(ALL_CRITERIA)).toBe(true);
    const ids = new Set(ALL_CRITERIA.map((c) => c.id));
    expect(ids.size).toBe(ALL_CRITERIA.length);
    expect(ids.size).toBeGreaterThanOrEqual(211);
  });

  it("keeps the catalog's order, starting with criterion 1.1", () => {
    expect(ALL_CRITERIA[0]).toEqual({
      id: "1.1-no-files-outside-keyboard-folder",
      section: "1. Repository hygiene",
      band: "layer-c-enforce",
      description: "No files modified outside the keyboard's own folder",
      lintRuleId: "KM_LINT_FILES_OUTSIDE_FOLDER",
    });
    expect(ALL_CRITERIA.slice(1, 4).map((c) => c.id)).toEqual([
      "1.2-keyboard-under-release-or-experimental",
      "1.2b-keyboard-under-release-or-experimental",
      "1.3-keyboard-under-organizing-folder",
    ]);
  });

  it("gives every criterion an id, a numbered section and a description", () => {
    for (const c of ALL_CRITERIA) {
      expect(c.id).toMatch(/^\d+\.\d+[a-z]?-[a-z0-9-]+$/);
      expect(c.section).toMatch(/^\d+\. \S/);
      expect(c.id.split(".")[0]).toBe(c.section.split(".")[0]);
      expect(typeof c.description).toBe("string");
      expect(c.description.length).toBeGreaterThan(0);
    }
  });

  it("gives every criterion the hook of its own band and of no other band", () => {
    for (const c of ALL_CRITERIA) {
      expect(BANDS).toContain(c.band);
      const row: Record<string, unknown> = { ...c };
      for (const band of BANDS) {
        const hook = HOOK_OF_BAND[band];
        if (band === c.band) {
          expect(typeof row[hook], `${c.id} ${hook}`).toBe("string");
          expect(String(row[hook]).length, `${c.id} ${hook}`).toBeGreaterThan(0);
        } else {
          expect(hook in row, `${c.id} ${hook}`).toBe(false);
        }
      }
    }
  });

  it("tags a criterion's principle, where it has one, with a DISCUS principle", () => {
    const principles = ["discoverability", "intuition", "simplicity", "consistency", "usability", "standards"];
    const tagged = ALL_CRITERIA.filter((c) => c.principle !== undefined);
    expect(tagged.length).toBeGreaterThan(0);
    for (const c of tagged) {
      expect(principles).toContain(c.principle);
      expect(c.section).toBe("18. Design heuristics (DISCUS)");
    }
    expect("principle" in ALL_CRITERIA[0]!).toBe(false);
  });

  it("loads a scaffolder-bake row with its scaffolder rule", () => {
    expect(ALL_CRITERIA.find((c) => c.id === "19.1-import-attribution-in-pr-body")).toEqual({
      id: "19.1-import-attribution-in-pr-body",
      section: "19. Import output",
      band: "scaffolder-bake",
      scaffolderRule: "emit-import-attribution-block",
      description:
        "When a keyboard was adapted from a release/ keyboard, the PR body must include the attribution block (adapted-from path, commit SHA, round-trip status, opaque feature inventory). Auto-enforced by the output service at PR submission time.",
    });
  });

  it("loads a layer-c-enforce row with its lint rule and principle", () => {
    expect(ALL_CRITERIA.find((c) => c.id === "18.1-longpress-within-limit")).toEqual({
      id: "18.1-longpress-within-limit",
      section: "18. Design heuristics (DISCUS)",
      band: "layer-c-enforce",
      principle: "simplicity",
      lintRuleId: "KM_WARN_LONGPRESS_OVERSIZE",
      description:
        "No touch long-press menu offers more than 8 options (warning), and none exceeds the hard cap of 10",
    });
  });

  it("loads a yellow-survey row with its survey question", () => {
    expect(ALL_CRITERIA.find((c) => c.id === "3.2-history-header-sensible")).toEqual({
      id: "3.2-history-header-sensible",
      section: "3. `HISTORY.md`",
      band: "yellow-survey",
      description: "HISTORY.md header is sensible",
      surveyQuestionId: "history-header-sensible",
    });
  });

  it("loads a red-checklist row with its checklist text", () => {
    expect(ALL_CRITERIA.find((c) => c.id === "4.3-copyright-holder-is-authorized")).toEqual({
      id: "4.3-copyright-holder-is-authorized",
      section: "4. `LICENSE.md` (copyright)",
      band: "red-checklist",
      description: "Copyright holder is the author or a legal entity they are authorized to claim",
      preSubmitChecklistText:
        "The copyright holder named in LICENSE.md is the author or a legal entity the author is authorized to represent",
    });
  });

  it("covers the nineteen numbered sections, first met in ascending order", () => {
    const sections: string[] = [];
    for (const c of ALL_CRITERIA) {
      if (!sections.includes(c.section)) sections.push(c.section);
    }
    expect(sections).toEqual([
      "1. Repository hygiene",
      "2. Version bumping",
      "3. `HISTORY.md`",
      "4. `LICENSE.md` (copyright)",
      "5. `README.md`",
      "6. Documentation files (`source/`)",
      "7. Keyboard source (`.kpj` → Keyboards tab → `.kmn`)",
      "8. Package contents (`.kps` → Packaging tab → Files)",
      "9. Font licensing",
      "10. Package metadata (`.kps`)",
      "11. Online help (`source/help/<name>.php`)",
      "12. Language tagging (BCP47)",
      "13. Encoding / script issues",
      "14. Authorship / change provenance",
      "15. Deprecating a keyboard",
      "16. Partner-organization packages",
      "17. Build trigger",
      "18. Design heuristics (DISCUS)",
      "19. Import output",
    ]);
  });
});

describe("CRITERIA_BY_BAND", () => {
  it("has exactly the four bands as keys", () => {
    expect(Object.keys(CRITERIA_BY_BAND).sort()).toEqual([...BANDS].sort());
  });

  it("holds under each band the criteria of that band, in catalog order", () => {
    for (const band of BANDS) {
      const expected = ALL_CRITERIA.filter((c) => c.band === band);
      expect(CRITERIA_BY_BAND[band].length, band).toBeGreaterThan(0);
      expect(CRITERIA_BY_BAND[band], band).toEqual(expected);
      expect(CRITERIA_BY_BAND[band].every((c) => c.band === band), band).toBe(true);
    }
  });

  it("partitions the catalog: every criterion is under one band only", () => {
    const indexed = BANDS.flatMap((band) => CRITERIA_BY_BAND[band].map((c) => c.id));
    expect(indexed).toHaveLength(ALL_CRITERIA.length);
    expect([...indexed].sort()).toEqual(ALL_CRITERIA.map((c) => c.id).sort());
  });

  it("starts each band with the first criterion the catalog has for it", () => {
    expect(BANDS.map((band) => CRITERIA_BY_BAND[band][0]?.id)).toEqual([
      "1.2-keyboard-under-release-or-experimental",
      "1.1-no-files-outside-keyboard-folder",
      "3.2-history-header-sensible",
      "4.3-copyright-holder-is-authorized",
    ]);
  });

  it("files a known criterion under its band and under no other", () => {
    const id = "18.12-meets-legal-accessibility-requirements";
    expect(BANDS.filter((band) => CRITERIA_BY_BAND[band].some((c) => c.id === id))).toEqual(["red-checklist"]);
    expect(CRITERIA_BY_BAND["red-checklist"].find((c) => c.id === id)).toEqual({
      id,
      section: "18. Design heuristics (DISCUS)",
      band: "red-checklist",
      principle: "standards",
      preSubmitChecklistText:
        "This keyboard complies with any legislated or accessibility requirements for its target locale — if you are unsure whether requirements apply, check before submitting.",
      description:
        "The keyboard meets any applicable legislated, societal, and accessibility requirements for its locale",
    });
  });
});

describe("AXIS_PRIORS", () => {
  it("has a row per script class and a cell per scale", () => {
    expect(Object.keys(AXIS_PRIORS).sort()).toEqual([...SCRIPT_CLASSES].sort());
    for (const scriptClass of SCRIPT_CLASSES) {
      expect(Object.keys(AXIS_PRIORS[scriptClass]).sort(), scriptClass).toEqual([...SCALES].sort());
    }
  });

  it("fills all five phase-gated axes for an alphabetic script at every scale", () => {
    for (const scale of SCALES) {
      const cell = AXIS_PRIORS.alphabetic[scale];
      expect(cell, scale).toEqual({
        markInputOrder: "prefix",
        diacriticBehavior: "none",
        multiMode: "single",
        constraintEnforcement: "none",
        remapPosture: "addition",
      });
      expect(Object.keys(cell).sort(), scale).toEqual([
        "constraintEnforcement",
        "diacriticBehavior",
        "markInputOrder",
        "multiMode",
        "remapPosture",
      ]);
    }
  });

  it("omits the alphabetic-only axes for every other script class", () => {
    for (const scriptClass of SCRIPT_CLASSES.filter((s) => s !== "alphabetic")) {
      for (const scale of SCALES) {
        const cell = AXIS_PRIORS[scriptClass][scale];
        const where = `${scriptClass}/${scale}`;
        expect(cell, where).toEqual({
          diacriticBehavior: "none",
          multiMode: "single",
          constraintEnforcement: "none",
        });
        expect(Object.keys(cell).sort(), where).toEqual(["constraintEnforcement", "diacriticBehavior", "multiMode"]);
      }
    }
  });

  it("never fills markInputOrder with postfix", () => {
    const orders = SCRIPT_CLASSES.flatMap((scriptClass) =>
      SCALES.map((scale) => AXIS_PRIORS[scriptClass][scale].markInputOrder),
    );
    expect(orders).toHaveLength(25);
    expect(orders.filter((order) => order !== undefined && order !== "prefix")).toEqual([]);
    expect(orders.filter((order) => order === "prefix")).toHaveLength(5);
  });
});

describe("DOC_FORMS.readmePhrases", () => {
  it("holds the twenty-five readme phrases", () => {
    expect(Object.keys(DOC_FORMS.readmePhrases).sort()).toEqual([
      "basedOn",
      "basedOnWithLayout",
      "compositionDecomposed",
      "compositionMixed",
      "compositionPrecomposed",
      "fontGeneric",
      "languageLine",
      "languageLineNoScript",
      "methodRightAlt",
      "methodSequence",
      "methodTouch",
      "noteAdaptedFrom",
      "noteMarksPostfix",
      "noteMarksPrefix",
      "noteMethods",
      "noteRationale",
      "noteRemovedPassThrough",
      "noteRemovedSwallow",
      "noteStartedFrom",
      "noteTouchAdapted",
      "noteTouchFromDesktop",
      "removedFrom",
      "useCaseLiteracy",
      "useCaseMessaging",
      "useCaseOfficial",
    ]);
  });

  it("loads the phrases with their placeholders as written", () => {
    const phrases = DOC_FORMS.readmePhrases;
    expect(phrases.languageLine).toBe("For typing {languages} in the {script} script.");
    expect(phrases.languageLineNoScript).toBe("For typing {languages}.");
    expect(phrases.basedOnWithLayout).toBe("Based on {name} ({layout} layout).");
    expect(phrases.noteMethods).toBe("{group}: {methods}.");
    expect(phrases.noteRationale).toBe("{text}");
    expect(phrases.methodTouch).toBe("touch long-press or flick");
    expect(phrases.useCaseLiteracy).toBe("school and literacy materials");
    expect(phrases.noteMarksPrefix).toBe("Marks are typed before the letter they belong to.");
    expect(phrases.noteMarksPostfix).toBe("Marks are typed after the letter they belong to.");
  });

  it("fills the language line, with and without a script", () => {
    const phrases = DOC_FORMS.readmePhrases;
    expect(fillDocPhrase(phrases.languageLine, { languages: "Ewondo, Bulu", script: "Latin" })).toBe(
      "For typing Ewondo, Bulu in the Latin script.",
    );
    expect(fillDocPhrase(phrases.languageLineNoScript, { languages: "Ewondo" })).toBe("For typing Ewondo.");
  });

  it("fills the based-on, started-from and removed-from phrases", () => {
    const phrases = DOC_FORMS.readmePhrases;
    expect(fillDocPhrase(phrases.basedOn, { name: "EuroLatin" })).toBe("Based on EuroLatin.");
    expect(fillDocPhrase(phrases.basedOnWithLayout, { name: "EuroLatin", layout: "QWERTY" })).toBe(
      "Based on EuroLatin (QWERTY layout).",
    );
    expect(fillDocPhrase(phrases.noteStartedFrom, { name: "EuroLatin" })).toBe("Started from EuroLatin.");
    expect(fillDocPhrase(phrases.removedFrom, { name: "EuroLatin" })).toBe("Removed from EuroLatin");
    expect(fillDocPhrase(phrases.noteTouchAdapted, { name: "EuroLatin" })).toBe(
      "The touch layout was adapted from EuroLatin.",
    );
  });

  it("fills the removal notes with a count and a name", () => {
    const phrases = DOC_FORMS.readmePhrases;
    const values = { count: "3", name: "EuroLatin" };
    expect(fillDocPhrase(phrases.noteRemovedSwallow, values)).toBe(
      "3 characters of EuroLatin were removed; those keys now do nothing.",
    );
    expect(fillDocPhrase(phrases.noteRemovedPassThrough, values)).toBe(
      "3 characters of EuroLatin were removed; those keys now type what the computer's own layout gives.",
    );
  });

  it("builds a methods note from the method phrases", () => {
    const phrases = DOC_FORMS.readmePhrases;
    const methods = [phrases.methodRightAlt, phrases.methodSequence, phrases.methodTouch].join(", ");
    expect(fillDocPhrase(phrases.noteMethods, { group: "Vowels", methods })).toBe(
      "Vowels: Right Alt, key sequences, touch long-press or flick.",
    );
  });

  it("returns the rationale text itself, and the bare placeholder when no text is given", () => {
    const phrases = DOC_FORMS.readmePhrases;
    expect(fillDocPhrase(phrases.noteRationale, { text: "Tone marks sit on the home row." })).toBe(
      "Tone marks sit on the home row.",
    );
    expect(fillDocPhrase(phrases.noteRationale, { text: "" })).toBe("");
    expect(fillDocPhrase(phrases.noteRationale, {})).toBe("{text}");
  });

  it("leaves a phrase without placeholders, and a placeholder without a value, as loaded", () => {
    const phrases = DOC_FORMS.readmePhrases;
    expect(fillDocPhrase(phrases.fontGeneric, { name: "unused" })).toBe(
      "Some of these characters need a font that supports them. Without one they may show as empty boxes.",
    );
    expect(fillDocPhrase(phrases.noteAdaptedFrom, {})).toBe("Adapted from the previous release of this keyboard.");
    expect(fillDocPhrase(phrases.languageLine, { languages: "Ewondo" })).toBe(
      "For typing Ewondo in the {script} script.",
    );
  });
});
