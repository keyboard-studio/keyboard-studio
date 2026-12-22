// Orthography-coverage-ratio classifier (spec 043 US2, T032) — character-content
// declared BCP47 tag) that appears in the base's produced-character set (FR-023,
// (research Decision 5), sha256-pinned in `data/SOURCES.json` — no network, no
// npm CLDR dependency (FR-004). When the declared tag's language has NO entry in
// guessed coverage (SC-004).
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { buildProducedSet, type KeyboardIR } from "@keyboard-studio/contracts";
import { hasBaseLayerRuleSurface, leakedChars } from "./base-layout.js";
import { readKpsPackage } from "./kps-reader.js";
import { undeterminedFallback } from "./measurement.js";
import { computeAnalyzedCoverage } from "./outcome.js";
import type { Categorization, FacetDefinition } from "./types.js";
import type { ScannedKeyboard } from "./scan.js";

export const NOT_DERIVABLE = "not-derivable";

// data/cldr-exemplars.json: exemplar characters per lower-cased locale.
let snapshot: { cldrVersion: string; locales: Record<string, string[]> } | undefined;

const nfcSet = (chars: Iterable<string>): Set<string> => new Set([...chars].map((ch) => ch.normalize("NFC")));

export function classifyOrthographyCoverageRatio(
  ir: KeyboardIR,
  def: FacetDefinition,
  kb: ScannedKeyboard,
): Categorization | null {
  void def;
  // The base's produced-character set, NFC-normalized, with the spec-040 fall-through fold.
  const produced = nfcSet([...buildProducedSet(ir), ...(hasBaseLayerRuleSurface(ir) ? leakedChars(ir) : [])]);
  if (produced.size === 0) return null;
  const { cldrVersion, locales } = (snapshot ??= JSON.parse(
    readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), "data/cldr-exemplars.json"), "utf8"),
  ));
  const tags = readKpsPackage(kb).languageTags;
  // (e.g. `fr-FR` → `fr`), so a region/script-qualified tag still resolves.
  const exemplarsOf = (tag: string): string[] | undefined =>
    locales[tag.toLowerCase()] || locales[tag.toLowerCase().split("-")[0]!] || undefined;
  const matchedTag = tags.find(exemplarsOf);
  const base = {
    confidence: null,
    provenanceTier: "content-derived",
    analyzedCoverage: computeAnalyzedCoverage(ir),
    analysisOutcome: ir.raw.length > 0 ? "partially" : "fully",
  } as const;
  if (matchedTag === undefined) {
    return {
      ...base,
      value: NOT_DERIVABLE,
      confidenceClass: "undetermined",
      evidenceSize: 0,
      notes:
        tags.length > 0
          ? `no CLDR exemplar set (v${cldrVersion}) for declared tag(s) ${tags.join(", ")}; coverage not-derivable`
          : `no declared BCP47 tag; coverage not-derivable`,
    };
  }
  const exemplars = nfcSet(exemplarsOf(matchedTag)!);
  const missing = [...exemplars].filter((ch) => !produced.has(ch)).sort();
  const covered = exemplars.size - missing.length;
  return {
    ...base,
    value: covered / exemplars.size,
    confidenceClass: "confident",
    evidenceSize: exemplars.size,
    consistency: 1,
    notes:
      `${covered}/${exemplars.size} of ${matchedTag} exemplars covered (CLDR v${cldrVersion}); ` +
      (missing.length > 0 ? `missing: ${missing.join("")}` : "full coverage"),
  };
}

export function orthographyCoverageRatioFallback(kb: ScannedKeyboard, def: FacetDefinition): Categorization {
  void kb;
  void def;
  return undeterminedFallback("no produced characters (empty/opaque-only or parse failure); orthography coverage undetermined");
}
