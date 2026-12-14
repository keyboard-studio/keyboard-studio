/**
 * What a key edit writes onto an edited key: width/pad only when not the default, no
 * `text: ""` and no `sp: 0` onto a key that had neither, and a `text` from `output` for a
 * key that has an output and no text. Keys the edit does not touch stay verbatim (R9).
 *
 * `output` is not a member of the touch layout file format and no corpus layout has it
 * (0 keys in 962 files); the studio's scaffolder writes it beside `text`, so a key with an
 * output and no text is one the studio made.
 *
 * Defaults, from KeymanWeb's ActiveKey (web/src/engine/src/keyboard/keyboards/activeLayout.ts):
 * DEFAULT_PAD = 15 (line 96), DEFAULT_KEY_WIDTH = 100 (line 98), applied at lines 300 and 305.
 */

import { describe, expect, it } from "vitest";
import { applyKeyEditsToRawJson } from "./applyKeyEditsToRawJson.js";
import type { KeyEditOperation } from "./keyEditOps.js";

type Key = Record<string, unknown>;
const layoutOf = (keys: Key[]): string =>
  JSON.stringify({ phone: { layer: [{ id: "default", row: [{ id: 1, key: keys }] }] } });
const keysOf = (json: string): Key[] =>
  (JSON.parse(json) as { phone: { layer: Array<{ row: Array<{ key: Key[] }> }> } }).phone.layer[0]!.row[0]!.key;
const edit = (keys: Key[], op: Omit<KeyEditOperation, "seq" | "address"> & { id: string }): Key[] => {
  const { id, ...rest } = op;
  return keysOf(applyKeyEditsToRawJson(layoutOf(keys), [{ seq: 1, address: `phone:default:${id}`, ...rest } as KeyEditOperation]).json);
};

describe("key edit writer", () => {
  it("omits width and pad when they are the defaults (100 and 15), numbers otherwise", () => {
    const [a] = edit([{ id: "K_A", text: "a", width: "100", pad: "15" }], { id: "K_A", kind: "set", fields: { text: "A" } });
    expect(a).not.toHaveProperty("width");
    expect(a).not.toHaveProperty("pad");
    const [b] = edit([{ id: "K_A", text: "a", width: "150", pad: "50" }], { id: "K_A", kind: "set", fields: { text: "A" } });
    expect(b!["width"]).toBe(150);
    expect(b!["pad"]).toBe(50);
  });

  it("omits a width or pad an edit sets to the default", () => {
    const [a] = edit([{ id: "K_A", text: "a", width: 140, pad: 40 }], { id: "K_A", kind: "set", fields: { width: 100, pad: 15 } });
    expect(a).not.toHaveProperty("width");
    expect(a).not.toHaveProperty("pad");
  });

  it("leaves the keys it does not edit verbatim, spellings included", () => {
    const keys = edit(
      [
        { id: "K_A", text: "a" },
        { id: "K_B", text: "b", width: "100", pad: "15", sp: "0" },
      ],
      { id: "K_A", kind: "set", fields: { text: "A" } },
    );
    expect(keys[1]).toEqual({ id: "K_B", text: "b", width: "100", pad: "15", sp: "0" });
  });

  it("does not write `text: \"\"` or `sp: 0` onto an edited key that had neither", () => {
    const [k] = edit([{ id: "K_X", width: "120" }], { id: "K_X", kind: "set", fields: { width: 130 } });
    expect(k).not.toHaveProperty("text");
    expect(k).not.toHaveProperty("sp");
    expect(k!["width"]).toBe(130);
  });

  it("keeps an `sp` the key already had, in its spelling", () => {
    const [k] = edit([{ id: "K_X", text: "x", sp: "0" }], { id: "K_X", kind: "set", fields: { text: "y" } });
    expect(k!["sp"]).toBe("0");
  });

  it("gives a key that has `output` and no `text` a text from its output", () => {
    const [k] = edit([{ id: "K_O", output: "o" }], { id: "K_O", kind: "set", fields: { width: 120 } });
    expect(k!["text"]).toBe("o");
    expect(k!["output"]).toBe("o");
  });
});
