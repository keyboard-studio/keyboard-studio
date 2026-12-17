// Shared helpers for the checks/docs/* (spec 080 US7 / FR-019) documentation
// checks — internal to this directory.
//
// These checks work over the plain rendered/current text of the six shipped
// documentation members (`DocLintInput.members`, contracts `doc-members.ts`
// §7), never the VFS or a parsed DOM: keyboard-lint stays contracts-only
// (dep-cruiser rule `lint-not-to-engine`) and node-clean (no DOM APIs). The
// 11.5 criterion text says "in-browser check via DOMParser" — this package
// implements the same *fact* (unbalanced/unclosed HTML elements) with a small
// dependency-free tag-balance scanner instead, a deliberate deviation from
// the criterion's suggested mechanism (spec 080 research R7). It binds the
// fact checked, not the API.

// ---------------------------------------------------------------------------
// Member paths
// ---------------------------------------------------------------------------

// The member -> projected-path rule is the contracts package's `docMemberPath`
// (one copy shared with the engine's tier derivation); re-exported for the
// check modules and the barrel.
export { docMemberPath } from "@keyboard-studio/contracts";


// ---------------------------------------------------------------------------
// HISTORY.md parsing (3.3, 3.4, 3.5, 3.6/7.1, 3.7)
// ---------------------------------------------------------------------------

/**
 * One parsed HISTORY.md entry. Accepts both styles the corpus uses:
 *
 * - ATX: `## <version> (<date>)` (what the tool's own generators emit)
 * - setext: a `<version> (<date>)` line underlined with hyphens (criteria.md
 *   §3.5 / many inherited bases, e.g. `basic_kbdfr`)
 *
 * `version`/`date` are `null` when the heading text doesn't match the
 * `<version> (<date>)` shape at all. Leading title / "Change History"
 * preamble text is not an entry — see {@link splitHistoryPreamble}.
 */
export interface HistoryEntry {
  /** Heading text without the ATX `## ` marker or setext underline, e.g. "1.2 (2024-03-01)". */  headingRaw: string;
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
const HISTORY_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const BULLET_RE = /^[*-]\s+(.*)$/;
/** Setext underline: a run of hyphens only (criteria.md §3.5). */
const SETEXT_UNDERLINE_RE = /^-{3,}\s*$/;

/**
 * Indexes of entry-heading lines in a HISTORY.md line array, in file order.
 * ATX `## …` and setext (`<version> (<date>)` + `---` underline) both count;
 * a `# ` title, an `===` underline, or a non-version setext line does not.
 */
function historyEntryHeadingIndexes(lines: readonly string[]): number[] {
  const headingIdxs: number[] = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? "";
    if (/^##\s+/.test(line)) {
      headingIdxs.push(i);
      continue;
    }
    // Setext entry: a `<version> (<date>)` line underlined with hyphens.
    // Non-version setext titles (e.g. "Change History\n-------") stay preamble.
    const trimmed = line.trim();
    if (
      trimmed !== "" &&
      ENTRY_HEADING_RE.test(trimmed) &&
      i + 1 < lines.length &&
      SETEXT_UNDERLINE_RE.test(lines[i + 1] ?? "")
    ) {
      headingIdxs.push(i);
    }
  }
  return headingIdxs;
}

/**
 * Split a HISTORY.md into the leading preamble (title / "Change History"
 * block before the first entry) and the remainder starting at the first
 * entry heading. Used by the lint parser and by `renderHistoryMd` so a new
 * entry lands *below* an inherited title rather than above it.
 */
export function splitHistoryPreamble(text: string): { preamble: string; rest: string } {
  if (text === "") return { preamble: "", rest: "" };
  const lines = text.split(/\r\n|\r|\n/);
  const headingIdxs = historyEntryHeadingIndexes(lines);
  if (headingIdxs.length === 0) {
    // No entries — the whole file is preamble (or empty body).
    return { preamble: text, rest: "" };
  }
  const first = headingIdxs[0]!;
  if (first === 0) return { preamble: "", rest: text };

  // Rejoin with `\n` so callers don't have to care which newline the base used;
  // the rest keeps the original slice of `text` from the first heading onward
  // when the input was `\n`-separated. For mixed `\r\n` inputs, rebuild both
  // halves from the split lines so indexes stay aligned.
  const nl = text.includes("\r\n") ? "\r\n" : text.includes("\r") ? "\r" : "\n";
  const preamble = lines.slice(0, first).join(nl);
  const rest = lines.slice(first).join(nl);
  // Preserve a trailing newline on preamble only when the original had content
  // between preamble and the first entry (so re-join with `\n\n` stays tidy).
  return {
    preamble: preamble.endsWith(nl) || preamble === "" ? preamble : preamble,
    rest,
  };
}

/**
 * True when `line` is a setext-style H1 underline (two or more equals signs).
 */
function isSetextH1Underline(line: string): boolean {
  return /^={2,}\s*$/.test(line);
}

/**
 * Extract the preamble prefix from a HISTORY.md text: any leading ATX H1
 * (`# …`) line(s) or a setext H1 title block (`Title\n======\n`), together
 * with any blank lines that follow them, before the first entry heading.
 * Returns the preamble substring (may be `""`).
 */
export function extractHistoryPreamble(text: string): string {
  const lines = text.split(/\r\n|\r|\n/);
  let end = 0;
  let i = 0;

  // Skip leading blank lines
  while (i < lines.length && (lines[i] ?? "").trim() === "") i++;

  if (i >= lines.length) return "";

  const firstLine = lines[i] ?? "";

  // ATX H1
  if (/^#\s+/.test(firstLine)) {
    i++;
    // Consume trailing blank lines
    while (i < lines.length && (lines[i] ?? "").trim() === "") i++;
    end = i;
  }
  // Setext H1: text line followed by === underline
  else if (
    i + 1 < lines.length &&
    isSetextH1Underline(lines[i + 1] ?? "") &&
    firstLine.trim() !== ""
  ) {
    i += 2;
    // Consume trailing blank lines
    while (i < lines.length && (lines[i] ?? "").trim() === "") i++;
    end = i;
  }

  if (end === 0) return "";

  // Reconstruct the preamble from the first `end` lines, preserving line endings.
  // We normalise to \n since we split on all three styles.
  return lines.slice(0, end).join("\n") + "\n";
}

/** Parse a HISTORY.md text into its entries, in file order (top first). */
export function parseHistoryEntries(text: string): HistoryEntry[] {
  const lines = text.split(/\r\n|\r|\n/);
  const headingIdxs = historyEntryHeadingIndexes(lines);
  const entries: HistoryEntry[] = [];
  for (let h = 0; h < headingIdxs.length; h++) {
    const start = headingIdxs[h]!;
    const rawLine = lines[start] ?? "";

    let headingRaw: string;
    let bodyStart: number;

    if (/^##\s+/.test(rawLine)) {
      // ATX H2
      headingRaw = rawLine.replace(/^##\s+/, "").trim();
      bodyStart = start + 1;
    } else {
      // Setext H2: the text IS the heading; skip the underline line too
      headingRaw = rawLine.trim();
      bodyStart = start + 2;
    }

    const end = h + 1 < headingIdxs.length ? headingIdxs[h + 1]! : lines.length;
    const m = ENTRY_HEADING_RE.exec(headingRaw);
    const version = m ? (m[1] ?? null) : null;
    const date = m ? (m[2] ?? "").trim() : null;
    const dateValid = date !== null && HISTORY_DATE_RE.test(date);

    const bullets: string[] = [];
    const strayLines: string[] = [];
    for (let i = bodyStart; i < end; i++) {
      const line = (lines[i] ?? "").trim();
      if (line === "") continue;
      // Skip the setext underline if a caller handed us overlapping ranges.
      if (SETEXT_UNDERLINE_RE.test(line)) continue;
      const bm = BULLET_RE.exec(line);
      if (bm) {
        bullets.push((bm[1] ?? "").trim());
      } else {
        strayLines.push(line);
      }
    }

    entries.push({ headingRaw, version, date, dateValid, bullets, strayLines });
  }
  return entries;
}

/**
 * Compare two version strings by dot-separated segment: numeric segments
 * compare numerically, non-numeric segments compare lexically. Good enough
 * for the `<major>.<minor>[.<patch>]` versions HISTORY.md and `.kmn` files
 * use; not a full semver implementation.
 */
export function compareVersions(a: string, b: string): number {
  const pa = a.split(".");
  const pb = b.split(".");
  const len = Math.max(pa.length, pb.length);
  for (let i = 0; i < len; i++) {
    const sa = pa[i] ?? "0";
    const sb = pb[i] ?? "0";
    const na = Number(sa);
    const nb = Number(sb);
    if (Number.isNaN(na) || Number.isNaN(nb)) {
      if (sa !== sb) return sa < sb ? -1 : 1;
      continue;
    }
    if (na !== nb) return na - nb;
  }
  return 0;
}

// ---------------------------------------------------------------------------
// README.md "Supported Platforms" parsing (5.7)
// ---------------------------------------------------------------------------

const README_PLATFORMS_TITLE_RE = /^supported platforms$/i;
const README_ATX_HEADING_RE = /^#{1,6}\s+(.*?)\s*#*$/;
const README_SETEXT_UNDERLINE_RE = /^(?:=+|-+)$/;
const README_BULLET_RE = /^[-*+]\s+(.*)$/;

/**
 * Parse the "Supported Platforms" bullet list(s) out of a README.md: the run
 * of `-`/`*`/`+` bullets under each such heading, ending at the next heading
 * or end of file. Headings may be ATX (`## Supported Platforms`, what
 * `renderReadmeMd` writes) or setext (the title underlined with `---`, what
 * most of the corpus writes). An inherited base README with the tool's own
 * section appended below it has two such sections; both are read. `[]` when
 * the section is absent.
 */
export function parseReadmePlatforms(readmeMdText: string): string[] {
  const lines = readmeMdText.split(/\r\n|\r|\n/).map((l) => l.trim());
  const platforms: string[] = [];
  let inSection = false;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? "";
    const atx = README_ATX_HEADING_RE.exec(line);
    if (atx) {
      inSection = README_PLATFORMS_TITLE_RE.test(atx[1] ?? "");
      continue;
    }
    const bullet = README_BULLET_RE.exec(line);
    if (line !== "" && bullet === null && README_SETEXT_UNDERLINE_RE.test(lines[i + 1] ?? "")) {
      inSection = README_PLATFORMS_TITLE_RE.test(line);
      i++; // the underline
      continue;
    }
    if (inSection && bullet) platforms.push((bullet[1] ?? "").trim());
  }
  return platforms;
}

/** The concrete platforms a Keyman `&TARGETS` value can name. */
const ALL_PLATFORMS = [
  "windows",
  "macosx",
  "linux",
  "web",
  "iphone",
  "ipad",
  "androidphone",
  "androidtablet",
] as const;

/**
 * Keyman `&TARGETS` tokens and the display names READMEs use for them, each
 * mapped to the concrete platforms it covers. `any`, `desktop`, `mobile` and
 * `tablet` are the compiler's composite targets; the rest are the corpus's
 * README spellings ("MacOS", "iOS", "Android phone", "Mobile devices", ...).
 * Keys are lowercased with spaces and hyphens removed.
 */
const PLATFORM_ALIASES: Readonly<Record<string, readonly string[]>> = {
  any: ALL_PLATFORMS,
  all: ALL_PLATFORMS,
  allplatforms: ALL_PLATFORMS,
  windows: ["windows"],
  macosx: ["macosx"],
  macos: ["macosx"],
  mac: ["macosx"],
  osx: ["macosx"],
  linux: ["linux"],
  web: ["web"],
  mobileweb: ["web"],
  desktopweb: ["web"],
  keymanweb: ["web"],
  iphone: ["iphone"],
  ipad: ["ipad"],
  ios: ["iphone", "ipad"],
  androidphone: ["androidphone"],
  androidtablet: ["androidtablet"],
  android: ["androidphone", "androidtablet"],
  desktop: ["windows", "macosx", "linux"],
  desktopdevices: ["windows", "macosx", "linux"],
  mobile: ["iphone", "androidphone"],
  mobiledevices: ["iphone", "androidphone"],
  tablet: ["ipad", "androidtablet"],
  tablets: ["ipad", "androidtablet"],
  tabletdevices: ["ipad", "androidtablet"],
};

/**
 * Expand `&TARGETS` tokens or README platform names to the set of concrete
 * platforms they cover, so `any` in the `.kmn` and "Windows, macOS, Linux,
 * Web, iOS, Android" in the README compare equal. A name with no known
 * meaning is kept as itself (lowercased), so it still surfaces as a mismatch.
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

// ---------------------------------------------------------------------------
// $pagename parsing / formatting (11.7)
// ---------------------------------------------------------------------------

/** Reverse `phpSingleQuoteEscape` (engine `escapeHtml.ts`): `\\` then `\'`. */
function phpSingleQuoteUnescape(s: string): string {
  let out = "";
  for (let i = 0; i < s.length; i++) {
    const ch = s[i]!;
    if (ch === "\\" && i + 1 < s.length) {
      const next = s[i + 1]!;
      if (next === "\\" || next === "'") {
        out += next;
        i++;
        continue;
      }
    }
    out += ch;
  }
  return out;
}

/** Parse the `$pagename = '...'` assignment out of a help.php text, or `null` if absent. */
export function parsePagename(phpText: string): string | null {
  const m = /\$pagename\s*=\s*'((?:\\.|[^'\\])*)'/.exec(phpText);
  if (!m) return null;
  return phpSingleQuoteUnescape(m[1] ?? "");
}

/**
 * The expected `$pagename` value for a display name (contracts/help-header.md,
 * criterion 11.7): "<Display Name> Keyboard Help", or "<Display Name> Help"
 * when the display name already ends with the word "Keyboard". Mirrors
 * `packageDocs.ts`'s `helpSitePageName` in the engine package — duplicated
 * here because keyboard-lint cannot import the engine (`lint-not-to-engine`);
 * the help-header contract is the source of truth both converge on.
 */
export function expectedPagename(displayName: string): string {
  const name = displayName.replace(/\s+/g, " ").trim();
  return /\bkeyboard$/i.test(name) ? `${name} Help` : `${name} Keyboard Help`;
}

// ---------------------------------------------------------------------------
// data-states parsing (11.6)
// ---------------------------------------------------------------------------

const DATA_STATES_RE = /\bdata-states\s*=\s*"([^"]*)"|\bdata-states\s*=\s*'([^']*)'/gi;

/** Every layer id named across all `data-states="..."` attributes, deduped, in document order. */
export function extractDataStatesLayers(html: string): string[] {
  const layers: string[] = [];
  const seen = new Set<string>();
  let m: RegExpExecArray | null;
  DATA_STATES_RE.lastIndex = 0;
  while ((m = DATA_STATES_RE.exec(html)) !== null) {
    const raw = m[1] ?? m[2] ?? "";
    for (const part of raw.split(/[,\s]+/)) {
      const name = part.trim();
      if (name !== "" && !seen.has(name)) {
        seen.add(name);
        layers.push(name);
      }
    }
  }
  return layers;
}

// ---------------------------------------------------------------------------
// Body normalization (11.9) and inline-style extraction (11.10)
// ---------------------------------------------------------------------------

const KEYBOARD_LAYOUT_SECTION_RE = /<h2>Keyboard Layout<\/h2>[\s\S]*?(?=<h2>|<\/body>|$)/i;

/** Strip a leading `<?php ... ?>` header block (the help-site header, spec 080 FR-003). */
export function stripPhpHeader(text: string): string {
  return text.replace(/^\s*<\?php[\s\S]*?\?>\s*/, "");
}

/** Strip the welcome-only "Keyboard Layout" section (spec 080 FR-004) so welcome/help bodies compare fairly. */
export function stripKeyboardLayoutSection(html: string): string {
  return html.replace(KEYBOARD_LAYOUT_SECTION_RE, "");
}

function collapseWhitespace(s: string): string {
  return s.replace(/\s+/g, " ").trim();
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
  const text = collapseWhitespace(
    (m[1] ?? "").replace(/<[^>]*>/g, " ").replace(/&(?:nbsp|#160|#xa0);/gi, " "),
  );
  return /^start using\s+\S/i.test(text) ? body.slice(m[0].length) : body;
}

/**
 * Normalize a welcome/help body for the 11.9 parity comparison: strip the PHP
 * header (help-only), the document chrome — `<html>`/`<body>` tags and the
 * whole `<head>` (welcome always; older help pages sometimes) — any `<style>`
 * block and inline `style` attributes (11.10 compares those), and the
 * "Keyboard Layout" section (welcome-only), then collapse whitespace so
 * formatting differences don't register as content differences (criterion
 * 11.9 wording). With `welcomeTitle`, also strip the welcome page's leading
 * `Start Using <name>` title heading; the help side never passes it, so a
 * title heading there still registers as a body difference.
 */
export function normalizeDocBody(
  html: string,
  options?: { welcomeTitle?: boolean },
): string {
  let body = stripKeyboardLayoutSection(stripPhpHeader(html));
  // Drop document chrome so a criteria-compliant help fragment (no
  // </body></html>) still compares equal to a full welcome.htm document.
  // The doctype declaration and HTML comments are non-rendering chrome in
  // the same sense, so they compare equal too. The whole `<head>` goes, not
  // just its tags: its title/meta/link are document chrome a help fragment
  // never carries (the site's header.php owns them). `<style>` blocks are
  // dropped wherever they sit — style parity is check 11.10's comparison,
  // not this one's.
  body = body
    .replace(/<!DOCTYPE[^>]*>/gi, "")
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<head\b[^>]*>[\s\S]*?<\/head>/gi, "")
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, "")
    .replace(/<\/?(?:html|head|body)\b[^>]*>/gi, "");
  if (options?.welcomeTitle === true) body = stripWelcomeTitleHeading(body);
  body = stripInlineStyleAttributes(body);
  // Sibling documentation links name the same logical page in different
  // delivery containers: the welcome page links its `.htm` companions
  // while the help page links the `.php` twins. Normalize the extension so
  // the parity check compares the link target, not the container.
  body = body.replace(/\.(?:htm|php)(?=["'#])/gi, ".page");
  return collapseWhitespace(body);
}

// Quoted or unquoted `style` attribute values. The `(?<![-\w])` guard keeps
// `data-style=` out; the unquoted arm keeps 11.10 seeing every value 11.9
// strips, so an unquoted style divergence is still compared somewhere.
const STYLE_ATTR_RE =
  /(?<![-\w])style\s*=\s*"([^"]*)"|(?<![-\w])style\s*=\s*'([^']*)'|(?<![-\w])style\s*=\s*([^\s>"']+)/gi;
const STYLE_BLOCK_RE = /<style\b[^>]*>([\s\S]*?)<\/style>/gi;
// A help page's styles live in its PHP header as raw CSS:
// `$pagestyle = <<<END ... END;` (heredoc or nowdoc).
const PAGESTYLE_RE = /\$pagestyle\s*=\s*<<<\s*'?(\w+)'?\s*\n([\s\S]*?)\n\s*\1\s*;/g;

/**
 * Strip whitespace entirely rather than collapsing it to one space: unlike
 * HTML body text, CSS whitespace never separates otherwise-adjacent tokens
 * (`color:red` and `color: red` render identically), so "modulo non-rendering
 * whitespace" (criterion 11.10) means whitespace-insensitive, not just
 * run-collapsed.
 */
function stripAllWhitespace(s: string): string {
  return s.replace(/\s+/g, "");
}

/**
 * Every inline style declaration in a document, in document order: `style`
 * attribute values (quoted or unquoted), then `<style>...</style>` block
 * contents, then a help page's `$pagestyle` heredoc (raw CSS the site header
 * wraps), each with whitespace stripped entirely (criterion 11.10: "identical
 * modulo non-rendering whitespace").
 */
export function extractInlineStyles(html: string): string[] {
  const styles: string[] = [];
  let m: RegExpExecArray | null;
  STYLE_ATTR_RE.lastIndex = 0;
  while ((m = STYLE_ATTR_RE.exec(html)) !== null) {
    // An unquoted value on a self-closing tag captures the trailing `/`.
    const unquoted = m[3]?.replace(/\/$/, "");
    styles.push(stripAllWhitespace(m[1] ?? m[2] ?? unquoted ?? ""));
  }
  STYLE_BLOCK_RE.lastIndex = 0;
  while ((m = STYLE_BLOCK_RE.exec(html)) !== null) {
    styles.push(stripAllWhitespace(m[1] ?? ""));
  }
  PAGESTYLE_RE.lastIndex = 0;
  while ((m = PAGESTYLE_RE.exec(html)) !== null) {
    styles.push(stripAllWhitespace(m[2] ?? ""));
  }
  return styles;
}

/** Array equality by value (used to compare extracted style lists). */
export function arraysEqual(a: readonly string[], b: readonly string[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

// ---------------------------------------------------------------------------
// Tag-balance scanner (11.5) — the DOMParser deviation, see module header.
// ---------------------------------------------------------------------------

/** HTML void elements: never pushed onto the open-tag stack (no closing tag expected). */
export const VOID_ELEMENTS: ReadonlySet<string> = new Set([
  "area",
  "base",
  "br",
  "col",
  "embed",
  "hr",
  "img",
  "input",
  "link",
  "meta",
  "param",
  "source",
  "track",
  "wbr",
]);

export interface UnbalancedTag {
  tag: string;
  kind: "unclosed" | "mismatched" | "stray-closing";
}

const TAG_RE = /<!--[\s\S]*?-->|<\/([a-zA-Z][a-zA-Z0-9-]*)\s*>|<([a-zA-Z][a-zA-Z0-9-]*)\b([^>]*)>/g;

/**
 * A dependency-free, void-element-aware tag-balance scanner (spec 080
 * research R7 — see module header for why this replaces DOMParser). Finds
 * unclosed elements, elements closed out of nesting order, and stray closing
 * tags with no matching open tag. Comments are skipped; PHP `<?php ... ?>`
 * regions are not special-cased (the header is stripped by callers that need
 * to ignore it).
 */
export function findUnbalancedTags(html: string): UnbalancedTag[] {
  const findings: UnbalancedTag[] = [];
  const stack: string[] = [];
  let m: RegExpExecArray | null;
  TAG_RE.lastIndex = 0;
  while ((m = TAG_RE.exec(html)) !== null) {
    const closingName = m[1];
    const openingName = m[2];
    const attrs = m[3] ?? "";
    if (closingName !== undefined) {
      const name = closingName.toLowerCase();
      const idx = stack.lastIndexOf(name);
      if (idx === -1) {
        findings.push({ tag: name, kind: "stray-closing" });
      } else {
        for (let i = stack.length - 1; i > idx; i--) {
          findings.push({ tag: stack[i]!, kind: "mismatched" });
        }
        stack.length = idx;
      }
    } else if (openingName !== undefined) {
      const name = openingName.toLowerCase();
      const selfClosed = /\/\s*$/.test(attrs);
      if (!VOID_ELEMENTS.has(name) && !selfClosed) {
        stack.push(name);
      }
    }
  }
  for (const tag of stack) {
    findings.push({ tag, kind: "unclosed" });
  }
  return findings;
}
