// Equivalence harness: the line-level text path (applyAssignments) against the
// IR path (applyAssignmentsToIr), over the keyboards corpus and a set of
// assignment sets. Compares (a) the produced character set and (b) the .kmn
// text after the splice. Corpus absent => skipped (repo convention); set
// KM_KEYBOARDS_ROOT to point at a checkout that is not the sibling one.

import { describe, expect, it } from "vitest";
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { MechanismAssignment } from "@keyboard-studio/contracts";
import { buildProducedSet } from "@keyboard-studio/contracts";
import { emit, parse } from "../codec/index.js";
import { getById, loadPatterns } from "../pattern-library/index.js";
import { applyAssignments } from "./applyAssignments.js";
import { applyAssignmentsToIr, projectAssignedKmn } from "./applyAssignmentsToIr.js";

const __dir = dirname(fileURLToPath(import.meta.url));
const ROOT = process.env["KM_KEYBOARDS_ROOT"] ?? resolve(__dir, "../../../../../keyboards");
const RELEASE_ROOT = join(ROOT, "release");
const available = existsSync(RELEASE_ROOT);
const CONTENT = resolve(__dir, "../../../../content/patterns");

function listCorpusKmn(): string[] {
  const out: string[] = [];
  for (const shard of readdirSync(RELEASE_ROOT)) {
    const shardDir = join(RELEASE_ROOT, shard);
    if (!statSync(shardDir).isDirectory()) continue;
    for (const id of readdirSync(shardDir)) {
      const sourceDir = join(shardDir, id, "source");
      if (!existsSync(sourceDir)) continue;
      for (const f of readdirSync(sourceDir)) if (f.endsWith(".kmn")) out.push(join(sourceDir, f));
    }
  }
  return out.sort();
}

const one = (patternId: string, strategyId: string, slotValues: Record<string, string>): MechanismAssignment => ({
  scope: "individual",
  target: "x",
  modality: "physical",
  mechanisms: [{ patternId, strategyId, slotValues }],
  source: "user",
});
const dk = (trigger: string, name: string, base: string, out: string): MechanismAssignment =>
  one("deadkey_single_tap", "S-02", {
    triggerKey: trigger,
    deadkeyName: name,
    baseLetters: base,
    accentedForms: out,
    accentChar: ";",
  });
const altgr = (key: string, output: string): MechanismAssignment =>
  one("modifier_as_layer_switch", "S-08", { altgrKeyList: key, altgrOutputList: output });

const SETS: Record<string, MechanismAssignment[]> = {
  "one-deadkey": [dk("K_COLON", "3000", "aeiou", "AEIOU")],
  "two-names-two-triggers": [dk("K_COLON", "3000", "ae", "AE"), dk("K_QUOTE", "3001", "io", "IO")],
  "same-deadkey-pairs": [dk("K_COLON", "3000", "a", "A"), dk("K_COLON", "3000", "e", "E")],
  "name-collision": [dk("K_COLON", "3000", "a", "A"), dk("K_COLON", "3001", "e", "E")],
  "two-altgr": [altgr("K_A", "α"), altgr("K_B", "β")],
  "deadkey-plus-altgr": [dk("K_COLON", "3000", "a", "A"), altgr("K_A", "α")],
};

describe.skipIf(!available)("applyAssignments text path vs IR path (corpus)", () => {
  it("compares produced sets and spliced text", async () => {
    await loadPatterns(CONTENT);
    const getPattern = (id: string) => getById(id);
    const files = listCorpusKmn();
    let keyboards = 0;
    let runs = 0;
    let changed = 0;
    const baselineLossy = new Set<string>();
    const producedMismatches: string[] = [];
    const textMismatches: string[] = [];
    const contentMismatches: string[] = [];
    const spliceFailures: string[] = [];
    const only = process.env["KM_ONLY"];
    const dump = process.env["KM_DUMP_DIR"];
    // Every 8th keyboard by default (a full pass takes minutes); KM_STRIDE=1 for all.
    const stride = Number(process.env["KM_STRIDE"] ?? "8");
    for (const [n, file] of files.entries()) {
      if (n % stride !== 0) continue;
      if (only !== undefined && !file.includes(only)) continue;
      let text: string;
      let startIr;
      try {
        text = readFileSync(file, "utf8").replace(/^﻿/, "").replace(/\r\n/g, "\n");
        startIr = parse(text, "k").ir;
      } catch {
        continue;
      }
      keyboards++;
      for (const [name, assignments] of Object.entries(SETS)) {
        runs++;
        const label = `${file.slice(RELEASE_ROOT.length + 1)} :: ${name}`;
        // (a) produced sets, as the session routes build them.
        let oldSet: Set<string>;
        try {
          const { kmn } = applyAssignments(assignments, getPattern, emit(startIr));
          oldSet = buildProducedSet(parse(kmn, "k").ir, { excludeBackspaceCorrections: true });
        } catch {
          continue;
        }
        const applied = applyAssignmentsToIr(startIr, assignments, getPattern);
        if (applied.edits.length > 0) changed++;
        // A keyboard whose emit -> parse round trip already differs from the
        // start IR is a baseline difference, not an assignment difference.
        const baseOld = buildProducedSet(parse(emit(startIr), "k").ir, { excludeBackspaceCorrections: true });
        const baseNew = buildProducedSet(startIr, { excludeBackspaceCorrections: true });
        if ([...baseOld].sort().join("") !== [...baseNew].sort().join("")) {
          baselineLossy.add(file);
          continue;
        }
        const newSet = buildProducedSet(applied.ir, { excludeBackspaceCorrections: true });
        if ([...oldSet].sort().join("") !== [...newSet].sort().join("")) producedMismatches.push(label);
        // (b) projected text.
        const oldText = applyAssignments(assignments, getPattern, text).kmn;
        const spliced = projectAssignedKmn(text, startIr, applied.edits);
        if (!spliced.ok) spliceFailures.push(`${label}: ${spliced.reason}`);
        else if (spliced.text !== oldText) {
          textMismatches.push(label);
          // Same lines, different order: the new stores' placement only.
          // (and the number of blank lines is ignored: the old path's
          // line-split leaves an extra blank line around appended groups).
          const bag = (t: string): string =>
            t
              .split("\n")
              .filter((l) => l.trim() !== "")
              .sort()
              .join("\n");
          if (bag(spliced.text) !== bag(oldText)) contentMismatches.push(label);
          if (dump !== undefined) {
            const tag = name.replace(/\W/g, "_");
            writeFileSync(join(dump, `${tag}.old.kmn`), oldText);
            writeFileSync(join(dump, `${tag}.new.kmn`), spliced.text);
            writeFileSync(join(dump, `${tag}.base.kmn`), text);
          }
        }
      }
    }
    console.log(
      `[equivalence] keyboards=${keyboards} runs=${runs} changed=${changed} baselineLossy=${baselineLossy.size} producedMismatches=${producedMismatches.length} ` +
        `textMismatches=${textMismatches.length} contentMismatches=${contentMismatches.length} spliceFailures=${spliceFailures.length}`,
    );
    console.log(producedMismatches.slice(0, 15).join("\n"));
    console.log(spliceFailures.slice(0, 15).join("\n"));
    console.log([...new Set(contentMismatches.map((l) => l.split(" :: ")[0]))].slice(0, 20).join("\n"));
    expect(changed).toBeGreaterThan(0);
    expect(producedMismatches).toEqual([]);
  }, 600000);
});
