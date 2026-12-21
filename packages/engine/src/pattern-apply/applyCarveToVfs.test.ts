// Tests for applyCarveToVfs — carve-deletion projection for the live OSK pipeline.
//
// Coverage:
//   1. No-op fast path when deletedNodeIds is empty (VFS not written).
//   2. Deleted group node: group + all its rules removed from emitted .kmn.
//   3. Deleted rule node: only that rule removed; group header survives.
//   4. Deleted store node: store removed from emitted .kmn.
//   5. Deleted raw fragment: fragment removed from emitted .kmn.
//   6. startIr is NOT mutated.
//   7. Warning produced when emit fails (invalid IR).

import { describe, it, expect, vi } from "vitest";
import { applyCarveToVfs } from "./applyCarveToVfs.js";
import { parse } from "../codec/parse.js";
import { createVirtualFS } from "@keyboard-studio/contracts";
import type { KeyboardIR, IRGroup, IRStore, IRRule } from "@keyboard-studio/contracts";
import { charStore, irGroup, makeTestIR, vkeyRule } from "@keyboard-studio/contracts/fixtures";
import { textVfs } from "../test-support/vfs.js";

// ---------------------------------------------------------------------------
// Fixture helpers
// ---------------------------------------------------------------------------

function makeStore(nodeId: string, name: string, isSystem = true): IRStore {
  return charStore({ nodeId, name, chars: "1", isSystem });
}

function makeRule(nodeId: string): IRRule {
  return vkeyRule({ nodeId, output: "a" });
}

function makeIR(groups: IRGroup[], stores: IRStore[] = []): KeyboardIR {
  return makeTestIR(
    groups,
    [makeStore("store#VERSION", "VERSION"), makeStore("store#NAME", "NAME"), ...stores],
    [],
    { header: { targets: ["any"] } },
  );
}

function makeVfs(kmnContent = "c original\n") {
  return textVfs({ "source/test.kmn": kmnContent });
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("applyCarveToVfs — no-op when deletedNodeIds is empty", () => {
  it("does not write to VFS when the deletion set is empty", () => {
    const vfs = makeVfs("c original\n");
    const ir = makeIR([irGroup({ nodeId: "group#0", rules: [makeRule("rule#0")] })]);
    const setSpy = vi.spyOn(vfs, "set");

    applyCarveToVfs(vfs, "test", ir, new Set());

    expect(setSpy).not.toHaveBeenCalled();
    // The VFS content is unchanged.
    const entry = vfs.get("source/test.kmn");
    expect(entry?.content).toBe("c original\n");
  });

  it("returns empty warnings when deletion set is empty", () => {
    const vfs = makeVfs();
    const ir = makeIR([irGroup({ nodeId: "group#0", rules: [makeRule("rule#0")] })]);
    const result = applyCarveToVfs(vfs, "test", ir, new Set());
    expect(result.warnings).toHaveLength(0);
  });
});

describe("applyCarveToVfs — deletes a group", () => {
  it("removes the deleted group from the emitted .kmn", () => {
    const vfs = makeVfs();
    const groupA = irGroup({ nodeId: "group#A", rules: [makeRule("rule#0")] });
    const groupB = irGroup({ nodeId: "group#B", name: "extras", rules: [makeRule("rule#1")] });
    const ir = makeIR([groupA, groupB]);

    applyCarveToVfs(vfs, "test", ir, new Set(["group#B"]));

    const entry = vfs.get("source/test.kmn");
    const content = entry?.content as string;
    expect(content).toContain("group(main)");
    expect(content).not.toContain("group(extras)");
  });

  it("does not mutate baseIr (group array is unchanged)", () => {
    const vfs = makeVfs();
    const groupA = irGroup({ nodeId: "group#A", rules: [makeRule("rule#0")] });
    const groupB = irGroup({ nodeId: "group#B", name: "extras", rules: [makeRule("rule#1")] });
    const ir = makeIR([groupA, groupB]);
    const originalGroupCount = ir.groups.length;

    applyCarveToVfs(vfs, "test", ir, new Set(["group#B"]));

    // startIr groups array is unchanged.
    expect(ir.groups.length).toBe(originalGroupCount);
    expect(ir.groups[1]?.nodeId).toBe("group#B");
  });
});

describe("applyCarveToVfs — deletes a rule", () => {
  it("removes only the deleted rule; group header survives", () => {
    const vfs = makeVfs();
    const rule0 = makeRule("rule#0");
    const rule1: IRRule = {
      nodeId: "rule#1",
      context: [{ kind: "vkey", name: "K_B", modifiers: [] }],
      output: [{ kind: "char", value: "b" }],
    };
    const group = irGroup({ nodeId: "group#main", rules: [rule0, rule1] });
    const ir = makeIR([group]);

    applyCarveToVfs(vfs, "test", ir, new Set(["rule#0"]));

    const content = vfs.get("source/test.kmn")?.content as string;
    // Group header survives.
    expect(content).toContain("group(main)");
    // rule#0 (K_A → a) is gone.
    expect(content).not.toContain("K_A");
    // rule#1 (K_B → b) is still there.
    expect(content).toContain("K_B");
  });

  it("does not mutate baseIr rules array", () => {
    const vfs = makeVfs();
    const rule0 = makeRule("rule#0");
    const rule1 = makeRule("rule#1");
    const group = irGroup({ nodeId: "group#main", rules: [rule0, rule1] });
    const ir = makeIR([group]);

    applyCarveToVfs(vfs, "test", ir, new Set(["rule#0"]));

    // startIr's group still has both rules.
    expect(ir.groups[0]?.rules.length).toBe(2);
  });
});

describe("applyCarveToVfs — deletes a store", () => {
  it("removes the deleted store from the emitted .kmn", () => {
    const vfs = makeVfs();
    const extraStore = makeStore("store#EXTRA", "EXTRA", false);
    const ir = makeIR([irGroup({ nodeId: "group#main", rules: [makeRule("rule#0")] })], [extraStore]);

    applyCarveToVfs(vfs, "test", ir, new Set(["store#EXTRA"]));

    const content = vfs.get("source/test.kmn")?.content as string;
    expect(content).not.toContain("EXTRA");
  });
});

describe("applyCarveToVfs — fragment-bearing keyboards (gate-1 removed)", () => {
  it("proceeds with re-emit when IR has opaque/raw fragments (gate-1 removed)", () => {
    // Previously gate-1 would skip re-emit for fragment-bearing keyboards.
    // With the faithful-emit fix, fragment-bearing keyboards are now supported.
    const originalContent = "c original\n";
    const vfs = makeVfs(originalContent);
    // rule#0 uses K_A; rule#1 uses K_B — delete K_A only, K_B must survive.
    const ruleA: IRRule = {
      nodeId: "rule#0",
      context: [{ kind: "vkey", name: "K_A", modifiers: [] }],
      output: [{ kind: "char", value: "a" }],
    };
    const ruleB: IRRule = {
      nodeId: "rule#1",
      context: [{ kind: "vkey", name: "K_B", modifiers: [] }],
      output: [{ kind: "char", value: "b" }],
    };
    const ir: KeyboardIR = {
      ...makeIR([irGroup({ nodeId: "group#main", rules: [ruleA, ruleB] })]),
      raw: [
        {
          nodeId: "raw#0",
          origin: "imported",
          sourceText: "c OPAQUE FRAGMENT",
          reason: "call/return",
          groupNodeId: "group#main",
        },
      ],
    };
    const setSpy = vi.spyOn(vfs, "set");

    const { warnings } = applyCarveToVfs(vfs, "test", ir, new Set(["rule#0"]));

    // VFS MUST have been written (the re-emit ran).
    expect(setSpy).toHaveBeenCalledOnce();
    // No gate-1 warning about opaque fragments.
    expect(warnings.every((w) => !w.includes("opaque/raw fragment"))).toBe(true);
    // K_A rule was deleted; K_B must survive.
    const content = vfs.get("source/test.kmn")?.content as string;
    expect(content).not.toContain("K_A");
    expect(content).toContain("K_B");
  });

  it("does not mutate baseIr when projecting a fragment-bearing keyboard", () => {
    const vfs = makeVfs();
    const ir: KeyboardIR = {
      ...makeIR([irGroup({ nodeId: "group#main", rules: [makeRule("rule#0")] })]),
      raw: [
        {
          nodeId: "raw#0",
          origin: "imported",
          sourceText: "c FRAG",
          reason: "call/return",
          groupNodeId: "group#main",
        },
      ],
    };

    applyCarveToVfs(vfs, "test", ir, new Set(["rule#0"]));

    // startIr.raw is unchanged.
    expect(ir.raw.length).toBe(1);
  });

  it("fragment is removed from emitted .kmn when its nodeId is in deletedNodeIds", () => {
    const vfs = makeVfs();
    const ir: KeyboardIR = {
      ...makeIR([irGroup({ nodeId: "group#main", rules: [makeRule("rule#0")] })]),
      raw: [
        {
          nodeId: "raw#frag",
          origin: "imported",
          sourceText: "save(opaqueFlag, 1)",
          reason: "save/set/reset option-store",
          groupNodeId: "group#main",
        },
      ],
    };

    applyCarveToVfs(vfs, "test", ir, new Set(["raw#frag"]));

    const content = vfs.get("source/test.kmn")?.content as string;
    expect(content).not.toContain("save(opaqueFlag");
  });
});

describe("applyCarveToVfs — safety gate: entry-group deletion", () => {
  it("skips re-emit and returns a warning when the entry group would be deleted", () => {
    const originalContent = "c original\n";
    const vfs = makeVfs(originalContent);
    // entryGroup is the first non-readonly group.
    const entryGroup = irGroup({ nodeId: "group#entry", rules: [makeRule("rule#0")] });
    const secondGroup = irGroup({ nodeId: "group#second", name: "extras", rules: [makeRule("rule#1")] });
    const ir = makeIR([entryGroup, secondGroup]);
    const setSpy = vi.spyOn(vfs, "set");

    const { warnings } = applyCarveToVfs(vfs, "test", ir, new Set(["group#entry"]));

    // VFS must be unchanged.
    expect(setSpy).not.toHaveBeenCalled();
    expect(vfs.get("source/test.kmn")?.content).toBe(originalContent);
    // Warning must mention the entry group.
    expect(warnings.length).toBeGreaterThan(0);
    expect(warnings[0]).toMatch(/entry group/i);
  });

  it("allows deletion of a non-entry group without triggering the entry-group guard", () => {
    const vfs = makeVfs();
    const entryGroup = irGroup({ nodeId: "group#entry", rules: [makeRule("rule#0")] });
    const secondGroup = irGroup({ nodeId: "group#second", name: "extras", rules: [makeRule("rule#1")] });
    const ir = makeIR([entryGroup, secondGroup]);

    const { warnings } = applyCarveToVfs(vfs, "test", ir, new Set(["group#second"]));

    // No entry-group warning.
    expect(warnings.every((w) => !w.includes("entry group"))).toBe(true);
    // VFS was written (the re-emit ran).
    const content = vfs.get("source/test.kmn")?.content as string;
    expect(content).toContain("group(main)");
    expect(content).not.toContain("group(extras)");
  });
});

describe("applyCarveToVfs — returns warnings", () => {
  it("returns empty warnings on a successful projection with resolvable source spans", () => {
    const kmn = "store(&VERSION) '10.0'\nbegin Unicode > use(main)\ngroup(main) using keys\n+ [K_A] > 'a'\n+ [K_B] > 'b'\n";
    const vfs = makeVfs(kmn);
    const { ir } = parse(kmn, "test");
    const ruleB = ir.groups[0]!.rules.find((r) => r.output.some((o) => o.kind === "char" && o.value === "b"))!;
    const { warnings } = applyCarveToVfs(vfs, "test", ir, new Set([ruleB.nodeId]));
    expect(warnings).toHaveLength(0);
  });

  it("falls back to filter+emit with an informational warning when nodes have no resolvable source span", () => {
    // These fixtures (makeIR/makeGroup/makeRule below) hand-build IR with no
    // sourceLine at all — the scaffolded/synthesized-IR case splice can never
    // serve. The projection still succeeds via the legacy filter+emit path;
    // only an informational note is added, not a failure.
    const vfs = makeVfs();
    const ir = makeIR([irGroup({ nodeId: "group#main", rules: [makeRule("rule#0")] })]);
    const { warnings } = applyCarveToVfs(vfs, "test", ir, new Set(["rule#0"]));
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain("splice unavailable");
    expect(warnings[0]).toContain("falling back to filter+emit");
  });
});

describe("applyCarveToVfs — reconciles stale sibling asset paths (Track 1 rename)", () => {
  it("repoints a base-id &VISUALKEYBOARD reference at the renamed sibling that exists in the VFS", () => {
    // Track 1 shape: the VFS has been scaffolded/renamed to the new id, but
    // startIr (captured at keyboard selection) still references the base-id
    // .kvks. Without reconciliation the re-emitted reference dangles and
    // stripDanglingAssetStores later removes the visual keyboard entirely.
    const baseKmn = [
      "store(&VERSION) '10.0'",
      "store(&VISUALKEYBOARD) 'old_id.kvks'",
      "",
      "begin Unicode > use(main)",
      "",
      "group(main) using keys",
      "+ [K_A] > 'a'",
      "+ [K_B] > 'b'",
      "",
    ].join("\n");
    const parsed = parse(baseKmn, "old_id");
    const ruleB = parsed.ir.groups
      .flatMap((g) => g.rules)
      .find((r) => r.output.some((el) => el.kind === "char" && el.value === "b"));

    const vfs = createVirtualFS([
      { path: "source/new_id.kmn", content: baseKmn, isBinary: false },
      { path: "source/new_id.kvks", content: "<visualkeyboard/>", isBinary: false },
    ]);

    const { warnings } = applyCarveToVfs(vfs, "new_id", parsed.ir, new Set([ruleB!.nodeId]));

    expect(warnings).toHaveLength(0);
    const content = vfs.get("source/new_id.kmn")?.content as string;
    expect(content).toContain("store(&VISUALKEYBOARD) 'new_id.kvks'");
    expect(content).not.toContain("old_id.kvks");
    expect(content).not.toContain("K_B");
  });
});

describe("applyCarveToVfs — irRewritten gates splice off (refs #391)", () => {
  // Uses a real parsed fixture (resolvable source spans) so these tests prove
  // irRewritten is what disables splice — not a coincidental missing-span
  // fallback like the hand-built-IR test above.
  const kmn =
    "store(&VERSION) '10.0'\nbegin Unicode > use(main)\ngroup(main) using keys\n+ [K_A] > 'a'\n+ [K_B] > 'b'\n";

  it("irRewritten:true with a non-empty deletion set never attempts splice (store-slot-rewrite composition shape)", () => {
    const vfs = makeVfs(kmn);
    const { ir } = parse(kmn, "test");
    const ruleB = ir.groups[0]!.rules.find((r) => r.output.some((o) => o.kind === "char" && o.value === "b"))!;
    const { warnings } = applyCarveToVfs(vfs, "test", ir, new Set([ruleB.nodeId]), { irRewritten: true });
    // Splice is never attempted under irRewritten, so no splice-unavailable note
    // is produced even though this fixture's spans WOULD resolve.
    expect(warnings.every((w) => !w.includes("splice"))).toBe(true);
    const content = vfs.get("source/test.kmn")?.content as string;
    expect(content).not.toContain("K_B");
  });

  it("irRewritten:true with an EMPTY deletion set still re-emits, without attempting splice (mutate-seam shape)", () => {
    const vfs = makeVfs(kmn);
    const { ir } = parse(kmn, "test");
    const { warnings } = applyCarveToVfs(vfs, "test", ir, new Set(), { irRewritten: true });
    expect(warnings.every((w) => !w.includes("splice"))).toBe(true);
    const content = vfs.get("source/test.kmn")?.content as string;
    // Unedited copy re-emitted via emit(), not left as the original raw text.
    expect(content).toContain("K_A");
    expect(content).toContain("K_B");
  });
});

describe("applyCarveToVfs — outs() whole-node deletion report forwarding", () => {
  const kmn = [
    "store(&VERSION) '15.0'",
    "store(&NAME) 'Test'",
    "store(&KEYBOARDVERSION) '1.0'",
    "store(&TARGETS) 'any'",
    "",
    "begin Unicode > use(main)",
    "",
    "store(vowelK) 'aeiou'",
    "store(vowelAK) 'äÄ'",
    "store(allvowelK) outs(vowelK) outs(vowelAK)",
    "store(letterncaps) [NCAPS K_A] [NCAPS K_1]",
    "store(alphalower) 'a'",
    "store(digitlower) '1'",
    "store(charlower) outs(alphalower) outs(digitlower)",
    "",
    "group(main) using keys",
    "+ any(letterncaps) > index(charlower, 1)",
    "",
  ].join("\n");

  function nodeIdOf(ir: KeyboardIR, name: string): string {
    return ir.stores.find((s) => s.name === name)!.nodeId;
  }

  it("splice path forwards the strip notice and writes stripped text", () => {
    const vfs = makeVfs(kmn);
    const { ir } = parse(kmn, "test");
    const { warnings } = applyCarveToVfs(vfs, "test", ir, new Set([nodeIdOf(ir, "vowelAK")]));
    expect(warnings.some((w) => w.includes("outs(vowelAK)"))).toBe(true);
    const content = vfs.get("source/test.kmn")?.content as string;
    expect(content).toContain("store(allvowelK) outs(vowelK)");
    expect(content).not.toContain("outs(vowelAK)");
  });

  it("splice path forwards the blocked-deletion conflict and keeps the store", () => {
    const vfs = makeVfs(kmn);
    const { ir } = parse(kmn, "test");
    const { warnings } = applyCarveToVfs(vfs, "test", ir, new Set([nodeIdOf(ir, "digitlower")]));
    expect(warnings.some((w) => w.includes('"digitlower"'))).toBe(true);
    const content = vfs.get("source/test.kmn")?.content as string;
    expect(content).toContain("store(digitlower)");
    expect(content).toContain("outs(digitlower)");
  });

  it("pipeline path forwards strip notices and block warnings", () => {
    const vfs = makeVfs(kmn);
    const { ir } = parse(kmn, "test");
    const { warnings } = applyCarveToVfs(
      vfs,
      "test",
      ir,
      new Set([nodeIdOf(ir, "vowelAK"), nodeIdOf(ir, "digitlower")]),
      { carvePipeline: { deletedItemIds: new Set(), fallbackPolicy: "pass-through" } },
    );
    expect(warnings.some((w) => w.includes("outs(vowelAK)"))).toBe(true);
    expect(warnings.some((w) => w.includes('"digitlower"'))).toBe(true);
    const content = vfs.get("source/test.kmn")?.content as string;
    expect(content).not.toContain("outs(vowelAK)");
    expect(content).toContain("outs(digitlower)");
  });
});
