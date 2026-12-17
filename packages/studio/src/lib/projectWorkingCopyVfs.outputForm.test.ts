// projectWorkingCopyVfs step 2 (spec 106 US3, FR-020..FR-023): the recorded
// output form and the mark attachment matrix reach the engine, and a
// projection-time uniformity scan warns on wrong-form text the assignments
// introduced (plan P2.4).

import { describe, expect, it } from "vitest";
import { createVirtualFS, makePattern } from "@keyboard-studio/contracts";
import type { MechanismAssignment, OutputForm, Pattern } from "@keyboard-studio/contracts";
import { parseKmn } from "@keyboard-studio/engine";

import { projectWorkingCopyVfs, type MarksGuardsInput } from "./projectWorkingCopyVfs.ts";
import {
  formViolations,
  outputFormWarning,
  touchLayoutFormViolations,
  touchLayoutFormWarning,
} from "./outputFormUniformity.ts";

const CARON = "̌";

const KMN = [
  "store(&NAME) 'Projected'",
  "store(&VERSION) '14.0'",
  "begin Unicode > use(main)",
  "group(main) using keys",
  "+ [K_A] > 'a'",
  "",
].join("\n");

function pattern(id: string, questions: string[], kmnFragment: string): Pattern {
  return makePattern({
    id,
    title: id,
    description: id,
    category: "desktop",
    appliesTo: [],
    questions: questions.map((q) => ({ id: q, prompt: q, answerType: "text" as const })),
    kmnFragment,
    tests: [],
    validatedForFamilies: [],
    sourceKeyboards: [],
    reviewedBy: "",
    reviewDate: "2026-10-29",
  });
}

const SWAP = pattern("simple_swap", ["kmnRules"], "{{kmnRules}}\n");
// An id the seam does not know, so it passes through unrewritten.
const LITERAL = pattern("literal_rule", ["kmnRules"], "{{kmnRules}}\n");
const patterns = new Map([SWAP, LITERAL].map((p) => [p.id, p]));

function assign(patternId: string, rules: string): MechanismAssignment {
  return {
    scope: "individual",
    target: "ǒ",
    modality: "physical",
    mechanisms: [{ patternId, strategyId: "S-01", slotValues: { kmnRules: rules } }],
    source: "user",
  };
}

function guards(outputForm: OutputForm): MarksGuardsInput {
  return {
    worklist: {
      ownLetterUnits: ["o"],
      markUnits: [{ mark: CARON, inputOrder: "postfix" }],
      blockedCombinations: [],
    },
    outputForm,
  };
}

function project(assignments: MechanismAssignment[], marksGuards: MarksGuardsInput | null) {
  const vfs = createVirtualFS();
  vfs.set("source/projected.kmn", KMN, false);
  const result = projectWorkingCopyVfs({
    vfs,
    keyboardId: "projected",
    startIr: parseKmn(KMN, "projected").ir,
    deletedNodeIds: new Set(),
    assignments,
    getPattern: (id) => patterns.get(id),
    identity: null,
    marksGuards,
  });
  const entry = vfs.get("source/projected.kmn");
  return { kmn: typeof entry?.content === "string" ? entry.content : "", warnings: result.warnings };
}

describe("projectWorkingCopyVfs — output form (spec 106 US3)", () => {
  it("rewrites an S-01 output into the recorded form and raises no warning", () => {
    const { kmn, warnings } = project([assign("simple_swap", "+ [K_Q] > U+01D2")], guards("base-plus-mark"));
    expect(kmn).toContain("+ [K_Q] > U+006F U+030C");
    expect(warnings.filter((w) => w.includes("output form"))).toEqual([]);
  });

  it("leaves output alone with no marks decision", () => {
    const { kmn, warnings } = project([assign("simple_swap", "+ [K_Q] > U+01D2")], null);
    expect(kmn).toContain("+ [K_Q] > U+01D2");
    expect(warnings.filter((w) => w.includes("output form"))).toEqual([]);
  });

  it("warns when generated text is in the wrong form", () => {
    const { warnings } = project([assign("literal_rule", "+ [K_Q] > U+01D2")], guards("base-plus-mark"));
    expect(warnings.some((w) => w.startsWith("[project-working-copy] output form base-plus-mark") && w.includes("U+01D2"))).toBe(true);
  });

  it("warns under ready-made on a decomposed run, and not on the start keyboard's own text", () => {
    const { warnings } = project([assign("literal_rule", "+ [K_Q] > U+006F U+030C")], guards("ready-made"));
    expect(warnings.some((w) => w.includes("output form ready-made") && w.includes("U+006F U+030C"))).toBe(true);
  });
});

describe("formViolations / outputFormWarning", () => {
  const kmn = (rule: string) => `${KMN}${rule}\n`;

  it("flags precomposed text under base-plus-mark and decomposed text under ready-made", () => {
    expect([...formViolations(kmn("+ [K_Q] > U+01D2"), "projected", "base-plus-mark")]).toEqual(["ǒ"]);
    expect([...formViolations(kmn("+ [K_Q] > U+006F U+030C"), "projected", "ready-made")]).toEqual([
      `o${CARON}`,
    ]);
    expect(formViolations(kmn("+ [K_Q] > U+006F U+030C"), "projected", "base-plus-mark").size).toBe(0);
  });

  it("blames only runs the assignments introduced", () => {
    const before = new Set(["ǒ"]);
    expect(outputFormWarning(before, new Set(["ǒ"]), "base-plus-mark")).toBeUndefined();
    expect(outputFormWarning(before, new Set(["ǒ", "ǎ"]), "base-plus-mark")).toContain("U+01CE");
  });
});

describe("projectWorkingCopyVfs — touch output form (#2335)", () => {
  const LAYOUT = JSON.stringify({
    tablet: {
      layer: [
        {
          id: "default",
          row: [
            {
              id: 1,
              key: [
                { id: "K_A", text: "a", sk: [{ id: "U_00E0", text: "à" }] },
              ],
            },
          ],
        },
      ],
    },
  });

  function projectWithLayout(
    kmn: string,
    marksGuards: MarksGuardsInput | null,
    layoutJson: string = LAYOUT,
  ) {
    const vfs = createVirtualFS();
    vfs.set("source/projected.kmn", kmn, false);
    vfs.set("source/projected.keyman-touch-layout", layoutJson, false);
    const result = projectWorkingCopyVfs({
      vfs,
      keyboardId: "projected",
      startIr: parseKmn(kmn, "projected").ir,
      deletedNodeIds: new Set(),
      assignments: [],
      getPattern: (id) => patterns.get(id),
      identity: null,
      marksGuards,
    });
    const entry = vfs.get("source/projected.kmn");
    const layoutEntry = vfs.get("source/projected.keyman-touch-layout");
    return {
      kmn: typeof entry?.content === "string" ? entry.content : "",
      layout: typeof layoutEntry?.content === "string" ? layoutEntry.content : "",
      warnings: result.warnings,
    };
  }

  it("generates the touch-form rule for a wrong-form longpress id, with no uniformity warning", () => {
    const { kmn, warnings } = projectWithLayout(KMN, guards("base-plus-mark"));
    expect(kmn).toContain("+ [U_00E0] > U+0061 U+0300");
    expect(warnings.filter((w) => w.includes("output form"))).toEqual([]);
  });

  it("generates nothing with no marks decision", () => {
    const { kmn } = projectWithLayout(KMN, null);
    expect(kmn).not.toContain("U_00E0");
  });

  // KMN is &VERSION 14.0: a multi-part U_ id cannot compile in the layout,
  // so it ships renamed to T_0061_0300 with a generated rule, &VERSION
  // untouched, and the uniformity scan does not flag the renamed key.
  const MULTI_LAYOUT = JSON.stringify({
    tablet: {
      layer: [
        {
          id: "default",
          row: [
            {
              id: 1,
              key: [{ id: "K_A", text: "a", sk: [{ id: "U_0061_0300", text: "à" }] }],
            },
          ],
        },
      ],
    },
  });

  it("below &VERSION 15 a multi-part id ships renamed to a T_ id with its rule, no uniformity warning", () => {
    const { kmn, layout, warnings } = projectWithLayout(
      KMN,
      guards("base-plus-mark"),
      MULTI_LAYOUT,
    );
    expect(layout).toContain('"T_0061_0300"');
    expect(layout).not.toContain("U_0061_0300");
    expect(kmn).toContain("+ [T_0061_0300] > U+0061 U+0300");
    expect(kmn).toContain("store(&VERSION) '14.0'");
    expect(warnings.filter((w) => w.includes("output form"))).toEqual([]);
  });

  it("a hand-written rule keying a multi-part id below 15 warns as orphaned; the rename still ships", () => {
    const handRuled = `${KMN}+ [U_0061_0300] > 'x'\n`;
    const { kmn, layout, warnings } = projectWithLayout(
      handRuled,
      guards("base-plus-mark"),
      MULTI_LAYOUT,
    );
    expect(layout).toContain('"T_0061_0300"');
    expect(kmn).toContain("+ [U_0061_0300] > U+0078"); // never rewritten
    expect(kmn).toContain("+ [T_0061_0300] > U+0061 U+0300");
    expect(
      warnings.some(
        (w) =>
          w.includes("hand-written rule keys U_0061_0300") &&
          w.includes("renamed to T_0061_0300") &&
          w.includes("no longer fires"),
      ),
    ).toBe(true);
    expect(warnings.some((w) => w.includes("not uniform in touch layout ids"))).toBe(false);
  });

  it("warns when no writable using-keys group can host the touch-form rules", () => {
    const noEntry = KMN.replace("group(main) using keys", "group(main)");
    const { kmn, warnings } = projectWithLayout(noEntry, guards("base-plus-mark"));
    expect(kmn).not.toContain("U_00E0");
    expect(
      warnings.some(
        (w) =>
          w.startsWith("[project-working-copy] touch output form not applied:") &&
          w.includes("no writable using-keys group"),
      ),
    ).toBe(true);
  });

  it("a hand-written rule for the id wins and the uniformity scan surfaces it", () => {
    const handRuled = `${KMN}+ [U_00E0] > 'x'\n`;
    const { kmn, warnings } = projectWithLayout(handRuled, guards("base-plus-mark"));
    expect(kmn).not.toContain("generated: touch output form");
    expect(warnings.some((w) => w.includes("hand-written rule already keys U_00E0"))).toBe(true);
    expect(
      warnings.some((w) => w.includes("not uniform in touch layout ids: U_00E0")),
    ).toBe(true);
  });
});

describe("touchLayoutFormViolations / touchLayoutFormWarning (#2335)", () => {
  const layout = JSON.stringify({
    tablet: { layer: [{ id: "default", row: [{ id: 1, key: [{ id: "U_00E0", text: "à" }] }] }] },
  });

  it("flags a wrong-form id with no generated rule, and clears it once covered", () => {
    expect([...touchLayoutFormViolations(layout, KMN, "projected", "base-plus-mark")]).toEqual([
      "U_00E0",
    ]);
    const covered = `${KMN}+ [U_00E0] > U+0061 U+0300 c generated: touch output form (issue #2335)\n`;
    expect(touchLayoutFormViolations(layout, covered, "projected", "base-plus-mark").size).toBe(0);
    expect(touchLayoutFormViolations(layout, KMN, "projected", "ready-made").size).toBe(0);
  });

  it("warning text names the form and the ids", () => {
    expect(touchLayoutFormWarning(new Set(["U_00E0"]), "base-plus-mark")).toBe(
      "[project-working-copy] output form base-plus-mark not uniform in touch layout ids: U_00E0",
    );
    expect(touchLayoutFormWarning(new Set(), "base-plus-mark")).toBeUndefined();
  });
});
