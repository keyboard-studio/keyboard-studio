#!/usr/bin/env -S npx tsx
// facet-index CLI (spec 070 T020) — build the per-keyboard facet index.
//
// Usage:
//   npx tsx utilities/facet-index/cli.ts [options]
//
// Options:
//   --limit N          scan only the first N keyboards (sorted by id) — dev/smoke use.
//   --check            build in memory and compare against the on-disk artifact;
//                       writes nothing; exits non-zero if the artifact would change.
//   --incremental      re-analyze only keyboards whose source hashes changed vs the
//                       prior committed index (falls back to a full rescan on a
//                       scannerVersion/unicodeVersion bump, or when no prior exists).
//   --quiet            suppress the [OK] summary line (errors still print).
//   --out <path>       override the write target (default docs/keyboard-facet-index.json).
//   --corpus-root <p>  override the sibling `keymanapp/keyboards` checkout path.
//
// Default (no flags): full build, written to docs/keyboard-facet-index.json.
import { existsSync, readFileSync } from "node:fs";
import { buildIndex, DEFAULT_OUT_PATH, type BuildOptions } from "./build-index.js";
import { stableStringify } from "./writeStable.js";

const HELP = `npx tsx utilities/facet-index/cli.ts [options]

  --limit N          scan only the first N keyboards (dev/smoke use)
  --check            compare against the on-disk artifact; write nothing; exit 1 if it would change
  --incremental      re-analyze only keyboards whose source hashes changed vs the prior index
  --classified-only  build only facets that have a registered classifier, skipping
                     definition-only YAMLs a later spec landed ahead of its classifier
                     (default build fails loud on such a def — the intentional guard)
  --quiet            suppress the [OK] summary line
  --out <path>       override the write target (default docs/keyboard-facet-index.json)
  --corpus-root <p>  override the sibling keymanapp/keyboards checkout path`;

function fail(message: string): never {
  console.error(`[ERROR] ${message}`);
  process.exit(1);
}

function main(): void {
  const argv = process.argv.slice(2);
  const flags = new Set<string>();
  const opts: BuildOptions = { limit: null };
  let out: string | undefined;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!;
    if (arg === "--limit") {
      const raw = argv[++i];
      if (raw === undefined || Number.isNaN(Number(raw))) fail("--limit requires a numeric argument");
      opts.limit = Number(raw);
    } else if (arg === "--out") {
      out = argv[++i];
    } else if (arg === "--corpus-root") {
      const root = argv[++i];
      if (root === undefined) delete opts.corpusRoot;
      else opts.corpusRoot = root;
    } else if (arg === "--help" || arg === "-h") {
      console.log(HELP);
      process.exit(0);
    } else {
      flags.add(arg);
    }
  }
  opts.incremental = flags.has("--incremental");
  opts.onlyClassifiedFacets = flags.has("--classified-only");

  try {
    // --check builds in memory (outPath "") and writes nothing; it only compares.
    const check = flags.has("--check");
    const outPath = out ?? DEFAULT_OUT_PATH;
    const before = check && existsSync(outPath) ? readFileSync(outPath, "utf8") : null;
    const index = buildIndex(check ? { ...opts, outPath: "" } : out === undefined ? opts : { ...opts, outPath: out });
    if (check && before !== stableStringify(index)) fail(`${outPath} would change (run without --check to rebuild)`);
    // Guaranteed 100% by construction (SC-001/X3 — buildIndex throws rather than
    // ship a keyboard missing a facet record), so this is a confirmation, not a
    // measurement of partial coverage.
    if (!flags.has("--quiet")) {
      console.log(`[OK] ${index.manifest.keyboardCount} keyboards, ${index.manifest.facetIds.length} facets, 100% coverage`);
    }
  } catch (err) {
    fail(err instanceof Error ? err.message : String(err));
  }
}

main();
