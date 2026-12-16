import { describe, it, expect } from "vitest";
import { checkBodyParity } from "./check-11-9-body-parity.js";
import type { DocLintInput } from "@keyboard-studio/contracts";
import { withDocLintInput } from "./fixtures/clean.js";

function makeInput(members: DocLintInput["members"]) {
  return withDocLintInput({ members });
}

describe("checkBodyParity (11.9 KM_LINT_PHP_HTM_BODY_MISMATCH)", () => {
  it("passes when bodies are identical (welcome document vs help fragment)", () => {
    const members = {
      "welcome-htm": "<html><body><p>Welcome to Test</p></body></html>",
      "help-php": "<?php\n  $pagename = 'Test Help';\n?>\n<p>Welcome to Test</p>",
    };
    expect(checkBodyParity(makeInput(members)).findings).toEqual([]);
  });

  it("passes when the welcome page's Keyboard Layout section is the only difference", () => {
    const members = {
      "welcome-htm":
        '<html><body><p>Welcome to Test</p><h2>Keyboard Layout</h2><p><img src="a.svg"></p></body></html>',
      "help-php": "<p>Welcome to Test</p>",
    };
    expect(checkBodyParity(makeInput(members)).findings).toEqual([]);
  });

  it("passes on the US Basic shape: welcome title heading plus inline style attribute", () => {
    const members = {
      "welcome-htm":
        "<html><head><title>Start Using US Basic</title></head><body>" +
        "<h1>Start Using US Basic</h1>" +
        "<p>This keyboard is designed for the English language.</p></body></html>",
      "help-php":
        "<?php\n  $pagename = 'US Basic Help';\n  require_once('header.php');\n?>\n" +
        "<p style='margin: 16px 0 0 0'>This keyboard is designed for the English language.</p>",
    };
    expect(checkBodyParity(makeInput(members)).findings).toEqual([]);
  });

  it("still fires when a heading other than the welcome title differs", () => {
    const members = {
      "welcome-htm": "<html><body><h1>About this keyboard</h1><p>Hi</p></body></html>",
      "help-php": "<p>Hi</p>",
    };
    expect(checkBodyParity(makeInput(members)).findings).toHaveLength(1);
  });

  it("still fires when the Start Using title is on the help side", () => {
    const members = {
      "welcome-htm": "<html><body><p>Hi</p></body></html>",
      "help-php": "<h1>Start Using Test</h1><p>Hi</p>",
    };
    expect(checkBodyParity(makeInput(members)).findings).toHaveLength(1);
  });

  it("fires when the bodies genuinely differ", () => {
    const members = {
      "welcome-htm": "<html><body><p>Welcome to Test</p></body></html>",
      "help-php": "<p>Something totally different.</p>",
    };
    const findings = checkBodyParity(makeInput(members)).findings;    expect(findings).toHaveLength(1);
    expect(findings[0]?.code).toBe("KM_LINT_PHP_HTM_BODY_MISMATCH");
    expect(findings[0]?.location?.file).toBe("source/help/test_kbd.php");
  });

  it("returns [] when either member is absent", () => {
    expect(checkBodyParity(makeInput({ "welcome-htm": "<p>Hi</p>" })).findings).toEqual([]);
    expect(checkBodyParity(makeInput({ "help-php": "<p>Hi</p>" })).findings).toEqual([]);
  });

  it("ignores doctype declarations and HTML comments (non-rendering chrome)", () => {
    const members = {
      "welcome-htm":
        "<!DOCTYPE html><html><body><!-- a note --><p>Welcome to Test</p></body></html>",
      "help-php": "<p>Welcome to Test</p>",
    };
    expect(checkBodyParity(makeInput(members)).findings).toEqual([]);
  });

  it("treats .htm and .php sibling links as the same delivery container", () => {
    const members = {
      "welcome-htm":
        '<html><body><p>See <a href="layout-us-en.htm">all combinations</a>.</p></body></html>',
      "help-php":
        '<?php\n$pagename = "Test Help";\n?>\n<p>See <a href="layout-us-en.php">all combinations</a>.</p>',
    };
    expect(checkBodyParity(makeInput(members)).findings).toEqual([]);
  });

  it("still fires when .htm/.php link basenames differ", () => {
    const members = {
      "welcome-htm":
        '<html><body><a href="layout-us-en.htm">x</a></body></html>',
      "help-php": '<a href="layout-uk-en.php">x</a>',
    };
    expect(checkBodyParity(makeInput(members)).findings).toHaveLength(1);
  });
});
