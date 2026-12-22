// The package root (src/index.ts) re-exports the `kmn-edits` decision value
// types and the `isLayoutOperation` guard that separates Layout-tab entries
// from Code-tab (`code-apply`) and review (`review-kept`) entries.
import { describe, expect, it } from "vitest";
import type { IRChange, IRRule, KmnEdit, KmnEditsValue, LayoutOperation } from "../../index";
import { isLayoutOperation } from "../../index";

const SET_KEY: LayoutOperation = {
  seq: 1,
  at: 1000,
  op: "set-key",
  vkey: "K_Q",
  layer: [],
  output: { kind: "text", text: "ŋ" },
};
const SET_KEY_DEADKEY: LayoutOperation = {
  seq: 2,
  at: 1001,
  op: "set-key",
  vkey: "K_QUOTE",
  layer: ["RALT"],
  output: { kind: "deadkey", deadkeyId: "3001" },
};
const SET_KEY_NUL: LayoutOperation = {
  seq: 3,
  at: 1002,
  op: "set-key",
  vkey: "K_W",
  layer: ["SHIFT", "RALT"],
  output: { kind: "nul" },
};
const CLEAR_KEY: LayoutOperation = { seq: 4, at: 1003, op: "clear-key", vkey: "K_Z", layer: [] };
const SET_ROW: LayoutOperation = {
  seq: 5,
  at: 1004,
  op: "set-row",
  vkey: "K_E",
  layer: [],
  context: [{ kind: "deadkey", deadkeyId: "acute" }],
  becomes: [{ kind: "text", text: "é" }],
};
const SET_ROW_NUL: LayoutOperation = {
  seq: 6,
  at: 1005,
  op: "set-row",
  vkey: "K_G",
  layer: [],
  context: [{ kind: "text", text: "n" }],
  becomes: { kind: "nul" },
};
const REMOVE_ROW: LayoutOperation = {
  seq: 7,
  at: 1006,
  op: "remove-row",
  vkey: "K_H",
  layer: ["SHIFT"],
  context: [{ kind: "text", text: "n" }],
};
const DECLINE_CASE_PARTNER: LayoutOperation = {
  seq: 8,
  at: 1007,
  op: "decline-case-partner",
  vkey: "K_X",
  layer: [],
  partner: "Ŋ",
};

const LAYOUT_OPS: readonly LayoutOperation[] = [
  SET_KEY,
  SET_KEY_DEADKEY,
  SET_KEY_NUL,
  CLEAR_KEY,
  SET_ROW,
  SET_ROW_NUL,
  REMOVE_ROW,
  DECLINE_CASE_PARTNER,
];

const RULE: IRRule = {
  nodeId: "rule#9",
  context: [{ kind: "vkey", name: "K_A", modifiers: [] }],
  output: [{ kind: "char", value: "b" }],
};
const CHANGES: IRChange[] = [
  {
    change: "insert",
    at: { container: { kind: "group", name: "main", usingKeys: true }, text: "" },
    node: RULE,
  },
  { change: "remove", at: { container: { kind: "raw" }, text: "c raw line" }, old: RULE },
  { change: "set-begin", begin: { encoding: "Unicode", main: "g" }, previous: { encoding: "Unicode", main: "main" } },
  { change: "set-header", header: { name: "B" }, previous: { name: "A" } },
];
const CODE_EDIT: KmnEdit = {
  seq: 9,
  at: 2000,
  op: "code-apply",
  changes: CHANGES,
  overrides: [{ change: 1, owner: "deadkeys" }],
};
const EMPTY_CODE_EDIT: KmnEdit = { seq: 10, at: 2001, op: "code-apply", changes: [], overrides: [] };
const REVIEW_KEPT: KmnEdit = { seq: 11, at: 2002, op: "review-kept", target: 9 };

describe("isLayoutOperation (package root export)", () => {
  it.each(LAYOUT_OPS.map((entry) => ({ op: entry.op, seq: entry.seq, entry })))(
    "accepts the $op entry with seq $seq",
    ({ entry }) => {
      expect(isLayoutOperation(entry)).toBe(true);
    },
  );

  it("covers every Layout-tab op kind in the accepted set", () => {
    const accepted = LAYOUT_OPS.filter((entry) => isLayoutOperation(entry)).map((entry) => entry.op);
    expect([...new Set(accepted)].sort()).toEqual([
      "clear-key",
      "decline-case-partner",
      "remove-row",
      "set-key",
      "set-row",
    ]);
    expect(accepted).toHaveLength(LAYOUT_OPS.length);
  });

  it("refuses a Code-tab apply that carries changes", () => {
    expect(isLayoutOperation(CODE_EDIT)).toBe(false);
  });

  it("refuses a Code-tab apply with no changes and no overrides", () => {
    expect(isLayoutOperation(EMPTY_CODE_EDIT)).toBe(false);
  });

  it("refuses a review-kept entry", () => {
    expect(isLayoutOperation(REVIEW_KEPT)).toBe(false);
  });

  it("decides by the op, not by the seq or timestamp an entry carries", () => {
    const layoutAtCodeSlot: KmnEdit = { ...CLEAR_KEY, seq: 9, at: 2000 };
    const keptAtLayoutSlot: KmnEdit = { seq: 4, at: 1003, op: "review-kept", target: 0 };
    const codeAtLayoutSlot: KmnEdit = { seq: 1, at: 1000, op: "code-apply", changes: [], overrides: [] };
    expect(isLayoutOperation(layoutAtCodeSlot)).toBe(true);
    expect(isLayoutOperation(keptAtLayoutSlot)).toBe(false);
    expect(isLayoutOperation(codeAtLayoutSlot)).toBe(false);
  });

  it("accepts entries at the smallest seq and timestamp", () => {
    const first: KmnEdit = { seq: 0, at: 0, op: "set-key", vkey: "K_A", layer: [], output: { kind: "nul" } };
    const firstKept: KmnEdit = { seq: 0, at: 0, op: "review-kept", target: 0 };
    expect(isLayoutOperation(first)).toBe(true);
    expect(isLayoutOperation(firstKept)).toBe(false);
  });

  it("filters a mixed kmn-edits value down to the Layout-tab entries, in order", () => {
    const value: KmnEditsValue = {
      entries: [SET_KEY, CODE_EDIT, CLEAR_KEY, REVIEW_KEPT, SET_ROW, EMPTY_CODE_EDIT, DECLINE_CASE_PARTNER],
    };
    const layout = value.entries.filter(isLayoutOperation);
    expect(layout).toEqual([SET_KEY, CLEAR_KEY, SET_ROW, DECLINE_CASE_PARTNER]);
    // The guard narrows: every surviving entry names the key it edits.
    expect(layout.map((entry) => entry.vkey)).toEqual(["K_Q", "K_Z", "K_E", "K_X"]);
    expect(layout.map((entry) => entry.seq)).toEqual([1, 4, 5, 8]);
  });

  it("leaves the Code-tab and review entries as the complement", () => {
    const value: KmnEditsValue = {
      entries: [SET_KEY, CODE_EDIT, CLEAR_KEY, REVIEW_KEPT, SET_ROW, EMPTY_CODE_EDIT, DECLINE_CASE_PARTNER],
    };
    const rest = value.entries.filter((entry) => !isLayoutOperation(entry));
    expect(rest).toEqual([CODE_EDIT, REVIEW_KEPT, EMPTY_CODE_EDIT]);
    expect(rest.map((entry) => entry.op)).toEqual(["code-apply", "review-kept", "code-apply"]);
  });

  it("keeps nothing from an empty value and nothing from a value with no Layout-tab entries", () => {
    const empty: KmnEditsValue = { entries: [] };
    const codeOnly: KmnEditsValue = { entries: [CODE_EDIT, REVIEW_KEPT] };
    expect(empty.entries.filter(isLayoutOperation)).toEqual([]);
    expect(codeOnly.entries.filter(isLayoutOperation)).toEqual([]);
  });

  it("keeps everything from a value holding only Layout-tab entries", () => {
    const value: KmnEditsValue = { entries: [...LAYOUT_OPS] };
    expect(value.entries.filter(isLayoutOperation)).toEqual([...LAYOUT_OPS]);
  });

  it("answers the same on a repeated call and leaves the entry as it was", () => {
    const entry: KmnEdit = {
      seq: 5,
      at: 1004,
      op: "set-row",
      vkey: "K_E",
      layer: ["SHIFT"],
      context: [{ kind: "text", text: "e" }],
      becomes: [{ kind: "text", text: "É" }],
    };
    const code: KmnEdit = { seq: 6, at: 1005, op: "code-apply", changes: [], overrides: [] };
    expect(isLayoutOperation(entry)).toBe(true);
    expect(isLayoutOperation(entry)).toBe(true);
    expect(isLayoutOperation(code)).toBe(false);
    expect(isLayoutOperation(code)).toBe(false);
    expect(entry).toEqual({
      seq: 5,
      at: 1004,
      op: "set-row",
      vkey: "K_E",
      layer: ["SHIFT"],
      context: [{ kind: "text", text: "e" }],
      becomes: [{ kind: "text", text: "É" }],
    });
    expect(code).toEqual({ seq: 6, at: 1005, op: "code-apply", changes: [], overrides: [] });
  });
});
