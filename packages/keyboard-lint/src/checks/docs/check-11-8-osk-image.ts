// Check 11.8 — KM_LINT_PHP_OSK_IMAGE_UNCONSTRAINED
// Criteria ("11.8-php-osk-image-constrained"): "OSK graphics either use
// Keyman-generated form or custom images have width constraints." The
// generated form (empty data-states placeholder divs) has no <img> at all,
// so every <img> is custom and needs a width constraint: a `width`
// attribute, inline `width:`/`max-width:`, or a bundled-CSS rule matching it
// (class, `img`, or `*`) setting width/max-width. Height alone does not count.

import type { DocLintInput } from "@keyboard-studio/contracts";
import { docFail, docMemberPath, passedFile, pluralS } from "./_shared.js";
import { checkPassed, type CheckResult } from "../criteria/_shared.js";

const WIDTH_DECL_RE = /(?:^|;)\s*(?:max-)?width\s*:/i;

interface ImgTag { src: string; classes: string[]; constrained: boolean }

function parseImgTags(text: string): ImgTag[] {
  return [...text.matchAll(/<img\b[^>]*>/gi)].map((m) => {
    const attrs = new Map(
      [...m[0].matchAll(/([a-zA-Z-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)].map(
        (a) => [a[1]!.toLowerCase(), a[2] ?? a[3] ?? ""] as const,
      ),
    );
    return {
      src: attrs.get("src") ?? "",
      classes: (attrs.get("class") ?? "").split(/\s+/).filter(Boolean),
      constrained: attrs.has("width") || WIDTH_DECL_RE.test(attrs.get("style") ?? ""),
    };
  });
}

/** A stylesheet constrains images matching `classes` (selector + width decl). */
function cssConstrains(cssTexts: readonly string[], classes: string[]): boolean {
  return cssTexts.some((css) =>
    // Strip comments so commented-out widths do not count.
    [...css.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/([^{}]+)\{([^{}]*)\}/g)].some(
      (rule) =>
        WIDTH_DECL_RE.test(rule[2] ?? "") &&
        (rule[1] ?? "").split(",").some((rawSel) => {
          const sel = rawSel.trim();
          return (
            sel === "img" || sel === "*" ||
            classes.some((c) => sel === `.${c}` || sel.endsWith(`.${c}`) ||
              sel.includes(`.${c} `) || sel.includes(`.${c}:`))
          );
        }),
    ),
  );
}

/** Every custom image in the help page carries a width constraint. */
export function checkOskImageConstrained(input: DocLintInput): CheckResult {
  const code = "KM_LINT_PHP_OSK_IMAGE_UNCONSTRAINED";
  const text = input.members["help-php"];
  if (text === undefined) return checkPassed(code, ["No help.php to check."]);
  const path = docMemberPath("help-php", input.keyboardId);
  const tags = parseImgTags(text);
  if (tags.length === 0) return passedFile(code, path, "No custom images — nothing to constrain.");
  const unconstrained = tags.filter((t) => !t.constrained && !cssConstrains(input.cssTexts ?? [], t.classes));
  if (unconstrained.length === 0)
    return passedFile(code, path, `All ${tags.length} image${pluralS(tags.length)} width-constrained.`);
  const named = unconstrained.map((t) => (t.src !== "" ? `"${t.src}"` : "an image with no src")).join(", ");
  return docFail(code, {
    code: "KM_LINT_PHP_OSK_IMAGE_UNCONSTRAINED", file: path,
    message: `${path} uses custom image(s) with no width constraint: ${named}.`,
    hint: "Give each custom image a width (a width attribute, an inline style, or a CSS class rule " +
      "in the bundled stylesheet) " +
      "so it cannot overflow the help page.",
  });
}
