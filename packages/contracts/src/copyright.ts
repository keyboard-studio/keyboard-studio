// Copyright block parsing and license rendering (spec 064).
//
// The license BODY is a constant: all 920 release/ LICENSE.md files in keymanapp/keyboards are MIT,
// and after stripping copyright lines there are exactly two distinct bodies — differing only by a
// UTF-8 BOM. So the only part that varies between keyboards is the copyright block, and that is
// what these functions model.
//
// Both parse and render are PURE: no I/O, no clock, no randomness. The emit year is passed IN (see
// addHolder / renderLicense), never read from Date here — otherwise the round-trip test would be
// time-dependent and unrunnable at a year boundary.
//
// Contract: specs/064-keyboard-attribution/contracts/copyright.md (P1..P9)
// Fixtures: fixtures/copyrightLines.ts — harvested from the real corpus (FR-014)

/** Marker form as found in the source. All three occur in the corpus. */
export type CopyrightMarker = "©" | "(c)" | "(C)";

/**
 * A single copyright holder as recorded in one LICENSE.md line.
 *
 * `name` is VERBATIM. It is never normalised, re-cased, or internally re-spaced: "SIL
 * International" and "SIL Global" are distinct holders, both currently shipping (280 and 152
 * keyboards) during an in-progress rename. Rewriting one to the other would modify a legal notice.
 */
export interface CopyrightHolder {
  /** Holder text exactly as it appeared. */
  name: string;
  /** Years attributed to this holder, ascending and deduped. MAY be empty. */
  years: number[];
  /** Marker style as found. */
  marker: CopyrightMarker;
  /** True when inherited from a base rather than added by the current session. */
  inherited: boolean;
  /**
   * The VERBATIM source line, retained for holders read out of an existing file so FR-007 ("carry
   * inherited lines verbatim") is satisfied by re-emitting the original rather than reconstructing
   * it.
   *
   * Reconstruction is genuinely lossy on real corpus data. 32+ shipped keyboards carry compound
   * lines with two markers and two year groups, e.g. release/fv/fv_dakelh:
   *
   *   Copyright (c) 2008-2024 FirstVoices, SIL International. Portions (c) 2006 Chris Harvey
   *
   * and release/e/ekwtamil99uni mixes a comma list with a range:
   *
   *   Copyright (c) 2008, 2015, 2018-2023 thamiza.com and SIL International
   *
   * No `{name, years, marker}` triple reproduces either byte-for-byte. `years` and `name` remain
   * populated best-effort, because ordering (D3) and dedupe (P8) need them — but rendering an
   * inherited holder uses `raw`. Absent for holders this tool authors; those render from the fields.
   */
  raw?: string;
}

/** The ordered, deduped holders for one keyboard. */
export type CopyrightBlock = readonly CopyrightHolder[];

/** Why a copyright line could not be read. */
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

/**
 * The one MIT body, byte-identical for every emitted keyboard (FR-005). Matches the 917-file
 * majority form in the corpus, BOM-free.
 */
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

/** Marker used for lines this tool authors. Inherited lines keep their own. */
export const DEFAULT_MARKER: CopyrightMarker = "©";

const COPYRIGHT_LINE = /^[ \t]*copyright\b/i;
const LEADING_MARKER = /^[ \t]*(?:\(c\)|\(C\)|©|&copy;)[ \t]*/;
const MARKERS = /\(c\)|\(C\)|©|&copy;/g;
const YEAR = String.raw`\b(?:1[89]\d{2}|20\d{2})\b`;
const YEARS = new RegExp(YEAR, "g");
// Hyphen, en dash and em dash all separate a range in the corpus.
const YEAR_RANGES = new RegExp(String.raw`${YEAR}[ \t]*[-–—][ \t]*${YEAR}`, "g");
// The unfilled release/template/LICENSE.md: a literal YYYY placeholder or a 3+ underscore holder
// blank. "YYYY" must never be read as a year, and an underscore run must never become a holder.
const TEMPLATE = /\bYYYY\b|_{3,}/;
const EDGE_SEPARATORS = /^[ \t,.:;–—-]+|[ \t,.:;–—-]+$/g;

const sortedYears = (years: readonly number[]) => [...new Set(years)].sort((a, b) => a - b);

function detectMarker(line: string): CopyrightMarker {
  // 16 .kmn COPYRIGHT values use a bare "Copyright <year> <holder>" with no marker at all; they
  // render with the default.
  if (/©|&copy;/.test(line)) return "©";
  return (["(c)", "(C)"] as const).find((marker) => line.includes(marker)) ?? DEFAULT_MARKER;
}

// What is left of a line without its leading "Copyright"s, markers and years. INTERNAL whitespace
// is preserved — 36 corpus holders contain a double space that is part of the notice; only the
// leading and trailing edges are trimmed. Leading Copyright tokens are stripped repeatedly, not
// just the first: release/e/enga ships `Copyright © Copyright 2019 Stanley Stanis Kaka, …`. Years
// are removed ranges and standalone alike (see the year collection in parseCopyright).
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

/**
 * Reads every copyright line of a LICENSE.md; the first unreadable line fails the whole parse.
 * Pure. Returns a failure (never an empty success) when the file has no readable notice — see
 * ParseResult.
 */
export function parseCopyright(licenseText: string): ParseResult {
  const lines = licenseText
    .replace(/^﻿/, "")
    .split(/\r?\n/)
    .filter((line) => COPYRIGHT_LINE.test(line))
    .map((line) => line.trim());
  if (lines.length === 0) return { ok: false, reason: "no_copyright_line", line: "" };

  const holders: CopyrightHolder[] = [];
  for (const line of lines) {
    // Reject the unfilled template before anything else.
    if (TEMPLATE.test(line)) return { ok: false, reason: "template_placeholder", line };
    const name = extractHolder(line);
    // A "holder" of only punctuation or whitespace is not a holder.
    if (!/[\p{L}\p{N}]/u.test(name)) return { ok: false, reason: "no_holder", line };
    holders.push({
      name,
      // Range endpoints AND standalone years, because real lines mix them: ekwtamil99uni has
      // `2008, 2015, 2018-2023`, so taking only range endpoints would silently drop 2008 and 2015.
      // Used for ordering and dedupe; inherited lines re-emit from `raw`, so this need not be
      // lossless.
      years: sortedYears((line.match(YEARS) ?? []).map(Number)),
      marker: detectMarker(line),
      // Anything read out of an existing file was authored before this session.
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
      // Inherited only if every sighting was; contributing again in this session makes them a
      // current holder.
      inherited: (seen?.inherited ?? true) && holder.inherited,
    };
    // A raw line of a current holder, or one that no longer states the years (they changed), must
    // NOT be re-emitted verbatim — reconstruct from the fields instead.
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
 * within a tier year-less first (they predate by definition), then by earliest year ascending.
 * The sort must stay STABLE (ties keep input order): re-emitting an unchanged keyboard must produce
 * a byte-identical LICENSE.md, and an unstable comparator would churn the file.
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
  // Two years render as a range, otherwise a comma list.
  const years = h.years.join(h.years.length === 2 ? "-" : ", ");
  return `Copyright ${h.marker} ${years && `${years} `}${h.name}`;
}

/**
 * Render a canonical MIT LICENSE.md from a copyright block. Pure — the caller supplies any year via
 * the block itself (see addHolder), so this never reads the clock.
 */
export function renderLicense(block: CopyrightBlock): string {
  return `${orderHolders(block).map(renderHolderLine).join("\n")}\n\n${MIT_BODY}\n`;
}

/**
 * Render one holder as a `Copyright …` line with NO year — for the `.kmn`
 * `store(&COPYRIGHT)` / `.kps <Copyright>` metadata mirrors only (criterion
 * 4.6, docs/criteria.md:54: the year belongs in `LICENSE.md` alone, so it
 * doesn't need yearly upkeep in two more places).
 *
 * Deliberately does NOT delegate to `renderHolderLine` and does NOT use `raw`: an inherited
 * holder's verbatim source line almost always carries a year, and re-emitting it here would
 * silently reintroduce the exact thing this function exists to omit. Reconstructs from
 * `marker`/`name` alone, which are populated best-effort for every holder regardless of `raw`.
 */
export function renderHolderLineNoYear(h: CopyrightHolder): string {
  return `Copyright ${h.marker} ${h.name}`;
}
