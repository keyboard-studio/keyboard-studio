// Carve vs store-body outs() expansion (KMCMP 5251101 sweep bucket:
// nailangs, sil_kcho, sil_pan_africa_positional/mnemonic).
//
// A composite store `store(charlower) outs(alphalower) outs(digitlower)
// outs(extralower)` expands its constituents positionally. Before this fix
// the slot-removal analysis only saw outs() in rule outputs, so a
// constituent looked unreferenced: carving every slot of digitlower
// emptied and removed it while charlower still emitted outs(digitlower) —
// "Store referenced does not exist" at compile. Constituents of a
// positionally consumed composite are now blocked fail-closed (Amendment
// 4); constituents of a composite with no positional consumption stay
// droppable, and emptying one strips the dangling outs() item from the
// composite with a notice. Compile-backed via the kmcmplib oracle.

import { describe, it, expect } from "vitest";
import { parse } from "../codec/parse.js";
import { emit } from "../codec/emit.js";
import { deriveCarvedIr } from "./carvePipeline.js";
import { classifyStoreSlotEdit } from "./applyStoreSlotRemovals.js";
import { carveViaSplice } from "./carveViaSplice.js";
import { collectCharContributors } from "./collectCharContributors.js";
import { validateWithOracle } from "../validator/oracle.js";
import type { KeyboardIR } from "@keyboard-studio/contracts";

const HEADER = [
  "store(&VERSION) '15.0'",
  "store(&NAME) 'Outs Composite'",
  "store(&KEYBOARDVERSION) '1.0'",
  "store(&TARGETS) 'any'",
  "",
  "begin Unicode > use(main)",
  "",
].join("\n");

// nailangs shape: key/char composites paired by any(keyncaps) >
// index(charlower, 1); digitlower is expanded into charlower only.
const POSITIONAL = `${HEADER}
store(letterncaps) [NCAPS K_A] [NCAPS K_B] [NCAPS K_1] [NCAPS K_2]
store(alphalower) 'ab'
store(digitlower) 'ẹị'
store(charlower) outs(alphalower) outs(digitlower)

group(main) using keys
+ any(letterncaps) > index(charlower, 1)
`;

// sil_kcho shape: the composite is never referenced by any rule.
const UNUSED_COMPOSITE = `${HEADER}
store(vowelK) 'aeiou'
store(vowelAK) 'äÄ'
store(allvowelK) outs(vowelK) outs(vowelAK)

group(main) using keys
+ [K_A] > 'a'
`;

// eo_plus shape: the composite is only matched by any() in a guard rule.
const ANY_ONLY_COMPOSITE = `${HEADER}
store(letters_lower) 'abc'
store(letters_upper) 'ABC'
store(letters) outs(letters_lower) outs(letters_upper)

group(main) using keys
any(letters) + [K_X] > context
+ [K_A] > 'a'
`;

function slotIdsOf(ir: KeyboardIR, storeName: string): Set<string> {
  const store = ir.stores.find((s) => s.name === storeName);
  if (store === undefined) throw new Error(`no store ${storeName}`);
  return new Set(store.items.map((_, i) => `${store.nodeId}#${i}`));
}

async function compileProblems(kmn: string): Promise<string[]> {
  const findings = await validateWithOracle(kmn);
  expect(findings.some((f) => f.code === "KM_WARN_ORACLE_UNAVAILABLE")).toBe(
    false,
  );
  return findings
    .filter((f) => f.severity === "fatal" || f.severity === "error")
    .map((f) => `${f.code}: ${f.message}`);
}

describe("carve: store-body outs() composite constituents", () => {
  it("blocks slot edits to a constituent of a positionally consumed composite", () => {
    const { ir } = parse(POSITIONAL, "outs_positional");
    const digitlower = ir.stores.find((s) => s.name === "digitlower")!;
    expect(classifyStoreSlotEdit(digitlower, ir)).toEqual({
      mode: "blocked",
      reason: "outs-reference-unanalyzed",
    });
  });

  it("carving every slot of a positional constituent is refused, store intact, compiles", async () => {
    const { ir } = parse(POSITIONAL, "outs_positional");
    const { ir: carved, warnings } = deriveCarvedIr(ir, {
      deletedNodeIds: new Set(),
      deletedItemIds: slotIdsOf(ir, "digitlower"),
      fallbackPolicy: "pass-through",
    });
    expect(
      warnings.some((w) => w.includes("digitlower") && w.includes("blocked")),
    ).toBe(true);
    expect(
      carved.stores.find((s) => s.name === "digitlower")?.items,
    ).toHaveLength(2);
    const kmn = emit(carved);
    expect(kmn).toContain("store(charlower) outs(alphalower) outs(digitlower)");
    expect(await compileProblems(kmn)).toEqual([]);
  }, 60_000);

  it("emptying a constituent of an unused composite strips the dangling outs() with a notice", async () => {
    const { ir } = parse(UNUSED_COMPOSITE, "outs_unused");
    const vowelAK = ir.stores.find((s) => s.name === "vowelAK")!;
    expect(classifyStoreSlotEdit(vowelAK, ir).mode).toBe("drop");
    const { ir: carved, notices } = deriveCarvedIr(ir, {
      deletedNodeIds: new Set(),
      deletedItemIds: slotIdsOf(ir, "vowelAK"),
      fallbackPolicy: "pass-through",
    });
    expect(carved.stores.some((s) => s.name === "vowelAK")).toBe(false);
    expect(notices.some((n) => n.includes("outs(vowelAK)"))).toBe(true);
    const kmn = emit(carved);
    expect(kmn).toContain("store(allvowelK) outs(vowelK)");
    expect(kmn).not.toContain("outs(vowelAK)");
    expect(await compileProblems(kmn)).toEqual([]);
  }, 60_000);

  it("a constituent of a rule-outs() composite is blocked too", async () => {
    const source = `${HEADER}
store(only) 'äÄ'
store(comp) outs(only)

group(main) using keys
+ [K_A] > outs(comp)
`;
    const { ir } = parse(source, "outs_emptied_composite");
    // comp is rule-outs() referenced, so `only` inherits positional
    // consumption and is blocked — the composite can never dangle.
    const only = ir.stores.find((s) => s.name === "only")!;
    expect(classifyStoreSlotEdit(only, ir)).toEqual({
      mode: "blocked",
      reason: "outs-reference-unanalyzed",
    });
    const { ir: carved } = deriveCarvedIr(ir, {
      deletedNodeIds: new Set(),
      deletedItemIds: slotIdsOf(ir, "only"),
      fallbackPolicy: "pass-through",
    });
    const kmn = emit(carved);
    expect(kmn).toContain("store(comp) outs(only)");
    expect(await compileProblems(kmn)).toEqual([]);
  }, 60_000);

  it("an unused composite emptied by stripping is removed, not emitted dangling", async () => {
    const source = `${HEADER}
store(only) 'äÄ'
store(comp) outs(only)

group(main) using keys
+ [K_A] > 'a'
`;
    const { ir } = parse(source, "outs_strip_empties");
    const { ir: carved, notices } = deriveCarvedIr(ir, {
      deletedNodeIds: new Set(),
      deletedItemIds: slotIdsOf(ir, "only"),
      fallbackPolicy: "pass-through",
    });
    expect(carved.stores.some((s) => s.name === "only")).toBe(false);
    expect(carved.stores.some((s) => s.name === "comp")).toBe(false);
    expect(notices.some((n) => n.includes("outs(only)"))).toBe(true);
    const kmn = emit(carved);
    expect(kmn).not.toContain("outs(only)");
    expect(await compileProblems(kmn)).toEqual([]);
  }, 60_000);

  it("constituents of an any()-only composite stay droppable", async () => {
    const { ir } = parse(ANY_ONLY_COMPOSITE, "outs_any_only");
    const lower = ir.stores.find((s) => s.name === "letters_lower")!;
    expect(classifyStoreSlotEdit(lower, ir).mode).toBe("drop");
    const { ir: carved, warnings } = deriveCarvedIr(ir, {
      deletedNodeIds: new Set(),
      deletedItemIds: new Set([`${lower.nodeId}#2`]),
      fallbackPolicy: "pass-through",
    });
    expect(warnings).toEqual([]);
    expect(
      carved.stores.find((s) => s.name === "letters_lower")?.items,
    ).toHaveLength(2);
    expect(await compileProblems(emit(carved))).toEqual([]);
  }, 60_000);

  it("case-variant refs still block: outs(DigitLower) and index(CharLower) reach the declared stores", () => {
    // Store names compare case-insensitively; refs keep as-written spelling.
    const source = POSITIONAL.replace("outs(digitlower)", "outs(DigitLower)").replace(
      "index(charlower, 1)",
      "index(CharLower, 1)",
    );
    const { ir } = parse(source, "outs_case_variant");
    const digitlower = ir.stores.find((s) => s.name === "digitlower")!;
    expect(classifyStoreSlotEdit(digitlower, ir)).toEqual({
      mode: "blocked",
      reason: "outs-reference-unanalyzed",
    });
  });

  it("case-variant outs(VowelAK) is stripped when the declared vowelAK empties", async () => {
    const source = UNUSED_COMPOSITE.replace("outs(vowelAK)", "outs(VowelAK)");
    const { ir } = parse(source, "outs_case_strip");
    const { ir: carved, notices } = deriveCarvedIr(ir, {
      deletedNodeIds: new Set(),
      deletedItemIds: slotIdsOf(ir, "vowelAK"),
      fallbackPolicy: "pass-through",
    });
    expect(carved.stores.some((s) => s.name === "vowelAK")).toBe(false);
    expect(notices.some((n) => n.includes("outs(VowelAK)"))).toBe(true);
    const kmn = emit(carved);
    expect(kmn).toContain("store(allvowelK) outs(vowelK)");
    expect(kmn.toLowerCase()).not.toContain("outs(vowelak)");
    expect(await compileProblems(kmn)).toEqual([]);
  }, 60_000);

  it("notany(composite) constituent is notany-widens on the chip, hygiene-pruned on the carve path", async () => {
    // Mechanism: asNotAny propagates through the composite edge, so the
    // general classifier blocks exactly like the composite itself; the
    // carve apply path's carveNotAnyHygiene exception then prunes the
    // can't-exist char instead of blocking (issue #1809 ruling §3).
    const source = `${HEADER}
store(part) 'xy'
store(other) 'zw'
store(comp) outs(part) outs(other)

group(main) using keys
notany(comp) + [K_A] > 'a'
+ [K_B] > 'b'
`;
    const { ir } = parse(source, "outs_notany");
    const part = ir.stores.find((s) => s.name === "part")!;
    expect(classifyStoreSlotEdit(part, ir)).toEqual({
      mode: "blocked",
      reason: "notany-widens",
    });
    const { ir: carved, warnings } = deriveCarvedIr(ir, {
      deletedNodeIds: new Set(),
      deletedItemIds: new Set([`${part.nodeId}#0`]),
      fallbackPolicy: "pass-through",
    });
    expect(warnings).toEqual([]);
    expect(carved.stores.find((s) => s.name === "part")?.items).toHaveLength(1);
    expect(await compileProblems(emit(carved))).toEqual([]);
  }, 60_000);

  it("nested composite: a constituent-of-a-constituent of a positional composite is blocked", () => {
    const source = `${HEADER}
store(leaf) 'xy'
store(other) 'zw'
store(inner) outs(leaf) outs(other)
store(extra) 'pq'
store(outer) outs(inner) outs(extra)

group(main) using keys
+ [K_A] > outs(outer)
`;
    const { ir } = parse(source, "outs_nested");
    for (const name of ["inner", "leaf"]) {
      const store = ir.stores.find((s) => s.name === name)!;
      expect(classifyStoreSlotEdit(store, ir)).toEqual({
        mode: "blocked",
        reason: "outs-reference-unanalyzed",
      });
    }
  });

  it("cycle and self-outs() composites terminate and still block constituents", () => {
    const source = `${HEADER}
store(a) outs(b)
store(b) outs(a)
store(self) outs(self)

group(main) using keys
+ [K_A] > outs(a)
+ [K_B] > outs(self)
`;
    const { ir } = parse(source, "outs_cycle");
    for (const name of ["a", "b", "self"]) {
      const store = ir.stores.find((s) => s.name === name)!;
      expect(classifyStoreSlotEdit(store, ir).mode).toBe("blocked");
    }
  });

  it("a composite named inside an opaque fragment blocks its constituents", () => {
    const { ir: parsed } = parse(UNUSED_COMPOSITE, "outs_fragment");
    const ir: KeyboardIR = {
      ...parsed,
      raw: [
        {
          nodeId: "raw#frag",
          origin: "imported",
          sourceText: "c ALLVOWELK is consumed by an opaque mechanism",
          reason: "call/return",
        },
      ],
    };
    const vowelAK = ir.stores.find((s) => s.name === "vowelAK")!;
    expect(classifyStoreSlotEdit(vowelAK, ir)).toEqual({
      mode: "blocked",
      reason: "outs-reference-unanalyzed",
    });
  });

  it("a composite emptied by stripping takes its referencing rules with it", async () => {
    const source = `${HEADER}
store(only) 'äÄ'
store(comp) outs(only)

group(main) using keys
any(comp) + [K_X] > 'x'
+ [K_A] > 'a'
`;
    const { ir } = parse(source, "outs_strip_empties_rules");
    const { ir: carved, notices } = deriveCarvedIr(ir, {
      deletedNodeIds: new Set(),
      deletedItemIds: slotIdsOf(ir, "only"),
      fallbackPolicy: "pass-through",
    });
    expect(carved.stores.some((s) => s.name === "comp")).toBe(false);
    expect(
      carved.groups.flatMap((g) => g.rules).some((r) =>
        r.context.some((el) => el.kind === "any" && el.storeRef === "comp"),
      ),
    ).toBe(false);
    expect(notices.some((n) => n.includes("outs(only)"))).toBe(true);
    expect(await compileProblems(emit(carved))).toEqual([]);
  }, 60_000);

  it("an orphaned candidate still expanded by a surviving composite is kept", async () => {
    const source = `${HEADER}
store(keep) 'ab'
store(comp) outs(keep)
store(doomed) 'xy'

group(main) using keys
any(keep) any(doomed) + [K_A] > 'a'
+ [K_B] > 'b'
`;
    const { ir } = parse(source, "outs_keep_expanded");
    const { ir: carved } = deriveCarvedIr(ir, {
      deletedNodeIds: new Set(),
      deletedItemIds: slotIdsOf(ir, "doomed"),
      fallbackPolicy: "pass-through",
    });
    expect(carved.stores.some((s) => s.name === "doomed")).toBe(false);
    expect(carved.stores.find((s) => s.name === "keep")?.items).toHaveLength(2);
    expect(emit(carved)).toContain("store(comp) outs(keep)");
    expect(await compileProblems(emit(carved))).toEqual([]);
  }, 60_000);
});

describe("carve: whole-node store deletion vs outs() references", () => {
  function nodeIdOf(ir: KeyboardIR, storeName: string): string {
    const store = ir.stores.find((s) => s.name === storeName);
    if (store === undefined) throw new Error(`no store ${storeName}`);
    return store.nodeId;
  }

  it("deleting a constituent of an unused composite strips outs() with a notice, compiles", async () => {
    const { ir } = parse(UNUSED_COMPOSITE, "outs_whole_unused");
    const { ir: carved, warnings, notices } = deriveCarvedIr(ir, {
      deletedNodeIds: new Set([nodeIdOf(ir, "vowelAK")]),
      deletedItemIds: new Set(),
      fallbackPolicy: "pass-through",
    });
    expect(warnings).toEqual([]);
    expect(carved.stores.some((s) => s.name === "vowelAK")).toBe(false);
    expect(notices.some((n) => n.includes("outs(vowelAK)"))).toBe(true);
    const kmn = emit(carved);
    expect(kmn).toContain("store(allvowelK) outs(vowelK)");
    expect(kmn).not.toContain("outs(vowelAK)");
    expect(await compileProblems(kmn)).toEqual([]);
  }, 60_000);

  it("deleting a constituent of a positionally consumed composite is blocked with a visible conflict", async () => {
    const { ir } = parse(POSITIONAL, "outs_whole_positional");
    const { ir: carved, warnings } = deriveCarvedIr(ir, {
      deletedNodeIds: new Set([nodeIdOf(ir, "digitlower")]),
      deletedItemIds: new Set(),
      fallbackPolicy: "pass-through",
    });
    // The store survives; the conflict names both stores.
    expect(carved.stores.some((s) => s.name === "digitlower")).toBe(true);
    expect(
      warnings.some((w) => w.includes('"digitlower"') && w.includes('"charlower"')),
    ).toBe(true);
    const kmn = emit(carved);
    expect(kmn).toContain("store(charlower) outs(alphalower) outs(digitlower)");
    expect(await compileProblems(kmn)).toEqual([]);
  }, 60_000);

  it("deleting the positional composite in the same carve unblocks the constituent", async () => {
    const { ir } = parse(POSITIONAL, "outs_whole_both");
    const { ir: carved, warnings } = deriveCarvedIr(ir, {
      deletedNodeIds: new Set([nodeIdOf(ir, "digitlower"), nodeIdOf(ir, "charlower")]),
      deletedItemIds: new Set(),
      fallbackPolicy: "pass-through",
    });
    expect(warnings).toEqual([]);
    expect(carved.stores.some((s) => s.name === "digitlower")).toBe(false);
    expect(carved.stores.some((s) => s.name === "charlower")).toBe(false);
    expect(emit(carved)).not.toContain("outs(digitlower)");
  }, 60_000);

  it("deleting a store a rule emits via outs() removes the rule with a notice", async () => {
    const source = `${HEADER}
store(only) 'äÄ'
store(other) 'xy'

group(main) using keys
+ [K_A] > outs(only)
+ [K_B] > 'b'
`;
    const { ir } = parse(source, "outs_whole_rule");
    const { ir: carved, warnings, notices } = deriveCarvedIr(ir, {
      deletedNodeIds: new Set([nodeIdOf(ir, "only")]),
      deletedItemIds: new Set(),
      fallbackPolicy: "pass-through",
    });
    expect(warnings).toEqual([]);
    expect(carved.stores.some((s) => s.name === "only")).toBe(false);
    expect(notices.some((n) => n.includes("removed rule"))).toBe(true);
    const kmn = emit(carved);
    expect(kmn).not.toContain("outs(only)");
    expect(await compileProblems(kmn)).toEqual([]);
  }, 60_000);

  it("deleting the sole constituent empties and removes the composite and its rules", async () => {
    const source = `${HEADER}
store(only) 'äÄ'
store(comp) outs(only)

group(main) using keys
any(comp) + [K_X] > 'x'
+ [K_A] > 'a'
`;
    const { ir } = parse(source, "outs_whole_empties");
    const { ir: carved, notices } = deriveCarvedIr(ir, {
      deletedNodeIds: new Set([nodeIdOf(ir, "only")]),
      deletedItemIds: new Set(),
      fallbackPolicy: "pass-through",
    });
    expect(carved.stores.some((s) => s.name === "only")).toBe(false);
    expect(carved.stores.some((s) => s.name === "comp")).toBe(false);
    expect(notices.some((n) => n.includes('"comp"'))).toBe(true);
    const kmn = emit(carved);
    expect(kmn).not.toContain("outs(only)");
    expect(await compileProblems(kmn)).toEqual([]);
  }, 60_000);

  it("a constituent named directly inside an opaque fragment blocks slot edits and whole-node deletion", async () => {
    const { ir: parsed } = parse(UNUSED_COMPOSITE, "outs_fragment_constituent");
    const ir: KeyboardIR = {
      ...parsed,
      raw: [
        {
          nodeId: "raw#frag",
          origin: "imported",
          sourceText: "c VOWELAK is consumed by an opaque mechanism",
          reason: "call/return",
        },
      ],
    };
    const vowelAK = ir.stores.find((s) => s.name === "vowelAK")!;
    expect(classifyStoreSlotEdit(vowelAK, ir)).toEqual({
      mode: "blocked",
      reason: "outs-reference-unanalyzed",
    });
    const { ir: carved, warnings } = deriveCarvedIr(ir, {
      deletedNodeIds: new Set([vowelAK.nodeId]),
      deletedItemIds: new Set(),
      fallbackPolicy: "pass-through",
    });
    expect(carved.stores.some((s) => s.name === "vowelAK")).toBe(true);
    expect(warnings.some((w) => w.includes('"vowelAK"'))).toBe(true);
  }, 60_000);

  it("the splice path strips the composite line instead of leaving it dangling", async () => {
    const { ir } = parse(UNUSED_COMPOSITE, "outs_whole_splice");
    const spliced = carveViaSplice(UNUSED_COMPOSITE, ir, new Set([nodeIdOf(ir, "vowelAK")]));
    expect(spliced.ok).toBe(true);
    if (!spliced.ok) return;
    expect(spliced.text).toContain("store(allvowelK) outs(vowelK)");
    expect(spliced.text).not.toContain("outs(vowelAK)");
    expect(spliced.notices.some((n) => n.includes("outs(vowelAK)"))).toBe(true);
    expect(await compileProblems(spliced.text)).toEqual([]);
  }, 60_000);

  it("the splice path keeps a blocked store and reports the conflict", () => {
    const { ir } = parse(POSITIONAL, "outs_whole_splice_blocked");
    const spliced = carveViaSplice(POSITIONAL, ir, new Set([nodeIdOf(ir, "digitlower")]));
    expect(spliced.ok).toBe(true);
    if (!spliced.ok) return;
    expect(spliced.text).toContain("store(digitlower)");
    expect(spliced.text).toContain("outs(digitlower)");
    expect(spliced.warnings.some((w) => w.includes('"digitlower"'))).toBe(true);
  });

  it("collectCharContributors does not nominate blocked constituent slots as chips", () => {
    const { ir } = parse(POSITIONAL, "outs_collect_blocked");
    // ẹ lives only in digitlower, a constituent of the positional composite:
    // apply would refuse its slot, so it must not be offered.
    const contributors = collectCharContributors(ir, "ẹ");
    const digitlower = ir.stores.find((s) => s.name === "digitlower")!;
    expect(
      contributors.storeSlotIds.some((id) => id.startsWith(`${digitlower.nodeId}#`)),
    ).toBe(false);
  });

  it("collectCharContributors still nominates a droppable constituent's slots", () => {
    const { ir } = parse(UNUSED_COMPOSITE, "outs_collect_droppable");
    const contributors = collectCharContributors(ir, "ä");
    const vowelAK = ir.stores.find((s) => s.name === "vowelAK")!;
    expect(
      contributors.storeSlotIds.some((id) => id.startsWith(`${vowelAK.nodeId}#`)),
    ).toBe(true);
  });

  it("case-variant positional consumer still blocks whole-node deletion", async () => {
    const source = POSITIONAL.replace("index(charlower, 1)", "index(CharLower, 1)");
    const { ir } = parse(source, "outs_whole_case_positional");
    const { ir: carved, warnings } = deriveCarvedIr(ir, {
      deletedNodeIds: new Set([nodeIdOf(ir, "digitlower")]),
      deletedItemIds: new Set(),
      fallbackPolicy: "pass-through",
    });
    expect(carved.stores.some((s) => s.name === "digitlower")).toBe(true);
    expect(warnings.some((w) => w.includes('"digitlower"'))).toBe(true);
    expect(await compileProblems(emit(carved))).toEqual([]);
  }, 60_000);

  it("deleting a constituent of an any()-only composite strips with a notice", async () => {
    const { ir } = parse(ANY_ONLY_COMPOSITE, "outs_whole_any_only");
    const { ir: carved, warnings, notices } = deriveCarvedIr(ir, {
      deletedNodeIds: new Set([nodeIdOf(ir, "letters_upper")]),
      deletedItemIds: new Set(),
      fallbackPolicy: "pass-through",
    });
    expect(warnings).toEqual([]);
    expect(notices.some((n) => n.includes("outs(letters_upper)"))).toBe(true);
    const kmn = emit(carved);
    expect(kmn).toContain("store(letters) outs(letters_lower)");
    expect(await compileProblems(kmn)).toEqual([]);
  }, 60_000);

  it("deleting a constituent of a notany() composite is blocked", async () => {
    const source = `${HEADER}
store(part) 'xy'
store(other) 'zw'
store(comp) outs(part) outs(other)

group(main) using keys
notany(comp) + [K_A] > 'a'
+ [K_B] > 'b'
`;
    const { ir } = parse(source, "outs_whole_notany");
    const { ir: carved, warnings } = deriveCarvedIr(ir, {
      deletedNodeIds: new Set([nodeIdOf(ir, "part")]),
      deletedItemIds: new Set(),
      fallbackPolicy: "pass-through",
    });
    expect(carved.stores.some((s) => s.name === "part")).toBe(true);
    expect(warnings.some((w) => w.includes('"part"'))).toBe(true);
    expect(await compileProblems(emit(carved))).toEqual([]);
  }, 60_000);

  it("a suppression-owned rule emitting outs(deleted) blocks, even when named in the deletion set", () => {
    const source = `${HEADER}
store(only) 'äÄ'

group(main) using keys
+ [K_B] > 'b'
`;
    const { ir: parsed } = parse(source, "outs_whole_owned");
    const group = parsed.groups[0]!;
    const ir: KeyboardIR = {
      ...parsed,
      groups: [
        {
          ...group,
          rules: [
            ...group.rules,
            {
              nodeId: "rule#owned",
              context: [{ kind: "vkey", name: "K_A", modifiers: [] }],
              output: [{ kind: "outs", storeRef: "only" }],
              ownedByBehaviour: "test-behaviour",
            },
          ],
        },
      ],
    };
    for (const deleted of [
      new Set([nodeIdOf(ir, "only")]),
      new Set([nodeIdOf(ir, "only"), "rule#owned"]),
    ]) {
      const { ir: carved, warnings } = deriveCarvedIr(ir, {
        deletedNodeIds: deleted,
        deletedItemIds: new Set(),
        fallbackPolicy: "pass-through",
      });
      expect(carved.stores.some((s) => s.name === "only")).toBe(true);
      expect(warnings.some((w) => w.includes('"only"'))).toBe(true);
    }
  });

  it("a blocked deletion undoes strips recorded for it in the same pass", async () => {
    // digitlower is blocked (positional charlower); vowelAK strips cleanly.
    // Both in one carve: the strip must land, the block must hold, and no
    // notice may claim digitlower's reference was stripped.
    const source = `${HEADER}
store(letterncaps) [NCAPS K_A] [NCAPS K_B] [NCAPS K_1] [NCAPS K_2]
store(alphalower) 'ab'
store(digitlower) 'ẹị'
store(charlower) outs(alphalower) outs(digitlower)
store(vowelK) 'aeiou'
store(vowelAK) 'äÄ'
store(allvowelK) outs(vowelK) outs(vowelAK)

group(main) using keys
+ any(letterncaps) > index(charlower, 1)
`;
    const { ir } = parse(source, "outs_whole_recompute");
    const { ir: carved, warnings, notices } = deriveCarvedIr(ir, {
      deletedNodeIds: new Set([nodeIdOf(ir, "digitlower"), nodeIdOf(ir, "vowelAK")]),
      deletedItemIds: new Set(),
      fallbackPolicy: "pass-through",
    });
    expect(carved.stores.some((s) => s.name === "digitlower")).toBe(true);
    expect(carved.stores.some((s) => s.name === "vowelAK")).toBe(false);
    expect(warnings.some((w) => w.includes('"digitlower"'))).toBe(true);
    expect(notices.some((n) => n.includes("outs(vowelAK)"))).toBe(true);
    expect(notices.some((n) => n.includes("outs(digitlower)"))).toBe(false);
    expect(await compileProblems(emit(carved))).toEqual([]);
  }, 60_000);

  it("nested composites emptied by stripping cascade to a fixpoint", async () => {
    const source = `${HEADER}
store(only) 'äÄ'
store(inner) outs(only)
store(outer) outs(inner)

group(main) using keys
any(outer) + [K_X] > 'x'
+ [K_A] > 'a'
`;
    const { ir } = parse(source, "outs_whole_nested_emptied");
    const { ir: carved } = deriveCarvedIr(ir, {
      deletedNodeIds: new Set([nodeIdOf(ir, "only")]),
      deletedItemIds: new Set(),
      fallbackPolicy: "pass-through",
    });
    for (const name of ["only", "inner", "outer"]) {
      expect(carved.stores.some((s) => s.name === name)).toBe(false);
    }
    const kmn = emit(carved);
    expect(kmn).not.toContain("outs(");
    expect(await compileProblems(kmn)).toEqual([]);
  }, 60_000);
});
