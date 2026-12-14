// buildKmp binary-content preflight: a <Files> member with a binary
// extension whose VFS content is a string was text-decoded upstream and
// its bytes are already corrupted (fv_hailzaqvla / .otf, #2974/#2975).
// Packaging must fail with a named diagnostic instead of handing mangled
// bytes to kmc-package (opaque getFontFamilySync throw for fonts, silent
// corruption for .ico/.png/.pdf).

import { describe, expect, it } from "vitest";
import { createVirtualFS, type VirtualFS } from "@keyboard-studio/contracts";
import { buildKmp } from "./kmp.js";

const KBD = "testkb";
const artifacts = { kmx: new Uint8Array([0x4b, 0x4d, 0x58]) };

interface Member {
  /** Reference as spelled in the descriptor (relative to source/). */
  ref: string;
  /** VFS entry to stage; omit to leave the member missing. */
  entry?: { content: string | Uint8Array; isBinary: boolean };
}

function vfsWith(members: Member[]): VirtualFS {
  const files = [
    `<File><Name>..\\build\\${KBD}.kmx</Name><FileType>.kmx</FileType></File>`,
    ...members.map(
      (m) => `<File><Name>${m.ref}</Name><FileType>.bin</FileType></File>`,
    ),
  ].join("\n");
  const kps = [
    `<?xml version="1.0" encoding="utf-8"?>`,
    `<Package>`,
    `<System><KeymanDeveloperVersion>18.0.246.0</KeymanDeveloperVersion><FileVersion>7.0</FileVersion></System>`,
    `<Info><Name URL="">Test</Name><Version URL="">1.0</Version></Info>`,
    `<Files>\n${files}\n</Files>`,
    `<Keyboards><Keyboard><ID>${KBD}</ID><Languages><Language ID="en">English</Language></Languages></Keyboard></Keyboards>`,
    `</Package>`,
  ].join("\n");
  return createVirtualFS([
    { path: `source/${KBD}.kps`, content: kps, isBinary: false },
    ...members.flatMap((m) =>
      m.entry === undefined
        ? []
        : [{ path: `source/${m.ref}`, content: m.entry.content, isBinary: m.entry.isBinary }],
    ),
  ]);
}

const text = (content = "corrupted\uFFFDbytes") => ({ content, isBinary: false });
const codes = (ds: { code: string }[]) => ds.map((d) => d.code);

describe("buildKmp — binary member stored as text", () => {
  // Per-row validity over the binary class, not a census: fonts (the
  // original fv_hailzaqvla shape) plus the silently-corrupted forms.
  it.each([
    "TestFont.ttf",
    "TestFont.otf",
    "TestFont.woff",
    "TestFont.woff2",
    "TestFont.eot",
    "TestFont.ttc",
    "keyboard.ico",
    "welcome/image.png",
    "welcome/manual.pdf",
    "TestFont.OTF", // extension match is case-insensitive
  ])("fails with KM_ERROR_KMP_MEMBER_NOT_BINARY naming %s", async (ref) => {
    const result = await buildKmp(vfsWith([{ ref, entry: text() }]), KBD, artifacts);

    expect(result.success).toBe(false);
    expect(result.bytes.byteLength).toBe(0);
    const diag = result.diagnostics.find(
      (d) => d.code === "KM_ERROR_KMP_MEMBER_NOT_BINARY",
    );
    expect(diag, JSON.stringify(result.diagnostics)).toBeDefined();
    expect(diag!.severity).toBe("error");
    expect(diag!.message).toContain(ref);
    expect(diag!.message).toContain(`source/${ref}`);
    expect(codes(result.diagnostics)).not.toContain("KM_ERROR_KMP_MISSING_MEMBERS");
  });

  it("flags string content even when isBinary claims true", async () => {
    const result = await buildKmp(
      vfsWith([{ ref: "keyboard.ico", entry: { content: "not bytes", isBinary: true } }]),
      KBD,
      artifacts,
    );
    expect(codes(result.diagnostics)).toContain("KM_ERROR_KMP_MEMBER_NOT_BINARY");
  });

  it("names every text member in one diagnostic", async () => {
    const result = await buildKmp(
      vfsWith([
        { ref: "TestFont.otf", entry: text() },
        { ref: "keyboard.ico", entry: text() },
        { ref: "welcome/manual.pdf", entry: text() },
      ]),
      KBD,
      artifacts,
    );
    const diags = result.diagnostics.filter(
      (d) => d.code === "KM_ERROR_KMP_MEMBER_NOT_BINARY",
    );
    expect(diags).toHaveLength(1);
    for (const ref of ["TestFont.otf", "keyboard.ico", "welcome/manual.pdf"]) {
      expect(diags[0]!.message).toContain(ref);
    }
  });

  it("missing-member preflight takes precedence over text content", async () => {
    const result = await buildKmp(
      vfsWith([
        { ref: "keyboard.ico", entry: text() },
        { ref: "welcome/gone.png" }, // listed but never staged
      ]),
      KBD,
      artifacts,
    );
    expect(codes(result.diagnostics)).toContain("KM_ERROR_KMP_MISSING_MEMBERS");
    expect(codes(result.diagnostics)).not.toContain("KM_ERROR_KMP_MEMBER_NOT_BINARY");
  });

  it("does not flag a text member (.htm) stored as a string", async () => {
    const result = await buildKmp(
      vfsWith([{ ref: "welcome.htm", entry: text("<html>welcome</html>") }]),
      KBD,
      artifacts,
    );
    // The dummy .kmx may fail later in kmc-package; neither preflight
    // diagnostic may fire for a legitimately textual member.
    expect(codes(result.diagnostics)).not.toContain("KM_ERROR_KMP_MEMBER_NOT_BINARY");
    expect(codes(result.diagnostics)).not.toContain("KM_ERROR_KMP_MISSING_MEMBERS");
  });

  it("does not flag a binary member stored as bytes", async () => {
    const result = await buildKmp(
      vfsWith([
        {
          ref: "TestFont.otf",
          entry: { content: new Uint8Array([0x4f, 0x54, 0x54, 0x4f, 0, 1]), isBinary: true },
        },
      ]),
      KBD,
      artifacts,
    );
    expect(codes(result.diagnostics)).not.toContain("KM_ERROR_KMP_MEMBER_NOT_BINARY");
    expect(codes(result.diagnostics)).not.toContain("KM_ERROR_KMP_MISSING_MEMBERS");
  });
});
