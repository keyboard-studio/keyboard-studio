// Sampled golden for applying assignments to real keyboards' text. Pins the
// bytes applyAssignments gives for a fixed assignment set over a sample of
// corpus keyboards (the keyboards fork, sibling checkout): the eight whose
// `begin` follows their first group, a few ordinary ones, a CRLF input and an
// input with no final newline. Corpus absent => skipped (same convention as
// carveViaSplice.corpus.test.ts).
//
// The fixtures are stored byte-exact (`-text` in the fixtures folder). To
// re-pin after a deliberate change:  UPDATE_ASSIGN_GOLDEN=1 with the corpus
// config. Reviewing the fixture diff is the review of the change.

import { describe, expect, it } from "vitest";
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { MechanismAssignment, Pattern } from "@keyboard-studio/contracts";
import { latinDeadkeyAcuteSingle } from "@keyboard-studio/contracts/fixtures";
import { getById, loadPatterns } from "../pattern-library/index.js";
import { applyAssignments } from "./applyAssignments.js";

const __dir = dirname(fileURLToPath(import.meta.url));
const RELEASE_ROOT = resolve(__dir, "../../../../../keyboards/release");
const CONTENT = resolve(__dir, "../../../../content/patterns");
const GOLDEN = join(__dir, "__fixtures__", "assignGolden");
const available = existsSync(RELEASE_ROOT);

const BEGIN_AFTER_GROUP = [
  "balochi_scientific",
  "fv_haisla",
  "khmer_advanced",
  "masaram_gondi",
  "meroitic_hieroglyphs",
  "nw_iranian_latin",
  "pa_oh",
  "pukapuka",
];
const ORDINARY = ["akha_lahu", "basic_kbdfr", "sil_pan_africa_mnemonic", "yiddish_pasekh"];

function findKmn(id: string): string | undefined {
  for (const shard of readdirSync(RELEASE_ROOT)) {
    const dir = join(RELEASE_ROOT, shard);
    if (!statSync(dir).isDirectory()) continue;
    const file = join(dir, id, "source", `${id}.kmn`);
    if (existsSync(file)) return file;
  }
  return undefined;
}

const one = (patternId: string, slotValues: Record<string, string>): MechanismAssignment => ({
  scope: "individual",
  target: "x",
  modality: "physical",
  mechanisms: [{ patternId, slotValues }],
  source: "user",
});

const SETS: Record<string, MechanismAssignment[]> = {
  // Real library patterns: a deadkey with its stores and a layer switch.
  deadkeyAltgr: [
    one("deadkey_single_tap", {
      triggerKey: "K_COLON",
      deadkeyName: "3000",
      baseLetters: "aeiou",
      accentedForms: "AEIOU",
      accentChar: ";",
    }),
    one("modifier_as_layer_switch", { altgrKeyList: "K_A K_B", altgrOutputList: "αβ" }),
  ],
  // The contracts fixture pattern: stores, a main rule, a match directive and a new group.
  matchTail: [
    one(latinDeadkeyAcuteSingle.id, {
      triggerKey: "K_QUOTE",
      accentChar: "́",
      baseLetters: "aeiou",
      accentedForms: "áéíóú",
    }),
  ],
};

interface Case {
  name: string;
  file: string;
  variant: "lf" | "crlf" | "nonl";
}

function cases(): Case[] {
  const out: Case[] = [];
  // Deliberately differs from the pre-IR path (owner ruling 2026-12-03): `begin` stays where the author put it.
  for (const id of BEGIN_AFTER_GROUP) {
    const file = findKmn(id);
    if (file !== undefined) out.push({ name: id, file, variant: "lf" });
  }
  for (const id of ORDINARY) {
    const file = findKmn(id);
    if (file !== undefined) out.push({ name: id, file, variant: "lf" });
  }
  const akha = findKmn("akha_lahu");
  if (akha !== undefined) {
    // Deliberately differs from the pre-IR path (owner ruling 2026-12-03): CRLF stays CRLF throughout, no mixed endings.
    out.push({ name: "akha_lahu", file: akha, variant: "crlf" });
    // Input with no final newline. Third ruled item (owner ruling 2026-12-03): the matchTail set's outputs
    // deliberately differ from the pre-IR path for a match directive on a file's last group; the final newline is kept.
    out.push({ name: "akha_lahu", file: akha, variant: "nonl" });
  }
  return out;
}

function input(c: Case): string {
  const lf = readFileSync(c.file, "utf8").replace(/^﻿/, "").replace(/\r\n/g, "\n");
  if (c.variant === "crlf") return lf.replace(/\n/g, "\r\n");
  if (c.variant === "nonl") return lf.replace(/\n+$/, "");
  return lf;
}

describe.skipIf(!available)("applyAssignments sampled golden (corpus)", () => {
  it("matches the committed outputs", async () => {
    await loadPatterns(CONTENT);
    const getPattern = (id: string): Pattern | undefined =>
      id === latinDeadkeyAcuteSingle.id ? latinDeadkeyAcuteSingle : getById(id);
    const update = process.env["UPDATE_ASSIGN_GOLDEN"] === "1";
    if (update) mkdirSync(GOLDEN, { recursive: true });
    const all = cases();
    expect(all.length).toBeGreaterThanOrEqual(10);
    const drift: string[] = [];
    for (const c of all) {
      for (const [setName, assignments] of Object.entries(SETS)) {
        const result = applyAssignments(assignments, getPattern, input(c));
        expect(result.warnings, `${c.name} ${setName}`).toEqual([]);
        const fixture = join(GOLDEN, `${c.name}.${c.variant}.${setName}.kmn`);
        if (update) writeFileSync(fixture, result.kmn);
        else if (!existsSync(fixture) || readFileSync(fixture, "utf8") !== result.kmn) {
          drift.push(`${c.name} [${c.variant}] ${setName}`);
        }
      }
    }
    expect(drift).toEqual([]);
  }, 300000);
});
