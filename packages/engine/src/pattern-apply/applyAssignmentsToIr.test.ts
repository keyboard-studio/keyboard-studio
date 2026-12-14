// Interface tests for applyAssignmentsToIr: the IR with a session's
// assignments applied, and the edits that project the same change onto text.

import { describe, expect, it } from "vitest";
import type { MechanismAssignment, Pattern } from "@keyboard-studio/contracts";
import { makePattern } from "@keyboard-studio/contracts";
import { latinDeadkeyAcuteSingle } from "@keyboard-studio/contracts/fixtures";
import { emit, parse } from "../codec/index.js";
import { OPAQUE_REASONS } from "../codec/opaque-reasons.js";
import { applyAssignmentsToIr, projectAssignedKmn } from "./applyAssignmentsToIr.js";

const BASE =
  "store(&VERSION) '10.0'\n" +
  "begin Unicode > use(main)\n" +
  "\n" +
  "group(main) using keys\n" +
  "\n" +
  "+ [K_A] > 'a'\n";

const SLOTS = {
  triggerKey: "K_QUOTE",
  accentChar: "́",
  baseLetters: "aeiou",
  accentedForms: "áéíóú",
};

const assignment = (patternId: string, slotValues: Record<string, string>): MechanismAssignment => ({
  scope: "keyboard-default",
  target: "",
  modality: "physical",
  mechanisms: [{ patternId, slotValues }],
});

const resolverOf =
  (...patterns: Pattern[]) =>
  (id: string): Pattern | undefined =>
    patterns.find((p) => p.id === id);

const inline = (id: string, kmnFragment: string): Pattern =>
  makePattern({
    id,
    title: id,
    description: id,
    category: "desktop",
    appliesTo: [],
    questions: [],
    kmnFragment,
    tests: [],
    validatedForFamilies: [],
    sourceKeyboards: [],
    reviewedBy: "",
    reviewDate: "2026-10-29",
  });

const resolver = resolverOf(latinDeadkeyAcuteSingle);
const deadkey = assignment(latinDeadkeyAcuteSingle.id, SLOTS);

describe("applyAssignmentsToIr", () => {
  it("applies the fragment to a clone and leaves the start IR alone", () => {
    const startIr = parse(BASE, "k").ir;
    const before = emit(startIr);
    const { ir, warnings } = applyAssignmentsToIr(startIr, [deadkey], resolver);
    expect(warnings).toEqual([]);
    expect(emit(startIr)).toBe(before);
    expect(ir.stores.map((s) => s.name)).toEqual(expect.arrayContaining(["dk_bases", "dk_output"]));
    expect(ir.groups.map((g) => g.name)).toEqual(["main"]);
  });

  it("merges into the keyboard's own group: fragment rules first, base rules after", () => {
    const startIr = parse(BASE, "k").ir;
    const main = applyAssignmentsToIr(startIr, [deadkey], resolver).ir.groups[0]!;
    // Single-group dispatch (#3058): resolution, two escapes and the arming
    // rule all land in main; no match directive, no second group.
    expect(main.rules).toHaveLength(5);
    expect(main.rules[0]!.nodeId).not.toBe(startIr.groups[0]!.rules[0]!.nodeId);
    expect(main.rules[4]!.nodeId).toBe(startIr.groups[0]!.rules[0]!.nodeId);
    expect(main.rules.some((r) => r.matchKind !== undefined)).toBe(false);
  });

  it("is idempotent: applying again to the result adds nothing", () => {
    const startIr = parse(BASE, "k").ir;
    const first = applyAssignmentsToIr(startIr, [deadkey], resolver).ir;
    const again = applyAssignmentsToIr(first, [deadkey], resolver);
    expect(again.ir.stores).toHaveLength(first.stores.length);
    const counts = (k: typeof first): number[] => k.groups.map((g) => g.rules.length);
    expect(counts(again.ir)).toEqual(counts(first));
    // No rule is duplicated or dropped by the repeat.
    expect(again.ir.groups[0]!.rules.map((r) => r.nodeId)).toEqual(
      first.groups[0]!.rules.map((r) => r.nodeId),
    );
  });

  it("replaces a same-name store in place instead of adding a duplicate", () => {
    const text = BASE.replace("begin", "store(dk_bases) 'x'\nbegin");
    const startIr = parse(text, "k").ir;
    const { ir, edits } = applyAssignmentsToIr(startIr, [deadkey], resolver);
    expect(ir.stores.filter((s) => s.name === "dk_bases")).toHaveLength(1);
    expect(edits).toContainEqual(expect.objectContaining({ kind: "replace", text: "store(dk_bases)  'aeiou'" }));
  });

  it("projects the edits onto the start text through spliceKmn", () => {
    const startIr = parse(BASE, "k").ir;
    const { edits } = applyAssignmentsToIr(startIr, [deadkey], resolver);
    const out = projectAssignedKmn(BASE, startIr, edits);
    expect(out.ok).toBe(true);
    if (!out.ok) return;
    expect(out.text).toContain("+ [K_A] > 'a'");
    expect(out.text).toContain("+ [K_QUOTE] > deadkey(accent)");
    // Fragment comments come through verbatim.
    expect(out.text).toContain("c ---- Trigger key arms the deadkey");
    // The text re-reads as the same keyboard the IR describes.
    const reread = parse(out.text, "k").ir;
    expect(reread.groups.map((g) => [g.name, g.rules.length])).toEqual(
      applyAssignmentsToIr(startIr, [deadkey], resolver).ir.groups.map((g) => [g.name, g.rules.length]),
    );
  });

  it("a new match directive replaces the group's last one", () => {
    const withTail = BASE + "match > use(old)\n";
    const startIr = parse(withTail, "k").ir;
    const frag = inline("p", "group(main) using keys\n+ [K_B] > 'b'\nmatch > use(next)\n");
    const { ir, edits } = applyAssignmentsToIr(startIr, [assignment("p", {})], resolverOf(frag));
    const tails = ir.groups[0]!.rules.filter((r) => r.matchKind !== undefined);
    expect(tails).toHaveLength(1);
    expect(edits.some((e) => e.kind === "delete")).toBe(true);
  });

  it("reports a system store in a pattern fragment and does not hoist it", () => {
    const frag = inline("p", "store(&NAME) 'x'\ngroup(main) using keys\n+ [K_B] > 'b'\n");
    const startIr = parse(BASE, "k").ir;
    const { ir, warnings } = applyAssignmentsToIr(startIr, [assignment("p", {})], resolverOf(frag));
    expect(warnings.join("\n")).toContain("system store");
    expect(ir.stores.some((s) => s.name === "&NAME")).toBe(false);
  });

  it("keeps a fragment the codec cannot read as an opaque fragment, never drops it", () => {
    const frag = inline("p", "begin >>>\n+ [K_B] > 'b'\n");
    const startIr = parse(BASE, "k").ir;
    const { ir, edits, warnings } = applyAssignmentsToIr(startIr, [assignment("p", {})], resolverOf(frag));
    expect(ir.raw.some((f) => f.reason === OPAQUE_REASONS.ASSIGNMENT_FRAGMENT_UNMODELLED)).toBe(true);
    expect(warnings.join("\n")).toContain("opaque");
    const out = projectAssignedKmn(BASE, startIr, edits);
    expect(out.ok && out.text.includes("+ [K_B] > 'b'")).toBe(true);
  });

  it("two fragments defining the same store: the later one replaces the earlier, one store, one insert", () => {
    const one = inline("one", "store(shared) 'ab'\ngroup(main) using keys\n+ [K_B] > 'b'\n");
    const two = inline("two", "store(shared) 'xyz'\ngroup(main) using keys\n+ [K_C] > 'c'\n");
    const startIr = parse(BASE, "k").ir;
    const { ir, edits } = applyAssignmentsToIr(startIr, [assignment("one", {}), assignment("two", {})], resolverOf(one, two));
    const shared = ir.stores.filter((s) => s.name === "shared");
    expect(shared).toHaveLength(1);
    expect(shared[0]!.items).toHaveLength(3);
    const inserts = edits.filter((e) => e.kind === "insert" && "before" in e.anchor);
    expect(inserts).toHaveLength(1);
    expect(inserts[0]!.kind === "insert" && inserts[0]!.text).toBe("store(shared) 'xyz'");
  });

  it("a fragment store identical to a store the keyboard already has adds nothing", () => {
    const text = BASE.replace("begin", "store(shared) 'ab'\nbegin");
    const startIr = parse(text, "k").ir;
    const frag = inline("dup", "store(shared) 'ab'\ngroup(main) using keys\n+ [K_B] > 'b'\n");
    const { ir, edits } = applyAssignmentsToIr(startIr, [assignment("dup", {})], resolverOf(frag));
    expect(ir.stores.filter((s) => s.name === "shared")).toHaveLength(1);
    expect(edits.some((e) => e.kind === "replace" || (e.kind === "insert" && "before" in e.anchor))).toBe(false);
  });

  it("keeps a CRLF file CRLF throughout, new lines included", () => {
    const crlf = BASE.replace(/\n/g, "\r\n");
    const startIr = parse(crlf, "k").ir;
    const { edits } = applyAssignmentsToIr(startIr, [deadkey], resolver);
    const out = projectAssignedKmn(crlf, startIr, edits);
    expect(out.ok).toBe(true);
    if (!out.ok) return;
    expect(out.text).toContain("store(dk_bases)");
    expect(out.text.replace(/\r\n/g, "")).not.toMatch(/[\r\n]/);
  });

  it("stores land directly above the begin line", () => {
    const text = "store(&VERSION) '10.0'\n\nbegin Unicode > use(main)\ngroup(main) using keys\n";
    const startIr = parse(text, "k").ir;
    const { edits } = applyAssignmentsToIr(startIr, [deadkey], resolver);
    const out = projectAssignedKmn(text, startIr, edits);
    expect(out.ok && out.text.indexOf("store(dk_output)") < out.text.indexOf("begin Unicode")).toBe(true);
    expect(out.ok && out.text.startsWith("store(&VERSION) '10.0'\n\nstore(dk_bases)")).toBe(true);
  });

  it("reports fragment warnings in the order the fragments were processed", () => {
    const sys = (id: string): Pattern => inline(id, `store(&NAME) 'x'\ngroup(main) using keys\n+ [K_B] > '${id}'\n`);
    const resolve = resolverOf(sys("first"), sys("third"));
    const { warnings } = applyAssignmentsToIr(
      parse(BASE, "k").ir,
      [assignment("first", {}), assignment("second", {}), assignment("third", {})],
      resolve,
    );
    expect(warnings).toHaveLength(3);
    expect(warnings[0]).toContain('"first"');
    expect(warnings[1]).toContain('unknown patternId "second"');
    expect(warnings[2]).toContain('"third"');
  });

  it("ignores touch assignments and returns the start IR untouched", () => {
    const startIr = parse(BASE, "k").ir;
    const touch: MechanismAssignment = { ...deadkey, modality: "touch" };
    const result = applyAssignmentsToIr(startIr, [touch], resolver);
    expect(result.ir).toBe(startIr);
    expect(result.edits).toEqual([]);
  });
});
