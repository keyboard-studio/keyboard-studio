// Check 18.7 — KM_LINT_MANDATED_CHAR_MISSING (spec 084). Every character
// of the CLDR currency symbol for each tag region must be producible.
// No CLDR entry → assembly contextMissing (never a guessed mandate).

import { CLDR_TERRITORY_CURRENCY, regionSubtagOf, type KeyboardIR } from "@keyboard-studio/contracts";
import { checkPassed, failOne, kmnPath, type CheckResult } from "./_shared.js";
import { producedCharacters } from "./check-produced-set.js";

export interface MandatedCurrencyGap {
  region: string;
  currencyCode: string;
  symbol: string;
  missingChars: string[];
}

function regionsOf(tags: readonly string[]): string[] {
  const regions = new Set<string>();
  for (const tag of tags) {
    const region = regionSubtagOf(tag);
    if (region !== undefined) regions.add(region.toUpperCase());
  }
  return [...regions].sort();
}

/** Unmet mandates, one per region; no-CLDR regions skipped (see header). */
export function mandatedCurrencyGaps(ir: KeyboardIR, tags: readonly string[]): MandatedCurrencyGap[] {
  const produced = producedCharacters(ir);
  const gaps: MandatedCurrencyGap[] = [];
  for (const region of regionsOf(tags)) {
    const entry = CLDR_TERRITORY_CURRENCY[region];
    if (entry === undefined) continue;
    const missingChars = [...new Set([...entry.symbol])].filter((ch) => !produced.has(ch));
    if (missingChars.length > 0)
      gaps.push({ region, currencyCode: entry.currency, symbol: entry.symbol, missingChars });
  }
  return gaps;
}

/** 18.7 */
export function checkMandatedCurrencyChars(
  ir: KeyboardIR,
  tags: readonly string[],
  keyboardId: string,
): CheckResult {
  const gaps = mandatedCurrencyGaps(ir, tags);
  if (gaps.length === 0) {
    const regions = regionsOf(tags);
    return checkPassed("KM_LINT_MANDATED_CHAR_MISSING", [
      regions.length === 0
        ? "No region subtags in the tags: no currency mandate."
        : `All currency symbols producible for region(s): ${regions.join(", ")}.`,
    ]);
  }
  const detail = gaps
    .map((g) => `${g.region} (${g.currencyCode} "${g.symbol}": missing ${g.missingChars.join(", ")})`)
    .join("; ");
  return failOne({ code: "KM_LINT_MANDATED_CHAR_MISSING",
    file: kmnPath(keyboardId),
    message: `The keyboard cannot produce the mandated currency character(s) for its region(s): ${detail}.`,
    hint: "Add the currency symbol's characters to the keyboard's output (or correct the region subtag).",
  });
}
