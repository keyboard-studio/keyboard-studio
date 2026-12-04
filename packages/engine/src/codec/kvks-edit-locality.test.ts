/**
 * Edit locality: changing one thing in a parsed .kvks changes only the lines
 * that hold that thing. This is what lets the studio merge rule-decided keys
 * and saved review choices into the author's own file without reformatting it.
 *
 * Lines are split on "\n" only, so a CRLF file's lines keep their "\r": a new
 * line with the wrong terminator then fails the comparison.
 */
import { describe, it, expect } from "vitest";
import * as fs from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import type { KvksIR } from "@keyboard-studio/contracts";
import { parseKvks } from "./parse-kvks.js";
import { emitKvks } from "./emit-kvks.js";

const FIXTURES = path.join(path.dirname(fileURLToPath(import.meta.url)), "__fixtures__", "kvks");
const fx = (name: string): string => fs.readFileSync(path.join(FIXTURES, name), "utf8");
const lines = (t: string): string[] => t.split("\n");

function key(ir: KvksIR, shift: string, vkey: string): KvksIR["layers"][number]["keys"][number] {
  const k = ir.layers.find((l) => l.shift === shift)?.keys.find((x) => x.vkey === vkey);
  if (!k) throw new Error(`no key ${shift}:${vkey}`);
  return k;
}

/** Indexes of lines that differ, for texts with the same number of lines. */
function differing(a: string, b: string): number[] {
  const x = lines(a);
  const y = lines(b);
  expect(y).toHaveLength(x.length);
  return x.flatMap((l, i) => (l === y[i] ? [] : [i]));
}

describe("kvks edit locality: one label changed", () => {
  const files = fs.readdirSync(FIXTURES).filter((n) => n.endsWith(".kvks"));

  for (const name of files) {
    const text = fx(name);
    const ir = parseKvks(text);
    const target = ir.layers.flatMap((l) => l.keys.map((k) => ({ shift: l.shift, k }))).find(({ k }) => k.bitmap === undefined);
    if (!target) continue; // no-encoding.kvks has no keys
    it(`${name}: exactly one line differs`, () => {
      target.k.label = "ZZ";
      const out = emitKvks(ir);
      const at = differing(text, out);
      expect(at).toHaveLength(1);
      expect(lines(out)[at[0]!]).toContain(">ZZ</key>");
    });
  }

  it("a self-closing key given a label keeps its line and everything else", () => {
    const text = '<?xml version="1.0" encoding="utf-8"?>\n<visualkeyboard>\n  <header>\n    <flags/>\n  </header>\n' +
      '  <encoding name="unicode">\n    <layer shift="">\n      <key vkey="K_A">a</key>\n      <key vkey="K_B"/>\n' +
      '      <key vkey="K_C">c</key>\n    </layer>\n  </encoding>\n</visualkeyboard>\n';
    const ir = parseKvks(text);
    expect(emitKvks(ir)).toBe(text);
    key(ir, "", "K_B").label = "b";
    const out = emitKvks(ir);
    expect(differing(text, out)).toEqual([8]);
    expect(lines(out)[8]).toBe('      <key vkey="K_B">b</key>');
  });

  it("a padded label keeps its padding", () => {
    const text = fx("hand-edited.kvks");
    const ir = parseKvks(text);
    key(ir, "S", "K_2").label = "#";
    const out = emitKvks(ir);
    const at = differing(text, out);
    expect(at).toHaveLength(1);
    expect(lines(out)[at[0]!]).toBe('      <key vkey="K_2"> # </key>\r');
  });

  it("a key on a CRLF + BOM file keeps the BOM and every CRLF", () => {
    const text = fx("bom.kvks");
    const ir = parseKvks(text);
    key(ir, "", "K_A").label = "b";
    const out = emitKvks(ir);
    expect(out.charCodeAt(0)).toBe(0xfeff);
    expect(out.split("\r\n")).toHaveLength(text.split("\r\n").length);
    expect(out.replace(/\r\n/g, "")).not.toContain("\n");
    expect(differing(text, out)).toHaveLength(1);
  });

  it("adding a label to a previously empty key changes only that line", () => {
    const text = fx("developer-altgr.kvks");
    const ir = parseKvks(text);
    expect(key(ir, "", "K_SPACE").label).toBe("");
    key(ir, "", "K_SPACE").label = "sp";
    const out = emitKvks(ir);
    const at = differing(text, out);
    expect(at).toHaveLength(1);
    expect(lines(out)[at[0]!]).toBe('      <key vkey="K_SPACE">sp</key>\r');
  });
});

describe("kvks edit locality: keys removed and added", () => {
  it("removing a key removes only its line", () => {
    const text = fx("developer-altgr.kvks");
    const ir = parseKvks(text);
    const ra = ir.layers.find((l) => l.shift === "RA")!;
    ra.keys = ra.keys.filter((k) => k.vkey !== "K_E");
    const expected = lines(text).filter((l) => !l.includes('vkey="K_E"'));
    expect(lines(emitKvks(ir))).toEqual(expected);
  });

  it("a key added to a layer takes the layer's indent and the file's line ending", () => {
    const text = fx("developer-altgr.kvks");
    const ir = parseKvks(text);
    ir.layers.find((l) => l.shift === "RA")!.keys.push({ vkey: "K_Z", label: "z" });
    const all = lines(text);
    const after = all.findIndex((l) => l.includes('vkey="K_HYPHEN"'));
    all.splice(after + 1, 0, '      <key vkey="K_Z">z</key>\r');
    expect(lines(emitKvks(ir))).toEqual(all);
  });

  it("a key added after a blank-line sibling still gets the layer's indent", () => {
    const text = fx("hand-edited.kvks");
    const ir = parseKvks(text);
    ir.layers.find((l) => l.shift === "S")!.keys.push({ vkey: "K_9", label: "9" });
    const all = lines(text);
    const after = all.findIndex((l) => l.includes('vkey="K_3"'));
    all.splice(after + 1, 0, '      <key vkey="K_9">9</key>\r');
    expect(lines(emitKvks(ir))).toEqual(all);
  });

  it("a key added to a tab-indented layer is tab-indented, not defaulted", () => {
    const text = '<?xml version="1.0" encoding="utf-8"?>\r\n<visualkeyboard>\r\n  <header>\r\n    <flags/>\r\n  </header>\r\n' +
      '  <encoding name="unicode">\r\n    <layer shift="">\r\n\t\t\t<key vkey="K_A">a</key>\r\n\t\t\t<key vkey="K_B">b</key>\r\n' +
      '    </layer>\r\n  </encoding>\r\n</visualkeyboard>\r\n';
    const ir = parseKvks(text);
    expect(emitKvks(ir)).toBe(text);
    ir.layers[0]!.keys.push({ vkey: "K_C", label: "c" });
    expect(emitKvks(ir)).toBe(text.replace("    </layer>", '\t\t\t<key vkey="K_C">c</key>\r\n    </layer>'));
  });
});
