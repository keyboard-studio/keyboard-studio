/**
 * casePairCompanion — suppression and locale contract for the shared
 * case-pair proposal hook.
 *
 * The hook is the ONLY caller of the engine's `caseCounterpart` on the
 * proposal path (FR-002): callers hand it the placed character and never a
 * counterpart, so a second, looser casing path cannot be introduced by a
 * consumer. These cases pin that contract from the outside — every input for
 * which `caseCounterpart` declines must raise nothing, and the locale used
 * must be the working copy's identity tag (FR-009).
 *
 * @see specs/074-uppercase-counterpart-suggestion/contracts/case-pair-proposal.md
 */

import { describe, it, expect, beforeEach } from "vitest";
import { renderHook, act } from "@testing-library/react";
import type { MechanismAssignment, OutputForm, Pattern } from "@keyboard-studio/contracts";
import { makePattern } from "@keyboard-studio/contracts";
import { parseKmn } from "@keyboard-studio/engine";
import { applyAssignments } from "../../../../engine/src/pattern-apply/index.ts";
import { acceptCasePairCompanion, useCasePairCompanion } from "./casePairCompanion.ts";
import { useWorkingCopyStore } from "../../stores/workingCopyStore.ts";
import { useDecisionStore } from "../../stores/decisionStore.ts";

/** A throwaway base assignment — identity is all the hook needs. */
function baseAssignment(target: string): MechanismAssignment {
  return {
    scope: "individual",
    target,
    modality: "physical",
    mechanisms: [{ patternId: "simple_swap", slotValues: { kmnRules: "" } }],
    source: "user",
  };
}

/** Raise a physical proposal for `char` and return { raised, proposal }. */
function proposePhysical(char: string) {
  const { result } = renderHook(() => useCasePairCompanion());
  let raised = false;
  act(() => {
    raised = result.current.propose({
      mechanism: "physical",
      originalChar: char,
      vkey: "K_Q",
      capsHandling: false,
      baseAssignment: baseAssignment(char),
    });
  });
  return { raised, proposal: result.current.proposal };
}

describe("useCasePairCompanion — suppression (FR-002)", () => {
  beforeEach(() => {
    useWorkingCopyStore.getState().setIdentity(null);
  });

  it.each([
    ["Arabic alef (caseless)", "ا"],
    ["Devanagari ka (caseless)", "क"],
  ])("raises nothing for a caseless letter — %s", (_label, char) => {
    const { raised, proposal } = proposePhysical(char);
    expect(raised).toBe(false);
    expect(proposal).toBeNull();
  });

  it("raises nothing for a self-mapping letter (U+0138 ĸ)", () => {
    const { raised, proposal } = proposePhysical("ĸ");
    expect(raised).toBe(false);
    expect(proposal).toBeNull();
  });

  it.each([
    ["ß → SS", "ß"],
    ["ﬃ → FFI", "ﬃ"],
  ])("raises nothing for a multi-character expansion — %s", (_label, char) => {
    const { raised, proposal } = proposePhysical(char);
    expect(raised).toBe(false);
    expect(proposal).toBeNull();
  });

  it("raises nothing for uppercase input — the toLower direction is out of scope", () => {
    const { raised, proposal } = proposePhysical("Θ");
    expect(raised).toBe(false);
    expect(proposal).toBeNull();
  });

  it("raises a proposal for a lowercase cased letter with a single-character counterpart", () => {
    const { raised, proposal } = proposePhysical("θ");
    expect(raised).toBe(true);
    expect(proposal?.counterpart).toBe("Θ");
    expect(proposal?.originalChar).toBe("θ");
  });
});

describe("useCasePairCompanion — locale (FR-009)", () => {
  beforeEach(() => {
    useWorkingCopyStore.getState().setIdentity(null);
  });

  it("proposes İ (U+0130) for 'i' under the identity bcp47 tag 'tr'", () => {
    useWorkingCopyStore.getState().setIdentity({ bcp47: "tr" });
    const { raised, proposal } = proposePhysical("i");
    expect(raised).toBe(true);
    expect(proposal?.counterpart).toBe("İ");
  });

  it("proposes the locale-insensitive 'I' for 'i' with no identity tag", () => {
    const { raised, proposal } = proposePhysical("i");
    expect(raised).toBe(true);
    expect(proposal?.counterpart).toBe("I");
  });

  it("treats an empty-string identity bcp47 as absent rather than as a locale", () => {
    useWorkingCopyStore.getState().setIdentity({ bcp47: "" });
    const { raised, proposal } = proposePhysical("i");
    expect(raised).toBe(true);
    expect(proposal?.counterpart).toBe("I");
  });

  it("degrades to the locale-insensitive mapping on a malformed bcp47 rather than throwing", () => {
    useWorkingCopyStore.getState().setIdentity({ bcp47: "not a tag!!" });
    let out: ReturnType<typeof proposePhysical> | undefined;
    expect(() => {
      out = proposePhysical("θ");
    }).not.toThrow();
    expect(out?.raised).toBe(true);
    expect(out?.proposal?.counterpart).toBe("Θ");
  });
});

describe("useCasePairCompanion — lifecycle", () => {
  beforeEach(() => {
    useWorkingCopyStore.getState().setIdentity(null);
  });

  it("keeps at most one pending proposal — a second propose replaces the first", () => {
    const { result } = renderHook(() => useCasePairCompanion());

    act(() => {
      result.current.propose({
        mechanism: "physical",
        originalChar: "θ",
        vkey: "K_Q",
        capsHandling: false,
        baseAssignment: baseAssignment("θ"),
      });
    });
    expect(result.current.proposal?.counterpart).toBe("Θ");

    act(() => {
      result.current.propose({
        mechanism: "physical",
        originalChar: "λ",
        vkey: "K_W",
        capsHandling: false,
        baseAssignment: baseAssignment("λ"),
      });
    });
    expect(result.current.proposal?.counterpart).toBe("Λ");
    expect(result.current.proposal?.originalChar).toBe("λ");
  });

  it("dismiss() and clear() both drop the pending proposal", () => {
    const { result } = renderHook(() => useCasePairCompanion());

    act(() => {
      result.current.propose({
        mechanism: "physical",
        originalChar: "θ",
        vkey: "K_Q",
        capsHandling: false,
        baseAssignment: baseAssignment("θ"),
      });
    });
    act(() => {
      result.current.dismiss();
    });
    expect(result.current.proposal).toBeNull();

    act(() => {
      result.current.propose({
        mechanism: "physical",
        originalChar: "θ",
        vkey: "K_Q",
        capsHandling: false,
        baseAssignment: baseAssignment("θ"),
      });
    });
    act(() => {
      result.current.clear();
    });
    expect(result.current.proposal).toBeNull();
  });

  it("a suppressed propose leaves an already-pending proposal untouched", () => {
    // Matches the shipping behaviour: applying an unrelated mechanism while a
    // banner is up does not disturb the pending proposal, so a propose that
    // raises nothing must not clear one either.
    const { result } = renderHook(() => useCasePairCompanion());

    act(() => {
      result.current.propose({
        mechanism: "physical",
        originalChar: "θ",
        vkey: "K_Q",
        capsHandling: false,
        baseAssignment: baseAssignment("θ"),
      });
    });
    expect(result.current.proposal).not.toBeNull();

    let raised = true;
    act(() => {
      raised = result.current.propose({
        mechanism: "physical",
        originalChar: "ا",
        vkey: "K_W",
        capsHandling: false,
        baseAssignment: baseAssignment("ا"),
      });
    });
    expect(raised).toBe(false);
    expect(result.current.proposal?.originalChar).toBe("θ");
  });
});

describe("useCasePairCompanion — Georgian suppression", () => {
  // Unicode gives Mkhedruli a formal Mtavruli uppercase mapping, but that
  // mapping is a stylistic all-caps register, not a Shift companion in
  // ordinary Georgian orthography — Unicode case properties say nothing
  // about orthographic convention. The corpus's one Georgian keyboard,
  // basic_kbdgeo (../keyboards), maps every [SHIFT K_x] to the IDENTICAL
  // codepoint as its base rule, and the facet classifier independently
  // labels it casing: "caseless", caps-handling: notApplicable. These cases
  // pin the suppression to Georgian specifically — Cherokee is
  // Unicode-bicameral in the same technical sense and must keep proposing,
  // so a future widening of the suppression fails loudly here.
  beforeEach(() => {
    useWorkingCopyStore.getState().setIdentity(null);
  });

  it("raises nothing for Georgian Mkhedruli ა (U+10D0) — physical", () => {
    const { raised, proposal } = proposePhysical("ა");
    expect(raised).toBe(false);
    expect(proposal).toBeNull();
  });

  it("raises nothing for Georgian Mkhedruli ა (U+10D0) — touch, proving the suppression lives in propose()", () => {
    const { result } = renderHook(() => useCasePairCompanion());
    let raised = true;
    act(() => {
      raised = result.current.propose({
        mechanism: "touch",
        originalChar: "ა",
        baseKey: "K_A",
        targetLayer: "shift",
        baseRef: { patternId: "simple_swap", slotValues: { kmnRules: "" } },
      });
    });
    expect(raised).toBe(false);
    expect(result.current.proposal).toBeNull();
  });

  it("raises nothing for Georgian Mtavruli Ა (U+1C90) placed directly", () => {
    const { raised, proposal } = proposePhysical("Ა");
    expect(raised).toBe(false);
    expect(proposal).toBeNull();
  });

  it("control: Cherokee ꭰ (U+AB70) still raises a proposal (U+13A0) — Georgian-only scope", () => {
    const { raised, proposal } = proposePhysical("ꭰ");
    expect(raised).toBe(true);
    expect(proposal?.counterpart).toBe("Ꭰ");
  });

  it("control: Greek θ still raises Θ — unaffected by the Georgian suppression", () => {
    const { raised, proposal } = proposePhysical("θ");
    expect(raised).toBe(true);
    expect(proposal?.counterpart).toBe("Θ");
  });
});

describe("useCasePairCompanion — ralt-layer proposal", () => {
  beforeEach(() => {
    useWorkingCopyStore.getState().setIdentity(null);
  });

  /** Raise a ralt-layer proposal for `char` and return { raised, proposal }. */
  function proposeRaltLayer(
    char: string,
    opts?: { alreadyProduced?: (counterpart: string) => boolean },
  ) {
    const { result } = renderHook(() => useCasePairCompanion());
    let raised = false;
    act(() => {
      raised = result.current.propose({
        mechanism: "ralt-layer",
        originalChar: char,
        vkey: "K_F",
        baseModifiers: ["RALT"],
        baseAssignment: baseAssignment(char),
        alreadyProduced: opts?.alreadyProduced,
      });
    });
    return { raised, proposal: result.current.proposal };
  }

  it("proposing for a lowercase char yields a proposal whose counterpart is the uppercase, carrying vkey + baseModifiers", () => {
    // ƒ (U+0192) -> Ƒ (U+0191).
    const { raised, proposal } = proposeRaltLayer("ƒ");
    expect(raised).toBe(true);
    expect(proposal?.mechanism).toBe("ralt-layer");
    expect(proposal?.originalChar).toBe("ƒ");
    expect(proposal?.counterpart).toBe("Ƒ");
    if (proposal?.mechanism === "ralt-layer") {
      expect(proposal.vkey).toBe("K_F");
      expect(proposal.baseModifiers).toEqual(["RALT"]);
    }
  });

  it("raises nothing for a Georgian-style (orthographically unicameral) char", () => {
    const { raised, proposal } = proposeRaltLayer("ა");
    expect(raised).toBe(false);
    expect(proposal).toBeNull();
  });

  it("raises nothing for the toLower direction (an already-uppercase char)", () => {
    const { raised, proposal } = proposeRaltLayer("Ƒ");
    expect(raised).toBe(false);
    expect(proposal).toBeNull();
  });

  it("raises nothing when the counterpart is already produced", () => {
    const { raised, proposal } = proposeRaltLayer("ƒ", {
      alreadyProduced: () => true,
    });
    expect(raised).toBe(false);
    expect(proposal).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// FR-023: the case-pair companion passes through the same output form as the
// source. The studio records both deadkey assignments form-independently
// (deadkey_single_tap, NFC accentedForms); the engine picks the shape.
// ---------------------------------------------------------------------------

describe("case-pair companion output form (spec 106 FR-023)", () => {
  const BASE_KMN =
    "store(&VERSION) '10.0'\nstore(&NAME) 'Test'\nbegin Unicode > use(main)\n\ngroup(main) using keys\n";

  const pattern = (id: string, questions: string[], kmnFragment: string) =>
    makePattern({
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

  const patterns = new Map<string, Pattern>(
    [
      pattern(
        "deadkey_single_tap",
        ["triggerKey", "deadkeyName", "baseLetters", "accentedForms", "accentChar"],
        "store(dk_{{deadkeyName}}_bases)  '{{baseLetters}}'\n" +
          "store(dk_{{deadkeyName}}_output) '{{accentedForms}}'\n\n" +
          "dk({{deadkeyName}}) + any(dk_{{deadkeyName}}_bases) > index(dk_{{deadkeyName}}_output, 2)\n" +
          "dk({{deadkeyName}}) + [{{triggerKey}}] > '{{accentChar}}'\n" +
          "dk({{deadkeyName}}) + [K_SPACE] > '{{accentChar}}'\n" +
          "+ [{{triggerKey}}] > dk({{deadkeyName}})\n",
      ),
      pattern(
        "deadkey_single_tap_nfd",
        ["triggerKey", "deadkeyName", "baseLetters", "markChars", "accentChar"],
        "store(dk_{{deadkeyName}}_bases)  '{{baseLetters}}'\n\n" +
          "dk({{deadkeyName}}) + any(dk_{{deadkeyName}}_bases) > index(dk_{{deadkeyName}}_bases, 2) '{{markChars}}'\n" +
          "dk({{deadkeyName}}) + [{{triggerKey}}] > '{{accentChar}}'\n" +
          "dk({{deadkeyName}}) + [K_SPACE] > '{{accentChar}}'\n" +
          "+ [{{triggerKey}}] > dk({{deadkeyName}})\n",
      ),
    ].map((p) => [p.id, p]),
  );

  const deadkey = (target: string, base: string): MechanismAssignment => ({
    scope: "individual",
    target,
    modality: "physical",
    mechanisms: [
      {
        patternId: "deadkey_single_tap",
        strategyId: "S-02",
        slotValues: {
          triggerKey: "K_COLON",
          deadkeyName: "3000",
          baseLetters: base,
          accentedForms: target,
          accentChar: ";",
        },
      },
    ],
    source: "user",
  });

  const sourceAndCompanion = [deadkey("ǎ", "a"), deadkey("Ǎ", "A")];
  const emit = (outputForm: OutputForm) => {
    const result = applyAssignments(sourceAndCompanion, (id) => patterns.get(id), BASE_KMN, { outputForm });
    expect(result.warnings).toEqual([]);
    return result.kmn;
  };

  it("base-plus-mark: source and companion both emit base + combining caron", () => {
    const kmn = emit("base-plus-mark");
    expect(kmn).toContain("store(dk_3000_bases)  'aA'");
    expect(kmn).toContain("index(dk_3000_bases, 2) '̌'");
    expect(kmn).not.toContain("ǎ");
    expect(kmn).not.toContain("Ǎ");
  });

  it("ready-made: source and companion both emit the precomposed letters", () => {
    const kmn = emit("ready-made");
    expect(kmn).toContain("store(dk_3000_output) 'ǎǍ'");
    expect(kmn).not.toContain("̌");
  });
});

describe("acceptCasePairCompanion (pure derivation)", () => {
  it("builds a physical proposal with the uppercase counterpart", () => {
    const base = baseAssignment("a");
    const p = acceptCasePairCompanion(
      { mechanism: "physical", originalChar: "a", vkey: "K_A", capsHandling: false, baseAssignment: base },
      undefined,
    );
    expect(p).not.toBeNull();
    expect(p?.counterpart).toBe("A");
    expect(p?.mechanism).toBe("physical");
  });

  it("returns null for caseless, Georgian, and already-produced counterparts", () => {
    const base = baseAssignment("x");
    const physical = (originalChar: string, alreadyProduced?: (c: string) => boolean) =>
      acceptCasePairCompanion(
        {
          mechanism: "physical",
          originalChar,
          vkey: "K_Q",
          capsHandling: false,
          baseAssignment: base,
          ...(alreadyProduced ? { alreadyProduced } : {}),
        },
        undefined,
      );
    expect(physical("ا")).toBeNull();
    expect(physical("ა")).toBeNull();
    expect(physical("a", (c) => c === "A")).toBeNull();
  });

  it("case-shifts a combo's input side and leaves the trigger alone", () => {
    const p = acceptCasePairCompanion(
      {
        mechanism: "combo",
        originalChar: "é",
        combo: { kind: "deadkey", triggerKey: "K_QUOTE", deadkeyName: "acute", accentChar: "\u00B4", baseLetter: "e" },
        baseAssignment: baseAssignment("é"),
      },
      undefined,
    );
    expect(p?.mechanism).toBe("combo");
    if (p?.mechanism === "combo") {
      expect(p.parallelCombo).toEqual({
        kind: "deadkey",
        triggerKey: "K_QUOTE",
        deadkeyName: "acute",
        accentChar: "\u00B4",
        baseLetter: "E",
      });
    }
  });

  it("treats an empty locale as no locale", () => {
    const input = {
      mechanism: "physical" as const,
      originalChar: "i",
      vkey: "K_I",
      capsHandling: false,
      baseAssignment: baseAssignment("i"),
    };
    expect(acceptCasePairCompanion(input, "")).toEqual(acceptCasePairCompanion(input, undefined));
  });
});

describe("useCasePairCompanion — pre-accepted under cased keys (spec 112)", () => {
  const KMN = [
    "store(&VERSION) '14.0'",
    "begin Unicode > use(main)",
    "group(main) using keys",
    "+ [K_A] > 'a'",
    "+ [SHIFT K_A] > 'A'",
    "+ [K_E] > 'e'",
    "+ [SHIFT K_E] > 'E'",
    "+ [RALT K_E] > '€'",
    "+ [SHIFT RALT K_E] > '£'",
    "",
  ].join("\n");

  function seed(mode: "cased-keys" | "none" | null, alphabet: string[]) {
    useDecisionStore.getState().reset();
    useWorkingCopyStore.getState().setIdentity(null);
    useWorkingCopyStore.setState({ ir: parseKmn(KMN, "x").ir });
    useDecisionStore.getState().recordAll([
      { id: "character-inventory", value: { chars: alphabet }, provenance: "asked" },
      ...(mode === null
        ? []
        : [{ id: "caps-handling" as const, value: { mode }, provenance: "default" as const }]),
    ]);
  }

  function propose(vkey: string, char = "ŋ") {
    const { result } = renderHook(() => useCasePairCompanion());
    act(() => {
      result.current.propose({
        mechanism: "physical",
        originalChar: char,
        vkey,
        capsHandling: false,
        baseAssignment: baseAssignment(char),
      });
    });
    return result.current.proposal;
  }

  it("is pre-accepted when the decision is cased-keys and the counterpart is in the alphabet", () => {
    seed("cased-keys", ["ŋ", "Ŋ"]);
    expect(propose("K_LBRKT")?.preAccepted).toBe(true);
  });

  it("is not pre-accepted when the counterpart is not in the alphabet", () => {
    seed("cased-keys", ["ŋ"]);
    expect(propose("K_LBRKT")?.preAccepted).toBeUndefined();
  });

  it("is not pre-accepted under none, explicit rules or no decision", () => {
    seed("none", ["ŋ", "Ŋ"]);
    expect(propose("K_LBRKT")?.preAccepted).toBeUndefined();
    seed(null, ["ŋ", "Ŋ"]);
    expect(propose("K_LBRKT")?.preAccepted).toBeUndefined();
  });

  it("is not pre-accepted on a key another layer types a different pair on (R1 conflict)", () => {
    seed("cased-keys", ["ŋ", "Ŋ"]);
    expect(propose("K_E")?.preAccepted).toBeUndefined();
  });
});
