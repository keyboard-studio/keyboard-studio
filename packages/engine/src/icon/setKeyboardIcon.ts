import type { VirtualFS } from "@keyboard-studio/contracts";
import { encodeIconSet, type RgbaImage } from "./icoEncoder.js";

// The tail is `[ \t]*\r?`, not `\s*`: `\s*$` would swallow the following blank line's `\r` in a CRLF file (#2927).
const BITMAP_STORE_RE = /^[ \t]*store\s*\(\s*&BITMAP\s*\)\s*'[^']*'[ \t]*\r?$/gim;

function rewriteKmn(caller: string, vfs: VirtualFS, kmnPath: string, edit: (kmn: string) => string): string {
  const entry = vfs.get(kmnPath);
  if (entry === undefined) throw new Error(`${caller}: ${kmnPath} not found in VFS`);
  const updated = edit(typeof entry.content === "string" ? entry.content : new TextDecoder().decode(entry.content));
  vfs.set(kmnPath, updated);
  return updated;
}

/** #1550. Returns the updated .kmn text. */
export function setKeyboardIcon(
  vfs: VirtualFS,
  kmnPath: string,
  keyboardId: string,
  image: RgbaImage,
): string {
  vfs.set(`source/${keyboardId}.ico`, encodeIconSet(image), true);
  return rewriteKmn("setKeyboardIcon", vfs, kmnPath, (kmn) => ensureBitmapStore(kmn, `${keyboardId}.ico`));
}

export function removeKeyboardIcon(vfs: VirtualFS, kmnPath: string, keyboardId: string): string {
  vfs.delete(`source/${keyboardId}.ico`);
  return rewriteKmn("removeKeyboardIcon", vfs, kmnPath, (kmn) =>
    kmn.replace(BITMAP_STORE_RE, "").replace(/\n{3,}/g, "\n\n"),
  );
}

/** Inserts after the header's last store line, else before its first non-comment line. CRLF input stays CRLF (#2927). */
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
    if (at === 0) at = Math.max(0, header.findIndex((l) => l.trim() !== "" && !/^[ \t]*c\b/i.test(l)));
    lines.splice(at, 0, line);
    next = lines.join("\n");
  }
  return kmn.includes("\r\n") ? next.replace(/(?<!\r)\n/g, "\r\n") : next;
}
