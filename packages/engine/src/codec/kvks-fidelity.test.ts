/**
 * The .kvks codec is faithful: emitKvks(parseKvks(x)) === x, byte for byte.
 *
 * Two gates:
 *   1. Committed fixtures (`__fixtures__/kvks/`), one per feature a real file
 *      can carry. Always run, so CI covers each feature without the corpus.
 *      The fixtures are stored untouched (`-text` in .gitattributes): their
 *      CRLF, BOM and missing final newline are the point.
 *   2. Every shipped .kvks in the keyboards corpus (root: env KS_KEYBOARDS,
 *      else the sibling `keyboards` checkout). Skipped, with a [WARN], when
 *      the corpus is absent.
 *
 * The comparison is never weakened. A file that cannot round-trip goes in
 * KNOWN_EXCEPTIONS below with its reason; the list is empty because all of
 * release/ round-trips.
 */
import { describe, it, expect } from "vitest";
import * as fs from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { parseKvks } from "./parse-kvks.js";
import { emitKvks } from "./emit-kvks.js";

const __dir = path.dirname(fileURLToPath(import.meta.url));
const FIXTURES = path.join(__dir, "__fixtures__", "kvks");
const ROOT = process.env["KS_KEYBOARDS"] ?? path.resolve(__dir, "../../../../../keyboards");
const RELEASE = path.join(ROOT, "release");
const corpusPresent = fs.existsSync(RELEASE);

/** Corpus files that cannot round-trip: path relative to release/, with the reason. */
const KNOWN_EXCEPTIONS: ReadonlyMap<string, string> = new Map();

function read(file: string): string {
  return fs.readFileSync(file, "utf8");
}

describe("kvks fidelity: committed fixtures", () => {
  const fx = (name: string) => read(path.join(FIXTURES, name));

  for (const name of fs.readdirSync(FIXTURES).filter((n) => n.endsWith(".kvks"))) {
    it(`${name} round-trips byte for byte`, () => {
      const text = fx(name);
      expect(emitKvks(parseKvks(text))).toBe(text);
    });
  }

  it("fixtures hold the bytes they claim (git must not have normalised them)", () => {
    expect(fx("developer-altgr.kvks")).toContain("\r\n");
    expect(fx("bom.kvks").charCodeAt(0)).toBe(0xfeff);
    expect(fx("lf.kvks")).not.toContain("\r");
    expect(fx("two-encodings.kvks").endsWith("\n")).toBe(false);
  });

  it("records each feature on the IR", () => {
    const dev = parseKvks(fx("developer-altgr.kvks"));
    expect(dev.fontSize).toBe("-12");
    expect(dev.layers[0]?.shift).toBe("RA"); // AltGr layer kept in file order
    expect(dev.layers.map((l) => l.shift)).toEqual(["RA", "", "S"]);
    expect(dev.layers[0]?.keys.map((k) => k.vkey)).toEqual(["K_0", "K_E", "K_RBRKT", "K_2", "K_HYPHEN"]);
    expect(dev.layers[1]?.keys[2]).toMatchObject({ vkey: "K_SPACE", label: "" });
    expect(dev.layers[2]?.keys.map((k) => k.label)).toEqual(["&", "<", ">", "\"'"]);
    expect(dev.layers.flatMap((l) => l.keys).every((k) => k.chars === undefined)).toBe(true);

    expect(parseKvks(fx("bom.kvks")).trivia?.bom).toBe(true);
    expect(parseKvks(fx("developer-altgr.kvks")).trivia?.lineEnding).toBe("crlf");
    expect(parseKvks(fx("lf.kvks")).trivia?.lineEnding).toBeUndefined();

    const bmp = parseKvks(fx("bitmap.kvks")).layers[0]?.keys[1];
    expect(bmp?.vkey).toBe("K_COMMA");
    expect(bmp?.label).toBe(""); // not the base64 text
    expect(bmp?.bitmap?.startsWith("Qk22iwAA")).toBe(true);

    const hand = parseKvks(fx("hand-edited.kvks"));
    expect(hand.kbdname).toBe("");
    expect(hand.layers[0]?.keys[1]?.trivia?.leadingWs).toBe("\r\n\r\n      ");
    expect(hand.layers[0]?.keys[1]).toMatchObject({ label: "@", trivia: { labelPrefix: " ", labelSuffix: " " } });

    const two = parseKvks(fx("two-encodings.kvks"));
    expect(two.trivia?.noFinalNewline).toBe(true);
    expect(two.extraEncodings?.[0]).toMatchObject({ name: "ansi" });
    expect(two.layers).toHaveLength(1);

    expect(parseKvks(fx("no-encoding.kvks")).trivia?.noEncoding).toBe(true);
  });

  it("a chars attribute is kept, including an empty one", () => {
    const xml =
      '<?xml version="1.0" encoding="utf-8"?>\r\n<visualkeyboard>\r\n  <header>\r\n    <flags/>\r\n  </header>\r\n' +
      '  <encoding name="unicode">\r\n    <layer shift="">\r\n      <key vkey="K_A" chars="a">A</key>\r\n' +
      '      <key vkey="K_B" chars="">B</key>\r\n      <key vkey="K_C" extra="1">C</key>\r\n    </layer>\r\n  </encoding>\r\n</visualkeyboard>\r\n';
    const ir = parseKvks(xml);
    expect(ir.layers[0]?.keys.map((k) => k.chars)).toEqual(["a", "", undefined]);
    expect(emitKvks(ir)).toBe(xml);
  });

  it("all four header flags round-trip byte for byte, in DTD order (#3119)", () => {
    const xml =
      '<?xml version="1.0" encoding="utf-8"?>\r\n<visualkeyboard>\r\n  <header>\r\n' +
      "    <version>10.0</version>\r\n    <kbdname>flags</kbdname>\r\n    <flags>\r\n" +
      "      <key102/>\r\n      <displayunderlying/>\r\n      <useunderlying/>\r\n      <usealtgr/>\r\n" +
      "    </flags>\r\n  </header>\r\n" +
      '  <encoding name="unicode">\r\n    <layer shift="">\r\n      <key vkey="K_A">a</key>\r\n' +
      "    </layer>\r\n  </encoding>\r\n</visualkeyboard>\r\n";
    const ir = parseKvks(xml);
    expect(ir.key102).toBe(true);
    expect(ir.displayUnderlying).toBe(true);
    expect(ir.useUnderlying).toBe(true);
    expect(ir.usealtgr).toBe(true);
    expect(emitKvks(ir)).toBe(xml);
  });

  it("an escaped entity is not decoded twice", () => {
    const ir = parseKvks('<visualkeyboard><encoding><layer shift=""><key vkey="K_A">&amp;lt;</key></layer></encoding></visualkeyboard>');
    expect(ir.layers[0]?.keys[0]?.label).toBe("&lt;");
  });

  it("a KvksIR built from scratch emits Developer style", () => {
    const out = emitKvks({
      kbdname: "x",
      layers: [{ shift: "", keys: [{ vkey: "K_A", label: "a" }] }],
      usealtgr: false,
      nodeIds: [],
    });
    const lf =
      '<?xml version="1.0" encoding="utf-8"?>\n<visualkeyboard>\n  <header>\n    <kbdname>x</kbdname>\n' +
      '    <flags/>\n  </header>\n  <encoding name="unicode">\n    <layer shift="">\n' +
      '      <key vkey="K_A">a</key>\n    </layer>\n  </encoding>\n</visualkeyboard>\n';
    expect(out).toBe(lf);
    const crlf = emitKvks({ ...parseKvks(lf), trivia: { lineEnding: "crlf" } });
    expect(crlf).toBe(lf.replace(/\n/g, "\r\n"));
  });
});

function* walkKvks(): Generator<string> {
  for (const letter of fs.readdirSync(RELEASE)) {
    const group = path.join(RELEASE, letter);
    if (!fs.statSync(group).isDirectory()) continue;
    for (const id of fs.readdirSync(group)) {
      const file = path.join(group, id, "source", `${id}.kvks`);
      if (fs.existsSync(file)) yield file;
    }
  }
}

describe("kvks fidelity: keyboards corpus", () => {
  if (!corpusPresent) {
    console.warn(`[WARN] keyboards corpus not found at ${ROOT}; skipping the .kvks corpus round-trip`);
  }

  it.skipIf(!corpusPresent)("every shipped .kvks round-trips byte for byte", () => {
    const failures: string[] = [];
    let checked = 0;
    for (const file of walkKvks()) {
      const rel = path.relative(RELEASE, file).split(path.sep).join("/");
      if (KNOWN_EXCEPTIONS.has(rel)) continue;
      checked++;
      const text = read(file);
      const back = emitKvks(parseKvks(text));
      if (back !== text) {
        let at = 0;
        while (back[at] === text[at]) at++;
        failures.push(`${rel} differs at offset ${at}: want ${JSON.stringify(text.slice(at, at + 40))} got ${JSON.stringify(back.slice(at, at + 40))}`);
      }
    }
    expect(checked).toBeGreaterThan(0);
    expect(failures).toEqual([]);
  }, 120_000);
});
