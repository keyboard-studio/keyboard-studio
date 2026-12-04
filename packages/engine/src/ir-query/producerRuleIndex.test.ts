import { describe, it, expect } from "vitest";
import { charStore, irGroup, makeTestIR, vkeyRule } from "@keyboard-studio/contracts/fixtures";
import { buildProducerRuleIndex } from "./producerRuleIndex.js";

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
