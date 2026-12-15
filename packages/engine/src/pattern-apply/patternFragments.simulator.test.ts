/**
 * Deadkey pattern fragments, compiled and simulated on the real engine
 * (issue #3058).
 *
 * The latin_deadkey_acute_single fragment used to dispatch through a second
 * keys group (`match > use(deadkeys)` + `group(deadkeys) using keys`): the
 * arming keystroke was re-processed there, the double-press rule self-fired,
 * and trigger+A yielded combining-acute + "a" instead of "á" — while its
 * notany() fallback was not valid KMN in the keystroke part of a rule at all
 * (the main-CI build red). The chained two-tier sibling carried the same
 * invalid notany() fallbacks.
 *
 * This suite pins the redesigned single-group dispatch: each fragment is
 * slot-filled from its question defaults, wrapped in a minimal keyboard,
 * compiled with kmc, and every authored test vector is simulated through
 * KeymanWeb. A vector that disagrees with the engine fails here, not in a
 * shipped keyboard.
 */

import { describe, expect, it } from "vitest";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createVirtualFS } from "@keyboard-studio/contracts";
import type { Pattern, SimKeyInput } from "@keyboard-studio/contracts";
import { latinDeadkeyAcuteSingle } from "@keyboard-studio/contracts/fixtures";
import { compile } from "../compiler/index.js";
import { loadPatterns } from "../pattern-library/index.js";
import { simulate } from "../simulator/index.js";
import { substituteSlots } from "./substitute.js";
import { applyAssignments } from "./applyAssignments.js";

const __dir = dirname(fileURLToPath(import.meta.url));
const CONTRACTS_PATTERNS = resolve(__dir, "../../../contracts/data/patterns");
const CONTENT_PATTERNS = resolve(__dir, "../../../../content/patterns");

const PRELUDE = [
  "store(&NAME) 'PatternFragmentProbe'",
  "store(&VERSION) '14.0'",
  "store(&KEYBOARDVERSION) '1.0'",
  "store(&TARGETS) 'any'",
  "begin Unicode > use(main)",
  "",
].join("\n");

/** Slot values from the pattern's question defaults. */
function defaults(pattern: Pattern): Record<string, string> {
  const values: Record<string, string> = {};
  for (const q of pattern.questions) {
    if (q.default !== undefined) values[q.id] = q.default;
  }
  return values;
}

/** Wrap a slot-filled fragment in a minimal standalone keyboard. */
function standaloneKmn(pattern: Pattern): string {
  const { text, unresolved } = substituteSlots(pattern.kmnFragment, defaults(pattern));
  expect(unresolved, `${pattern.id}: every slot must resolve from defaults`).toEqual([]);
  // Fragments that declare their own group keep it; the rest are main-group rules.
  const group = text.includes("group(") ? "" : "group(main) using keys\n\n";
  return PRELUDE + group + text;
}

/** Parse a vector element like "SHIFT K_A" into a simulator key input. */
function parseKey(element: string): SimKeyInput {
  const parts = element.split(" ");
  const vkey = parts[parts.length - 1]!;
  const modifiers = parts
    .slice(0, -1)
    .map((m) => m.toLowerCase()) as SimKeyInput["modifiers"];
  return { vkey, modifiers, caps: false };
}

async function expectVectorsPass(pattern: Pattern): Promise<void> {
  const vfs = createVirtualFS([
    { path: "source/probe.kmn", content: standaloneKmn(pattern), isBinary: false },
  ]);
  const compiled = await compile(vfs, "probe");
  expect(compiled.success, `${pattern.id}: fragment must compile`).toBe(true);
  for (const vector of pattern.tests) {
    const result = simulate(compiled, vector.input.map(parseKey));
    expect(
      result.finalOutput,
      `${pattern.id}: ${vector.input.join(" + ")} — ${vector.description ?? ""}`,
    ).toBe(vector.expectedOutput);
  }
}

describe("deadkey pattern fragments on the real engine (#3058)", () => {
  it("latin_deadkey_acute_single: every yaml vector simulates as authored", async () => {
    const { patterns } = await loadPatterns(CONTRACTS_PATTERNS);
    const acute = patterns.find((p) => p.id === "latin_deadkey_acute_single");
    expect(acute, "acute pattern must load from contracts data").toBeDefined();
    await expectVectorsPass(acute!);
  }, 60_000);

  it("latin_deadkey_chained_two_tier: every yaml vector simulates as authored", async () => {
    const { patterns } = await loadPatterns(CONTRACTS_PATTERNS);
    const chained = patterns.find((p) => p.id === "latin_deadkey_chained_two_tier");
    expect(chained, "chained pattern must load from contracts data").toBeDefined();
    await expectVectorsPass(chained!);
  }, 60_000);

  it("contracts TS fixture mirrors the yaml fragment and simulates as authored", async () => {
    const { patterns } = await loadPatterns(CONTRACTS_PATTERNS);
    const acute = patterns.find((p) => p.id === "latin_deadkey_acute_single");
    expect(acute).toBeDefined();
    // One dispatch, two copies: the fixture and the yaml must not drift apart
    // (that drift is how the artifacts came to contradict each other).
    expect(latinDeadkeyAcuteSingle.kmnFragment).toBe(acute!.kmnFragment);
    await expectVectorsPass(latinDeadkeyAcuteSingle);
  }, 60_000);
});

describe("desktop rota pattern fragment on the real engine", () => {
  it("desktop_rota: every yaml vector simulates as authored", async () => {
    const { patterns } = await loadPatterns(CONTENT_PATTERNS);
    const rota = patterns.find((p) => p.id === "desktop_rota");
    expect(rota, "rota pattern must load from the content catalog").toBeDefined();
    // The vectors pin the whole cycle contract: first press, advance,
    // wrap after the last character, and an intervening different key
    // restarting instead of advancing.
    await expectVectorsPass(rota!);
  }, 60_000);

  it("desktop_rota assignment applies into a host keyboard and simulates", async () => {
    const { patterns } = await loadPatterns(CONTENT_PATTERNS);
    const rota = patterns.find((p) => p.id === "desktop_rota");
    expect(rota).toBeDefined();
    const host = PRELUDE + "group(main) using keys\n\n+ [K_B] > 'b'\n";
    const applied = applyAssignments(
      [
        {
          scope: "individual",
          target: "ɛ",
          modality: "physical",
          mechanisms: [
            { patternId: rota!.id, strategyId: "S-07", slotValues: defaults(rota!) },
          ],
        },
      ],
      (id) => patterns.find((p) => p.id === id),
      host,
    );
    expect(applied.warnings).toEqual([]);
    expect(applied.kmn).toContain("any(rota_rota_cycle) + [K_COLON]");
    const vfs = createVirtualFS([
      { path: "source/probe.kmn", content: applied.kmn, isBinary: false },
    ]);
    const compiled = await compile(vfs, "probe");
    expect(compiled.success, "applied rota keyboard must compile").toBe(true);
    const cycle = simulate(
      compiled,
      ["K_COLON", "K_COLON", "K_COLON", "K_COLON"].map(parseKey),
    );
    expect(cycle.finalOutput).toBe("ɛ");
    const restart = simulate(
      compiled,
      ["K_COLON", "K_B", "K_COLON"].map(parseKey),
    );
    expect(restart.finalOutput).toBe("ɛbɛ");
  }, 60_000);
});
