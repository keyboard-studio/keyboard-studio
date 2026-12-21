// Copyright block parsing and license rendering (spec 064).
// Contract: specs/064-keyboard-attribution/contracts/copyright.md (P1..P9)
// Fixtures: fixtures/copyrightLines.ts — harvested from the real corpus (FR-014)

export type CopyrightMarker = "©" | "(c)" | "(C)";

/**
 * A single copyright holder as recorded in one LICENSE.md line.
 *
 * `name` is VERBATIM, never normalised: "SIL International" and "SIL Global"
 * are distinct holders, and rewriting one to the other would modify a legal notice.
 */
export interface CopyrightHolder {
  name: string;
  /** Ascending and deduped. MAY be empty. */
  years: number[];
  marker: CopyrightMarker;
  /** True when inherited from a base rather than added by the current session. */
  inherited: boolean;
  /**
   * The VERBATIM source line, retained for holders read out of an existing file so FR-007 ("carry
   * inherited lines verbatim") is satisfied by re-emitting the original rather than reconstructing
   * it; compound corpus lines cannot be rebuilt from the fields. `years` and `name` remain
   * populated best-effort, because ordering (D3) and dedupe (P8) need them — but rendering an
   * inherited holder uses `raw`.
   */
  raw?: string;
}

export type CopyrightBlock = readonly CopyrightHolder[];

export type ParseFailure =
  | "no_copyright_line"
  | "template_placeholder"
  | "no_holder";

/**
 * Failure is a VALUE, never an empty success (contract P1): an empty block for unreadable input
 * would make "emit a LICENSE.md naming only the current user" the path of least resistance, which
 * is precisely the licensing defect FR-010 prohibits.
 */
export type ParseResult =
  | { ok: true; block: CopyrightBlock }
  | { ok: false; reason: ParseFailure; line: string };

/** The one MIT body, byte-identical for every emitted keyboard (FR-005). */
export const MIT_BODY: string = `The MIT License (MIT)


Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.`;

export const DEFAULT_MARKER: CopyrightMarker = "©";

const COPYRIGHT_LINE = /^[ \t]*copyright\b/i;
const LEADING_MARKER = /^[ \t]*(?:\(c\)|\(C\)|©|&copy;)[ \t]*/;
const MARKERS = /\(c\)|\(C\)|©|&copy;/g;
const YEAR = String.raw`\b(?:1[89]\d{2}|20\d{2})\b`;
const YEARS = new RegExp(YEAR, "g");
// Hyphen, en dash and em dash all separate a range in the corpus.
const YEAR_RANGES = new RegExp(String.raw`${YEAR}[ \t]*[-–—][ \t]*${YEAR}`, "g");
// The unfilled release/template/LICENSE.md: a literal YYYY or a 3+ underscore blank.
const TEMPLATE = /\bYYYY\b|_{3,}/;
const EDGE_SEPARATORS = /^[ \t,.:;–—-]+|[ \t,.:;–—-]+$/g;

const sortedYears = (years: readonly number[]) => [...new Set(years)].sort((a, b) => a - b);

function detectMarker(line: string): CopyrightMarker {
  if (/©|&copy;/.test(line)) return "©";
  return (["(c)", "(C)"] as const).find((marker) => line.includes(marker)) ?? DEFAULT_MARKER;
}

// What is left of a line without its leading "Copyright"s, markers and years; inner spacing is kept.
function extractHolder(line: string): string {
  let holder = line;
  let before: string;
  do {
    before = holder;
    holder = holder.replace(COPYRIGHT_LINE, "").replace(LEADING_MARKER, "");
  } while (holder !== before);
  return holder
    .replace(MARKERS, "")
    .replace(YEAR_RANGES, "")
    .replace(YEARS, "")
    .replace(EDGE_SEPARATORS, "");
}

/** Reads every copyright line of a LICENSE.md; the first unreadable line fails the whole parse. */
export function parseCopyright(licenseText: string): ParseResult {
  const lines = licenseText
    .replace(/^﻿/, "")
    .split(/\r?\n/)
    .filter((line) => COPYRIGHT_LINE.test(line))
    .map((line) => line.trim());
  if (lines.length === 0) return { ok: false, reason: "no_copyright_line", line: "" };

  const holders: CopyrightHolder[] = [];
  for (const line of lines) {
    if (TEMPLATE.test(line)) return { ok: false, reason: "template_placeholder", line };
    const name = extractHolder(line);
    if (!/[\p{L}\p{N}]/u.test(name)) return { ok: false, reason: "no_holder", line };
    holders.push({
      name,
      years: sortedYears((line.match(YEARS) ?? []).map(Number)),
      marker: detectMarker(line),
      inherited: true,
      // Retained so FR-007 re-emits this notice verbatim.
      raw: line,
    });
  }
  return { ok: true, block: dedupeHolders(holders) };
}

/**
 * Merge holders by EXACT name match, unioning their years (contract P8).
 * Fuzzy matching would silently merge "SIL International" with "SIL Global" — two distinct legal
 * entities, and precisely the rename D4 refuses to rewrite.
 */
export function dedupeHolders(holders: readonly CopyrightHolder[]): CopyrightHolder[] {
  const byName = new Map<string, CopyrightHolder>();
  for (const holder of holders) {
    const seen = byName.get(holder.name);
    const merged: CopyrightHolder = {
      ...(seen ?? holder),
      years: sortedYears([...(seen?.years ?? []), ...holder.years]),
      // Inherited only if every sighting was.
      inherited: (seen?.inherited ?? true) && holder.inherited,
    };
    // A raw line of a current holder, or one that no longer states the years, is not re-emitted.
    if (seen && (!merged.inherited || merged.years.length !== seen.years.length)) {
      delete merged.raw;
    }
    byName.set(holder.name, merged);
  }
  return [...byName.values()];
}

/**
 * Add the current session's holder to a block, or extend that holder's years if they are already
 * present (contract P8).
 */
export function addHolder(
  block: CopyrightBlock,
  name: string,
  year: number,
  marker: CopyrightMarker = DEFAULT_MARKER,
): CopyrightBlock {
  return orderHolders(
    dedupeHolders([...block, { name, years: [year], marker, inherited: false }]),
  );
}

// Ordering (D3)

/**
 * Order holders so the provenance chain reads chronologically (D3): inherited holders first, then
 * within a tier year-less first, then by earliest year.
 */
export function orderHolders(holders: readonly CopyrightHolder[]): CopyrightHolder[] {
  const earliest = (h: CopyrightHolder) => h.years[0] ?? -Infinity;
  return [...holders].sort((a, b) =>
    a.inherited !== b.inherited
      ? a.inherited
        ? -1
        : 1
      : Math.sign(earliest(a) - earliest(b)) || 0,
  );
}

/**
 * Render one holder as a `Copyright …` line (contract P6).
 * An inherited holder re-emits its VERBATIM source line (FR-007); holders without `raw` are
 * reconstructed from the fields.
 */
export function renderHolderLine(h: CopyrightHolder): string {
  if (h.raw) return h.raw;
  const years = h.years.join(h.years.length === 2 ? "-" : ", ");
  return `Copyright ${h.marker} ${years && `${years} `}${h.name}`;
}

export function renderLicense(block: CopyrightBlock): string {
  return `${orderHolders(block).map(renderHolderLine).join("\n")}\n\n${MIT_BODY}\n`;
}

/**
 * Render one holder as a `Copyright …` line with NO year — for the `.kmn`
 * `store(&COPYRIGHT)` / `.kps <Copyright>` metadata mirrors only (criterion
 * 4.6, docs/criteria.md:54: the year belongs in `LICENSE.md` alone, so it
 * doesn't need yearly upkeep in two more places). Never uses `raw`, which
 * almost always carries a year.
 */
export function renderHolderLineNoYear(h: CopyrightHolder): string {
  return `Copyright ${h.marker} ${h.name}`;
}
