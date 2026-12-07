// Regression lock for the main-CI reader-regression failure on the matchTail
// goldens: the deadkey fixture patterns must emit only KMN the .kmn reader
// accepts AND real kmc-kmn compiles.
//
// Root cause: the latin_deadkey_acute_single fixture (and its sibling
// latin_deadkey_chained_two_tier) emitted a "restore on miss" fallback of the
// form `deadkey(accent) + notany(dk_bases) > 'x' context(2)`. That line is
// invalid Keyman twice over — notany() is not allowed in the keystroke part
// of a rule, and context(2) is out of range there because context(N) counts
// only the context left of `+`. The reader grammar rejects it for the same
// reason (KeystrokeElementRule has no notany alternative), so every golden
// containing it failed the reader-regression corpus test. The fix replaces
// the fallback with the production pattern's explicit space escape
// (`deadkey(accent) + [K_SPACE] > 'x'`).
//
// Note the two halves fail at different gates: kmc reports ONLY the
// context(2) half — KM0205F, surfaced as `KM_ERROR_KMCMP_5251167`
// ("context() statement has offset out of range") — and surfaces no separate
// KM02014 for the notany(). The notany() half is covered by the reader
// rejection in the first negative-control test below, not by a kmc code.
//
// Both patterns are checked here so a future fallback-shaped edit to either
// fails here first, instead of in main CI via the goldens. Slot values are
// the corpus test's matchTail set for the acute fixture and the yaml defaults
// for the chained one (whose shipped firstTriggerKey default is K_BKQUOTE).

import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parse as parseYaml } from "yaml";
import { latinDeadkeyAcuteSingle } from "@keyboard-studio/contracts/fixtures";
import { createVirtualFS } from "@keyboard-studio/contracts";
import { lowerDetailed } from "../codec/lower.js";
import { compile } from "../compiler/index.js";
import { substituteSlots } from "./substitute.js";

const here = dirname(fileURLToPath(import.meta.url));

const ACUTE_SLOTS = {
  triggerKey: "K_QUOTE",
  accentChar: "́",
  baseLetters: "aeiou",
  accentedForms: "áéíóú",
};

const HEADER = [
  "store(&VERSION) '14.0'",
  "store(&TARGETS) 'any'",
  "store(&KEYBOARDVERSION) '1.0'",
  "store(&NAME) 'fragment-check'",
];

function asKeyboard(id: string, body: string): string {
  return [...HEADER, body, ""].join("\n");
}

interface FragmentCase {
  name: string;
  fragment: string;
  slotValues: Record<string, string>;
  /** Extra lines between the header and the fragment (begin/group). */
  prefix: string;
}

function chainedCase(): FragmentCase {
  const yaml = parseYaml(
    readFileSync(
      resolve(here, "../../../contracts/data/patterns/latin_deadkey_chained_two_tier.yaml"),
      "utf8",
    ),
  ) as { kmnFragment: string; questions: Array<{ id: string; default?: string }> };
  const slotValues: Record<string, string> = {};
  for (const q of yaml.questions) {
    if (typeof q.default === "string") slotValues[q.id] = q.default;
  }
  return {
    name: "latin_deadkey_chained_two_tier",
    fragment: yaml.kmnFragment,
    slotValues,
    prefix: "begin Unicode > use(main)\ngroup(main) using keys",
  };
}

const cases: FragmentCase[] = [
  {
    name: latinDeadkeyAcuteSingle.id,
    fragment: latinDeadkeyAcuteSingle.kmnFragment,
    slotValues: ACUTE_SLOTS,
    // The acute fragment declares its own groups; only begin is needed.
    prefix: "begin Unicode > use(main)",
  },
  chainedCase(),
];

describe("deadkey fixture fragments emit reader-accepted, compilable KMN", () => {
  it.each(cases)("($name) every substituted line is accepted by the reader", ({ fragment, slotValues, prefix }) => {
    const { text } = substituteSlots(fragment, slotValues);
    const kmn = asKeyboard("fragment-check", `${prefix}\n${text}`);
    const { rejectedLines } = lowerDetailed(kmn, "kbd");
    expect(rejectedLines).toEqual([]);
  });

  it.each(cases)("($name) the substituted fragment compiles under kmc-kmn", async ({ name, fragment, slotValues, prefix }) => {
    const { text } = substituteSlots(fragment, slotValues);
    const kmn = asKeyboard("fragment-check", `${prefix}\n${text}`);
    const vfs = createVirtualFS([{ path: "source/fragment-check.kmn", content: kmn, isBinary: false }]);
    const result = await compile(vfs, "fragment-check");
    const blocking = result.diagnostics.filter((d) => d.severity === "error" || d.severity === "fatal");
    expect(blocking, `${name}: kmc errors`).toEqual([]);
    expect(result.artifacts.some((a) => a.filename.endsWith(".kmx")), `${name}: no .kmx artifact`).toBe(true);
  }, 30_000);
});

// Negative control for the cycle-1 fix: the OLD acute fragment, with the
// restore-on-miss fallback line, must fail BOTH gates the positive cases
// above pass. The old fragment text is derived from the shipped fixture by
// swapping the space-escape rule back to the removed fallback line, so it
// tracks the shipped fragment; the guard below fails loudly if the shipped
// fragment drifts and the swap no longer applies, instead of silently
// testing the new fragment.
const OLD_FALLBACK_LINE = "deadkey(accent) + notany(dk_bases) > '{{accentChar}}' context(2)";
const SPACE_ESCAPE_LINE = "deadkey(accent) + [K_SPACE] > '{{accentChar}}'";

function oldFallbackKeyboard(): string {
  const fragment = latinDeadkeyAcuteSingle.kmnFragment;
  if (!fragment.includes(SPACE_ESCAPE_LINE)) {
    throw new Error("negative control: shipped acute fragment no longer has the space-escape line; update the control");
  }
  const oldFragment = fragment.replace(SPACE_ESCAPE_LINE, OLD_FALLBACK_LINE);
  const { text } = substituteSlots(oldFragment, ACUTE_SLOTS);
  return asKeyboard("fragment-check", `begin Unicode > use(main)\n${text}`);
}

describe("old notany() fallback fragment (negative control)", () => {
  it("is rejected by the reader, on exactly the fallback line", () => {
    const kmn = oldFallbackKeyboard();
    // The rule line itself, not the comment lines above it that also name
    // notany(): the rule is the only line with `notany(...) >`.
    const notanyLine = kmn.split("\n").findIndex((line) => line.includes("notany(dk_bases) >")) + 1;
    expect(notanyLine).toBeGreaterThan(0);
    const { rejectedLines } = lowerDetailed(kmn, "kbd");
    expect(rejectedLines).toContain(notanyLine);
  });

  it("fails kmc compile with exactly KM0205F (5251167), no KM02014", async () => {
    const vfs = createVirtualFS([{ path: "source/fragment-check.kmn", content: oldFallbackKeyboard(), isBinary: false }]);
    const result = await compile(vfs, "fragment-check");
    const blocking = result.diagnostics.filter((d) => d.severity === "error" || d.severity === "fatal");
    // kmc surfaces only the context(2) half as KM0205F; the notany() half
    // gets no separate KM02014 — it is covered by the reader rejection above.
    expect(blocking.map((d) => d.code)).toEqual(["KM_ERROR_KMCMP_5251167"]);
  }, 30_000);
});
