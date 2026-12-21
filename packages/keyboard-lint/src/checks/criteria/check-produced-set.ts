// Checks 13.1 / 13.4 / 7.12 / 7.14 — produced-output character scans

import type { KeyboardIR } from "@keyboard-studio/contracts";
import { buildProducedSet, storeItemText } from "@keyboard-studio/contracts";
import type { CriteriaPlacement } from "@keyboard-studio/contracts";
import { checkFailed as failed, checkPassed as pass, type CheckResult, criteriaFinding as finding, kmnPath } from
  "./_shared.js";

const fail = (f: Parameters<typeof finding>[0]): CheckResult => failed(f.code, [finding(f)]);

export interface ProducedRanges {
  pua: string[];
  mathLatinLookalikes: string[];
}

const formatCp = (cp: number): string => `U+${cp.toString(16).toUpperCase().padStart(4, "0")}`;

/** Scan the produced set once for every range the encoding checks need. */
export function scanProducedRanges(ir: KeyboardIR): ProducedRanges {
  const pua = new Set<number>();
  const math = new Set<number>();
  for (const glyph of buildProducedSet(ir)) {
    for (const ch of glyph) {
      const cp = ch.codePointAt(0)!;
      if (cp >= 0xe000 && cp <= 0xf8ff) pua.add(cp);
      if (cp >= 0x1d400 && cp <= 0x1d7ff) math.add(cp);
    }
  }
  const sorted = (s: Set<number>): string[] => [...s].sort((a, b) => a - b).map(formatCp);
  return { pua: sorted(pua), mathLatinLookalikes: sorted(math) };
}

/** Every distinct character the keyboard can produce, as a set of */
export function producedCharacters(ir: KeyboardIR): ReadonlySet<string> {
  return new Set([...buildProducedSet(ir)].flatMap((glyph) => [...glyph]));
}

// 13.1/7.12 twins: same condition, own code/message/hint per row.
const puaPlacement = (placement: CriteriaPlacement, ranges: ProducedRanges,
  f: Parameters<typeof finding>[0]): CheckResult =>
  ranges.pua.length === 0 ? pass(f.code, ["No PUA codepoints in the produced output."])
  : placement === "experimental" ? pass(f.code, [`In experimental/; PUA codepoints: ${ranges.pua.join(", ")}.`])
  : fail(f);

/** 13.1 — PUA output outside experimental/ → finding. Authored */
export function checkPuaPlacement(ir: KeyboardIR,
  placement: CriteriaPlacement, ranges: ProducedRanges = scanProducedRanges(ir)): CheckResult {
  return puaPlacement(placement, ranges, {
    code: "KM_LINT_PUA_KEYBOARD_PLACEMENT", file: kmnPath(ir.header.keyboardId),
    message: `The keyboard outputs Private Use Area codepoint(s) ${ranges.pua.join(", ")} but is not in the experimental/ folder.`,
    hint: "Keyboards using PUA codepoints belong in experimental/, or the output should use assigned Unicode codepoints.",
  });
}

/** 7.12 — the source-review twin of 13.1: PUA output outside */
export function checkPuaNotInExperimental(ir: KeyboardIR,
  placement: CriteriaPlacement, ranges: ProducedRanges = scanProducedRanges(ir)): CheckResult {
  return puaPlacement(placement, ranges, {
    code: "KM_LINT_PUA_NOT_IN_EXPERIMENTAL", file: kmnPath(ir.header.keyboardId),
    message: `The keyboard outputs Private Use Area codepoint(s) ${ranges.pua.join(", ")}, so it belongs in experimental/ rather than release/.`,
    hint: "Move the keyboard to experimental/, or replace the PUA output with assigned Unicode codepoints.",
  });
}

/** The &DISPLAYMAP reference as a single string, when the .kmn declares one. */
export function displayMapReference(ir: KeyboardIR): string | undefined {
  for (const store of ir.stores) {
    if (!store.isSystem || store.name.toUpperCase() !== "DISPLAYMAP") continue;
    const value = store.items
      .map((item) => storeItemText(item))
      .join("")
      .trim();
    if (value !== "") return value;
  }
  for (const body of ir.header.storeDirectives) {
    const m = /&?DISPLAYMAP\b[^'"]*['"]([^'"]+)['"]/i.exec(body);
    if (m?.[1]) return m[1].trim();
  }
  return undefined;
}

/** 7.14 — the keyboard produces PUA output AND bundles a font, but the */
export function checkPuaFontDisplayMap(ir: KeyboardIR,
  input: { hasBundledFont: boolean }, ranges: ProducedRanges = scanProducedRanges(ir)): CheckResult {
  const code = "KM_LINT_PUA_FONT_NO_DISPLAYMAP";
  if (ranges.pua.length === 0)
    return pass(code, ["No PUA codepoints in the produced output."]);
  if (!input.hasBundledFont)
    return pass(code, ["No bundled font."]);
  const displayMap = displayMapReference(ir);
  if (displayMap !== undefined)
    return pass(code, [`Found: store(&DISPLAYMAP) -> ${displayMap}.`]);
  return fail({
    code: "KM_LINT_PUA_FONT_NO_DISPLAYMAP", file: kmnPath(ir.header.keyboardId),
    message: `The keyboard outputs Private Use Area codepoint(s) ${ranges.pua.join(", ")} and bundles a font, but the .kmn declares no store(&DISPLAYMAP).`,
    hint: "Add a store(&DISPLAYMAP) referencing the display-map file so the PUA glyphs render with the bundled font.",
  });
}

/** 13.4 — any mathematical Latin look-alike in the output → finding. */
export function checkMathLatinLookalikes(ir: KeyboardIR,
  ranges: ProducedRanges = scanProducedRanges(ir)): CheckResult {
  const code = "KM_LINT_MATH_LATIN_LOOKALIKE";
  if (ranges.mathLatinLookalikes.length === 0)
    return pass(code, ["No mathematical Latin look-alikes in the produced output."]);
  return fail({
    code: "KM_LINT_MATH_LATIN_LOOKALIKE", file: kmnPath(ir.header.keyboardId),
    message: `The keyboard outputs mathematical Latin look-alike character(s): ${ranges.mathLatinLookalikes.join(", ")}.`,
    hint: "Output the regular Latin letters instead of mathematical alphanumeric characters.",
  });
}
