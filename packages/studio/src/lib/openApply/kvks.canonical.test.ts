/**
 * Pins what patchKvksLabels' read-back check (`canonical`) compares.
 *
 * Content the in-place patch cannot place (a bitmap, the encoding's font size)
 * must make it return null, so the change is asked first. Formatting
 * (`trivia`) is deliberately ignored: it is not something the author applied,
 * and an in-place patch never rewrites it (spec 111 FR-041).
 */
import { describe, expect, it } from "vitest";
import { parseKvks } from "@keyboard-studio/engine";
import { patchKvksLabels } from "./kvks.ts";

const before =
  '<?xml version="1.0" encoding="utf-8"?>\r\n<visualkeyboard>\r\n  <header>\r\n    <version>10.0</version>\r\n' +
  '    <kbdname>t</kbdname>\r\n    <flags/>\r\n  </header>\r\n  <encoding name="unicode" fontname="Arial" fontsize="-12">\r\n' +
  '    <layer shift="">\r\n      <key vkey="K_A">a</key>\r\n      <key vkey="K_B"> b </key>\r\n    </layer>\r\n' +
  "  </encoding>\r\n</visualkeyboard>\r\n";

describe("patchKvksLabels read-back check", () => {
  it("places a label edit in place", () => {
    const next = parseKvks(before);
    next.layers[0]!.keys[0]!.label = "x";
    expect(patchKvksLabels(before, next)).toBe(before.replace(">a<", ">x<"));
  });

  it("returns null when a bitmap changed (content it cannot place)", () => {
    const next = parseKvks(before);
    next.layers[0]!.keys[0]!.bitmap = "AAAA";
    expect(patchKvksLabels(before, next)).toBeNull();
  });

  it("returns null when the font size changed", () => {
    const next = parseKvks(before);
    next.fontSize = "14";
    expect(patchKvksLabels(before, next)).toBeNull();
  });

  it("places a useUnderlying flag change in place (#3119)", () => {
    const flagged = before.replace(
      "<flags/>",
      "<flags>\r\n      <useunderlying/>\r\n    </flags>",
    );
    const next = parseKvks(flagged);
    expect(next.useUnderlying).toBe(true);
    delete next.useUnderlying;
    const patched = patchKvksLabels(flagged, next);
    expect(patched).not.toBeNull();
    expect(patched).not.toContain("<useunderlying/>");
    expect(parseKvks(patched!).useUnderlying).toBeUndefined();
  });

  it("ignores trivia: a formatting-only difference writes nothing", () => {
    const next = parseKvks(before);
    next.layers[0]!.keys[1]!.trivia = { labelPrefix: "      ", labelSuffix: "" };
    next.trivia = { lineEnding: "crlf", bom: true };
    expect(patchKvksLabels(before, next)).toBe(before);
  });
});
