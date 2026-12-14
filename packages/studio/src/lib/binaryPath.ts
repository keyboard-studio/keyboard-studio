// isBinaryPath — the one shared answer to "must this path be read as bytes?"
// for the studio harnesses that load a corpus package off disk into a VFS
// (src/test/sc004Harness.ts, src/decisions/rebuildPerf.measure.ts).
//
// WHY SHARED: the two harnesses each carried a copy of the same binary-
// extension regex, and both copies missed .otf. Text-decoding a binary
// member corrupts its bytes silently — invalid UTF-8 sequences become
// U+FFFD and the original bytes are unrecoverable — so fv_hailzaqvla's
// shared NotoHeiltsukSans-Regular.otf reached kmc-package mangled and its
// getFontFamilySync threw "Unspecified platform 20307 and encoding 9472
// for font" (KM_FATAL_KMP_THROWN, #2974/#2975). One helper, one list: the
// copies cannot drift again.
//
// The extension set is the old regex (ico/png/jpg/jpeg/gif/kmx/kvk/ttf/
// woff/woff2) plus the other binary forms found in the corpus release
// tree (otf fonts, bmp images, pdf/docx/odt/doc/xlsx/pptx/ods/xlsm/vfc/
// thmx/mso documents, psd/psp/xcf artwork, zip/dll/exe, kmp); eot/ttc/
// webp are absent from the corpus and included defensively. This list is
// a DRIFT PAIR with BINARY_MEMBER_EXTENSIONS in
// packages/engine/src/output/kmp.ts (the engine cannot import studio):
// change one, change the other, and add a row in binaryPath.test.ts.
//
// .js is deliberately TEXT: the product loader (engine
// fetchKeyboardSourceToVfs) treats it as a kmcmplib text input
// (KMW_EMBEDJS) and its test asserts isBinary false. The review snapshot
// loader (review/useReviewSnapshot.ts BINARY_EXT) classifies .js binary
// for its own fetch purposes — that is a different question, not drift.

const BINARY_EXTENSIONS: ReadonlySet<string> = new Set([
  // Fonts
  "ttf",
  "otf",
  "woff",
  "woff2",
  "eot",
  "ttc",
  // Images / icons
  "ico",
  "png",
  "jpg",
  "jpeg",
  "gif",
  "bmp",
  "webp",
  // Compiled Keyman artifacts
  "kmx",
  "kvk",
  "kmp",
  // Documents
  "pdf",
  "docx",
  "odt",
  "doc",
  "xlsx",
  "pptx",
  "ods",
  "xlsm",
  "vfc",
  "thmx",
  "mso",
  // Artwork
  "psd",
  "psp",
  "xcf",
  // Archives / executables
  "zip",
  "dll",
  "exe",
]);

/**
 * True when `path` (POSIX or Windows separators, any case) names a binary
 * file that must be read as bytes, never UTF-8-decoded into a string.
 */
export function isBinaryPath(path: string): boolean {
  const basename = path.split(/[\\/]/).pop() ?? "";
  const dot = basename.lastIndexOf(".");
  if (dot <= 0 || dot === basename.length - 1) return false;
  return BINARY_EXTENSIONS.has(basename.slice(dot + 1).toLowerCase());
}
