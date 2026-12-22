import { describe, it, expect } from "vitest";
import {
  docMemberPath,
  parseHistoryEntries,
  extractHistoryPreamble,
  splitHistoryPreamble,
  compareVersions,
  parseReadmePlatforms,
  expandPlatforms,
  parsePagename,
  expectedPagename,
  extractDataStatesLayers,
  stripPhpHeader,
  stripKeyboardLayoutSection,
  normalizeDocBody,
  extractInlineStyles,
  arraysEqual,
  findUnbalancedTags,
} from "./_shared.js";

describe("docMemberPath", () => {
  it("maps every member id to its projected output path", () => {
    expect(docMemberPath("readme-md", "test_kbd")).toBe("README.md");
    expect(docMemberPath("history-md", "test_kbd")).toBe("HISTORY.md");
    expect(docMemberPath("license-md", "test_kbd")).toBe("LICENSE.md");
    expect(docMemberPath("readme-htm", "test_kbd")).toBe("source/readme.htm");
    expect(docMemberPath("welcome-htm", "test_kbd")).toBe("source/welcome/welcome.htm");
    expect(docMemberPath("help-php", "test_kbd")).toBe("source/help/test_kbd.php");
  });
});

describe("parseHistoryEntries", () => {
  it("parses a well-formed multi-entry HISTORY.md", () => {
    const text = "## 1.2 (2024-03-01)\n* Added shift layer.\n\n## 1.0 (2024-01-01)\n* Initial release.\n";
    const entries = parseHistoryEntries(text);
    expect(entries).toHaveLength(2);
    expect(entries[0]).toMatchObject({ version: "1.2", date: "2024-03-01", dateValid: true, bullets: ["Added shift layer."] });
    expect(entries[1]).toMatchObject({ version: "1.0", date: "2024-01-01", dateValid: true, bullets: ["Initial release."] });
  });

  it("accepts both * and - bullets", () => {
    const text = "## 1.0 (2024-01-01)\n- Initial release.\n* Second bullet.\n";
    const entries = parseHistoryEntries(text);
    expect(entries[0]?.bullets).toEqual(["Initial release.", "Second bullet."]);
  });

  it("parses setext/hyphen-underline headings (criteria.md §3.5 / corpus)", () => {
    const text =
      "1.1 (2019-02-02)\n---------------\n* Fixed something.\n\n1.0 (2018-01-01)\n---------------\n* Initial release.\n";
    const entries = parseHistoryEntries(text);
    expect(entries).toHaveLength(2);
    expect(entries[0]).toMatchObject({
      headingRaw: "1.1 (2019-02-02)",
      version: "1.1",
      date: "2019-02-02",
      dateValid: true,
      bullets: ["Fixed something."],
    });
    expect(entries[1]).toMatchObject({ version: "1.0", bullets: ["Initial release."] });
  });

  it("parses a mix of ATX and setext entries in one file", () => {
    const text =
      "## 1.2 (2024-03-01)\n* Tool adapt entry.\n\n1.0 (2020-01-01)\n---------------\n* Initial release.\n";
    const entries = parseHistoryEntries(text);
    expect(entries).toHaveLength(2);
    expect(entries[0]?.version).toBe("1.2");
    expect(entries[1]?.version).toBe("1.0");
  });

  it("ignores a leading title preamble — entries start at the first real heading", () => {
    const text =
      "# EuroLatin (SIL) Change History\n\n## 1.0 (2020-01-01)\n* Initial release.\n";
    const entries = parseHistoryEntries(text);
    expect(entries).toHaveLength(1);
    expect(entries[0]?.version).toBe("1.0");
  });

  it("flags a heading that doesn't match <version> (<date>)", () => {
    const entries = parseHistoryEntries("## Version 1.2\n* Added shift layer.\n");
    expect(entries[0]?.version).toBeNull();
  });

  it("flags a date that isn't YYYY-MM-DD", () => {
    const entries = parseHistoryEntries("## 1.0 (Jan 2024)\n* Initial release.\n");
    expect(entries[0]?.dateValid).toBe(false);
  });

  it("collects non-bullet body lines as stray lines", () => {
    const entries = parseHistoryEntries("## 1.0 (2024-01-01)\nInitial release, no bullet.\n");
    expect(entries[0]?.strayLines).toEqual(["Initial release, no bullet."]);
    expect(entries[0]?.bullets).toEqual([]);
  });

  it("returns [] for text with no ## or setext headings", () => {
    expect(parseHistoryEntries("no headings here\n")).toEqual([]);
  });

  it("parses setext (underline) style H2 headings", () => {
    const text = "1.2 (2024-03-01)\n-----------------\n* Added shift layer.\n\n1.0 (2024-01-01)\n-----------------\n* Initial release.\n";
    const entries = parseHistoryEntries(text);
    expect(entries).toHaveLength(2);
    expect(entries[0]).toMatchObject({ version: "1.2", date: "2024-03-01", bullets: ["Added shift layer."] });
    expect(entries[1]).toMatchObject({ version: "1.0", date: "2024-01-01", bullets: ["Initial release."] });
  });

  it("ignores an ATX H1 preamble title and parses entries below it", () => {
    const text = "# Change History\n\n## 1.0 (2024-01-01)\n* Initial release.\n";
    const entries = parseHistoryEntries(text);
    expect(entries).toHaveLength(1);
    expect(entries[0]?.version).toBe("1.0");
  });

  it("ignores a setext H1 preamble title and parses entries below it", () => {
    const text = "Change History\n==============\n\n1.0 (2024-01-01)\n-----------------\n* Initial release.\n";
    const entries = parseHistoryEntries(text);
    expect(entries).toHaveLength(1);
    expect(entries[0]?.version).toBe("1.0");
  });
});

describe("extractHistoryPreamble", () => {
  it("returns '' when there is no preamble", () => {
    expect(extractHistoryPreamble("## 1.0 (2024-01-01)\n* Initial release.\n")).toBe("");
  });

  it("extracts an ATX H1 preamble with trailing blank line", () => {
    const text = "# Change History\n\n## 1.0 (2024-01-01)\n* Initial release.\n";
    expect(extractHistoryPreamble(text)).toBe("# Change History\n\n");
  });

  it("extracts a setext H1 preamble", () => {
    const text = "Change History\n==============\n\n1.0 (2024-01-01)\n-----------------\n* Initial release.\n";
    expect(extractHistoryPreamble(text)).toBe("Change History\n==============\n\n");
  });

  it("returns '' for an empty string", () => {
    expect(extractHistoryPreamble("")).toBe("");
  });
});

describe("splitHistoryPreamble", () => {
  it("returns an empty preamble when the file starts with an entry", () => {
    const text = "## 1.0 (2024-01-01)\n* Initial release.\n";
    expect(splitHistoryPreamble(text)).toEqual({ preamble: "", rest: text });
  });

  it("keeps an ATX title above the first entry", () => {
    const text = "# Change History\n\n## 1.0 (2024-01-01)\n* Initial release.\n";
    const { preamble, rest } = splitHistoryPreamble(text);
    expect(preamble).toBe("# Change History\n");
    expect(rest).toBe("## 1.0 (2024-01-01)\n* Initial release.\n");
  });

  it("keeps a setext title above the first setext entry", () => {
    const text =
      "EuroLatin (SIL) Change History\n==============================\n\n1.0 (2020-01-01)\n---------------\n* Initial release.\n";
    const { preamble, rest } = splitHistoryPreamble(text);
    expect(preamble).toContain("EuroLatin (SIL) Change History");
    expect(preamble).toContain("==============================");
    expect(rest.startsWith("1.0 (2020-01-01)")).toBe(true);
  });
});

describe("compareVersions", () => {
  it("orders numeric segments numerically, not lexically", () => {
    expect(compareVersions("1.9", "1.10")).toBeLessThan(0);
    expect(compareVersions("1.10", "1.9")).toBeGreaterThan(0);
  });

  it("treats equal versions as equal", () => {
    expect(compareVersions("1.2", "1.2")).toBe(0);
  });

  it("treats a missing trailing segment as 0", () => {
    expect(compareVersions("1.2", "1.2.0")).toBe(0);
    expect(compareVersions("1.2.1", "1.2")).toBeGreaterThan(0);
  });
});

describe("parseReadmePlatforms", () => {
  it("parses the bullet list under '## Supported Platforms'", () => {
    const text = "# Foo\n\ndesc\n\n## Supported Platforms\n- windows\n- mac\n";
    expect(parseReadmePlatforms(text)).toEqual(["windows", "mac"]);
  });

  it("returns [] when the section is absent", () => {
    expect(parseReadmePlatforms("# Foo\n\ndesc\n")).toEqual([]);
  });

  it("stops at the next heading", () => {
    const text = "## Supported Platforms\n- windows\n\n## Links\n- ignored\n";
    expect(parseReadmePlatforms(text)).toEqual(["windows"]);
  });
});

describe("parseReadmePlatforms — corpus README shapes", () => {
  it("parses a setext heading with ' * ' bullets (sil_cameroon_qwerty)", () => {
    const text =
      "Links\n-----\n\n * Help: <x>\n\nSupported Platforms\n-------------------\n * Windows\n * MacOS\n * iOS\n\nOther\n=====\n * no\n";
    expect(parseReadmePlatforms(text)).toEqual(["Windows", "MacOS", "iOS"]);
  });

  it("reads every Supported Platforms section (inherited base + tool section)", () => {
    const text = "Supported Platforms\n---\n * Windows\n\nNew description.\n\n## Supported Platforms\n- any\n";
    expect(parseReadmePlatforms(text)).toEqual(["Windows", "any"]);
  });

  it("accepts any ATX heading level", () => {
    expect(parseReadmePlatforms("### Supported Platforms\n+ web\n")).toEqual(["web"]);
  });
});

describe("expandPlatforms", () => {
  it("expands `any` to every concrete platform", () => {
    expect(expandPlatforms(["any"]).size).toBe(8);
  });

  it("maps README display names onto the same platforms as the .kmn tokens", () => {
    expect(expandPlatforms(["Windows", "MacOS", "Linux", "Web", "Mobile Web", "iOS", "Android"])).toEqual(
      expandPlatforms(["any"]),
    );
    expect(expandPlatforms(["Android phone", "iPhone"])).toEqual(expandPlatforms(["mobile"]));
    expect(expandPlatforms(["Desktop devices"])).toEqual(expandPlatforms(["windows", "macosx", "linux"]));
  });

  it("keeps an unknown name as itself so it still surfaces", () => {
    expect([...expandPlatforms(["Chromebook"])]).toEqual(["chromebook"]);
  });
});

describe("normalizeDocBody — document chrome", () => {
  it("drops the whole <head> and any <style> block, so a full welcome page equals its help fragment", () => {
    const welcome =
      '<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>T</title>' +
      '<link rel="stylesheet" href="kb.css"><style>p{color:red}</style></head><body><p>Body</p></body></html>';
    const help = "<?php\n  $pagename = 'T';\n  require_once('header.php');\n?>\n<style>p{color:red}</style>\n<p>Body</p>\n";
    expect(normalizeDocBody(welcome)).toBe(normalizeDocBody(help));
  });
});

describe("normalizeDocBody — inline style attributes", () => {
  it("ignores quoted and unquoted style attributes, whatever their values", () => {
    const welcome = "<html><body><p>This keyboard is designed for English.</p></body></html>";
    const help =
      "<p style='margin: 16px 0 0 0'>This keyboard is designed for English.</p>" +
      '<p style="color: red">More.</p><p style=text-align:left;>Even more.</p>';
    const welcomeMore =
      "<html><body><p>This keyboard is designed for English.</p><p>More.</p><p>Even more.</p></body></html>";
    expect(normalizeDocBody(welcomeMore)).toBe(normalizeDocBody(help));
    expect(normalizeDocBody(welcome)).not.toBe(normalizeDocBody(help));
  });

  it("keeps data-style attributes and style= mentions in text or other values", () => {
    expect(normalizeDocBody('<p data-style="a">Hi</p>')).not.toBe(
      normalizeDocBody('<p data-style="b">Hi</p>'),
    );
    expect(normalizeDocBody('<p>Write style="color:red" like this.</p>')).toContain(
      'style="color:red"',
    );
    expect(normalizeDocBody(`<p title=" style='x' ">Hi</p>`)).toContain("style='x'");
  });

  it("handles a quoted style value containing > and a self-closing tag", () => {
    expect(normalizeDocBody(`<p style="content:'>'">Hi</p>`)).toBe(normalizeDocBody("<p>Hi</p>"));
    expect(normalizeDocBody("<br style=clear:both/><p>Hi</p>")).toBe(
      normalizeDocBody("<br/><p>Hi</p>"),
    );
  });
});

describe("normalizeDocBody — welcome title heading", () => {
  const help = "<p>This keyboard is designed for English.</p>";

  it("ignores a leading Start Using title only when welcomeTitle is set", () => {
    const welcome =
      "<html><head><title>Start Using US Basic</title></head><body>" +
      "<h1>Start Using US Basic</h1><p>This keyboard is designed for English.</p></body></html>";
    expect(normalizeDocBody(welcome, { welcomeTitle: true })).toBe(normalizeDocBody(help));
    expect(normalizeDocBody(welcome)).not.toBe(normalizeDocBody(help));
  });

  it("tolerates case, heading attributes, and nested inline markup", () => {
    const welcome =
      '<h1 class="title">Start using the <em>Test</em> keyboard</h1>' +
      "<p>This keyboard is designed for English.</p>";
    expect(normalizeDocBody(welcome, { welcomeTitle: true })).toBe(normalizeDocBody(help));
  });

  it("keeps other headings, other levels, and mid-document titles", () => {
    for (const welcome of [
      "<h1>About this keyboard</h1><p>This keyboard is designed for English.</p>",
      "<h2>Start Using US Basic</h2><p>This keyboard is designed for English.</p>",
      "<p>Intro.</p><h1>Start Using US Basic</h1><p>This keyboard is designed for English.</p>",
      "<h1>Start Using</h1><p>This keyboard is designed for English.</p>",
    ]) {
      expect(normalizeDocBody(welcome, { welcomeTitle: true })).not.toBe(normalizeDocBody(help));
    }
  });
});

describe("parsePagename / expectedPagename", () => {
  it("parses $pagename, unescaping PHP single-quote escapes", () => {
    const php = "<?php\n  $pagename = 'Foo\\'s Keyboard Help';\n  $pagetitle = $pagename;\n?>\n";
    expect(parsePagename(php)).toBe("Foo's Keyboard Help");
  });

  it("returns null when $pagename is absent", () => {
    expect(parsePagename("<html></html>")).toBeNull();
  });

  it("appends 'Keyboard Help' when the display name doesn't already end in Keyboard", () => {
    expect(expectedPagename("Dagbani")).toBe("Dagbani Keyboard Help");
  });

  it("appends only 'Help' when the display name already ends in Keyboard (case-insensitive)", () => {
    expect(expectedPagename("Foo Keyboard")).toBe("Foo Keyboard Help");
    expect(expectedPagename("Foo keyboard")).toBe("Foo keyboard Help");
  });
});

describe("extractDataStatesLayers", () => {
  it("splits a comma-separated data-states value", () => {
    expect(extractDataStatesLayers('<span data-states="default,shift">')).toEqual(["default", "shift"]);
  });

  it("returns [] when data-states is absent", () => {
    expect(extractDataStatesLayers("<span>")).toEqual([]);
  });

  it("dedupes across multiple attributes", () => {
    const html = '<span data-states="default"></span><span data-states="default,shift"></span>';
    expect(extractDataStatesLayers(html)).toEqual(["default", "shift"]);
  });
});

describe("stripPhpHeader / stripKeyboardLayoutSection / normalizeDocBody", () => {
  it("strips a leading <?php ... ?> block", () => {
    const text = "<?php\n  $pagename = 'X';\n?>\n<html><body><p>Hi</p></body></html>";
    expect(stripPhpHeader(text)).toBe("<html><body><p>Hi</p></body></html>");
  });

  it("is a no-op when there is no PHP header", () => {
    const text = "<html><body><p>Hi</p></body></html>";
    expect(stripPhpHeader(text)).toBe(text);
  });

  it("strips the Keyboard Layout section", () => {
    const text = '<html><body><p>Hi</p><h2>Keyboard Layout</h2><p><img src="a.svg"></p></body></html>';
    expect(stripKeyboardLayoutSection(text)).toBe("<html><body><p>Hi</p></body></html>");
  });

  it("normalizes surrounding-whitespace differences to the same body", () => {
    const a = "<html><body><p>Hi</p></body></html>";
    const b = "  <html><body><p>Hi</p></body></html>  \n";
    expect(normalizeDocBody(a)).toBe(normalizeDocBody(b));
  });

  it("strips html/body wrappers so welcome.htm and fresh help.php bodies compare equal", () => {
    const welcome = "<html><body><p>Welcome to Test</p></body></html>";
    const helpFrag = "<p>Welcome to Test</p>";
    expect(normalizeDocBody(welcome)).toBe(normalizeDocBody(helpFrag));
  });

  it("treats a full welcome document and a help body fragment as the same body", () => {
    const welcome = "<html><body><p>Hi</p></body></html>";
    const help = "<?php\n  $pagename = 'X';\n?>\n<p>Hi</p>";
    expect(normalizeDocBody(welcome)).toBe(normalizeDocBody(help));
  });
});

describe("extractInlineStyles / arraysEqual", () => {
  it("extracts style attribute values in document order", () => {
    const html = '<p style="color:red">a</p><p style="color:blue">b</p>';
    expect(extractInlineStyles(html)).toEqual(["color:red", "color:blue"]);
  });

  it("extracts <style> block contents, whitespace stripped", () => {
    const html = "<style>p { color: red; }</style>";
    expect(extractInlineStyles(html)).toEqual(["p{color:red;}"]);
  });

  it("reads a help page's $pagestyle heredoc as the same CSS a <style> block holds", () => {
    const php = "<?php\n  $pagename = 'X Keyboard Help';\n  $pagestyle = <<<'END'\np { color: red; }\nEND;\n  require_once('header.php');\n?>";
    const welcome = "<style>p { color: red; }</style>";
    expect(extractInlineStyles(php)).toEqual(extractInlineStyles(welcome));
  });

  it("strips non-rendering whitespace differences", () => {
    expect(extractInlineStyles('<p style="color:  red">a</p>')).toEqual(["color:red"]);
  });

  it("extracts unquoted style values, so 11.10 sees what 11.9 strips", () => {
    expect(extractInlineStyles("<p style=text-align:left;>a</p>")).toEqual(["text-align:left;"]);
    expect(extractInlineStyles("<br style=clear:both/>")).toEqual(["clear:both"]);
  });

  it("does not extract data-style attributes", () => {
    expect(extractInlineStyles('<p data-style="color:red">a</p>')).toEqual([]);
  });

  it("arraysEqual compares by value", () => {
    expect(arraysEqual(["a", "b"], ["a", "b"])).toBe(true);
    expect(arraysEqual(["a"], ["a", "b"])).toBe(false);
    expect(arraysEqual(["a"], ["b"])).toBe(false);
  });
});

describe("findUnbalancedTags", () => {
  it("finds nothing wrong with well-formed HTML", () => {
    expect(findUnbalancedTags("<html><body><p>Hi</p></body></html>")).toEqual([]);
  });

  it("does not require a closing tag for void elements", () => {
    expect(findUnbalancedTags("<p>Hi<br><img src=\"a.png\"></p>")).toEqual([]);
  });

  it("does not flag a self-closed element", () => {
    expect(findUnbalancedTags('<svg><path d="M0 0"/></svg>')).toEqual([]);
  });

  it("flags an unclosed element", () => {
    const findings = findUnbalancedTags("<html><body><p>Hi</body></html>");
    expect(findings).toEqual([{ tag: "p", kind: "mismatched" }]);
  });

  it("flags a stray closing tag with no matching open tag", () => {
    const findings = findUnbalancedTags("<p>Hi</p></p>");
    expect(findings).toContainEqual({ tag: "p", kind: "stray-closing" });
  });

  it("flags an element left open at end of document", () => {
    const findings = findUnbalancedTags("<html><body><p>Hi");
    const tags = findings.map((f) => f.tag).sort();
    expect(tags).toEqual(["body", "html", "p"]);
  });
});
