// deriveDesktopModifications tests (spec 035 T010).
//
// Pins the removals produced-set-diff derivation (data-model.md Entity 2) and
// the placements filter (Phase C physical + individual assignments).

import { describe, it, expect } from "vitest";
import { irGroup, makeCharStore, makeTestIR, vkeyRule } from "@keyboard-studio/contracts/fixtures";
import type { IRGroup, IRRule, IRStore, SurveyPhaseResult, MechanismAssignment } from "@keyboard-studio/contracts";
import { deriveDesktopModifications } from "./deriveDesktopModifications.js";

// ---------------------------------------------------------------------------
// Fixture helpers
// ---------------------------------------------------------------------------

function makeGroup(nodeId: string, name: string, rules: IRRule[]): IRGroup {
  return irGroup({ nodeId, name, rules });
}

function makeVkeyRule(nodeId: string, vkey: string, output: IRRule["output"]): IRRule {
  return vkeyRule({ nodeId, vkey, output });
}

function makePhaseC(assignments: MechanismAssignment[]): SurveyPhaseResult {
  return { phase: "C", assignments };
}

const NO_PHASE_RESULTS: readonly SurveyPhaseResult[] = [];

// ---------------------------------------------------------------------------
// 1. Nul-filled carve slot: rule survives, only the character disappears.
// ---------------------------------------------------------------------------

describe("deriveDesktopModifications — removals", () => {
  it("a self-paired carve slot surfaces its character in removals (rule survives, splice not nul-fill)", () => {
    // Store "dkt" is BOTH an any() context source and an index() output
    // target in the SAME rule (self-paired, the Cameroon word/final idiom —
    // see applyStoreSlotRemovals.ts's pairing-graph doc comment), so
    // applyStoreSlotRemovals resolves the pairing and classifies it as a
    // coordinated "drop" (splice), not nul-fill. The rule itself survives
    // untouched; only the spliced character disappears from the produced set.
    const dkt: IRStore = makeCharStore("store#dkt", "dkt", "xy");
    const rule: IRRule = {
      nodeId: "rule#0",
      context: [{ kind: "any", storeRef: "dkt" }],
      output: [{ kind: "index", storeRef: "dkt", offset: 1 }],
    };
    const group = makeGroup("group#main", "main", [rule]);
    const startIr = makeTestIR([group], [dkt]);

    // Slot id "<storeNodeId>#<itemsIndex>" — carve item 0 ("x"), spliced out.
    const result = deriveDesktopModifications(
      startIr,
      new Set(),
      new Set(["store#dkt#0"]),
      NO_PHASE_RESULTS,
    );

    expect(result.removals).toEqual(["x"]);
  });

  // ---------------------------------------------------------------------------
  // 2. Multi-char-rule removal: whole-rule deletion surfaces every produced char.
  // ---------------------------------------------------------------------------

  it("removing a multi-char-output rule surfaces all its produced characters", () => {
    const survivingRule = makeVkeyRule("rule#0", "K_A", [{ kind: "char", value: "a" }]);
    // A rule whose output is two unrelated (non-combining) chars — run-merge
    // NFC-normalizes "cd" to itself, so both codepoints survive independently.
    const removedRule = makeVkeyRule("rule#1", "K_D", [
      { kind: "char", value: "c" },
      { kind: "char", value: "d" },
    ]);
    const group = makeGroup("group#main", "main", [survivingRule, removedRule]);
    const startIr = makeTestIR([group]);

    const result = deriveDesktopModifications(
      startIr,
      new Set(["rule#1"]),
      new Set(),
      NO_PHASE_RESULTS,
    );

    expect(result.removals).toEqual(["c", "d"]);
  });

  // ---------------------------------------------------------------------------
  // 3. NFC case: an NFD-emitting rule (base + combining mark) carved -> the
  //    removal is the NFC-precomposed codepoint, per buildProducedSet's
  //    run-merge behavior.
  // ---------------------------------------------------------------------------

  it("carving an NFD-emitting (base + combining mark) rule surfaces the NFC-precomposed codepoint", () => {
    const survivingRule = makeVkeyRule("rule#0", "K_A", [{ kind: "char", value: "a" }]);
    const removedRule = makeVkeyRule("rule#1", "K_E", [
      { kind: "char", value: "e" },
      { kind: "char", value: "́" }, // combining acute
    ]);
    const group = makeGroup("group#main", "main", [survivingRule, removedRule]);
    const startIr = makeTestIR([group]);

    const result = deriveDesktopModifications(
      startIr,
      new Set(["rule#1"]),
      new Set(),
      NO_PHASE_RESULTS,
    );

    // NFC of "e" + U+0301 = "é" (U+00E9) — not the two raw codepoints.
    expect(result.removals).toEqual(["é"]);
  });

  // ---------------------------------------------------------------------------
  // 5. No carve edits -> empty removals.
  // ---------------------------------------------------------------------------

  it("no carve edits -> empty removals", () => {
    const rule = makeVkeyRule("rule#0", "K_A", [{ kind: "char", value: "a" }]);
    const group = makeGroup("group#main", "main", [rule]);
    const startIr = makeTestIR([group]);

    const result = deriveDesktopModifications(startIr, new Set(), new Set(), NO_PHASE_RESULTS);

    expect(result.removals).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// 4. Placements filter: only physical + individual entries surface, mapped to
//    a baseKey extracted the same way TouchGallery's suggestion logic does.
// ---------------------------------------------------------------------------

describe("deriveDesktopModifications — placements", () => {
  it("surfaces only physical + individual assignments, mapped to { char, hostKey }", () => {
    const startIr = makeTestIR([makeGroup("group#main", "main", [])]);

    const physicalIndividual: MechanismAssignment = {
      scope: "individual",
      target: "é", // é
      modality: "physical",
      mechanisms: [{ patternId: "simple_swap", slotValues: { kmnRules: "+ [K_E] > 'é'" } }],
    };
    const physicalClass: MechanismAssignment = {
      scope: "character-class",
      target: "tone-vowels",
      modality: "physical",
      mechanisms: [{ patternId: "simple_swap", slotValues: { kmnRules: "+ [K_O] > 'ó'" } }],
    };
    const touchIndividual: MechanismAssignment = {
      scope: "individual",
      target: "á", // á
      modality: "touch",
      mechanisms: [{ patternId: "touch_key_replace" }],
    };
    const physicalIndividualNoBaseKey: MechanismAssignment = {
      scope: "individual",
      target: "ü", // ü — unrecognized pattern, no extractable host key
      modality: "physical",
      mechanisms: [{ patternId: "unrecognized_pattern" }],
    };

    const phaseResults = [
      makePhaseC([
        physicalIndividual,
        physicalClass,
        touchIndividual,
        physicalIndividualNoBaseKey,
      ]),
    ];

    const result = deriveDesktopModifications(startIr, new Set(), new Set(), phaseResults);

    expect(result.placements).toEqual([{ char: "é", baseKey: "K_E" }]);
  });

  it("places every recorded member of a character-class assignment on its own base-letter host key", () => {
    const startIr = makeTestIR([makeGroup("group#main", "main", [])]);
    const classAssignment: MechanismAssignment = {
      scope: "character-class",
      target: "mark:U+0301",
      members: ["á", "é", "í"],
      modality: "physical",
      mechanisms: [
        {
          patternId: "deadkey_single_tap",
          slotValues: { triggerKey: "K_COLON", baseLetters: "aei", accentedForms: "áéí" },
        },
      ],
    };
    const result = deriveDesktopModifications(
      startIr,
      new Set(),
      new Set(),
      [makePhaseC([classAssignment])],
    );
    expect(result.placements).toEqual([
      { char: "á", baseKey: "K_A" },
      { char: "é", baseKey: "K_E" },
      { char: "í", baseKey: "K_I" },
    ]);
  });

  it("extracts host keys for the deadkey_single_tap (S-02) and modifier_as_layer_switch (S-08) shapes", () => {
    const startIr = makeTestIR([makeGroup("group#main", "main", [])]);

    const deadkeyAssignment: MechanismAssignment = {
      scope: "individual",
      target: "à", // à
      modality: "physical",
      mechanisms: [{ patternId: "deadkey_single_tap", slotValues: { baseLetters: "a" } }],
    };
    const layerSwitchAssignment: MechanismAssignment = {
      scope: "individual",
      target: "ñ", // ñ
      modality: "physical",
      mechanisms: [
        { patternId: "modifier_as_layer_switch", slotValues: { altgrKeyList: "[RALT K_N]" } },
      ],
    };

    const phaseResults = [makePhaseC([deadkeyAssignment, layerSwitchAssignment])];

    const result = deriveDesktopModifications(startIr, new Set(), new Set(), phaseResults);

    expect(result.placements).toEqual([
      { char: "à", baseKey: "K_A" },
      { char: "ñ", baseKey: "K_N" },
    ]);
  });

  it("extracts a host key for the multi_char_sequence (S-03) shape", () => {
    const startIr = makeTestIR([makeGroup("group#main", "main", [])]);

    const sequenceAssignment: MechanismAssignment = {
      scope: "individual",
      target: "th",
      modality: "physical",
      mechanisms: [
        { patternId: "multi_char_sequence", slotValues: { firstLetterOut: "th" } },
      ],
    };

    const phaseResults = [makePhaseC([sequenceAssignment])];

    const result = deriveDesktopModifications(startIr, new Set(), new Set(), phaseResults);

    expect(result.placements).toEqual([{ char: "th", baseKey: "K_T" }]);
  });
});
