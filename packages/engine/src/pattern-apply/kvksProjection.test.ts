// Tests for kvksProjection — the ADR 0005 single producer for
// assignment-decided .kvks cells: base file + decided cells, merged
// through the kvks codec, everything else preserved.

import { describe, it, expect } from "vitest";
import { projectKvksText, type KvksAssignmentCell } from "./kvksProjection.js";

function cell(partial: Partial<KvksAssignmentCell>): KvksAssignmentCell {
  return {
    vkey: "K_A",
    label: "Z",
    shift: "",
    synthesizeLayer: false,
    useAltGr: false,
    ...partial,
  };
}

/** Developer-shaped base: CRLF, flags, font, hand-set labels. */
const BASE = [
  '<?xml version="1.0" encoding="utf-8"?>',
  "<visualkeyboard>",
  "  <header>",
  "    <version>10.0</version>",
  "    <kbdname>test</kbdname>",
  "    <flags>",
  "      <key102/>",
  "      <displayunderlying/>",
  "      <useunderlying/>",
  "    </flags>",
  "  </header>",
  '  <encoding name="unicode" fontname="Arial" fontsize="-12">',
  '    <layer shift="">',
  '      <key vkey="K_A">a</key>',
  '      <key vkey="K_Q">◌́</key>',
  '      <key vkey="K_W"></key>',
  '      <key vkey="K_E">ZWNJ</key>',
  '      <key vkey="K_R">r</key>',
  "    </layer>",
  "  </encoding>",
  "</visualkeyboard>",
  "",
].join("\r\n");

describe("projectKvksText — decided cell lands, the rest is preserved", () => {
  it("relables only the decided key; flags, font, hand-set labels and untouched keys survive byte-locally", () => {
    const { text, changed, warnings } = projectKvksText(BASE, [cell({})]);

    expect(changed).toBe(true);
    expect(warnings).toEqual([]);
    expect(text).toContain('<key vkey="K_A">Z</key>');
    // Hand-set labels the assignment does not decide: dotted-circle
    // combining mark, deliberately blank, named label.
    expect(text).toContain('<key vkey="K_Q">◌́</key>');
    expect(text).toContain('<key vkey="K_W"></key>');
    expect(text).toContain('<key vkey="K_E">ZWNJ</key>');
    // Untouched key, header flags, font name and size.
    expect(text).toContain('<key vkey="K_R">r</key>');
    expect(text).toContain("<key102/>");
    expect(text).toContain("<displayunderlying/>");
    expect(text).toContain("<useunderlying/>");
    expect(text).toContain('fontname="Arial" fontsize="-12"');
    // Edit locality: exactly one CRLF line differs from the base.
    const before = BASE.split("\r\n");
    const after = text.split("\r\n");
    expect(after).toHaveLength(before.length);
    expect(after.filter((line, i) => line !== before[i])).toEqual([
      '      <key vkey="K_A">Z</key>',
    ]);
  });

  it("returns the base byte-identical when the label already matches", () => {
    const result = projectKvksText(BASE, [cell({ label: "a" })]);
    expect(result.changed).toBe(false);
    expect(result.text).toBe(BASE);
  });

  it("adds a missing key to an existing layer without touching its siblings", () => {
    const { text, changed } = projectKvksText(BASE, [cell({ vkey: "K_B", label: "B" })]);
    expect(changed).toBe(true);
    expect(text).toContain('<key vkey="K_B">B</key>');
    expect(text).toContain('<key vkey="K_R">r</key>');
  });

  it("does not synthesize a layer for a direct-key cell", () => {
    const result = projectKvksText(BASE, [cell({ shift: "S" })]);
    expect(result.changed).toBe(false);
    expect(result.text).toBe(BASE);
  });

  it("synthesizes a modifier layer and derives usealtgr only for right-alt combos", () => {
    const ra = projectKvksText(BASE, [
      cell({ shift: "RA", synthesizeLayer: true, useAltGr: true }),
    ]);
    expect(ra.changed).toBe(true);
    expect(ra.text).toContain('<layer shift="RA">');
    expect(ra.text).toContain("<usealtgr/>");
    expect(ra.text).toContain("<key102/>");
    // The shipped <useunderlying/> survives, ahead of the derived <usealtgr/> (#3119).
    expect(ra.text.indexOf("<useunderlying/>")).toBeGreaterThan(-1);
    expect(ra.text.indexOf("<useunderlying/>")).toBeLessThan(ra.text.indexOf("<usealtgr/>"));

    const ctrl = projectKvksText(BASE, [
      cell({ shift: "C", synthesizeLayer: true, useAltGr: false }),
    ]);
    expect(ctrl.text).toContain('<layer shift="C">');
    expect(ctrl.text).not.toContain("<usealtgr/>");
  });

  it("creates the encoding wrapper when the base file has none", () => {
    const noEncoding = [
      '<?xml version="1.0" encoding="utf-8"?>',
      "<visualkeyboard>",
      "  <header>",
      "    <version>10.0</version>",
      "    <kbdname>test</kbdname>",
      "    <flags>",
      "      <displayunderlying/>",
      "    </flags>",
      "  </header>",
      "</visualkeyboard>",
      "",
    ].join("\n");
    const { text, changed } = projectKvksText(noEncoding, [
      cell({ shift: "RA", synthesizeLayer: true, useAltGr: true }),
    ]);
    expect(changed).toBe(true);
    expect(text).toMatch(/<encoding name="unicode">[\s\S]*<layer shift="RA">[\s\S]*<\/encoding>/);
    expect(text).toContain("<displayunderlying/>");
    expect(text).toContain("<usealtgr/>");
  });
});

describe("projectKvksText — hand-set surfaces on a decided cell", () => {
  const WITH_CHARS_AND_BITMAP = [
    '<?xml version="1.0" encoding="utf-8"?>',
    "<visualkeyboard>",
    "  <header>",
    "    <version>10.0</version>",
    "    <kbdname>test</kbdname>",
    "    <flags/>",
    "  </header>",
    '  <encoding name="unicode">',
    '    <layer shift="">',
    '      <key vkey="K_A" chars="a">a</key>',
    '      <key vkey="K_COMMA">',
    "        <bitmap>Qk22iw==</bitmap>",
    "      </key>",
    "    </layer>",
    "  </encoding>",
    "</visualkeyboard>",
    "",
  ].join("\n");

  it("updates chars with the label so an OSK click cannot insert the old character", () => {
    const { text, changed } = projectKvksText(WITH_CHARS_AND_BITMAP, [cell({})]);
    expect(changed).toBe(true);
    expect(text).toContain('<key vkey="K_A" chars="Z">Z</key>');
    expect(text).toContain("<bitmap>Qk22iw==</bitmap>");
  });

  it("keeps a hand-set bitmap and warns instead of relabelling under it", () => {
    const result = projectKvksText(WITH_CHARS_AND_BITMAP, [
      cell({ vkey: "K_COMMA", label: "‚" }),
    ]);
    expect(result.changed).toBe(false);
    expect(result.text).toBe(WITH_CHARS_AND_BITMAP);
    expect(result.warnings).toHaveLength(1);
    expect(result.warnings[0]).toContain("K_COMMA");
    expect(result.warnings[0]).toContain("bitmap");
  });
});
