// Pins every variant of the IR query view. Where callers historically disagree
// (store-name case, key -> output rules) each variant has its own test so a
// future "unification" shows up as a failing test, not a silent change.

import { describe, it, expect } from "vitest";
import { charStore, irGroup, makeTestIR, vkeyRule } from "@keyboard-studio/contracts/fixtures";
import { findStore, indexStoresByName } from "./stores.js";
import { kvksKeyOutputs, touchKeyOutputs } from "./keyOutputs.js";
import { queryIr } from "./irQuery.js";
import { buildProducerRuleIndex } from "./producerRuleIndex.js";

describe("findStore variants", () => {
  const ir = makeTestIR([], [
    charStore({ name: "Vowels", chars: "ae" }),
    charStore({ name: "vowels", chars: "xy" }),
    charStore({ name: "&Version", chars: "1", isSystem: true }),
    charStore({ name: "Targets", chars: "web", isSystem: true }),
  ]);

  it("exact is case-sensitive and first match wins", () => {
    expect(findStore(ir, "Vowels")?.items[0]).toMatchObject({ value: "a" });
    expect(findStore(ir, "vowels")?.items[0]).toMatchObject({ value: "x" });
    expect(findStore(ir, "VOWELS")).toBeUndefined();
  });

  it("fold-lower matches regardless of case, first match wins", () => {
    expect(findStore(ir, "VOWELS", { match: "fold-lower" })?.items[0]).toMatchObject({ value: "a" });
  });

  it("fold-upper matches regardless of case", () => {
    expect(findStore(ir, "targets", { match: "fold-upper", scope: "system" })?.name).toBe("Targets");
  });

  it("scope restricts to user or system stores", () => {
    expect(findStore(ir, "targets", { match: "fold-lower", scope: "user" })).toBeUndefined();
    expect(findStore(ir, "targets", { match: "fold-lower", scope: "system" })?.name).toBe("Targets");
    expect(findStore(ir, "Vowels", { scope: "system" })).toBeUndefined();
  });

  it("ignoreLeadingAmpersand strips one & from the stored name only", () => {
    expect(findStore(ir, "VERSION", { match: "fold-upper", scope: "system" })).toBeUndefined();
    expect(
      findStore(ir, "VERSION", { match: "fold-upper", scope: "system", ignoreLeadingAmpersand: true })?.name,
    ).toBe("&Version");
  });

  it("indexStoresByName keeps the first store per exact name", () => {
    const idx = indexStoresByName(ir);
    expect(idx.get("Vowels")?.items[0]).toMatchObject({ value: "a" });
    expect(idx.get("VOWELS")).toBeUndefined();
  });
});

describe("touchKeyOutputs variant", () => {
  it("skips readonly groups, drops CAPS rules, takes the leading char run, first rule wins", () => {
    const ir = makeTestIR([
      irGroup({
        name: "ro",
        readonly: true,
        rules: [vkeyRule({ vkey: "K_B", output: "RO" })],
      }),
      irGroup({
        rules: [
          vkeyRule({ vkey: "K_A", output: [{ kind: "char", value: "a" }, { kind: "char", value: "́" }, { kind: "nul" }, { kind: "char", value: "z" }] }),
          vkeyRule({ vkey: "K_A", output: "second" }),
          vkeyRule({ vkey: "K_A", modifiers: ["SHIFT"], output: "A" }),
          vkeyRule({ vkey: "K_A", modifiers: ["RALT"], output: "r" }),
          vkeyRule({ vkey: "K_A", modifiers: ["RALT", "SHIFT"], output: "R" }),
          vkeyRule({ vkey: "K_A", modifiers: ["CAPS"], output: "caps" }),
          vkeyRule({ vkey: "K_C", output: [{ kind: "deadkey", id: 1 }, { kind: "char", value: "c" }] }),
        ],
      }),
    ]);
    const m = touchKeyOutputs(ir);
    expect(m.has("K_B")).toBe(false);
    expect(m.has("K_C")).toBe(false);
    expect([...m.get("K_A")!.entries()]).toEqual([
      ["default", "á"],
      ["shift", "A"],
      ["rightalt", "r"],
      ["rightalt-shift", "R"],
    ]);
  });

  it("uses the strict keystroke: a vkey in a non-using-keys group is ignored", () => {
    const ir = makeTestIR([irGroup({ usingKeys: false, rules: [vkeyRule({ vkey: "K_A", output: "a" })] })]);
    expect(touchKeyOutputs(ir).size).toBe(0);
  });
});

describe("kvksKeyOutputs variant", () => {
  it("walks readonly groups, joins all chars, deadkey wins, CAPS counts as S, first wins", () => {
    const ir = makeTestIR([
      irGroup({
        readonly: true,
        rules: [vkeyRule({ vkey: "K_B", output: "RO" })],
      }),
      irGroup({
        rules: [
          vkeyRule({ vkey: "K_A", output: [{ kind: "char", value: "a" }, { kind: "nul" }, { kind: "char", value: "z" }] }),
          vkeyRule({ vkey: "K_A", output: "second" }),
          vkeyRule({ vkey: "K_A", modifiers: ["CAPS"], output: "c" }),
          vkeyRule({ vkey: "K_A", modifiers: ["SHIFT", "RSHIFT"], output: "dup" }),
          vkeyRule({ vkey: "K_C", output: [{ kind: "char", value: "c" }, { kind: "deadkey", id: 3 }] }),
        ],
      }),
    ]);
    const m = kvksKeyOutputs(ir);
    expect(m.get("")?.get("K_B")).toEqual({ vkey: "K_B", label: "RO", chars: "RO" });
    expect(m.get("")?.get("K_A")).toEqual({ vkey: "K_A", label: "az", chars: "az" });
    expect(m.get("S")?.get("K_A")).toEqual({ vkey: "K_A", label: "c", chars: "c" });
    expect(m.get("")?.get("K_C")).toEqual({ vkey: "K_C", label: "Deadkey3" });
  });

  it("uses the loose keystroke: a vkey in a non-using-keys group is still read", () => {
    const ir = makeTestIR([irGroup({ usingKeys: false, rules: [vkeyRule({ vkey: "K_A", output: "a" })] })]);
    expect(kvksKeyOutputs(ir).get("")?.get("K_A")?.label).toBe("a");
  });
});

describe("buildProducerRuleIndex", () => {
  it("files rules under store chars and whole-literal outputs; skipRule drops rules; last duplicate store wins", () => {
    const lit = vkeyRule({ nodeId: "lit", vkey: "K_A", output: "é" });
    const mixed = vkeyRule({ nodeId: "mixed", vkey: "K_B", output: [{ kind: "char", value: "x" }, { kind: "nul" }] });
    const viaStore = vkeyRule({ nodeId: "st", vkey: "K_C", output: [{ kind: "outs", storeRef: "O" }] });
    const ir = makeTestIR([irGroup({ rules: [lit, mixed, viaStore] })], [
      charStore({ name: "O", chars: "ab" }),
      charStore({ name: "O", chars: "cd" }),
    ]);
    const idx = buildProducerRuleIndex(ir);
    expect(idx.get("é")?.map((r) => r.nodeId)).toEqual(["lit"]);
    expect(idx.has("x")).toBe(false);
    expect(idx.has("a")).toBe(false);
    expect(idx.get("c")?.map((r) => r.nodeId)).toEqual(["st"]);
    expect(buildProducerRuleIndex(ir, (r) => r.nodeId === "lit").has("é")).toBe(false);
  });
});

describe("queryIr", () => {
  it("memoises per instance and agrees with the free functions", () => {
    const ir = makeTestIR([irGroup({ rules: [vkeyRule({ vkey: "K_A", output: "a" })] })], [
      charStore({ name: "S", chars: "q" }),
    ]);
    const q = queryIr(ir);
    expect(q.touchKeyOutputs()).toBe(q.touchKeyOutputs());
    expect(q.kvksKeyOutputs()).toBe(q.kvksKeyOutputs());
    expect(q.producerCounts()).toBe(q.producerCounts());
    expect(q.storesByName()).toBe(q.storesByName());
    expect(q.findStore("s", { match: "fold-lower" })?.name).toBe("S");
    expect(q.producerCounts().get("a")).toBe(1);
  });
});
