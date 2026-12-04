// One case per touch-vs-kvks difference in the keyOutputs table, plus the
// shared first-rule-wins behaviour. Both variants are run over the SAME IR
// where the difference is observable, so the contrast is explicit.

import { describe, it, expect } from "vitest";
import { irGroup, makeTestIR, vkeyRule } from "@keyboard-studio/contracts/fixtures";
import { kvksKeyOutputs, touchKeyOutputs } from "./keyOutputs.js";

describe("readonly groups", () => {
  const ir = makeTestIR([irGroup({ readonly: true, rules: [vkeyRule({ vkey: "K_B", output: "RO" })] })]);
  it("touch skips them", () => expect(touchKeyOutputs(ir).has("K_B")).toBe(false));
  it("kvks walks them", () => expect(kvksKeyOutputs(ir).get("")?.get("K_B")?.label).toBe("RO"));
});

describe("keystroke reader (usingKeys flag)", () => {
  const ir = makeTestIR([irGroup({ usingKeys: false, rules: [vkeyRule({ vkey: "K_A", output: "a" })] })]);
  it("touch is strict: a vkey outside a using-keys group is ignored", () =>
    expect(touchKeyOutputs(ir).size).toBe(0));
  it("kvks is loose: the same vkey is read", () =>
    expect(kvksKeyOutputs(ir).get("")?.get("K_A")?.label).toBe("a"));
});

describe("CAPS / NCAPS modifiers", () => {
  const ir = makeTestIR([
    irGroup({
      rules: [
        vkeyRule({ vkey: "K_A", modifiers: ["CAPS"], output: "c" }),
        vkeyRule({ vkey: "K_B", modifiers: ["NCAPS"], output: "n" }),
      ],
    }),
  ]);
  it("touch drops both", () => expect(touchKeyOutputs(ir).size).toBe(0));
  it("kvks counts both as the S layer", () => {
    expect(kvksKeyOutputs(ir).get("S")?.get("K_A")?.label).toBe("c");
    expect(kvksKeyOutputs(ir).get("S")?.get("K_B")?.label).toBe("n");
  });
});

describe("deadkey vs chars in one output", () => {
  const ir = makeTestIR([
    irGroup({
      rules: [
        vkeyRule({ vkey: "K_A", output: [{ kind: "char", value: "c" }, { kind: "deadkey", id: 3 }] }),
        vkeyRule({ vkey: "K_B", output: [{ kind: "deadkey", id: 4 }, { kind: "char", value: "d" }] }),
      ],
    }),
  ]);
  it("kvks: the deadkey beats the chars, wherever it sits, and yields a label", () => {
    expect(kvksKeyOutputs(ir).get("")?.get("K_A")).toEqual({ vkey: "K_A", label: "Deadkey3" });
    expect(kvksKeyOutputs(ir).get("")?.get("K_B")).toEqual({ vkey: "K_B", label: "Deadkey4" });
  });
  it("touch: only the leading char run counts, so a trailing deadkey keeps the chars and a leading one drops the key", () => {
    expect(touchKeyOutputs(ir).get("K_A")?.get("default")).toBe("c");
    expect(touchKeyOutputs(ir).has("K_B")).toBe(false);
  });
});

describe("leading run vs joined chars", () => {
  const out = [{ kind: "char", value: "a" }, { kind: "char", value: "́" }, { kind: "nul" }, { kind: "char", value: "z" }] as const;
  const ir = makeTestIR([irGroup({ rules: [vkeyRule({ vkey: "K_A", output: [...out] })] })]);
  it("touch stops at the first non-char", () =>
    expect(touchKeyOutputs(ir).get("K_A")?.get("default")).toBe("á"));
  it("kvks joins every char element", () =>
    expect(kvksKeyOutputs(ir).get("")?.get("K_A")).toEqual({ vkey: "K_A", label: "áz", chars: "áz" }));
});

describe("layer naming and first rule wins", () => {
  const ir = makeTestIR([
    irGroup({
      rules: [
        vkeyRule({ vkey: "K_A", output: "first" }),
        vkeyRule({ vkey: "K_A", output: "second" }),
        vkeyRule({ vkey: "K_A", modifiers: ["SHIFT"], output: "S1" }),
        vkeyRule({ vkey: "K_A", modifiers: ["RALT"], output: "R1" }),
        vkeyRule({ vkey: "K_A", modifiers: ["RALT", "SHIFT"], output: "RS" }),
        vkeyRule({ vkey: "K_A", modifiers: ["SHIFT", "RSHIFT"], output: "dup" }),
        vkeyRule({ vkey: "K_A", modifiers: ["CTRL"], output: "ctl" }),
      ],
    }),
  ]);
  it("touch: four layers; CTRL falls into the default bucket but loses to the first rule", () => {
    expect([...touchKeyOutputs(ir).get("K_A")!.entries()]).toEqual([
      ["default", "first"],
      ["shift", "S1"],
      ["rightalt", "R1"],
      ["rightalt-shift", "RS"],
    ]);
  });
  it("kvks: shift codes, duplicate modifiers collapse, first rule wins per code", () => {
    const m = kvksKeyOutputs(ir);
    expect(m.get("")?.get("K_A")?.label).toBe("first");
    expect(m.get("S")?.get("K_A")?.label).toBe("S1");
    expect(m.get("A")?.get("K_A")?.label).toBe("R1");
    expect(m.get("AS")?.get("K_A")?.label).toBe("RS");
    expect(m.get("C")?.get("K_A")?.label).toBe("ctl");
  });
});
