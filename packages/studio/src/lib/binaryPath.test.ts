import { describe, expect, it } from "vitest";
import { isBinaryPath } from "./binaryPath.ts";

// Per-row validity: every extension the shared helper claims binary must
// classify binary, and every text form the corpus/loader carries must not.
// No count assertion — the list is expected to grow as the corpus does.
const BINARY_ROWS = [
  // Fonts — .otf is the fv_hailzaqvla regression (#2974/#2975): missing from
  // the old harness regex, its bytes were UTF-8-decoded and corrupted.
  "shared/fonts/test/NotoHeiltsukSans-Regular.otf",
  "source/TestFont.ttf",
  "source/TestFont.woff",
  "source/TestFont.woff2",
  "source/TestFont.eot",
  "source/TestFont.ttc",
  // Images / icons
  "source/keyboard.ico",
  "source/welcome/image.png",
  "source/welcome/image.jpg",
  "source/welcome/image.jpeg",
  "source/welcome/image.gif",
  "source/welcome/image.bmp",
  "source/welcome/image.webp",
  // Compiled Keyman artifacts
  "build/keyboard.kmx",
  "build/keyboard.kvk",
  "build/keyboard.kmp",
  // Documents / archives / binaries present in the corpus release tree
  "source/welcome/manual.pdf",
  "source/welcome/manual.docx",
  "source/welcome/manual.odt",
  "source/welcome/manual.doc",
  "source/welcome/manual.xlsx",
  "source/welcome/manual.pptx",
  "source/welcome/manual.ods",
  "source/welcome/manual.xlsm",
  "source/welcome/manual.vfc",
  "source/welcome/theme.thmx",
  "source/welcome/oledata.mso",
  "source/artwork.psd",
  "source/artwork.psp",
  "source/artwork.xcf",
  "source/bundle.zip",
  "source/helper.dll",
  "source/helper.exe",
] as const;

const TEXT_ROWS = [
  "source/keyboard.kmn",
  "source/keyboard.kps",
  "source/keyboard.kpj",
  "source/keyboard.kvks",
  "source/keyboard.keyman-touch-layout",
  "source/welcome.htm",
  "source/welcome.html",
  "source/help.php",
  "README.md",
  "LICENSE.md",
  "source/notes.txt",
  "source/style.css",
  "source/data.xml",
  "source/data.json",
  "source/welcome/diagram.svg",
  // The product loader treats .js as text (KMW_EMBEDJS); its test asserts
  // isBinary false, so the shared helper must agree.
  "build/keyboard.js",
  "source/embed.js",
  // No extension / trailing dot / extension-like directory name.
  "source/Makefile",
  "source/keyboard.",
  "source/fonts.otf/readme",
] as const;

describe("isBinaryPath", () => {
  it.each(BINARY_ROWS)("classifies %s as binary", (path) => {
    expect(isBinaryPath(path)).toBe(true);
  });

  it.each(TEXT_ROWS)("classifies %s as text", (path) => {
    expect(isBinaryPath(path)).toBe(false);
  });

  it("is case-insensitive and accepts Windows separators", () => {
    expect(isBinaryPath("shared\\fonts\\TestFont.OTF")).toBe(true);
    expect(isBinaryPath("SOURCE/WELCOME.PNG")).toBe(true);
    expect(isBinaryPath("source\\welcome.HTM")).toBe(false);
  });
});
