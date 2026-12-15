// Tests for applyAssignments — MechanismAssignment[] to .kmn injection.
// Uses the latin_deadkey_acute_single fixture from packages/contracts.
//
// Test categories:
//   - Happy path: valid slotValues, correct injection
//   - P0 (km-keyman): merge-by-group-name — no duplicate group(main)
//   - P0 (km-qc): system store (&-prefixed) not hoisted
//   - P1 (km-synthesis): resolveRenderableMechanisms precedence helper
//   - Missing required slot, unknown patternId, touch modality, deduplication
//   - P2: empty kmnFragment, idempotency at group/rule level

import { describe, it, expect, beforeAll } from "vitest";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import type { MechanismAssignment } from "@keyboard-studio/contracts";
import { latinDeadkeyAcuteSingle } from "@keyboard-studio/contracts/fixtures";
import type { Pattern } from "@keyboard-studio/contracts";
import { classIdsForChar, makePattern } from "@keyboard-studio/contracts";
import { parse as parseKmn, emit as emitKmn } from "../codec/index.js";
import { loadPatterns, getById } from "../pattern-library/index.js";
import {
  applyAssignments,
  resolveRenderableMechanisms,
} from "./applyAssignments.js";
import { buildShiftRuleLines } from "./shiftRules.js";

// ---------------------------------------------------------------------------
// Shared test data
// ---------------------------------------------------------------------------

const VALID_SLOT_VALUES = {
  triggerKey: "K_QUOTE",
  accentChar: "́",
  baseLetters: "aeiouAEIOU",
  accentedForms: "áéíóúÁÉÍÓÚ",
  // descriptionOfAccent intentionally omitted — it is required: false
};

/** Minimal physical MechanismAssignment using the deadkey fixture. */
function makeAssignment(
  slotValues: Record<string, string> | undefined = VALID_SLOT_VALUES
): MechanismAssignment {
  return {
    scope: "keyboard-default",
    target: "",
    modality: "physical",
    mechanisms: [
      {
        patternId: latinDeadkeyAcuteSingle.id,
        ...(slotValues !== undefined ? { slotValues } : {}),
      },
    ],
  };
}

/** Minimal resolver backed by a static map. */
function makeResolver(patterns: Pattern[]): (id: string) => Pattern | undefined {
  const map = new Map(patterns.map((p) => [p.id, p]));
  return (id: string) => map.get(id);
}

/** A minimal scaffolded .kmn with a begin line (no groups). */
const BARE_KMN =
  "c Auto-generated scaffold\n" +
  "store(&VERSION) '10.0'\n" +
  "begin Unicode > use(main)\n";

/**
 * A base .kmn that ALREADY contains group(main) using keys with a pre-existing
 * rule. This is the exact scenario km-keyman flagged: injection must MERGE into
 * the existing group, not create a duplicate.
 */
const BASE_WITH_MAIN_GROUP =
  "c Auto-generated scaffold\n" +
  "store(&VERSION) '10.0'\n" +
  "begin Unicode > use(main)\n" +
  "\n" +
  "group(main) using keys\n" +
  "\n" +
  "c Pre-existing rule\n" +
  "+ [K_A] > 'a'\n";

// ---------------------------------------------------------------------------
// Happy path — valid slotValues
// ---------------------------------------------------------------------------

describe("applyAssignments — valid slotValues", () => {
  const resolver = makeResolver([latinDeadkeyAcuteSingle]);
  const assignment = makeAssignment();

  it("returns no warnings when all required slots are filled", () => {
    const { warnings } = applyAssignments([assignment], resolver, BARE_KMN);
    expect(warnings).toEqual([]);
  });

  it("injects the dk_bases store into the output", () => {
    const { kmn } = applyAssignments([assignment], resolver, BARE_KMN);
    expect(kmn).toContain("store(dk_bases)");
  });

  it("injects the dk_output store into the output", () => {
    const { kmn } = applyAssignments([assignment], resolver, BARE_KMN);
    expect(kmn).toContain("store(dk_output)");
  });

  it("injects substituted base letters into the dk_bases store line", () => {
    const { kmn } = applyAssignments([assignment], resolver, BARE_KMN);
    expect(kmn).toContain("'aeiouAEIOU'");
  });

  it("injects the deadkey trigger rule with the resolved key name", () => {
    const { kmn } = applyAssignments([assignment], resolver, BARE_KMN);
    expect(kmn).toContain("[K_QUOTE] > deadkey(accent)");
  });

  it("hoists store declarations before the begin line", () => {
    const { kmn } = applyAssignments([assignment], resolver, BARE_KMN);
    const storePos = kmn.indexOf("store(dk_bases)");
    const beginPos = kmn.indexOf("begin Unicode");
    expect(storePos).toBeGreaterThanOrEqual(0);
    expect(beginPos).toBeGreaterThanOrEqual(0);
    expect(storePos).toBeLessThan(beginPos);
  });

  it("places group/rule content after the begin line", () => {
    const { kmn } = applyAssignments([assignment], resolver, BARE_KMN);
    const beginPos = kmn.indexOf("begin Unicode");
    const groupPos = kmn.indexOf("group(main) using keys");
    expect(groupPos).toBeGreaterThan(beginPos);
  });
});

// ---------------------------------------------------------------------------
// P0 (km-keyman): merge-by-group-name — no duplicate group(main)
// ---------------------------------------------------------------------------

describe("applyAssignments — merge-by-group-name (km-keyman P0)", () => {
  const resolver = makeResolver([latinDeadkeyAcuteSingle]);
  const assignment = makeAssignment();

  it("group(main) using keys appears EXACTLY ONCE when base already has it", () => {
    const { kmn } = applyAssignments([assignment], resolver, BASE_WITH_MAIN_GROUP);
    const matches = kmn.match(/group\s*\(\s*main\s*\)\s*using\s*keys/gi) ?? [];
    expect(matches).toHaveLength(1);
  });

  it("trigger rule lands INSIDE the main group body (after group header, before any next group or EOF)", () => {
    const { kmn } = applyAssignments([assignment], resolver, BASE_WITH_MAIN_GROUP);
    const groupMainPos = kmn.indexOf("group(main) using keys");
    const triggerRulePos = kmn.indexOf("+ [K_QUOTE] > deadkey(accent)");
    // The trigger rule must come AFTER the group(main) header.
    expect(triggerRulePos).toBeGreaterThan(groupMainPos);
    // Single-group dispatch (#3058): no second group is added.
    expect(kmn).not.toContain("group(deadkeys)");
  });

  it("single-group dispatch: resolution, escapes and arming all land in main, no match directive", () => {
    const { kmn } = applyAssignments([assignment], resolver, BASE_WITH_MAIN_GROUP);
    const mainStart = kmn.indexOf("group(main) using keys");
    expect(mainStart).toBeGreaterThanOrEqual(0);
    const nextGroupAfterMain = kmn.indexOf("\ngroup(", mainStart + 1);
    const mainBody =
      nextGroupAfterMain === -1
        ? kmn.slice(mainStart)
        : kmn.slice(mainStart, nextGroupAfterMain);
    // Every dispatch rule is in the main body (#3058: a match-directive tail
    // into a second keys group self-fires the double-press rule).
    expect(mainBody).toContain("deadkey(accent) + any(dk_bases) > index(dk_output, 2)");
    expect(mainBody).toContain("deadkey(accent) + [K_QUOTE] > '́'");
    expect(mainBody).toContain("deadkey(accent) + [K_SPACE] > '́'");
    expect(mainBody).toContain("+ [K_QUOTE] > deadkey(accent)");
    const substantiveLines = mainBody
      .split("\n")
      .map((l) => l.trim())
      .filter((l) => l !== "" && !l.startsWith("c ") && l !== "c" && !l.startsWith("//"));
    expect(substantiveLines.some((l) => /^match\s*>/i.test(l))).toBe(false);
  });

  it("pre-existing rule in base group(main) is preserved after merge", () => {
    const { kmn } = applyAssignments([assignment], resolver, BASE_WITH_MAIN_GROUP);
    expect(kmn).toContain("+ [K_A] > 'a'");
  });
});

// ---------------------------------------------------------------------------
// P0 (km-qc): system store (&-prefixed) must NOT be hoisted
// ---------------------------------------------------------------------------

describe("applyAssignments — system store misclassification (km-qc P0)", () => {
  /** A pattern with a &-prefixed system store in its fragment. */
  const patternWithSystemStore: Pattern = {
    id: "test_with_system_store",
    title: "Test pattern with system store",
    description: "Test",
    category: "desktop",
    appliesTo: [],
    questions: [
      { id: "triggerKey", prompt: "Trigger?", answerType: "key-name" },
    ],
    kmnFragment:
      "store(&VERSION) '10.0'\n" +
      "store(my_chars) '{{triggerKey}}'\n" +
      "group(main) using keys\n" +
      "+ [K_X] > 'x'\n",
    touchLayoutFragment: "",
    tests: [],
    validatedForFamilies: [],
    sourceKeyboards: [],
    reviewedBy: "test",
    reviewDate: "2026-06-14",
  };

  const resolver = makeResolver([patternWithSystemStore]);
  const assignment: MechanismAssignment = {
    scope: "keyboard-default",
    target: "",
    modality: "physical",
    mechanisms: [
      {
        patternId: patternWithSystemStore.id,
        slotValues: { triggerKey: "K_QUOTE" },
      },
    ],
  };

  it("emits a warning when a fragment contains a system store (&-prefixed)", () => {
    const { warnings } = applyAssignments([assignment], resolver, BARE_KMN);
    expect(warnings.some((w) => w.includes("system store"))).toBe(true);
  });

  it("does NOT hoist the &-prefixed store line into the output", () => {
    const { kmn } = applyAssignments([assignment], resolver, BARE_KMN);
    // The base already has store(&VERSION); the fragment's store(&VERSION)
    // should not cause a second copy to appear.
    const count = (kmn.match(/store\s*\(\s*&VERSION\s*\)/gi) ?? []).length;
    expect(count).toBe(1); // only the one already in BARE_KMN
  });

  it("still hoists the user store (non-& prefixed) from the same fragment", () => {
    const { kmn } = applyAssignments([assignment], resolver, BARE_KMN);
    expect(kmn).toContain("store(my_chars)");
    // And it must appear before begin.
    const storePos = kmn.indexOf("store(my_chars)");
    const beginPos = kmn.indexOf("begin Unicode");
    expect(storePos).toBeLessThan(beginPos);
  });
});

// ---------------------------------------------------------------------------
// Missing required slot — fragment must be skipped
// ---------------------------------------------------------------------------

describe("applyAssignments — missing required slot", () => {
  const resolver = makeResolver([latinDeadkeyAcuteSingle]);

  it("emits a warning when a required slot is missing", () => {
    const assignment = makeAssignment({ accentChar: "́", baseLetters: "aeiou" });
    const { warnings } = applyAssignments([assignment], resolver, BARE_KMN);
    expect(warnings.length).toBeGreaterThan(0);
    expect(warnings[0]).toContain(latinDeadkeyAcuteSingle.id);
  });

  it("skips the fragment when a required slot is missing (no store injected)", () => {
    const assignment = makeAssignment({ accentChar: "́", baseLetters: "aeiou" });
    const { kmn } = applyAssignments([assignment], resolver, BARE_KMN);
    expect(kmn).not.toContain("store(dk_bases)");
    expect(kmn).not.toContain("store(dk_output)");
  });

  it("names the missing required slot(s) in the warning", () => {
    const assignment = makeAssignment({ accentChar: "́", baseLetters: "aeiou" });
    const { warnings } = applyAssignments([assignment], resolver, BARE_KMN);
    expect(warnings[0]).toContain("triggerKey");
  });
});

// ---------------------------------------------------------------------------
// Unknown patternId — warning + skip
// ---------------------------------------------------------------------------

describe("applyAssignments — unknown patternId", () => {
  const resolver = makeResolver([]); // empty library

  it("emits a warning for an unrecognized patternId", () => {
    const assignment: MechanismAssignment = {
      scope: "keyboard-default",
      target: "",
      modality: "physical",
      mechanisms: [{ patternId: "no_such_pattern" }],
    };
    const { warnings } = applyAssignments([assignment], resolver, BARE_KMN);
    expect(warnings.length).toBe(1);
    expect(warnings[0]).toContain("no_such_pattern");
  });

  it("returns the unmodified kmnSource when patternId is unknown", () => {
    const assignment: MechanismAssignment = {
      scope: "keyboard-default",
      target: "",
      modality: "physical",
      mechanisms: [{ patternId: "no_such_pattern" }],
    };
    const { kmn } = applyAssignments([assignment], resolver, BARE_KMN);
    expect(kmn).toBe(BARE_KMN);
  });
});

// ---------------------------------------------------------------------------
// Touch-modality assignments are ignored
// ---------------------------------------------------------------------------

describe("applyAssignments — touch modality ignored", () => {
  const resolver = makeResolver([latinDeadkeyAcuteSingle]);

  it("does not inject anything for touch-modality assignments", () => {
    const touchAssignment: MechanismAssignment = {
      scope: "keyboard-default",
      target: "",
      modality: "touch",
      mechanisms: [
        { patternId: latinDeadkeyAcuteSingle.id, slotValues: VALID_SLOT_VALUES },
      ],
    };
    const { kmn, warnings } = applyAssignments([touchAssignment], resolver, BARE_KMN);
    expect(kmn).toBe(BARE_KMN);
    expect(warnings).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// Deduplication — identical refs from multiple assignments emit once
// ---------------------------------------------------------------------------

describe("applyAssignments — deduplication", () => {
  const resolver = makeResolver([latinDeadkeyAcuteSingle]);

  it("does not duplicate stores when the same ref appears in two assignments", () => {
    const a1 = makeAssignment();
    const a2 = makeAssignment(); // same patternId + slotValues
    const { kmn } = applyAssignments([a1, a2], resolver, BARE_KMN);
    const count = (kmn.match(/store\(dk_bases\)/g) ?? []).length;
    expect(count).toBe(1);
  });

  it("is idempotent at the store level when called twice on the same source", () => {
    const assignment = makeAssignment();
    const { kmn: first } = applyAssignments([assignment], resolver, BARE_KMN);
    const { kmn: second } = applyAssignments([assignment], resolver, first);
    const countFirst = (first.match(/store\(dk_bases\)/g) ?? []).length;
    const countSecond = (second.match(/store\(dk_bases\)/g) ?? []).length;
    expect(countSecond).toBe(countFirst);
  });

  it("is idempotent at the group level — group(main) appears once after two calls", () => {
    const assignment = makeAssignment();
    const { kmn: first } = applyAssignments([assignment], resolver, BARE_KMN);
    const { kmn: second } = applyAssignments([assignment], resolver, first);
    const countFirst = (first.match(/group\s*\(\s*main\s*\)/gi) ?? []).length;
    const countSecond = (second.match(/group\s*\(\s*main\s*\)/gi) ?? []).length;
    expect(countSecond).toBe(countFirst);
  });

  it("is idempotent at the rule level — trigger rule appears once after two calls", () => {
    const assignment = makeAssignment();
    const { kmn: first } = applyAssignments([assignment], resolver, BARE_KMN);
    const { kmn: second } = applyAssignments([assignment], resolver, first);
    const countFirst = (first.match(/\+ \[K_QUOTE\] > deadkey\(accent\)/g) ?? []).length;
    const countSecond = (second.match(/\+ \[K_QUOTE\] > deadkey\(accent\)/g) ?? []).length;
    expect(countSecond).toBe(countFirst);
  });

  it("keeps the group's match directive when the same assignment is applied again", () => {
    // A synthetic match-tail fragment: the acute fixture no longer carries a
    // match directive (#3058 single-group dispatch), but match-tail fragments
    // in general must survive a repeat application exactly once.
    const matchTail = makePattern({
      id: "test_match_tail",
      title: "Match tail",
      description: "Test",
      category: "desktop",
      appliesTo: [],
      questions: [],
      kmnFragment:
        "group(main) using keys\n+ [K_QUOTE] > deadkey(accent)\nmatch > use(deadkeys)\n\ngroup(deadkeys)\ndeadkey(accent) any(dk_bases) > index(dk_output, 2)\n",
      tests: [],
      validatedForFamilies: [],
      sourceKeyboards: [],
      reviewedBy: "test",
      reviewDate: "2026-12-14",
    });
    const matchResolver = makeResolver([matchTail]);
    const assignment: MechanismAssignment = {
      scope: "keyboard-default",
      target: "",
      modality: "physical",
      mechanisms: [{ patternId: matchTail.id, slotValues: {} }],
    };
    const { kmn: first } = applyAssignments([assignment], matchResolver, BASE_WITH_MAIN_GROUP);
    const { kmn: second } = applyAssignments([assignment], matchResolver, first);
    const count = (t: string): number => (t.match(/match > use\(deadkeys\)/g) ?? []).length;
    expect(count(first)).toBe(1);
    expect(count(second)).toBe(1);
  });
});

// ---------------------------------------------------------------------------
// Empty assignments list — source unchanged
// ---------------------------------------------------------------------------

describe("applyAssignments — empty input", () => {
  it("returns the original kmnSource unchanged when no assignments are given", () => {
    const resolver = makeResolver([latinDeadkeyAcuteSingle]);
    const { kmn, warnings } = applyAssignments([], resolver, BARE_KMN);
    expect(kmn).toBe(BARE_KMN);
    expect(warnings).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// P2: empty kmnFragment — documented behavior: no injection, no error
// ---------------------------------------------------------------------------

describe("applyAssignments — empty kmnFragment", () => {
  const emptyFragmentPattern: Pattern = {
    id: "test_empty_fragment",
    title: "Pattern with empty fragment",
    description: "Test",
    category: "desktop",
    appliesTo: [],
    questions: [],
    kmnFragment: "",
    touchLayoutFragment: "",
    tests: [],
    validatedForFamilies: [],
    sourceKeyboards: [],
    reviewedBy: "test",
    reviewDate: "2026-06-14",
  };

  const resolver = makeResolver([emptyFragmentPattern]);

  it("returns original source unchanged when kmnFragment is empty", () => {
    const assignment: MechanismAssignment = {
      scope: "keyboard-default",
      target: "",
      modality: "physical",
      mechanisms: [{ patternId: emptyFragmentPattern.id }],
    };
    const { kmn, warnings } = applyAssignments([assignment], resolver, BARE_KMN);
    expect(kmn).toBe(BARE_KMN);
    expect(warnings).toEqual([]);
  });

  it("returns original source unchanged when kmnFragment is whitespace-only", () => {
    const wsPattern: Pattern = { ...emptyFragmentPattern, id: "test_ws_fragment", kmnFragment: "   \n  \n" };
    const wsResolver = makeResolver([wsPattern]);
    const assignment: MechanismAssignment = {
      scope: "keyboard-default",
      target: "",
      modality: "physical",
      mechanisms: [{ patternId: wsPattern.id }],
    };
    const { kmn, warnings } = applyAssignments([assignment], wsResolver, BARE_KMN);
    expect(kmn).toBe(BARE_KMN);
    expect(warnings).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// P1 (km-synthesis): resolveRenderableMechanisms — precedence
// ---------------------------------------------------------------------------

describe("resolveRenderableMechanisms — §7.7 precedence", () => {
  it("individual scope wins over keyboard-default for the same target", () => {
    const individualRef = { patternId: "pat_individual", slotValues: { k: "v" } };
    const defaultRef = { patternId: "pat_default", slotValues: { k: "v" } };

    const assignments: MechanismAssignment[] = [
      {
        scope: "keyboard-default",
        target: "",
        modality: "physical",
        mechanisms: [defaultRef],
      },
      {
        scope: "individual",
        target: "á",
        modality: "physical",
        mechanisms: [individualRef],
      },
    ];

    // For target "á", individual wins; for "b" (no individual), default applies.
    const refs = resolveRenderableMechanisms(
      assignments,
      ["á", "b"],
      () => [],
      "physical"
    );

    const patIds = refs.map((r) => r.patternId);
    // "á" → individual ref only
    expect(patIds).toContain("pat_individual");
    // "b" → default ref
    expect(patIds).toContain("pat_default");
    // default ref must not appear for "á" (individual wins)
    // Both refs are in the deduped list — the key point is that pat_individual
    // is present (the individual winner for "á") and pat_default is present
    // (the default winner for "b"). We verify count — pat_default appears once.
    expect(patIds.filter((id) => id === "pat_default")).toHaveLength(1);
  });

  it("character-class scope wins over keyboard-default", () => {
    const classRef = { patternId: "pat_class" };
    const defaultRef = { patternId: "pat_default" };

    const assignments: MechanismAssignment[] = [
      {
        scope: "keyboard-default",
        target: "",
        modality: "physical",
        mechanisms: [defaultRef],
      },
      {
        scope: "character-class",
        target: "vowels",
        modality: "physical",
        mechanisms: [classRef],
      },
    ];

    // "é" belongs to the "vowels" class; "b" does not.
    const classesOf = (c: string) => (c === "é" ? ["vowels"] : []);
    const refs = resolveRenderableMechanisms(
      assignments,
      ["é", "b"],
      classesOf,
      "physical"
    );

    const patIds = refs.map((r) => r.patternId);
    expect(patIds).toContain("pat_class");
    expect(patIds).toContain("pat_default");
  });

  it("character-class membership recorded on the assignment drives precedence end-to-end", () => {
    const assignments: MechanismAssignment[] = [
      {
        scope: "keyboard-default",
        target: "",
        modality: "physical",
        mechanisms: [{ patternId: "pat_default" }],
      },
      {
        scope: "character-class",
        target: "mark:U+0301",
        members: ["á", "é"],
        modality: "physical",
        mechanisms: [{ patternId: "pat_class" }],
      },
      {
        scope: "individual",
        target: "é",
        modality: "physical",
        mechanisms: [{ patternId: "pat_individual" }],
      },
    ];
    const classesOf = (c: string) => classIdsForChar(assignments, c, "physical");
    // á resolves via the class, é via its individual override, b via default.
    const refs = resolveRenderableMechanisms(assignments, ["á", "é", "b"], classesOf, "physical");
    expect(refs.map((r) => r.patternId).sort()).toEqual([
      "pat_class",
      "pat_default",
      "pat_individual",
    ]);
    // A non-member never resolves to the class mechanism.
    const nonMember = resolveRenderableMechanisms(assignments, ["b"], classesOf, "physical");
    expect(nonMember.map((r) => r.patternId)).toEqual(["pat_default"]);
  });

  it("returns empty array when no assignments cover any inventory target", () => {
    const refs = resolveRenderableMechanisms([], ["a", "b"], () => [], "physical");
    expect(refs).toEqual([]);
  });

  it("deduplicates refs that win for multiple targets", () => {
    const sharedRef = { patternId: "shared_pat" };
    const assignments: MechanismAssignment[] = [
      {
        scope: "keyboard-default",
        target: "",
        modality: "physical",
        mechanisms: [sharedRef],
      },
    ];

    const refs = resolveRenderableMechanisms(
      assignments,
      ["a", "b", "c"],
      () => [],
      "physical"
    );
    // The same ref covers all three, but must appear only once.
    expect(refs).toHaveLength(1);
    expect(refs[0]?.patternId).toBe("shared_pat");
  });
});

// ---------------------------------------------------------------------------
// Shift-rule injection — proves a `[SHIFT K_X]` line built by
// buildShiftRuleLines survives applyAssignments and round-trips through
// parse -> emit with its SHIFT modifier intact.
// ---------------------------------------------------------------------------

describe("applyAssignments — shift-rule injection round-trip", () => {
  const SHIFT_SWAP_PATTERN: Pattern = makePattern({
    id: "shift_swap_test_pattern",
    title: "Shift-layer swap (test fixture)",
    description: "Injects one or more literal .kmn rule lines into group(main).",
    category: "substitute",
    appliesTo: [],
    questions: [
      {
        id: "kmnRules",
        prompt: "Literal .kmn rule lines.",
        answerType: "text",
      },
    ],
    kmnFragment: "group(main) using keys\n{{kmnRules}}\n",
    tests: [],
    validatedForFamilies: [],
    sourceKeyboards: [],
    reviewedBy: "",
    reviewDate: "2026-01-01",
  });

  const resolver = makeResolver([SHIFT_SWAP_PATTERN]);

  it("injects a [SHIFT K_X] > U+XXXX line and it survives applyAssignments", () => {
    const kmnRules = buildShiftRuleLines("K_A", "Θ", { capsHandling: false }).join("\n");
    const assignment: MechanismAssignment = {
      scope: "individual",
      target: "Θ",
      modality: "physical",
      mechanisms: [
        { patternId: SHIFT_SWAP_PATTERN.id, slotValues: { kmnRules } },
      ],
    };

    const { kmn, warnings } = applyAssignments([assignment], resolver, BASE_WITH_MAIN_GROUP);
    expect(warnings).toEqual([]);
    expect(kmn).toContain("+ [SHIFT K_A] > U+0398");
  });

  it("round-trips through parse -> emit with the SHIFT modifier intact", () => {
    const kmnRules = buildShiftRuleLines("K_A", "Θ", { capsHandling: false }).join("\n");
    const assignment: MechanismAssignment = {
      scope: "individual",
      target: "Θ",
      modality: "physical",
      mechanisms: [
        { patternId: SHIFT_SWAP_PATTERN.id, slotValues: { kmnRules } },
      ],
    };

    const { kmn } = applyAssignments([assignment], resolver, BASE_WITH_MAIN_GROUP);
    const { ir } = parseKmn(kmn, "shift-roundtrip-test");

    const mainGroup = ir.groups.find((g) => g.name === "main");
    expect(mainGroup).toBeDefined();
    const shiftRule = mainGroup?.rules.find(
      (r) =>
        r.context.length === 1 &&
        r.context[0]?.kind === "vkey" &&
        r.context[0].name === "K_A" &&
        r.context[0].modifiers.includes("SHIFT"),
    );
    expect(shiftRule).toBeDefined();
    expect(shiftRule?.output).toEqual([{ kind: "char", value: "Θ" }]);

    const reemitted = emitKmn(ir);
    expect(reemitted).toContain("+ [SHIFT K_A] > U+0398");
  });

  it("injects both NCAPS/CAPS lines when capsHandling is true, and both survive round-trip", () => {
    const kmnRules = buildShiftRuleLines("K_B", "É", { capsHandling: true }).join("\n");
    const assignment: MechanismAssignment = {
      scope: "individual",
      target: "É",
      modality: "physical",
      mechanisms: [
        { patternId: SHIFT_SWAP_PATTERN.id, slotValues: { kmnRules } },
      ],
    };

    const { kmn } = applyAssignments([assignment], resolver, BASE_WITH_MAIN_GROUP);
    expect(kmn).toContain("+ [NCAPS SHIFT K_B] > U+00C9");
    expect(kmn).toContain("+ [CAPS SHIFT K_B] > U+00C9");

    const { ir } = parseKmn(kmn, "shift-roundtrip-caps-test");
    const mainGroup = ir.groups.find((g) => g.name === "main");
    const modifierSets = mainGroup?.rules
      .filter((r) => r.context[0]?.kind === "vkey" && r.context[0].name === "K_B")
      .map((r) => (r.context[0]?.kind === "vkey" ? [...r.context[0].modifiers].sort() : []));
    expect(modifierSets).toContainEqual(["NCAPS", "SHIFT"]);
    expect(modifierSets).toContainEqual(["CAPS", "SHIFT"]);
  });
});

// ---------------------------------------------------------------------------
// multi_char_sequence (S-03) — real production pattern, loaded from
// content/patterns/desktop-input/multi-char-sequence.yaml (NOT the
// differently-slotted latin_multi_char_sequence.yaml). The Sequence Gallery
// (studio) records MechanismAssignments against this exact patternId and
// relies on applyAssignments to emit the postfix collapse rule
// `'<content>' + '<indicator>' > '<output>'`. Regression coverage for a gap a
// verification pass found: previously proven only by a throwaway manual probe.
// ---------------------------------------------------------------------------

const REAL_CONTENT_DIR = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "../../../../content/patterns",
);

describe("applyAssignments — multi_char_sequence (S-03) real production pattern", () => {
  beforeAll(async () => {
    await loadPatterns(REAL_CONTENT_DIR);
  });

  const BASE_KMN_SEQUENCE =
    "store(&VERSION) '10.0'\n" +
    "store(&NAME) 'Test'\n" +
    "store(&TARGETS) 'any'\n" +
    "begin Unicode > use(main)\n" +
    "\n" +
    "group(main) using keys\n" +
    "\n" +
    "+ [K_N] > 'n'\n" +
    "+ [K_G] > 'g'\n" +
    "+ [K_Y] > 'y'\n";

  function makeSequenceAssignment(
    target: string,
    slotValues: { firstLetterOut: string; secondLetter: string; collapsedChar: string },
  ): MechanismAssignment {
    return {
      scope: "individual",
      target,
      modality: "physical",
      mechanisms: [
        {
          patternId: "multi_char_sequence",
          strategyId: "S-03",
          slotValues,
        },
      ],
      source: "user",
    };
  }

  it("resolves the real multi_char_sequence pattern (not the latin_multi_char_sequence variant)", () => {
    const pattern = getById("multi_char_sequence");
    expect(pattern).toBeDefined();
    expect(pattern?.kmnFragment).toContain(
      "'{{firstLetterOut}}' + '{{secondLetter}}' > '{{collapsedChar}}'",
    );
  });

  it("emits the postfix collapse rule 'n' + 'y' > 'ɲ' with no warnings", () => {
    const pattern = getById("multi_char_sequence")!;
    const assignment = makeSequenceAssignment("ɲ", {
      firstLetterOut: "n",
      secondLetter: "y",
      collapsedChar: "ɲ",
    });

    const { kmn, warnings } = applyAssignments(
      [assignment],
      (id) => (id === pattern.id ? pattern : undefined),
      BASE_KMN_SEQUENCE,
    );

    expect(warnings).toEqual([]);
    expect(kmn).toContain("'n' + 'y' > 'ɲ'");
  });

  it("emits a second, distinct postfix collapse rule 'n' + 'g' > 'ŋ' (the ng digraph case)", () => {
    const pattern = getById("multi_char_sequence")!;
    const assignment = makeSequenceAssignment("ŋ", {
      firstLetterOut: "n",
      secondLetter: "g",
      collapsedChar: "ŋ",
    });

    const { kmn, warnings } = applyAssignments(
      [assignment],
      (id) => (id === pattern.id ? pattern : undefined),
      BASE_KMN_SEQUENCE,
    );

    expect(warnings).toEqual([]);
    expect(kmn).toContain("'n' + 'g' > 'ŋ'");
  });

  it("emits both rules into group(main) exactly once each when both assignments are applied together", () => {
    const pattern = getById("multi_char_sequence")!;
    const nyAssignment = makeSequenceAssignment("ɲ", {
      firstLetterOut: "n",
      secondLetter: "y",
      collapsedChar: "ɲ",
    });
    const ngAssignment = makeSequenceAssignment("ŋ", {
      firstLetterOut: "n",
      secondLetter: "g",
      collapsedChar: "ŋ",
    });

    const { kmn, warnings } = applyAssignments(
      [nyAssignment, ngAssignment],
      (id) => (id === pattern.id ? pattern : undefined),
      BASE_KMN_SEQUENCE,
    );

    expect(warnings).toEqual([]);
    expect(kmn.match(/'n' \+ 'y' > 'ɲ'/g) ?? []).toHaveLength(1);
    expect(kmn.match(/'n' \+ 'g' > 'ŋ'/g) ?? []).toHaveLength(1);

    // Emitted inside group(main), not appended as a bogus new group. Anchored
    // to line-start so it doesn't also match the pattern's own explanatory
    // comment ("c Assumes a `group(main) using keys` host group...") that
    // gets carried along with the injected fragment body.
    const matches = kmn.match(/^group\(main\) using keys/gm) ?? [];
    expect(matches).toHaveLength(1);
  });

  it("round-trips through parse -> emit with both context-match sides intact", () => {
    const pattern = getById("multi_char_sequence")!;
    const assignment = makeSequenceAssignment("ɲ", {
      firstLetterOut: "n",
      secondLetter: "y",
      collapsedChar: "ɲ",
    });

    const { kmn } = applyAssignments(
      [assignment],
      (id) => (id === pattern.id ? pattern : undefined),
      BASE_KMN_SEQUENCE,
    );

    const { ir } = parseKmn(kmn, "sequence-roundtrip-test");
    const mainGroup = ir.groups.find((g) => g.name === "main");
    expect(mainGroup).toBeDefined();

    // The codec represents the context-side `'n' + 'y'` as three context
    // items: the two char literals plus an explicit `raw "+"` concatenation
    // node between them (the `+` operator is not collapsed away).
    const collapseRule = mainGroup?.rules.find(
      (r) =>
        r.context.length === 3 &&
        r.context[0]?.kind === "char" &&
        r.context[0].value === "n" &&
        r.context[2]?.kind === "char" &&
        r.context[2].value === "y",
    );
    expect(collapseRule).toBeDefined();
    expect(collapseRule?.output).toEqual([{ kind: "char", value: "ɲ" }]);

    // emit.ts normalizes quoted-char literals to U+XXXX codepoint notation
    // (n=U+006E, y=U+0079, ɲ=U+0272) — mirrors the SHIFT-rule round-trip test
    // above, which asserts the same U+ form rather than the quoted original.
    const reemitted = emitKmn(ir);
    expect(reemitted).toContain("U+006E + U+0079 > U+0272");
  });
});

// ---------------------------------------------------------------------------
// deadkey_single_tap (S-02) merge-by-triggerKey — real production pattern,
// loaded from content/patterns/desktop-input/deadkey-single-tap.yaml. Spec 051
// introduces a NEW caller of this old merge path: the S-02 case-pair
// companion produces a second deadkey_single_tap ref sharing the source's
// triggerKey (and deadkeyName) but targeting a DIFFERENT character (the
// uppercase counterpart). If the merge in applyAssignments (grouping
// deadkeyRefs by triggerKey before store/emit) ever stopped firing, both refs
// would independently emit their own store(dk_acute_bases)/store(dk_acute_output)
// pair and their own "+ [K_QUOTE] > dk(acute)" trigger line — duplicate store
// identifiers and a duplicate context-match line, a Layer-A Check #10 class
// conflict / compile error. Regression coverage for a gap a review pass found:
// the merge was previously exercised only via hand-authored double-tap
// mechanisms sharing one target character, never via two DIFFERENT target
// characters sharing one triggerKey (the shape S-02's companion introduces).
// ---------------------------------------------------------------------------

describe("applyAssignments — deadkey_single_tap (S-02) merge by triggerKey across different targets", () => {
  beforeAll(async () => {
    await loadPatterns(REAL_CONTENT_DIR);
  });

  const BASE_KMN_DEADKEY =
    "store(&VERSION) '10.0'\n" +
    "store(&NAME) 'Test'\n" +
    "store(&TARGETS) 'any'\n" +
    "begin Unicode > use(main)\n" +
    "\n" +
    "group(main) using keys\n";

  function makeDeadkeyAssignment(
    target: string,
    slotValues: {
      triggerKey: string;
      deadkeyName: string;
      baseLetters: string;
      accentedForms: string;
      accentChar: string;
    },
  ): MechanismAssignment {
    return {
      scope: "individual",
      target,
      modality: "physical",
      mechanisms: [
        {
          patternId: "deadkey_single_tap",
          strategyId: "S-02",
          slotValues,
        },
      ],
      source: "user",
    };
  }

  it("resolves the real deadkey_single_tap pattern with the deadkeyName-parameterized store fragment", () => {
    const pattern = getById("deadkey_single_tap");
    expect(pattern).toBeDefined();
    expect(pattern?.kmnFragment).toContain(
      "store(dk_{{deadkeyName}}_bases)",
    );
    expect(pattern?.kmnFragment).toContain(
      "dk({{deadkeyName}}) + [{{triggerKey}}] > '{{accentChar}}'",
    );
  });

  it("collapses a source ref (á) and a same-triggerKey companion ref (Á) into exactly one store pair and one dk trigger line, with both base letters and both accented forms present", () => {
    const pattern = getById("deadkey_single_tap")!;
    const sourceRef = makeDeadkeyAssignment("á", {
      triggerKey: "K_QUOTE",
      deadkeyName: "acute",
      baseLetters: "a",
      accentedForms: "á",
      accentChar: "́",
    });
    const companionRef = makeDeadkeyAssignment("Á", {
      triggerKey: "K_QUOTE",
      deadkeyName: "acute",
      baseLetters: "A",
      accentedForms: "Á",
      accentChar: "́",
    });

    const { kmn, warnings } = applyAssignments(
      [sourceRef, companionRef],
      (id) => (id === pattern.id ? pattern : undefined),
      BASE_KMN_DEADKEY,
    );

    expect(warnings).toEqual([]);

    // Exactly one store(dk_acute_bases) / store(dk_acute_output) pair —
    // never one per ref.
    expect(kmn.match(/store\(dk_acute_bases\)/g) ?? []).toHaveLength(1);
    expect(kmn.match(/store\(dk_acute_output\)/g) ?? []).toHaveLength(1);

    // Both base letters and both accented forms landed in the single merged
    // pair, in ref order (source then companion).
    expect(kmn).toContain("store(dk_acute_bases)  'aA'");
    expect(kmn).toContain("store(dk_acute_output) 'áÁ'");

    // Exactly one dk(acute) index rule and one dk(acute) trigger line — a
    // second copy of either is the duplicate-store/duplicate-context-match
    // regression this test pins.
    expect(
      kmn.match(/dk\(acute\) \+ any\(dk_acute_bases\) > index\(dk_acute_output, 2\)/g) ?? [],
    ).toHaveLength(1);
    expect(kmn.match(/\+ \[K_QUOTE\] > dk\(acute\)/g) ?? []).toHaveLength(1);
  });

  describe("escapes slot — which trigger escapes the author kept", () => {
    const caron = (target: string, base: string, escapes?: string): MechanismAssignment => {
      const a = makeDeadkeyAssignment(target, {
        triggerKey: "K_COLON",
        deadkeyName: "3000",
        baseLetters: base,
        accentedForms: target,
        accentChar: ";",
      });
      if (escapes !== undefined) a.mechanisms[0]!.slotValues!["escapes"] = escapes;
      return a;
    };
    const apply = (assignments: MechanismAssignment[]) => {
      const pattern = getById("deadkey_single_tap")!;
      return applyAssignments(assignments, (id) => (id === pattern.id ? pattern : undefined), BASE_KMN_DEADKEY);
    };

    it("keeps both the double-tap and the space escape when no escapes slot was recorded", () => {
      const { kmn } = apply([caron("ǎ", "a")]);
      expect(kmn).toContain("dk(3000) + [K_COLON] > ';'");
      expect(kmn).toContain("dk(3000) + [K_SPACE] > ';'");
    });

    it("drops the escapes the author left out", () => {
      const { kmn } = apply([caron("ǎ", "a", "double-tap")]);
      expect(kmn).toContain("dk(3000) + [K_COLON] > ';'");
      expect(kmn).not.toContain("[K_SPACE]");
      expect(kmn).not.toContain("[RALT K_COLON]");
      expect(apply([caron("ǎ", "a", "")]).kmn).not.toMatch(/dk\(3000\) \+ \[K_(COLON|SPACE)\] >/);
    });

    it("adds AltGr + trigger for the altgr escape", () => {
      const { kmn } = apply([caron("ǎ", "a", "double-tap space altgr")]);
      expect(kmn).toContain("+ [RALT K_COLON] > U+003B");
      // Only once for a merged deadkey.
      expect(apply([caron("ǎ", "a", "altgr"), caron("ě", "e")]).kmn.match(/\[RALT K_COLON\]/g)).toHaveLength(1);
    });

    it("a merged deadkey keeps the escapes its first placement recorded", () => {
      const { kmn } = apply([caron("ǎ", "a", "space"), caron("ě", "e")]);
      expect(kmn).toContain("store(dk_3000_bases)  'ae'");
      expect(kmn).toContain("dk(3000) + [K_SPACE] > ';'");
      expect(kmn).not.toContain("dk(3000) + [K_COLON] >");
    });
  });
});

// ---------------------------------------------------------------------------
// deadkey_single_tap cross-name trigger collision — spec 083 (issue #1849)
// Phase 2: explicit-over-silent.
//
// The old merge grouped deadkey_single_tap refs by triggerKey alone and
// silently merged refs that were actually DIFFERENT deadkeys (different
// deadkeyName) sharing one trigger. New behavior: grouping is by
// (triggerKey, deadkeyName).
// - Same trigger + same name = one deadkey accumulating pairs (the S-02
//   multi-char flow) — merges exactly as before, no conflict.
// - Same trigger + different names = two deadkey identities colliding on one
//   key. Each name-group still merges internally (no pairs lost), the KMN
//   keeps both deadkeys' rules/stores (first-wins ordering preserved), and a
//   `trigger-in-use` conflict is reported for the studio to surface.
// ---------------------------------------------------------------------------

describe("applyAssignments — deadkey_single_tap cross-name trigger collision (spec 083)", () => {
  beforeAll(async () => {
    await loadPatterns(REAL_CONTENT_DIR);
  });

  const BASE_KMN_DEADKEY =
    "store(&VERSION) '10.0'\n" +
    "store(&NAME) 'Test'\n" +
    "store(&TARGETS) 'any'\n" +
    "begin Unicode > use(main)\n" +
    "\n" +
    "group(main) using keys\n";

  function makeCrossNameAssignment(
    target: string,
    slotValues: {
      triggerKey: string;
      deadkeyName: string;
      baseLetters: string;
      accentedForms: string;
      accentChar: string;
    },
  ): MechanismAssignment {
    return {
      scope: "individual",
      target,
      modality: "physical",
      mechanisms: [
        {
          patternId: "deadkey_single_tap",
          strategyId: "S-02",
          slotValues,
        },
      ],
      source: "user",
    };
  }

  function resolveDeadkeyPattern(id: string): Pattern | undefined {
    const pattern = getById("deadkey_single_tap");
    return id === pattern?.id ? pattern : undefined;
  }

  it("reports a trigger-in-use conflict when two different deadkeyNames share one triggerKey, keeping both deadkeys' pairs", () => {
    const acuteRef = makeCrossNameAssignment("á", {
      triggerKey: "K_QUOTE",
      deadkeyName: "acute",
      baseLetters: "a",
      accentedForms: "á",
      accentChar: "́",
    });
    const graveRef = makeCrossNameAssignment("è", {
      triggerKey: "K_QUOTE",
      deadkeyName: "grave",
      baseLetters: "e",
      accentedForms: "è",
      accentChar: "`",
    });

    const { kmn, warnings, conflicts } = applyAssignments(
      [acuteRef, graveRef],
      resolveDeadkeyPattern,
      BASE_KMN_DEADKEY,
    );

    expect(warnings).toEqual([]);
    expect(conflicts).toHaveLength(1);
    expect(conflicts[0]?.kind).toBe("trigger-in-use");
    expect(conflicts[0]?.keys).toEqual(["K_QUOTE"]);
    expect(conflicts[0]?.names).toEqual(["acute", "grave"]);

    // Non-lossy: both deadkeys' store pairs survived with their own pairs.
    expect(kmn).toContain("store(dk_acute_bases)  'a'");
    expect(kmn).toContain("store(dk_acute_output) 'á'");
    expect(kmn).toContain("store(dk_grave_bases)  'e'");
    expect(kmn).toContain("store(dk_grave_output) 'è'");

    // Both trigger rules are present (first-wins ordering preserved — the
    // second is unreachable at runtime, which is exactly what the conflict
    // reports rather than silently merging).
    expect(kmn).toContain("+ [K_QUOTE] > dk(acute)");
    expect(kmn).toContain("+ [K_QUOTE] > dk(grave)");
    expect(kmn.indexOf("+ [K_QUOTE] > dk(acute)")).toBeLessThan(
      kmn.indexOf("+ [K_QUOTE] > dk(grave)"),
    );
  });

  it("same-name refs on one trigger still merge with no conflict (existing S-02 pair-accumulation behavior)", () => {
    const sourceRef = makeCrossNameAssignment("á", {
      triggerKey: "K_QUOTE",
      deadkeyName: "acute",
      baseLetters: "a",
      accentedForms: "á",
      accentChar: "́",
    });
    const companionRef = makeCrossNameAssignment("Á", {
      triggerKey: "K_QUOTE",
      deadkeyName: "acute",
      baseLetters: "A",
      accentedForms: "Á",
      accentChar: "́",
    });

    const { kmn, conflicts } = applyAssignments(
      [sourceRef, companionRef],
      resolveDeadkeyPattern,
      BASE_KMN_DEADKEY,
    );

    expect(conflicts).toEqual([]);
    expect(kmn).toContain("store(dk_acute_bases)  'aA'");
    expect(kmn).toContain("store(dk_acute_output) 'áÁ'");
    expect(
      kmn.match(/\+ \[K_QUOTE\] > dk\(acute\)/g) ?? [],
    ).toHaveLength(1);
  });

  it("merges within each name-group when one trigger carries two names with multiple refs each", () => {
    const refs = [
      makeCrossNameAssignment("á", {
        triggerKey: "K_QUOTE",
        deadkeyName: "acute",
        baseLetters: "a",
        accentedForms: "á",
        accentChar: "́",
      }),
      makeCrossNameAssignment("é", {
        triggerKey: "K_QUOTE",
        deadkeyName: "acute",
        baseLetters: "e",
        accentedForms: "é",
        accentChar: "́",
      }),
      makeCrossNameAssignment("à", {
        triggerKey: "K_QUOTE",
        deadkeyName: "grave",
        baseLetters: "a",
        accentedForms: "à",
        accentChar: "`",
      }),
      makeCrossNameAssignment("è", {
        triggerKey: "K_QUOTE",
        deadkeyName: "grave",
        baseLetters: "e",
        accentedForms: "è",
        accentChar: "`",
      }),
    ];

    const { kmn, conflicts } = applyAssignments(
      refs,
      resolveDeadkeyPattern,
      BASE_KMN_DEADKEY,
    );

    expect(conflicts).toHaveLength(1);
    expect(conflicts[0]?.kind).toBe("trigger-in-use");
    // Within-name pair accumulation still happened — no pairs lost.
    expect(kmn).toContain("store(dk_acute_bases)  'ae'");
    expect(kmn).toContain("store(dk_acute_output) 'áé'");
    expect(kmn).toContain("store(dk_grave_bases)  'ae'");
    expect(kmn).toContain("store(dk_grave_output) 'àè'");
  });

  it("preserves first-wins ordering when refs of two names interleave: the first name's trigger rule still emits first", () => {
    const refs = [
      makeCrossNameAssignment("á", {
        triggerKey: "K_QUOTE",
        deadkeyName: "acute",
        baseLetters: "a",
        accentedForms: "á",
        accentChar: "́",
      }),
      makeCrossNameAssignment("à", {
        triggerKey: "K_QUOTE",
        deadkeyName: "grave",
        baseLetters: "a",
        accentedForms: "à",
        accentChar: "`",
      }),
      makeCrossNameAssignment("é", {
        triggerKey: "K_QUOTE",
        deadkeyName: "acute",
        baseLetters: "e",
        accentedForms: "é",
        accentChar: "́",
      }),
    ];

    const { kmn, conflicts } = applyAssignments(
      refs,
      resolveDeadkeyPattern,
      BASE_KMN_DEADKEY,
    );

    expect(conflicts).toHaveLength(1);
    expect(conflicts[0]?.kind).toBe("trigger-in-use");
    // The merged acute group holds its first member's position — acute still
    // wins the trigger at runtime even though a grave ref came between its
    // two refs.
    const acutePos = kmn.indexOf("+ [K_QUOTE] > dk(acute)");
    const gravePos = kmn.indexOf("+ [K_QUOTE] > dk(grave)");
    expect(acutePos).toBeGreaterThanOrEqual(0);
    expect(gravePos).toBeGreaterThanOrEqual(0);
    expect(acutePos).toBeLessThan(gravePos);
    // And the interleaved acute refs still merged (no pairs lost).
    expect(kmn).toContain("store(dk_acute_bases)  'ae'");
    expect(kmn).toContain("store(dk_acute_output) 'áé'");
  });
});

// ---------------------------------------------------------------------------
// Group names are case-insensitive in Keyman: a fragment's `group(main)` must
// merge into a base keyboard's `group(Main)` rather than append a duplicate
// group that kmcmplib rejects.
// ---------------------------------------------------------------------------

describe("applyAssignments — case-insensitive group-name merge", () => {
  const BASE_CAPITAL_MAIN =
    "store(&VERSION) '10.0'\n" +
    "begin Unicode > use(Main)\n" +
    "\n" +
    "group(Main) using keys\n" +
    "\n" +
    "+ [K_A] > 'a'\n";

  const RULES_PATTERN: Pattern = makePattern({
    id: "case_group_rules_pattern",
    title: "Case group rules (test fixture)",
    description: "Fragment declaring a lowercase group(main).",
    category: "substitute",
    appliesTo: [],
    questions: [{ id: "kmnRules", prompt: "rules", answerType: "text" }],
    kmnFragment: "group(main) using keys\n{{kmnRules}}\n",
    tests: [],
    validatedForFamilies: [],
    sourceKeyboards: [],
    reviewedBy: "",
    reviewDate: "2026-01-01",
  });

  const BARE_PATTERN: Pattern = makePattern({
    ...RULES_PATTERN,
    id: "case_bare_rules_pattern",
    kmnFragment: "{{kmnRules}}\n",
  });

  function assign(patternId: string): MechanismAssignment {
    return {
      scope: "individual",
      target: "b",
      modality: "physical",
      mechanisms: [{ patternId, slotValues: { kmnRules: "+ [K_B] > 'b'" } }],
    };
  }

  for (const pattern of [RULES_PATTERN, BARE_PATTERN]) {
    it(`merges into group(Main) without a duplicate (${pattern.id})`, () => {
      const { kmn } = applyAssignments([assign(pattern.id)], makeResolver([pattern]), BASE_CAPITAL_MAIN);
      const { ir } = parseKmn(kmn, "case-group-test");
      expect(ir.groups).toHaveLength(1);
      expect(ir.groups[0]?.name).toBe("Main");
      expect(kmn).toMatch(/group\(Main\) using keys/);
      expect(kmn).not.toMatch(/group\(main\)/);
      expect(kmn).toContain("+ [K_B] > 'b'");
      expect(kmn).toContain("+ [K_A] > 'a'");
    });
  }

  it("folds bare rules into a fragment's group(Main) block (one group, base header kept)", () => {
    const mixed: Pattern = makePattern({
      ...RULES_PATTERN,
      id: "case_bare_plus_group_pattern",
      kmnFragment: "+ [K_C] > 'c'\ngroup(Main) using keys\n{{kmnRules}}\n",
    });
    const { kmn } = applyAssignments([assign(mixed.id)], makeResolver([mixed]), BASE_CAPITAL_MAIN);
    const { ir } = parseKmn(kmn, "case-group-bare-test");
    expect(ir.groups).toHaveLength(1);
    expect(ir.groups[0]?.name).toBe("Main");
    expect(kmn).toContain("+ [K_C] > 'c'");
    expect(kmn).toContain("+ [K_B] > 'b'");
  });
});
