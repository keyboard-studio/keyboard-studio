// Checks 4.1b / 4.5b / 4.6b / 5.2b / 5.3b / 5.5b / 5.6b / 6.6b / 7.11b /

import { checkFailed as failed, checkPassed as pass, criteriaFinding as finding, mergeResults, type CheckResult } from
  "./_shared.js";

const fail = (f: Parameters<typeof finding>[0]): CheckResult => failed(f.code, [finding(f)]);

export interface TextContentFacts {
  keyboardId: string;
  licenseMd?: string;
  kmn?: string;
  kps?: string;
  readmeMd?: string;
  readmeHtm?: string;
  welcomeHtm?: string;
  welcomePath?: string;
  php?: string;
  phpPath?: string;
  primaryBcp47?: string;
}

const COPYRIGHT_YEAR = /copyright[^\n]{0,80}\d{4}/i;
// 4.5 syntax: Copyright (C)/\u00a9 <year> <holder> (shape is what 4.5 pins).
const COPYRIGHT_SYNTAX =
  /copyright\s+(?:\(c\)|\u00a9)\s+\d{4}(?:\s*-\s*\d{4})?\s+\S/i;
const VERSION_LIKE = /\b\d+\.\d+(?:\.\d+)?\b/;
const KMN_AUTHOR_STORE = /store\s*\(\s*&author\b/i;
const HTML_LANG = /<html[^>]*\blang\s*=\s*["']([^"']+)["']/i;
const PHP_OPEN = /<\?php/i;
// PHP header: $pagename + require_once('header.php'), or a /* Name: */ block.
const PHP_HEADER_BLOCK = /<\?php[\s\S]*?\/\*[\s\S]*?Name\s*:/i;
const PHP_PAGENAME = /\$pagename\s*=\s*['"]/;
const PHP_REQUIRE_HEADER = /require(?:_once)?\s*\(?\s*['"][^'"]*header\.php['"]/i;

/** 1-based line of character offset `index` in `text`. */
function lineOfIndex(text: string, index: number): number {
  return text.slice(0, index).split("\n").length;
}

/** First line matching `re` in `text`: trimmed text for evidence plus its 1-based line. */
function firstMatchingLine(text: string, re: RegExp): { text: string; line: number } | undefined {
  const lines = text.split("\n");
  const idx = lines.findIndex((l) => re.test(l));
  return idx < 0 ? undefined : { text: lines[idx]!.trim(), line: idx + 1 };
}
const found = (h: { text: string } | undefined): string => (h ? ` Found: "${h.text}"` : "");
const phpPathOf = (f: TextContentFacts): string => f.phpPath ?? "source/help/" + f.keyboardId + ".php";
type Doc = [string, string | undefined];
const docsOf = (f: TextContentFacts, php = false): Doc[] => [
  ["README.md", f.readmeMd], ["source/readme.htm", f.readmeHtm],
  [f.welcomePath ?? "source/welcome.htm", f.welcomeHtm],
  ...(php ? [[f.phpPath ?? "help .php", f.php] as Doc] : []),
];

/** 4.1b — LICENSE.md has no copyright statement with year(s). */
export function checkCopyrightAbsent(facts: TextContentFacts): CheckResult {
  const code = "KM_LINT_COPYRIGHT_ABSENT";
  if (facts.licenseMd === undefined)
    return pass(code, ["No LICENSE.md to check."]);
  const hit = firstMatchingLine(facts.licenseMd, COPYRIGHT_YEAR);
  if (hit !== undefined)
    return pass(code, ["File: LICENSE.md", `Found: "${hit.text}"`]);
  return fail({
    code: "KM_LINT_COPYRIGHT_ABSENT", file: "LICENSE.md",
    message: "LICENSE.md has no copyright statement with year(s).",
    hint: "Add a copyright line with year(s) to LICENSE.md.",
  });
}

/** 4.5b — the LICENSE.md copyright line does not follow the */
export function checkCopyrightSyntax(facts: TextContentFacts): CheckResult {
  const code = "KM_LINT_COPYRIGHT_SYNTAX";
  if (facts.licenseMd === undefined)
    return pass(code, ["No LICENSE.md to check."]);
  if (!COPYRIGHT_YEAR.test(facts.licenseMd))
    return pass(code, ["No copyright line in LICENSE.md (absence is 4.1b's check)."]);
  const hit = firstMatchingLine(facts.licenseMd, COPYRIGHT_YEAR);
  if (COPYRIGHT_SYNTAX.test(facts.licenseMd))
    return pass(code, hit ? ["File: LICENSE.md", `Found: "${hit.text}"`] : []);
  return fail({
    code: "KM_LINT_COPYRIGHT_SYNTAX", file: "LICENSE.md", ...(hit ? { line: hit.line } : {}), message:
        "The LICENSE.md copyright line does not follow the `Copyright (C) <year> <holder>` (or `Copyright \u00a9 <year> <holder>`) syntax." +
        found(hit),
    hint: "Rewrite the copyright line as `Copyright (C) <year> <holder>` or `Copyright \u00a9 <year> <holder>`.",
  });
}

/** 4.6b — a copyright year is embedded in the .kmn or .kps copyright */
export function checkCopyrightYearEmbedded(facts: TextContentFacts): CheckResult {
  const code = "KM_LINT_COPYRIGHT_YEAR_EMBEDDED";
  if (facts.kmn === undefined && facts.kps === undefined)
    return pass(code, ["No .kmn or .kps to check."]);
  const hits: string[] = [];
  let offending: string | undefined;
  let offendingLine: number | undefined;
  let offendingInKmn = false;
  if (facts.kmn !== undefined && COPYRIGHT_YEAR.test(facts.kmn)) {
    hits.push("the .kmn");
    const hit = firstMatchingLine(facts.kmn, COPYRIGHT_YEAR);
    offending ??= hit?.text;
    offendingLine ??= hit?.line;
    offendingInKmn = true;
  }
  if (facts.kps !== undefined) {
    const copyrightEl = /<Copyright[^>]*>([^<]*)<\/Copyright>/i.exec(facts.kps);
    if (copyrightEl !== null && /\d{4}/.test(copyrightEl[1] ?? "")) {
      hits.push("the .kps");
      offending ??= copyrightEl[0].trim();
      offendingLine ??= lineOfIndex(facts.kps, copyrightEl.index);
    }
  }
  if (hits.length === 0)
    return pass(code, ["No copyright year in .kmn or .kps."]);
  return fail({
    code: "KM_LINT_COPYRIGHT_YEAR_EMBEDDED", file: offendingInKmn
        ? `source/${facts.keyboardId}.kmn`
        : facts.kps !== undefined
          ? "package"
          : "source", ...(offendingLine !== undefined ? { line: offendingLine } : {}),
    message: `A copyright year is embedded in ${hits.join(" and ")} copyright strings.` +
        (offending ? ` Found: "${offending}"` : ""),
    hint: "Remove the year from the .kmn/.kps copyright strings — years live in LICENSE.md and HISTORY.md.",
  });
}

/** 5.2b -- a version number is embedded in README.md, readme.htm, */
const NOT_VISIBLE_TEXT =
  /<style[\s\S]*?<\/style\s*>|<script[\s\S]*?<\/script\s*>|<\?php[\s\S]*?\?>|<!--[\s\S]*?-->|<[^>]*>|https?:\/\/\S+|\bwww\.\S+|\b10\.\d{4,9}\/\S+/gi;
const blankInvisible = (t: string): string => t.replace(NOT_VISIBLE_TEXT, (m) => m.replace(/[^\n]/g, " "));

export function checkVersionInDocs(facts: TextContentFacts): CheckResult {
  const code = "KM_LINT_VERSION_IN_DOCS";
  const docs = docsOf(facts, true);
  const hits = docs.filter( ([, text]) => text !== undefined && VERSION_LIKE.test(blankInvisible(text)));
  const present = docs.filter(([, t]) => t !== undefined).map(([n]) => n);
  if (hits.length === 0) {
    if (present.length === 0)
      return pass(code, ["No documentation files to check."]);
    return pass(code, [`Checked: ${present.join(", ")}.`]);
  }
  const original = hits[0]![1]!;
  const visible = blankInvisible(original);
  const versionMatch = visible.match(VERSION_LIKE);
  const version = versionMatch ? versionMatch[0] : "";
  const lineIdx = visible.split("\n").findIndex((l) => VERSION_LIKE.test(l));
  const fullLine = lineIdx >= 0 ? original.split("\n")[lineIdx]?.trim() : undefined;
  return fail({
    code: "KM_LINT_VERSION_IN_DOCS", file: hits[0]![0], ...(lineIdx >= 0 ? { line: lineIdx + 1 } : {}), message:
        `A version number is embedded in ${hits.map(([n]) => n).join(", ")} — versions go stale in docs.` +
        (version ? ` Found: "${version}"` : "") + (fullLine ? `\nLine: "${fullLine}"` : ""),
    hint: "Remove the hardcoded version from the documentation; the package version is the single source of truth.",
  });
}

/** 5.3b — a copyright year/statement is in README.md, readme.htm, or welcome.htm. */
export function checkCopyrightInDocs(facts: TextContentFacts): CheckResult {
  const code = "KM_LINT_COPYRIGHT_IN_DOCS";
  const docs = docsOf(facts);
  const hits = docs.filter( ([, text]) => text !== undefined && COPYRIGHT_YEAR.test(text));
  if (hits.length === 0) {
    if (docs.every(([, t]) => t === undefined))
      return pass(code, ["No documentation files to check."]);
    return pass(code, ["No copyright statement in the documentation."]);
  }
  const hit = firstMatchingLine(hits[0]![1]!, COPYRIGHT_YEAR);
  return fail({
    code: "KM_LINT_COPYRIGHT_IN_DOCS", file: hits[0]![0], ...(hit ? { line: hit.line } : {}), message:
        `A copyright statement is embedded in ${hits.map(([n]) => n).join(", ")}.` +
        found(hit),
    hint: "Remove the copyright statement from the documentation — it belongs in LICENSE.md.",
  });
}

const readmeLink = (facts: TextContentFacts, urls: string[], f: Parameters<typeof finding>[0]): CheckResult => {
  if (facts.readmeMd === undefined) return pass(f.code, ["No README.md to check."]);
  const lowered = facts.readmeMd.toLowerCase();
  const foundUrl = urls.find((u) => lowered.includes(u));
  return foundUrl ? pass(f.code, ["File: README.md", `Found: ${foundUrl}`]) : fail(f);
};

/** 5.5b — README.md does not link to https://keyman.com/keyboards/<id>. */
export function checkReadmeKeymanLinkAbsent(facts: TextContentFacts): CheckResult {
  return readmeLink(facts, [`https://keyman.com/keyboards/${facts.keyboardId}`.toLowerCase()], {
    code: "KM_LINT_README_KEYMAN_LINK_ABSENT", file: "README.md",
    message: `README.md does not link to https://keyman.com/keyboards/${facts.keyboardId}.`,
    hint: `Add a link to https://keyman.com/keyboards/${facts.keyboardId} in README.md.` });
}

/** 5.6b — README.md does not link to http(s)://help.keyman.com/keyboard/<id>. */
export function checkReadmeHelpLinkAbsent(facts: TextContentFacts): CheckResult {
  const id = facts.keyboardId.toLowerCase();
  // https listed first: it is the preferred evidence when both appear.
  return readmeLink(facts, [`https://help.keyman.com/keyboard/${id}`, `http://help.keyman.com/keyboard/${id}`], {
    code: "KM_LINT_README_HELP_LINK_ABSENT", file: "README.md",
    message: `README.md does not link to http://help.keyman.com/keyboard/${facts.keyboardId}.`,
    hint: `Add a link to http://help.keyman.com/keyboard/${facts.keyboardId} in README.md.` });
}

/** 6.6b -- the welcome.htm `<html lang>` matches neither the keyboard's */
export function checkWelcomeLangMismatch(facts: TextContentFacts): CheckResult {
  const code = "KM_LINT_WELCOME_LANG_MISMATCH";
  if (facts.welcomeHtm === undefined)
    return pass(code, ["No welcome.htm to check."]);
  if (facts.primaryBcp47 === undefined)
    return pass(code, ["Primary BCP47 tag unknown."]);
  const m = HTML_LANG.exec(facts.welcomeHtm);
  const lang = (m?.[1] ?? "").trim().toLowerCase();
  const welcomeFile = facts.welcomePath ?? "source/welcome.htm";
  if (lang === facts.primaryBcp47.toLowerCase())
    return pass(code, [`File: ${welcomeFile}`,
      `welcome.htm <html lang="${m?.[1]}"> matches "${facts.primaryBcp47}".`]);
  if (lang === "en" || lang.startsWith("en-"))
    return pass(code, [`File: ${welcomeFile}`,
      `welcome.htm <html lang="${m?.[1]}"> is English, which is accepted.`]);
  return fail({
    code: "KM_LINT_WELCOME_LANG_MISMATCH", file: welcomeFile,
      ...(m ? { line: lineOfIndex(facts.welcomeHtm, m.index) } : {}), message: lang === ""
          ? "welcome.htm has no <html lang> attribute."
          : `welcome.htm <html lang="${m?.[1]}"> does not match the keyboard's primary BCP47 tag "${facts.primaryBcp47}".`,
    hint: `Set <html lang="${facts.primaryBcp47}"> (or lang="en" for an English page) in welcome.htm.`,
  });
}

/** 7.11b — the author name is in a .kmn Author store (it belongs in the .kps). */
export function checkAuthorInKmn(facts: TextContentFacts): CheckResult {
  const code = "KM_LINT_AUTHOR_IN_KMN";
  if (facts.kmn === undefined)
    return pass(code, ["No .kmn to check."]);
  if (!KMN_AUTHOR_STORE.test(facts.kmn))
    return pass(code, ["No store(&Author) in the .kmn."]);
  const hit = firstMatchingLine(facts.kmn, KMN_AUTHOR_STORE);
  return fail({
    code: "KM_LINT_AUTHOR_IN_KMN", file: `source/${facts.keyboardId}.kmn`,
      ...(hit ? { line: hit.line } : {}), message:
        "The author name is in a .kmn Author store — it belongs in the .kps." + found(hit),
    hint: "Remove the store(&Author) from the .kmn; set the author in the .kps Info tab.",
  });
}

/** 11.1b — the help .php is absent, or present without a proper PHP */
export function checkPhpHeaderBad(facts: TextContentFacts): CheckResult {
  const code = "KM_LINT_PHP_HEADER_BAD";
  const phpFile = phpPathOf(facts);
  if (facts.php === undefined) {
    return fail({
    code: "KM_LINT_PHP_HEADER_BAD", file: phpFile, message: "No <name>.php help file found.", hint:
          "Add source/help/" + facts.keyboardId + ".php with the standard PHP header.",
  });
  }
  // Strip BOM first.
  const text = facts.php.replace(/^\ufeff/, "");
  const hasHeader =
    PHP_HEADER_BLOCK.test(text) || (PHP_PAGENAME.test(text) && PHP_REQUIRE_HEADER.test(text));
  if (PHP_OPEN.test(text) && hasHeader)
    return pass(code, [`File: ${phpFile}`, `Found: ${phpFile} with PHP header.`]);
  const firstLine = text.split("\n")[0]?.trim();
  const openLine = firstMatchingLine(text, PHP_OPEN)?.line ?? 1;
  return fail({
    code: "KM_LINT_PHP_HEADER_BAD", file: phpFile, line: openLine, message:
        "The help .php does not have the proper PHP header." + (firstLine ? ` First line: "${firstLine}"` : ""),
    hint: "Start the .php with <?php, set $pagename, and require_once('header.php') (or use a /* Name: ... */ header block).",
  });
}

/** 11.3b — style information (<style> tags) is outside the PHP header block. */
export function checkPhpStyleOutside(facts: TextContentFacts): CheckResult {
  const code = "KM_LINT_PHP_STYLE_OUTSIDE";
  if (facts.php === undefined)
    return pass(code, ["No .php file to check."]);
  const phpFile = phpPathOf(facts);
  const closeIdx = facts.php.indexOf("?>");
  const outside = closeIdx >= 0 ? facts.php.slice(closeIdx + 2) : facts.php;
  if (!/<style[\s>]/i.test(outside))
    return pass(code, [`File: ${phpFile}`, "No <style> outside the PHP header block."]);
  const hit = firstMatchingLine(outside, /<style[\s>]/i);
  return fail({
    code: "KM_LINT_PHP_STYLE_OUTSIDE", file: phpFile,
    message: "Style information (<style>) is outside the PHP header block." + found(hit),
    hint: "Move style information inside the PHP header block (the $pagestyle variable).",
  });
}

/** 11.4b — the help .php contains closing </body> or </html> tags. */
export function checkPhpClosingTags(facts: TextContentFacts): CheckResult {
  const code = "KM_LINT_PHP_CLOSING_TAGS";
  if (facts.php === undefined)
    return pass(code, ["No .php file to check."]);
  const phpFile = phpPathOf(facts);
  if (!/<\/(body|html)\s*>/i.test(facts.php))
    return pass(code, [`File: ${phpFile}`, "No closing </body> or </html> tags."]);
  const hit = firstMatchingLine(facts.php, /<\/(body|html)\s*>/i);
  return fail({
    code: "KM_LINT_PHP_CLOSING_TAGS", file: phpFile, ...(hit ? { line: hit.line } : {}), message:
        "The help .php contains closing </body> or </html> tags." + found(hit),
    hint: "Remove the closing </body> / </html> tags — the site template supplies them.",
  });
}

/** Run all twelve text-content checks over one judged text set. */
export function checkTextContent(facts: TextContentFacts): ReturnType<typeof mergeResults> {
  return mergeResults(checkCopyrightAbsent(facts), checkCopyrightSyntax(facts), checkCopyrightYearEmbedded(facts),
    checkVersionInDocs(facts), checkCopyrightInDocs(facts),
    checkReadmeKeymanLinkAbsent(facts), checkReadmeHelpLinkAbsent(facts),
    checkWelcomeLangMismatch(facts), checkAuthorInKmn(facts), checkPhpHeaderBad(facts), checkPhpStyleOutside(facts),
    checkPhpClosingTags(facts));
}

/** The twelve text-content twin codes, for the assembly's contextMissing. */
export const TEXT_CONTENT_CODES = ["KM_LINT_COPYRIGHT_ABSENT",
  "KM_LINT_COPYRIGHT_SYNTAX", "KM_LINT_COPYRIGHT_YEAR_EMBEDDED",
  "KM_LINT_VERSION_IN_DOCS", "KM_LINT_COPYRIGHT_IN_DOCS",
  "KM_LINT_README_KEYMAN_LINK_ABSENT", "KM_LINT_README_HELP_LINK_ABSENT",
  "KM_LINT_WELCOME_LANG_MISMATCH", "KM_LINT_AUTHOR_IN_KMN", "KM_LINT_PHP_STYLE_OUTSIDE", "KM_LINT_PHP_CLOSING_TAGS",
] as const;
