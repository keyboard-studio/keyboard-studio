// Sprint-1 stub, superseded by scaffold-over-IR (#238); delete when #238 lands.

import type { VirtualFS } from "@keyboard-studio/contracts";

const storeLine = (name: string): RegExp => new RegExp(`^\\s*store\\s*\\(\\s*&${name}\\s*\\)`, "i");
const IDENTITY_STORES = [
  ["name", "NAME", storeLine("NAME")],
  ["copyright", "COPYRIGHT", storeLine("COPYRIGHT")],
  ["version", "KEYBOARDVERSION", storeLine("KEYBOARDVERSION")],
] as const;
const VERSION_STORE = storeLine("VERSION");
const TARGETS_ANY = "store(&TARGETS) 'any'";

// KMN single-quoted strings have no escape sequence, so U+2019 stands in for a straight quote.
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

/** After the last system store, else before `begin`, else at the top. */
function insertInHeader(lines: string[], line: string): void {
  const lastStore = lastSystemStore(lines);
  const at = lastStore >= 0 ? lastStore + 1 : Math.max(0, lines.findIndex((l) => /^\s*begin\b/i.test(l)));
  lines.splice(at, 0, line);
}

function insertAfter(lines: string[], at: number, line: string): void {
  if (at >= 0) lines.splice(at + 1, 0, line + cr(lines[at]));
}

/**
 * `opts.open` (a keyboard opened for update): rewritten lines keep their line ending, an
 * unchanged copyright line stays byte-identical, and a missing &KEYBOARDVERSION / &COPYRIGHT
 * is inserted after &VERSION / &NAME.
 */
export function applyIdentityStubMutation(
  vfs: VirtualFS,
  keyboardId: string,
  identity: { name?: string; copyright?: string; version?: string },
  opts?: { open?: boolean }
): void {
  const { path, text } = readKmn(vfs, keyboardId);
  const open = opts?.open === true;
  const found = new Set<string>();
  const lines = text.split("\n").map((line) => {
    for (const [field, store, re] of IDENTITY_STORES) {
      const value = identity[field];
      if (value === undefined || !re.test(line)) continue;
      found.add(field);
      const next = `store(&${store}) ${quoted(value)}`;
      if (!open) return next;
      if (field !== "copyright") return next + cr(line);
      if (/^\s*store\s*\(\s*&COPYRIGHT\s*\)\s*'([^']*)'/i.exec(line)?.[1] === quoted(value).slice(1, -1)) return line;
      return (line.startsWith("﻿") ? "﻿" : "") + next + cr(line);
    }
    return line;
  });
  const absent = (field: "name" | "copyright" | "version"): string | undefined =>
    found.has(field) ? undefined : identity[field];

  const version = absent("version");
  if (open && version !== undefined) {
    insertAfter(lines, lines.findIndex((l) => VERSION_STORE.test(l)), `store(&KEYBOARDVERSION) ${quoted(version)}`);
  }
  const copyright = absent("copyright");
  if (open && copyright !== undefined) {
    let at = lines.findIndex((l) => IDENTITY_STORES[0][2].test(l));
    if (at < 0) at = lastSystemStore(lines);
    insertAfter(lines, at, `store(&COPYRIGHT) ${quoted(copyright)}`);
  }
  const name = absent("name");
  if (name !== undefined) insertInHeader(lines, `store(&NAME) ${quoted(name)}`);

  vfs.set(path, lines.join("\n"));
}

/** Every keyboard targets `'any'` (product owner ruling, 2026-11-07); a missing store is inserted like &NAME. */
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
