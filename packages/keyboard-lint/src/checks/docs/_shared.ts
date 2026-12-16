// Shared helpers for the checks/docs/* (spec 080 US7 / FR-019) documentation
// checks — internal to this directory. They work over the plain text of the
// shipped documentation members (`DocLintInput.members`, contracts
// `doc-members.ts` §7), never the VFS or a parsed DOM: keyboard-lint stays
// contracts-only (dep-cruiser `lint-not-to-engine`) and node-clean. Criterion
// 11.5 says "in-browser check via DOMParser"; the tag-balance scanner below
// implements the same *fact* dependency-free (spec 080 research R7) — it binds
// the fact checked, not the API.

import type { LintFinding } from "@keyboard-studio/contracts";
import { checkFailed, checkPassed, criteriaFinding, type CheckResult } from "../criteria/_shared.js";

// The member -> projected-path rule is contracts' `docMemberPath` (shared with
// the engine's tier derivation); re-exported for the checks and the barrel.
export { docMemberPath } from "@keyboard-studio/contracts";

/** Passing result whose verified details name the judged file first. */
export const passedFile = (code: string, path: string, detail: string): CheckResult =>
  checkPassed(code, ["File: " + path, detail]);

/**
 * Failing result with one Layer C warning finding. Callers pass the finding
 * as an object literal with a `code:` literal — the criteria catalog's drift
 * guard scans check sources for those (see `criteriaFinding`).
 */
export function docFail(
  code: string,
  finding: { code: LintFinding["code"]; file: string; message: string; hint: string },
): CheckResult {
  return checkFailed(code, [criteriaFinding(finding)]);
}

/** Plural suffix: `""` for exactly one, `"s"` otherwise. */
export const pluralS = (n: number): string => (n === 1 ? "" : "s");

/** "entry" / "entries" for a count. */
export const entryNoun = (n: number): string => (n === 1 ? "entry" : "entries");

/**
 * One parsed HISTORY.md entry, ATX (`## <version> (<date>)`, the generators'
 * shape) or setext (same text hyphen-underlined, criteria.md §3.5 / inherited
 * bases). `version`/`date` are `null` when the heading doesn't match that
 * shape. Leading title preamble is not an entry — see {@link splitHistoryPreamble}.
 */
export interface HistoryEntry {
  /** Heading text without the `## ` marker or setext underline, e.g. "1.2 (2024-03-01)". */
  headingRaw: string;
  version: string | null;
  date: string | null;
  /** True iff `date` matches `YYYY-MM-DD`. */
  dateValid: boolean;
  /** Bullet content, marker (`*` or `-`) and surrounding whitespace stripped. */
  bullets: string[];
  /** Non-blank body lines that are neither blank nor a recognised bullet. */
  strayLines: string[];
}

const ENTRY_HEADING_RE = /^(\S+)\s+\(([^)]*)\)\s*$/;
const BULLET_RE = /^[*-]\s+(.*)$/;
/** Setext underline: a run of hyphens only (criteria.md §3.5). */
const SETEXT_UNDERLINE_RE = /^-{3,}\s*$/;

/**
 * Indexes of entry-heading lines, in file order. ATX `## …` and setext
 * (`<version> (<date>)` + `---`) count; a `# ` title, `===` underline, or
 * non-version setext line (e.g. "Change History\n-------") does not.
 */
function historyEntryHeadingIndexes(lines: readonly string[]): number[] {
  const idxs: number[] = [];
  lines.forEach((line, i) => {
    const trimmed = line.trim();
    if (
      /^##\s+/.test(line) ||
      (trimmed !== "" && ENTRY_HEADING_RE.test(trimmed) && SETEXT_UNDERLINE_RE.test(lines[i + 1] ?? ""))
    )
      idxs.push(i);
  });
  return idxs;
}

/**
 * Split HISTORY.md into leading preamble (title / "Change History" block) and
 * the remainder from the first entry heading, so `renderHistoryMd` lands a new
 * entry *below* an inherited title.
 */
export function splitHistoryPreamble(text: string): { preamble: string; rest: string } {
  if (text === "") return { preamble: "", rest: "" };
  const lines = text.split(/\r\n|\r|\n/);
  const first = historyEntryHeadingIndexes(lines)[0];
  if (first === undefined) return { preamble: text, rest: "" };
  if (first === 0) return { preamble: "", rest: text };
  // Rejoin with the input's own newline style so indexes stay aligned.
  const nl = text.includes("\r\n") ? "\r\n" : text.includes("\r") ? "\r" : "\n";
  return { preamble: lines.slice(0, first).join(nl), rest: lines.slice(first).join(nl) };
}

/**
 * The preamble prefix of a HISTORY.md: leading ATX H1 line(s) or a setext H1
 * title block (`Title\n======\n`), plus following blank lines, before the
 * first entry heading. May be `""`.
 */
export function extractHistoryPreamble(text: string): string {
  const lines = text.split(/\r\n|\r|\n/);
  const skipBlanks = (i: number) => {
    while (i < lines.length && (lines[i] ?? "").trim() === "") i++;
    return i;
  };
  let i = skipBlanks(0);
  if (i >= lines.length) return "";
  const first = lines[i] ?? "";
  if (/^#\s+/.test(first)) i = skipBlanks(i + 1);
  else if (first.trim() !== "" && /^={2,}\s*$/.test(lines[i + 1] ?? "")) i = skipBlanks(i + 2);
  else return "";
  return lines.slice(0, i).join("\n") + "\n";
}

/** Parse a HISTORY.md text into its entries, in file order (top first). */
export function parseHistoryEntries(text: string): HistoryEntry[] {
  const lines = text.split(/\r\n|\r|\n/);
  const headingIdxs = historyEntryHeadingIndexes(lines);
  return headingIdxs.map((start, h) => {
    const rawLine = lines[start] ?? "";
    const atx = /^##\s+/.test(rawLine);
    const headingRaw = atx ? rawLine.replace(/^##\s+/, "").trim() : rawLine.trim();
    const end = headingIdxs[h + 1] ?? lines.length;
    const m = ENTRY_HEADING_RE.exec(headingRaw);
    const date = m ? (m[2] ?? "").trim() : null;
    const bullets: string[] = [];
    const strayLines: string[] = [];
    for (let i = start + (atx ? 1 : 2); i < end; i++) {
      const line = (lines[i] ?? "").trim();
      if (line === "" || SETEXT_UNDERLINE_RE.test(line)) continue;
      const bm = BULLET_RE.exec(line);
      if (bm) bullets.push((bm[1] ?? "").trim());
      else strayLines.push(line);
    }
    return {
      headingRaw,
      version: m ? (m[1] ?? null) : null,
      date,
      dateValid: date !== null && /^\d{4}-\d{2}-\d{2}$/.test(date),
      bullets,
      strayLines,
    };
  });
}

/** Entries carrying a version (heading matched `<version> (<date>)`), top first. */
export function versionedEntries(text: string): Array<HistoryEntry & { version: string }> {
  return parseHistoryEntries(text).filter(
    (e): e is HistoryEntry & { version: string } => e.version !== null,
  );
}

/**
 * Compare versions by dot-separated segment: numeric segments numerically,
 * non-numeric lexically. Enough for `<major>.<minor>[.<patch>]`; not semver.
 */
export function compareVersions(a: string, b: string): number {
  const pa = a.split(".");
  const pb = b.split(".");
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const sa = pa[i] ?? "0";
    const sb = pb[i] ?? "0";
    const na = Number(sa);
    const nb = Number(sb);
    if (Number.isNaN(na) || Number.isNaN(nb)) {
      if (sa !== sb) return sa < sb ? -1 : 1;
    } else if (na !== nb) return na - nb;
  }
  return 0;
}

const PLATFORMS_TITLE_RE = /^supported platforms$/i;
const ATX_HEADING_RE = /^#{1,6}\s+(.*?)\s*#*$/;
const README_BULLET_RE = /^[-*+]\s+(.*)$/;

/**
 * The "Supported Platforms" bullet list(s) of a README.md: `-`/`*`/`+` bullets
 * under each such heading (ATX, what `renderReadmeMd` writes, or setext, what
 * most of the corpus writes), ending at the next heading. A base README with
 * the tool's section appended has two; both are read. `[]` when absent.
 */
export function parseReadmePlatforms(readmeMdText: string): string[] {
  const lines = readmeMdText.split(/\r\n|\r|\n/).map((l) => l.trim());
  const platforms: string[] = [];
  let inSection = false;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? "";
    const atx = ATX_HEADING_RE.exec(line);
    const bullet = README_BULLET_RE.exec(line);
    if (atx) inSection = PLATFORMS_TITLE_RE.test(atx[1] ?? "");
    else if (line !== "" && bullet === null && /^(?:=+|-+)$/.test(lines[i + 1] ?? "")) {
      inSection = PLATFORMS_TITLE_RE.test(line);
      i++; // the underline
    } else if (inSection && bullet) platforms.push((bullet[1] ?? "").trim());
  }
  return platforms;
}

/** The concrete platforms a Keyman `&TARGETS` value can name. */
const ALL_PLATFORMS = ["windows", "macosx", "linux", "web", "iphone", "ipad", "androidphone", "androidtablet"];

/**
 * `&TARGETS` tokens and README display names mapped to the concrete platforms
 * they cover (`any`/`desktop`/`mobile`/`tablet` are the compiler's composites;
 * the rest are corpus spellings). Keys: lowercased, spaces/hyphens removed.
 */
const PLATFORM_ALIASES: Readonly<Record<string, readonly string[]>> = {
  any: ALL_PLATFORMS, all: ALL_PLATFORMS, allplatforms: ALL_PLATFORMS,
  windows: ["windows"], macosx: ["macosx"], macos: ["macosx"], mac: ["macosx"], osx: ["macosx"],
  linux: ["linux"], web: ["web"], mobileweb: ["web"], desktopweb: ["web"], keymanweb: ["web"],
  iphone: ["iphone"], ipad: ["ipad"], ios: ["iphone", "ipad"],
  androidphone: ["androidphone"], androidtablet: ["androidtablet"],
  android: ["androidphone", "androidtablet"],
  desktop: ["windows", "macosx", "linux"], desktopdevices: ["windows", "macosx", "linux"],
  mobile: ["iphone", "androidphone"], mobiledevices: ["iphone", "androidphone"],
  tablet: ["ipad", "androidtablet"], tablets: ["ipad", "androidtablet"],
  tabletdevices: ["ipad", "androidtablet"],
};

/**
 * Expand `&TARGETS` tokens / README names to concrete platforms, so `any` and
 * "Windows, macOS, Linux, Web, iOS, Android" compare equal. Unknown names are
 * kept as themselves (lowercased) so they still surface as a mismatch.
 */
export function expandPlatforms(names: readonly string[]): Set<string> {
  const out = new Set<string>();
  for (const name of names) {
    const key = name.toLowerCase().replace(/[\s_-]+/g, "");
    if (key === "") continue;
    for (const p of PLATFORM_ALIASES[key] ?? [name.trim().toLowerCase()]) out.add(p);
  }
  return out;
}

/** Parse the `$pagename = '...'` assignment out of a help.php text, or `null` if absent. */
export function parsePagename(phpText: string): string | null {
  const m = /\$pagename\s*=\s*'((?:\\.|[^'\\])*)'/.exec(phpText);
  // Reverse `phpSingleQuoteEscape` (engine `escapeHtml.ts`): `\\` then `\'`.
  return m ? (m[1] ?? "").replace(/\\([\\'])/g, "$1") : null;
}

/**
 * Expected `$pagename` for a display name (contracts/help-header.md, 11.7):
 * "<Name> Keyboard Help", or "<Name> Help" if the name ends in "Keyboard".
 * Mirrors the engine's `helpSitePageName` — duplicated because keyboard-lint
 * cannot import the engine (`lint-not-to-engine`).
 */
export function expectedPagename(displayName: string): string {
  const name = displayName.replace(/\s+/g, " ").trim();
  return /\bkeyboard$/i.test(name) ? `${name} Help` : `${name} Keyboard Help`;
}

/** Every layer id named across all `data-states="..."` attributes, deduped, in document order. */
export function extractDataStatesLayers(html: string): string[] {
  const layers: string[] = [];
  for (const m of html.matchAll(/\bdata-states\s*=\s*"([^"]*)"|\bdata-states\s*=\s*'([^']*)'/gi))
    for (const part of (m[1] ?? m[2] ?? "").split(/[,\s]+/)) {
      const name = part.trim();
      if (name !== "" && !layers.includes(name)) layers.push(name);
    }
  return layers;
}

/** Strip a leading `<?php ... ?>` header block (the help-site header, spec 080 FR-003). */
export function stripPhpHeader(text: string): string {
  return text.replace(/^\s*<\?php[\s\S]*?\?>\s*/, "");
}

/** Strip the welcome-only "Keyboard Layout" section (spec 080 FR-004) so bodies compare fairly. */
export function stripKeyboardLayoutSection(html: string): string {
  return html.replace(/<h2>Keyboard Layout<\/h2>[\s\S]*?(?=<h2>|<\/body>|$)/i, "");
}

// A tag, quote-aware so a `>` inside a quoted attribute value does not end it.
const QUOTED_TAG_RE = /<(?:"[^"]*"|'[^']*'|[^>"'])*>/g;
// Inside one tag: a quoted span (kept verbatim — `style=` inside another
// attribute's value is that attribute's content, not a style attribute), or
// a whitespace-anchored `style` attribute with a quoted or unquoted value
// (the whitespace anchor is what keeps `data-style=` out). Group 2 captures
// an unquoted value so a self-closing tag's trailing `/` can be re-emitted.
const STYLE_ATTR_IN_TAG_RE =
  /("[^"]*"|'[^']*')|\s+style\s*=\s*(?:"[^"]*"|'[^']*'|([^\s>"']+))/gi;

/**
 * Remove inline `style` attributes from tags. Text content that merely
 * mentions `style="..."` is body content and stays; only attributes go.
 * Style parity itself is check 11.10's comparison (`extractInlineStyles`
 * reads every value stripped here, quoted or unquoted), not 11.9's.
 */
function stripInlineStyleAttributes(html: string): string {
  return html.replace(QUOTED_TAG_RE, (tag) =>
    tag.replace(STYLE_ATTR_IN_TAG_RE, (_match, quoted: string | undefined, unquoted: string | undefined) => {
      if (quoted !== undefined) return quoted;
      return unquoted !== undefined && unquoted.endsWith("/") ? "/" : "";
    }),
  );
}

const LEADING_H1_RE = /^\s*<h1\b(?:"[^"]*"|'[^']*'|[^>"'])*>([\s\S]*?)<\/h1\s*>/i;

/**
 * Strip a leading `Start Using <name>` title heading — welcome-page chrome
 * in the same sense as the "Keyboard Layout" section (the help page's title
 * lives in its PHP header). Only that title shape, only leading, only `h1`:
 * any other heading, or the same words mid-document, is body content.
 */
function stripWelcomeTitleHeading(body: string): string {
  const m = LEADING_H1_RE.exec(body);
  if (m === null) return body;
  const text = (m[1] ?? "")
    .replace(/<[^>]*>/g, " ")
    .replace(/&(?:nbsp|#160|#xa0);/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
  return /^start using\s+\S/i.test(text) ? body.slice(m[0].length) : body;
}

/**
 * Normalize a welcome/help body for 11.9 parity: strip the PHP header, the
 * "Keyboard Layout" section (welcome-only), and document chrome — doctype,
 * comments, whole `<head>` (title/meta/link are the site header's), `<style>`
 * blocks and inline `style` attributes (11.10 compares those), `<html>`/`<body>`
 * tags — so a help fragment compares equal to a full welcome.htm document;
 * normalize sibling `.htm`/`.php` link extensions (same logical page, different
 * container); collapse whitespace. With `welcomeTitle`, also strip the leading
 * `Start Using <name>` title heading; the help side never passes it, so a title
 * heading there still registers as a body difference.
 */
export function normalizeDocBody(html: string, options?: { welcomeTitle?: boolean }): string {
  let body = stripKeyboardLayoutSection(stripPhpHeader(html))
    .replace(/<!DOCTYPE[^>]*>/gi, "")
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<head\b[^>]*>[\s\S]*?<\/head>/gi, "")
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, "")
    .replace(/<\/?(?:html|head|body)\b[^>]*>/gi, "");
  if (options?.welcomeTitle === true) body = stripWelcomeTitleHeading(body);
  return stripInlineStyleAttributes(body)
    .replace(/\.(?:htm|php)(?=["'#])/gi, ".page")
    .replace(/\s+/g, " ")
    .trim();
}

// Style sources, in document order per kind: `style` attributes (quoted or
// unquoted — the `(?<![-\w])` guard keeps `data-style=` out, and the unquoted
// arm keeps 11.10 seeing every value 11.9 strips), then `<style>` blocks, then
// a help page's `$pagestyle` heredoc (raw CSS in the PHP header). Group 1, 2,
// or 3 holds the CSS (group 2 for the heredoc).
const STYLE_RES = [
  /(?<![-\w])style\s*=\s*"([^"]*)"|(?<![-\w])style\s*=\s*'([^']*)'|(?<![-\w])style\s*=\s*([^\s>"']+)/gi,
  /<style\b[^>]*>([\s\S]*?)<\/style>/gi,
  /\$pagestyle\s*=\s*<<<\s*'?(\w+)'?\s*\n([\s\S]*?)\n\s*\1\s*;/g,
];

/**
 * Every inline style declaration in a document, whitespace stripped entirely:
 * CSS whitespace never separates otherwise-adjacent tokens (`color:red` renders
 * as `color: red`), so "identical modulo non-rendering whitespace" (11.10) is
 * whitespace-insensitive, not just run-collapsed.
 */
export function extractInlineStyles(html: string): string[] {
  const styles: string[] = [];
  STYLE_RES.forEach((re, kind) => {
    for (const m of html.matchAll(re)) {
      // An unquoted value on a self-closing tag captures the trailing `/`.
      const css = kind === 2 ? (m[2] ?? "") : (m[1] ?? m[2] ?? (m[3] ?? "").replace(/\/$/, ""));
      styles.push(css.replace(/\s+/g, ""));
    }
  });
  return styles;
}

/** Array equality by value (used to compare extracted style lists). */
export function arraysEqual(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((v, i) => v === b[i]);
}

/** HTML void elements: never pushed onto the open-tag stack (no closing tag expected). */
export const VOID_ELEMENTS: ReadonlySet<string> = new Set(
  "area base br col embed hr img input link meta param source track wbr".split(" "),
);

export interface UnbalancedTag {
  tag: string;
  kind: "unclosed" | "mismatched" | "stray-closing";
}

const TAG_RE = /<!--[\s\S]*?-->|<\/([a-zA-Z][a-zA-Z0-9-]*)\s*>|<([a-zA-Z][a-zA-Z0-9-]*)\b([^>]*)>/g;

/**
 * Void-element-aware tag-balance scanner (spec 080 research R7). Finds
 * unclosed elements, elements closed out of nesting order, and stray closing
 * tags. Comments are skipped; PHP regions are not special-cased (callers strip
 * the header when they need to ignore it).
 */
export function findUnbalancedTags(html: string): UnbalancedTag[] {
  const findings: UnbalancedTag[] = [];
  const stack: string[] = [];
  for (const m of html.matchAll(TAG_RE)) {
    if (m[1] !== undefined) {
      const name = m[1].toLowerCase();
      const idx = stack.lastIndexOf(name);
      if (idx === -1) findings.push({ tag: name, kind: "stray-closing" });
      else {
        for (let i = stack.length - 1; i > idx; i--) findings.push({ tag: stack[i]!, kind: "mismatched" });
        stack.length = idx;
      }
    } else if (m[2] !== undefined) {
      const name = m[2].toLowerCase();
      if (!VOID_ELEMENTS.has(name) && !/\/\s*$/.test(m[3] ?? "")) stack.push(name);
    }
  }
  for (const tag of stack) findings.push({ tag, kind: "unclosed" });
  return findings;
}
