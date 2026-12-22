import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parse } from "../../packages/engine/src/codec/index.js";
import type { KeyboardIR } from "@keyboard-studio/contracts";
import { loadFacetDefs } from "./load-defs.js";
import { validateCategorization } from "./validate.js";
import { scanCorpus } from "./scan.js";
import { classifyScriptFamily } from "./script-family-classifier.js";
import { classifyCombiningMarkRepertoire, combiningMarkRepertoireFallback } from "./combining-mark-repertoire-classifier.js";
import { emptyTierCounts, bumpTierCounts } from "./build-index.js";
import { writeStable, writeTextIfChanged } from "./writeStable.js";
import { renderCompanionMd } from "./companion.js";
import type { FacetIndex } from "./types.js";

const TAG = "splice-script-family";
const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const SPLICED_FACETS = ["script-family", "combining-mark-repertoire"];

// Re-derives the two script-family facets, in the committed index, for keyboards whose script is
// determined but whose family is not, reading them from a corpus checkout at the indexed commit.
function main(): void {
  const argv = process.argv.slice(2);
  let pinnedCorpus = "";
  let outPath = resolve(REPO_ROOT, "docs/keyboard-facet-index.json");
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--pinned-corpus") pinnedCorpus = argv[++i] ?? "";
    else if (argv[i] === "--out") outPath = resolve(argv[++i] ?? outPath);
  }
  if (!pinnedCorpus) throw new Error(`${TAG}: --pinned-corpus <path> is required`);

  const index: FacetIndex = JSON.parse(readFileSync(outPath, "utf8"));
  const defs = loadFacetDefs(resolve(REPO_ROOT, "content/keyboard-facets"));
  const [sfDef, cmrDef] = SPLICED_FACETS.map((id) => defs.find((d) => d.id === id));
  if (!sfDef || !cmrDef) throw new Error(`${TAG}: script-family / combining-mark-repertoire facet defs not found`);
  const families = sfDef.limits.values;
  if (!families) throw new Error(`${TAG}: script-family facet def has no limits.values`);

  const affectedIds = Object.keys(index.keyboards)
    .filter((id) => {
      const { script, "script-family": family } = index.keyboards[id]!.facets;
      const determined = typeof script?.value === "string" && script.value !== "undetermined";
      return determined && !(typeof family?.value === "string" && families.includes(family.value));
    })
    .sort();
  console.log(`[${TAG}] affected candidates: ${affectedIds.length}`);

  const scanned = new Map(scanCorpus({ corpusRoot: resolve(pinnedCorpus) }).keyboards.map((kb) => [kb.id, kb]));
  const changedIds: string[] = [];
  const stillUndeterminedIds: string[] = [];
  for (const id of affectedIds) {
    const kb = scanned.get(id);
    if (!kb) throw new Error(`${TAG}: keyboard "${id}" not found in pinned corpus scan`);
    let ir: KeyboardIR | undefined;
    try {
      if (kb.kmnText !== null) ir = parse(kb.kmnText, kb.id).ir;
    } catch {}
    const family = ir ? classifyScriptFamily(ir, sfDef) : null;
    if (!ir || !family) {
      stillUndeterminedIds.push(id);
      continue;
    }
    const marks = classifyCombiningMarkRepertoire(ir, cmrDef) ?? combiningMarkRepertoireFallback(kb, cmrDef);
    const problems = [...validateCategorization(id, sfDef, family), ...validateCategorization(id, cmrDef, marks)];
    if (problems.length > 0) {
      throw new Error(`${TAG}: ${problems.length} validation failure(s):\n  ${problems.join("\n  ")}`);
    }
    const record = index.keyboards[id]!;
    record.facets = { ...record.facets, "script-family": family, "combining-mark-repertoire": marks };
    changedIds.push(id);
  }

  for (const facetId of SPLICED_FACETS) {
    const counts = emptyTierCounts();
    for (const record of Object.values(index.keyboards)) {
      const cat = record.facets[facetId];
      if (!cat) throw new Error(`${TAG}: keyboard missing facet "${facetId}"`);
      bumpTierCounts(counts, cat);
    }
    index.manifest.facetCoverage[facetId] = counts;
  }
  writeStable(outPath, index);
  writeTextIfChanged(outPath.replace(/\.json$/, ".md"), renderCompanionMd(index));
  console.log(`[${TAG}] changed: ${changedIds.length}`);
  console.log(`[${TAG}] changedIds: ${JSON.stringify(changedIds.sort())}`);
  console.log(`[${TAG}] still undetermined (unchanged): ${stillUndeterminedIds.length}`);
  console.log(`[${TAG}] stillUndeterminedIds: ${JSON.stringify(stillUndeterminedIds.sort())}`);
}

main();
