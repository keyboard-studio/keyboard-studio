// Keyboard icon VFS management (#1550).
//
// Writes an encoded .ico to `source/<keyboardId>.ico` as a binary VFS entry
// and ensures the .kmn header carries `store(&BITMAP) '<id>.ico'` while an
// icon is set. Removing the icon deletes the VFS entry and drops the store
// line (the compile-time `dropUnbackedBitmapStore` guard then has nothing
// to strip).

import type { VirtualFS } from "@keyboard-studio/contracts";
import { encodeIconSet, type RgbaImage } from "./icoEncoder.js";

/**
 * A `store(&BITMAP)` line. The trailing run is `[ \t]*\r?`, never `\s*`:
 * `\s` spans line breaks, so `\s*$` would eat the next (blank) line's
 * `\r` in a CRLF file and merge the two lines (#2927).
 */
const BITMAP_STORE_RE = /^[ \t]*store\s*\(\s*&BITMAP\s*\)\s*'[^']*'[ \t]*\r?$/gim;

function rewriteKmn(caller: string, vfs: VirtualFS, kmnPath: string, edit: (kmn: string) => string): string {
  const entry = vfs.get(kmnPath);
  if (entry === undefined) throw new Error(`${caller}: ${kmnPath} not found in VFS`);
  const updated = edit(typeof entry.content === "string" ? entry.content : new TextDecoder().decode(entry.content));
  vfs.set(kmnPath, updated);
  return updated;
}

/**
 * Set the keyboard's icon from RGBA pixel data (#1550).
 *
 * Encodes a multi-size .ico (16/32/48px), writes it to
 * `source/<keyboardId>.ico` as a binary VFS entry, and ensures the .kmn
 * header contains `store(&BITMAP) '<keyboardId>.ico'`.
 *
 * @param vfs The working-copy VFS (mutated in place).
 * @param kmnPath Path of the .kmn source file in the VFS (e.g. `source/<id>.kmn`).
 * @param keyboardId The keyboard id (file stem for the .ico).
 * @param image Source RGBA image (any square size; resampled to 16/32/48).
 * @returns The updated .kmn text.
 */
export function setKeyboardIcon(
  vfs: VirtualFS,
  kmnPath: string,
  keyboardId: string,
  image: RgbaImage,
): string {
  vfs.set(`source/${keyboardId}.ico`, encodeIconSet(image), true);
  return rewriteKmn("setKeyboardIcon", vfs, kmnPath, (kmn) => ensureBitmapStore(kmn, `${keyboardId}.ico`));
}

/**
 * Remove the keyboard's icon: deletes the .ico VFS entry (if present) and
 * drops the `store(&BITMAP)` line from the .kmn header.
 *
 * @returns The updated .kmn text.
 */
export function removeKeyboardIcon(vfs: VirtualFS, kmnPath: string, keyboardId: string): string {
  vfs.delete(`source/${keyboardId}.ico`);
  return rewriteKmn("removeKeyboardIcon", vfs, kmnPath, (kmn) =>
    kmn.replace(BITMAP_STORE_RE, "").replace(/\n{3,}/g, "\n\n"),
  );
}

/**
 * Ensure the .kmn header contains `store(&BITMAP) '<file>'`. If a BITMAP
 * store line already exists, its path is rewritten; otherwise the line is
 * inserted after the last existing `store(...)` line in the header
 * (before `begin`), or at the top of the header if there are none.
 *
 * Line endings are preserved: a CRLF file stays CRLF — the regex replace
 * and the line splice below both drop the `\r` of the line they touch, so
 * the result is re-normalised to the input's endings (#2927: an Open apply
 * must leave every other line byte-identical, CRLF kept).
 */
export function ensureBitmapStore(kmn: string, file: string): string {
  const line = `store(&BITMAP) '${file}'`;
  let next: string;
  if (kmn.search(BITMAP_STORE_RE) >= 0) {
    next = kmn.replace(BITMAP_STORE_RE, line);
  } else {
    const lines = kmn.split("\n");
    const begin = lines.findIndex((l) => /^\s*begin(\s|$)/i.test(l));
    const header = begin < 0 ? lines : lines.slice(0, begin);
    let at = header.reduce((last, l, i) => (/^[ \t]*store\s*\(/i.test(l) ? i + 1 : last), 0);
    // No store lines: insert after the header's first non-comment line
    // (typically `c` keyboard metadata), else at the very top.
    if (at === 0) at = Math.max(0, header.findIndex((l) => l.trim() !== "" && !/^[ \t]*c\b/i.test(l)));
    lines.splice(at, 0, line);
    next = lines.join("\n");
  }
  // A CRLF input must come back CRLF throughout: the replace above eats the
  // `\r` of the rewritten line and the splice inserts a bare-`\n` line.
  return kmn.includes("\r\n") ? next.replace(/(?<!\r)\n/g, "\r\n") : next;
}
