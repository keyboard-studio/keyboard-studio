// Documentation forms: the placeholder filler, the fixed mechanism order and
// the forms / mechanism paragraphs loaded from data/doc-forms.json.

import { describe, expect, it } from "vitest";

import { DOC_FORMS, DOC_MECHANISM_ORDER, fillDocPhrase } from "../../docForms";
import type { DocMechanismId } from "../../docForms";

/** Section names a form opens (`{{#id}}`) or closes (`{{/id}}`), sorted. */
function sectionTags(form: string, marker: "#" | "/"): string[] {
  const tags: string[] = [];
  for (const match of form.matchAll(/\{\{([#/])(\w+)\}\}/g)) {
    if (match[1] === marker && match[2] !== undefined) tags.push(match[2]);
  }
  return tags.sort();
}

describe("fillDocPhrase", () => {
  it("replaces a single placeholder with its value", () => {
    expect(fillDocPhrase("Based on {name}.", { name: "Basic Latin" })).toBe("Based on Basic Latin.");
  });

  it("replaces every placeholder, including a repeated one", () => {
    expect(fillDocPhrase("{a}-{b}-{a}", { a: "1", b: "2" })).toBe("1-2-1");
    expect(fillDocPhrase("{group}: {methods}.", { group: "Vowels", methods: "Right Alt, key sequences" })).toBe(
      "Vowels: Right Alt, key sequences.",
    );
  });

  it("leaves a placeholder with no value as written", () => {
    expect(fillDocPhrase("{count} characters of {name}", { count: "3" })).toBe("3 characters of {name}");
    expect(fillDocPhrase("{count} characters of {name}", {})).toBe("{count} characters of {name}");
  });

  it("fills a placeholder whose value is the empty string", () => {
    expect(fillDocPhrase("[{x}]", { x: "" })).toBe("[]");
    expect(fillDocPhrase("[{x}]", { y: "" })).toBe("[{x}]");
  });

  it("returns a phrase without placeholders unchanged, and the empty phrase as empty", () => {
    expect(fillDocPhrase("key sequences", { key: "K", sequences: "S" })).toBe("key sequences");
    expect(fillDocPhrase("", { name: "ignored" })).toBe("");
  });

  it("ignores values that no placeholder names", () => {
    expect(fillDocPhrase("For typing {languages}.", { languages: "Ewondo", script: "Latin" })).toBe(
      "For typing Ewondo.",
    );
  });

  it("matches placeholder keys by exact case", () => {
    expect(fillDocPhrase("{Name} and {name}", { name: "x" })).toBe("{Name} and x");
  });

  it("accepts letters, digits and underscores in a key", () => {
    expect(fillDocPhrase("{a_1}/{0}/{B2}", { a_1: "one", "0": "zero", B2: "two" })).toBe("one/zero/two");
  });

  it("does not treat braces around other text as a placeholder", () => {
    const values = { "": "empty", "a-b": "hyphen", " a ": "spaced", "a.b": "dotted", a: "A", b: "B" };
    expect(fillDocPhrase("{} {a-b} { a } {a.b}", values)).toBe("{} {a-b} { a } {a.b}");
    expect(fillDocPhrase("{a}{b} {a b}", values)).toBe("AB {a b}");
  });

  it("fills the inner braces of a doubled-brace slot", () => {
    expect(fillDocPhrase("{{id}}", { id: "X" })).toBe("{X}");
    expect(fillDocPhrase("{{id}}", {})).toBe("{{id}}");
  });

  it("inserts a value literally, with no replacement-pattern expansion", () => {
    expect(fillDocPhrase("<{a}>", { a: "$& $1 $$ $`" })).toBe("<$& $1 $$ $`>");
  });

  it("fills in one pass: a placeholder inside a value is filled only by a later call", () => {
    const values = { a: "{b}", b: "Z" };
    const once = fillDocPhrase("{a}!", values);
    expect(once).toBe("{b}!");
    const twice = fillDocPhrase(once, values);
    expect(twice).toBe("Z!");
    expect(fillDocPhrase(twice, values)).toBe("Z!");
  });

  it("completes a partly filled phrase on a second call", () => {
    const partly = fillDocPhrase("Based on {name} ({layout} layout).", { name: "EuroLatin" });
    expect(partly).toBe("Based on EuroLatin ({layout} layout).");
    expect(fillDocPhrase(partly, { layout: "QWERTY" })).toBe("Based on EuroLatin (QWERTY layout).");
  });

  it("gives the same result when the same call is repeated, with other calls in between", () => {
    const phrase = "{x} then {y} then {x}";
    const first = fillDocPhrase(phrase, { x: "1", y: "2" });
    expect(first).toBe("1 then 2 then 1");
    expect(fillDocPhrase("{y}{y}{y}{y}", { y: "ab" })).toBe("abababab");
    expect(fillDocPhrase(phrase, { x: "1", y: "2" })).toBe(first);
    expect(fillDocPhrase(phrase, { x: "9" })).toBe("9 then {y} then 9");
    expect(fillDocPhrase(phrase, { x: "1", y: "2" })).toBe(first);
  });
});

describe("DOC_MECHANISM_ORDER", () => {
  it("lists the four mechanisms in their fixed order", () => {
    expect(DOC_MECHANISM_ORDER).toEqual(["deadkeys", "rightAlt", "repeatToCycle", "combiningOrder"]);
  });

  it("names exactly the mechanisms DOC_FORMS has a paragraph for", () => {
    expect([...DOC_MECHANISM_ORDER].sort()).toEqual(Object.keys(DOC_FORMS.mechanisms).sort());
    const paragraphs = DOC_MECHANISM_ORDER.map((id: DocMechanismId) => DOC_FORMS.mechanisms[id]);
    expect(paragraphs.map((text) => text.split(" ")[0])).toEqual(["Some", "Some", "Some", "Accents"]);
  });
});

describe("DOC_FORMS", () => {
  it("holds forms, mechanisms and readme phrases, and nothing else", () => {
    expect(Object.keys(DOC_FORMS).sort()).toEqual(["forms", "mechanisms", "readmePhrases"]);
  });

  it("has one form per documentation file plus the shared body", () => {
    expect(Object.keys(DOC_FORMS.forms).sort()).toEqual([
      "body",
      "help",
      "history",
      "license",
      "readmeHtm",
      "readmeMd",
      "welcome",
    ]);
  });

  it("joins the two lines of the help form with a newline", () => {
    expect(DOC_FORMS.forms.help).toBe(
      "{{helpHeader}}{{#pageStyle}}<style>{{pageStyle}}</style>{{/pageStyle}}\n{{body}}",
    );
  });

  it("keeps blank lines and a trailing empty line when joining the license form", () => {
    expect(DOC_FORMS.forms.license).toBe(
      "{{#copyrightHolder}}Copyright © {{year}} {{copyrightHolder}}\n\n{{/copyrightHolder}}MIT License\n",
    );
  });

  it("loads the history form", () => {
    expect(DOC_FORMS.forms.history).toBe(
      "## {{version}} ({{date}})\n{{#lineage}}* {{lineage}}\n{{/lineage}}{{historyEntries}}",
    );
  });

  it("loads the welcome form", () => {
    expect(DOC_FORMS.forms.welcome).toBe(
      [
        "<!DOCTYPE html>",
        '<html{{#docLang}} lang="{{docLang}}"{{/docLang}}>',
        "<head>",
        '<meta charset="utf-8">',
        "<title>Start Using {{displayName}}</title>",
        "{{#pageStyle}}<style>{{pageStyle}}</style>{{/pageStyle}}",
        "</head>",
        "<body>",
        "{{body}}{{#layoutPictures}}",
        "{{layoutPictures}}{{/layoutPictures}}</body>",
        "</html>",
      ].join("\n"),
    );
  });

  it("loads the readme.htm form", () => {
    expect(DOC_FORMS.forms.readmeHtm).toBe(
      [
        "<!DOCTYPE html>",
        '<html{{#docLang}} lang="{{docLang}}"{{/docLang}}>',
        "<head>",
        '<meta charset="utf-8">',
        "<title>{{displayName}}</title>",
        "{{#pageStyle}}<style>{{pageStyle}}</style>{{/pageStyle}}",
        "</head>",
        "<body>",
        "{{#description}}<h1>{{displayName}}</h1>",
        "<p>{{description}}</p>{{/description}}",
        "{{#noDescription}}<p>{{displayName}} keyboard</p>{{/noDescription}}",
        "{{#readmeIntro}}<p>{{readmeIntro}}</p>{{/readmeIntro}}",
        "{{#addsLine}}<p>Adds: {{addsLine}}</p>{{/addsLine}}",
        "{{#fontLine}}<p>{{fontLine}}</p>{{/fontLine}}",
        "{{#typingTable}}<p>After installing, see the welcome page for how to type each character.</p>{{/typingTable}}",
        '{{#helpPageUrl}}<p>Help: <a href="{{helpPageUrl}}">{{helpPageUrl}}</a></p>{{/helpPageUrl}}',
        "</body>",
        "</html>",
      ].join("\n"),
    );
  });

  it("loads the shared body form", () => {
    expect(DOC_FORMS.forms.body).toBe(
      [
        "{{#pageHeading}}<h1>{{displayName}}</h1>{{/pageHeading}}",
        "{{#description}}<p>{{description}}</p>{{/description}}",
        "{{#noDescription}}<p>Welcome to {{displayName}}</p>{{/noDescription}}",
        "{{#languages}}<p>{{languages}}</p>{{/languages}}",
        "{{#fontNote}}{{fontNote}}{{/fontNote}}",
        "{{#usageTips}}<h2>Usage Tips</h2>{{usageTips}}{{/usageTips}}",
        "{{#credits}}<h2>Credits</h2>{{credits}}{{/credits}}",
        "{{#contactInfo}}<h2>Contact</h2>{{contactInfo}}{{/contactInfo}}",
        "{{#additionalDetail}}<h2>Additional Detail</h2>",
        "{{additionalDetail}}{{/additionalDetail}}",
        "{{#typingGuide}}<h2>Typing Guide</h2>{{typingGuide}}{{/typingGuide}}",
        "{{#mechanisms}}<h2>How This Keyboard Works</h2>{{mechanisms}}{{/mechanisms}}",
        "{{#touchNotes}}<h2>On Phones and Tablets</h2>{{touchNotes}}{{/touchNotes}}",
        "{{#characterInventory}}<h2>Characters on This Keyboard</h2>{{characterInventory}}{{/characterInventory}}",
      ].join("\n"),
    );
  });

  it("loads the README.md form as one string of newline-joined lines", () => {
    const lines = DOC_FORMS.forms.readmeMd.split("\n");
    expect(lines.slice(0, 7)).toEqual([
      "{{#displayName}}",
      "# {{displayName}}",
      "{{/displayName}}",
      "{{#description}}",
      "",
      "{{description}}",
      "{{/description}}",
    ]);
    expect(lines.slice(-5)).toEqual(["{{#platforms}}", "", "## Supported Platforms", "{{platforms}}", "{{/platforms}}"]);
    expect(lines).toHaveLength(77);
    expect(lines.filter((line) => line.startsWith("## "))).toEqual([
      "## Characters",
      "## How to type",
      "## Fonts",
      "## Tips",
      "## Known limitations",
      "## Design notes",
      "## Links",
      "## Supported Platforms",
    ]);
  });

  it("closes every section each form opens", () => {
    const opened = Object.entries(DOC_FORMS.forms).map(([id, form]) => [id, sectionTags(form, "#")]);
    const closed = Object.entries(DOC_FORMS.forms).map(([id, form]) => [id, sectionTags(form, "/")]);
    expect(opened).toEqual(closed);
    expect(sectionTags(DOC_FORMS.forms.welcome, "#")).toEqual(["docLang", "layoutPictures", "pageStyle"]);
    expect(sectionTags(DOC_FORMS.forms.license, "/")).toEqual(["copyrightHolder"]);
  });

  it("loads one explanatory paragraph per mechanism", () => {
    expect(DOC_FORMS.mechanisms).toEqual({
      deadkeys:
        "Some characters are typed in two steps. First press a dead key, which types nothing on its own, then press the letter. The typing guide lists each dead key sequence.",
      rightAlt:
        "Some characters are on a second layer reached with the right Alt key (AltGr). Hold right Alt and press the key shown in the typing guide.",
      repeatToCycle:
        "Some keys type a different character when pressed again. Press the key repeatedly to step through its characters.",
      combiningOrder:
        "Accents and other marks are typed after the letter they belong to. Type the base letter first, then the mark.",
    });
  });

  it("leaves a mechanism paragraph, which has no placeholder, unchanged when filled", () => {
    expect(fillDocPhrase(DOC_FORMS.mechanisms.repeatToCycle, { key: "K" })).toBe(
      "Some keys type a different character when pressed again. Press the key repeatedly to step through its characters.",
    );
  });
});
