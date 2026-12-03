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

  it("falls back to above the first group when the text has no begin line", () => {
    const kmn = "store(&NAME) 'x'\ngroup(main) using keys\n+ [K_A] > 'a'\n";
    const r = spliceKmn(kmn, parse(kmn, "k").ir, [{ kind: "insert", anchor: before, text: "store(s) 'ab'" }]);
    expect(r).toEqual({ ok: true, text: "store(&NAME) 'x'\nstore(s) 'ab'\ngroup(main) using keys\n+ [K_A] > 'a'\n" });
  });
});
