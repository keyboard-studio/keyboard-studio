// Sprint-1 stub — superseded by scaffold-over-IR (#238).
// Delete this file entirely when #238 lands.

import type { VirtualFS } from "@keyboard-studio/contracts";

const storeLine = (name: string): RegExp => new RegExp(`^\\s*store\\s*\\(\\s*&${name}\\s*\\)`, "i");
const IDENTITY_STORES = [
  ["name", "NAME", storeLine("NAME")],
  ["copyright", "COPYRIGHT", storeLine("COPYRIGHT")],
  ["version", "KEYBOARDVERSION", storeLine("KEYBOARDVERSION")],
] as const;
const VERSION_STORE = storeLine("VERSION");
const TARGETS_ANY = "store(&TARGETS) 'any'";

// Single-quoted strings in keyboard files have no escape sequence;
// U+2019 RIGHT SINGLE QUOTATION MARK is the safe typographic substitute.
// Any straight single quote (') in a provided string is replaced with it.
const quoted = (s: string): string => `'${s.replace(/'/g, "’")}'`;
const cr = (line: string | undefined): string => (line?.endsWith("\r") ? "\r" : "");

function readKmn(vfs: VirtualFS, keyboardId: string): { path: string; text: string } {
  const path = `source/${keyboardId}.kmn`;
  const entry = vfs.get(path);
  if (entry === undefined) throw new Error(`stub-mutator: keyboard file not found in VirtualFS: ${path}`);
  if (typeof entry.content !== "string") {
    throw new Error(`stub-mutator: keyboard file is binary, expected text: ${path}`);
  }
  return { path, text: entry.content };
}

const lastSystemStore = (lines: string[]): number =>
  lines.reduce((last, l, i) => (/^\s*store\s*\(\s*&/i.test(l) ? i : last), -1);

/**
 * INSERT placement: after the last system-store line (the last line matching
 * `store(&...)`) and before the `begin` directive. If neither a system-store
 * line nor a begin directive is found, the line is prepended (the last resort).
 */
function insertInHeader(lines: string[], line: string): void {
  const lastStore = lastSystemStore(lines);
  const at = lastStore >= 0 ? lastStore + 1 : Math.max(0, lines.findIndex((l) => /^\s*begin\b/i.test(l)));
  lines.splice(at, 0, line);
}

function insertAfter(lines: string[], at: number, line: string): void {
  if (at >= 0) lines.splice(at + 1, 0, line + cr(lines[at]));
}

/**
 * Directly replaces the display name, copyright text, and/or version number
 * stored as plain-text metadata lines at the top of a keyboard source file.
 *
 * Only the three lines explicitly provided in `identity` are changed.
 * Everything else in the file — keyboard rules, other metadata, comments —
 * is left exactly as-is.
 *
 * INSERT behaviour for `name`: if no `store(&NAME) '...'` line exists, the
 * line is INSERTED after the last system-store line and before the `begin`
 * directive (else prepended). This ensures keyboards that omit &NAME receive
 * the user's display name rather than silently leaving the store absent.
 *
 * Open mode (`opts.open`, a keyboard opened for update): rewritten lines keep
 * their own line ending, an unchanged copyright line stays byte-identical, a
 * rewritten one keeps a leading byte order mark, and a missing
 * &KEYBOARDVERSION / &COPYRIGHT is inserted after &VERSION / &NAME, which is
 * never touched. Copy keeps the original behaviour.
 *
 * @param vfs        The in-memory file system holding the keyboard source files.
 * @param keyboardId The keyboard identifier; the file read is `source/<id>.kmn`.
 * @param identity   Fields to update. Omit a field to leave that line unchanged.
 *
 * @throws if the keyboard source file is not present in `vfs`.
 */
export function applyIdentityStubMutation(
  vfs: VirtualFS,
  keyboardId: string,
  identity: { name?: string; copyright?: string; version?: string },
  opts?: { open?: boolean }
): void {
  const { path, text } = readKmn(vfs, keyboardId);
  const open = opts?.open === true;
  // Rewrite lines for name/copyright/version if the store already exists.
  const found = new Set<string>();
  const lines = text.split("\n").map((line) => {
    for (const [field, store, re] of IDENTITY_STORES) {
      const value = identity[field];
      if (value === undefined || !re.test(line)) continue;
      found.add(field);
      const next = `store(&${store}) ${quoted(value)}`;
      if (!open) return next;
      if (field !== "copyright") return next + cr(line);
      // Open: a line that already holds this text stays as the file has it, and a
      // rewritten one keeps a leading byte order mark.
      if (/^\s*store\s*\(\s*&COPYRIGHT\s*\)\s*'([^']*)'/i.exec(line)?.[1] === quoted(value).slice(1, -1)) return line;
      return (line.startsWith("﻿") ? "﻿" : "") + next + cr(line);
    }
    return line;
  });
  const absent = (field: "name" | "copyright" | "version"): string | undefined =>
    found.has(field) ? undefined : identity[field];

  // Open: INSERT store(&KEYBOARDVERSION) right after store(&VERSION) when absent.
  const version = absent("version");
  if (open && version !== undefined) {
    insertAfter(lines, lines.findIndex((l) => VERSION_STORE.test(l)), `store(&KEYBOARDVERSION) ${quoted(version)}`);
  }
  // Open: INSERT store(&COPYRIGHT) right after store(&NAME) (the order a scaffolded
  // keyboard has), else after the last system store, when absent.
  const copyright = absent("copyright");
  if (open && copyright !== undefined) {
    let at = lines.findIndex((l) => IDENTITY_STORES[0][2].test(l));
    if (at < 0) at = lastSystemStore(lines);
    insertAfter(lines, at, `store(&COPYRIGHT) ${quoted(copyright)}`);
  }
  // INSERT store(&NAME) when a name was requested but no &NAME store existed.
  const name = absent("name");
  if (name !== undefined) insertInHeader(lines, `store(&NAME) ${quoted(name)}`);

  vfs.set(path, lines.join("\n"));
}

/**
 * Sets the keyboard's target platforms to `'any'` (product owner ruling,
 * 2026-11-07). Every produced keyboard ships desktop and touch, the two
 * outputs that adapt per OS, so no keyboard picks individual platforms. It
 * also gives every keyboard a web build, which the preview and the Layout
 * tab simulate; a `'windows'`-only keyboard compiles to `.kmx` alone.
 *
 * Every existing `store(&TARGETS)` line is rewritten in place. When there is
 * none, the line is inserted after the last system-store line, or before
 * `begin`, or prepended — the same placement as an inserted `&NAME`. A file
 * that already says exactly `'any'` is left byte-identical.
 *
 * @throws if the keyboard source file is not present in `vfs` or is binary.
 */
export function applyTargetsAnyMutation(vfs: VirtualFS, keyboardId: string): void {
  const { path, text } = readKmn(vfs, keyboardId);
  const lines = text.split("\n");
  const isTargets = storeLine("TARGETS");
  if (lines.some((l) => isTargets.test(l))) {
    const next = lines.map((line) =>
      isTargets.test(line) && !/^\s*store\s*\(\s*&TARGETS\s*\)\s*'any'\s*$/i.test(line)
        ? TARGETS_ANY + cr(line)
        : line,
    );
    vfs.set(path, next.join("\n"));
    return;
  }
  insertInHeader(lines, text.includes("\r\n") ? `${TARGETS_ANY}\r` : TARGETS_ANY);
  vfs.set(path, lines.join("\n"));
}
