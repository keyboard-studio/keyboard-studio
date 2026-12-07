// The `before: "begin"` insert anchor: new stores go right before the first
// `begin` line, not after the last store.

import { describe, expect, it } from "vitest";
import { parse } from "../codec/index.js";
import { spliceKmn } from "./spliceKmn.js";

const before = { before: "begin" } as const;

describe("spliceKmn before-begin anchor", () => {
  it("inserts directly above the begin line, below a blank line after the stores", () => {
    const kmn = "store(&NAME) 'x'\n\nbegin Unicode > use(main)\ngroup(main) using keys\n+ [K_A] > 'a'\n";
    const r = spliceKmn(kmn, parse(kmn, "k").ir, [{ kind: "insert", anchor: before, text: "store(s) 'ab'" }]);
    expect(r).toEqual({
      ok: true,
      text: "store(&NAME) 'x'\n\nstore(s) 'ab'\nbegin Unicode > use(main)\ngroup(main) using keys\n+ [K_A] > 'a'\n",
    });
  });

  it("keeps several inserts in the order given", () => {
    const kmn = "begin Unicode > use(main)\ngroup(main) using keys\n";
    const r = spliceKmn(kmn, parse(kmn, "k").ir, [
      { kind: "insert", anchor: before, text: "store(a) 'a'" },
      { kind: "insert", anchor: before, text: "store(b) 'b'" },
    ]);
    expect(r).toEqual({ ok: true, text: "store(a) 'a'\nstore(b) 'b'\nbegin Unicode > use(main)\ngroup(main) using keys\n" });
  });

  it("uses the file's own line ending", () => {
    const kmn = "store(&NAME) 'x'\r\nbegin Unicode > use(main)\r\ngroup(main) using keys\r\n";
    const r = spliceKmn(kmn, parse(kmn, "k").ir, [{ kind: "insert", anchor: before, text: "store(s) 'ab'" }]);
    expect(r).toEqual({ ok: true, text: "store(&NAME) 'x'\r\nstore(s) 'ab'\r\nbegin Unicode > use(main)\r\ngroup(main) using keys\r\n" });
  });

  it("group-body-end lands after the group's trailing blank lines, above the next header", () => {
    const kmn = "begin Unicode > use(a)\ngroup(a) using keys\n+ [K_A] > 'a'\n\ngroup(b) using keys\n+ [K_B] > 'b'\n";
    const ir = parse(kmn, "k").ir;
    const r = spliceKmn(kmn, ir, [
      { kind: "insert", anchor: { after: "group-body-end", groupNodeId: ir.groups[0]!.nodeId }, text: "match > use(b)" },
    ]);
    expect(r).toEqual({
      ok: true,
      text: "begin Unicode > use(a)\ngroup(a) using keys\n+ [K_A] > 'a'\n\nmatch > use(b)\ngroup(b) using keys\n+ [K_B] > 'b'\n",
    });
  });

  it("group-body-end keeps CRLF, and works on a last group with no trailing newline", () => {
    const crlf = "begin Unicode > use(a)\r\ngroup(a) using keys\r\n+ [K_A] > 'a'\r\n\r\ngroup(b) using keys\r\n+ [K_B] > 'b'\r\n";
    const ir = parse(crlf, "k").ir;
    const mid = spliceKmn(crlf, ir, [
      { kind: "insert", anchor: { after: "group-body-end", groupNodeId: ir.groups[0]!.nodeId }, text: "match > use(b)" },
    ]);
    expect(mid).toEqual({
      ok: true,
      text: "begin Unicode > use(a)\r\ngroup(a) using keys\r\n+ [K_A] > 'a'\r\n\r\nmatch > use(b)\r\ngroup(b) using keys\r\n+ [K_B] > 'b'\r\n",
    });
    const noNl = "begin Unicode > use(a)\ngroup(a) using keys\n+ [K_A] > 'a'";
    const irNoNl = parse(noNl, "k").ir;
    const last = spliceKmn(noNl, irNoNl, [
      { kind: "insert", anchor: { after: "group-body-end", groupNodeId: irNoNl.groups[0]!.nodeId }, text: "match > use(a)" },
    ]);
    expect(last).toEqual({ ok: true, text: "begin Unicode > use(a)\ngroup(a) using keys\n+ [K_A] > 'a'\nmatch > use(a)\n" });
  });

  it("legacyAssignLayout is off unless asked for", () => {
    const kmn = "begin Unicode > use(a)\ngroup(a) using keys\n+ [K_A] > 'a'\n\n";
    const ir = parse(kmn, "k").ir;
    const grp: Parameters<typeof spliceKmn>[2] = [{ kind: "insert-group", groupNodeId: "g", text: "group(b) using keys" }];
    const plain = spliceKmn(kmn, ir, grp);
    const inherited = spliceKmn(kmn, ir, grp, { legacyAssignLayout: true });
    expect(plain).toEqual({ ok: true, text: "begin Unicode > use(a)\ngroup(a) using keys\n+ [K_A] > 'a'\n\ngroup(b) using keys\n" });
    expect(inherited).toEqual({ ok: true, text: "begin Unicode > use(a)\ngroup(a) using keys\n+ [K_A] > 'a'\n\n\ngroup(b) using keys\n" });
  });

  it("group-body-end on a CRLF last group with no final newline", () => {
    const kmn = "begin Unicode > use(a)\r\ngroup(a) using keys\r\n+ [K_A] > 'a'";
    const ir = parse(kmn, "k").ir;
    const r = spliceKmn(kmn, ir, [
      { kind: "insert", anchor: { after: "group-body-end", groupNodeId: ir.groups[0]!.nodeId }, text: "match > use(a)" },
    ]);
    expect(r).toEqual({ ok: true, text: "begin Unicode > use(a)\r\ngroup(a) using keys\r\n+ [K_A] > 'a'\r\nmatch > use(a)\r\n" });
  });

  it("falls back to above the first group when the text has no begin line", () => {
    const kmn = "store(&NAME) 'x'\ngroup(main) using keys\n+ [K_A] > 'a'\n";
    const r = spliceKmn(kmn, parse(kmn, "k").ir, [{ kind: "insert", anchor: before, text: "store(s) 'ab'" }]);
    expect(r).toEqual({ ok: true, text: "store(&NAME) 'x'\nstore(s) 'ab'\ngroup(main) using keys\n+ [K_A] > 'a'\n" });
  });
});
