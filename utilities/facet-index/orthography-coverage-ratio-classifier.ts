// Orthography-coverage-ratio classifier (spec 043 US2, T032) — character-content
// archetype.
//
// How much of a target orthography's everyday letters the base can already
// produce: the fraction of the CLDR main `exemplarCharacters` set (for the base's
// declared BCP47 tag) that appears in the base's produced-character set (FR-023,
// data-model). A `keyboard.*` facet (no session mirror).
//
// The exemplar reference is the pinned in-repo snapshot `data/cldr-exemplars.json`
// (research Decision 5), sha256-pinned in `data/SOURCES.json` — no network, no
// npm CLDR dependency (FR-004). When the declared tag's language has NO entry in
// the snapshot, the facet records the honest `not-derivable` sentinel — DISTINCT
// from a 0.0 ratio (which means "reference exists, base covers none"): never a
// guessed coverage (SC-004).
//
// `value` is the summary ratio (0.0–1.0) or the `not-derivable` string; the
// missing-character set is recorded in `notes` (the per-site enumeration is
// recomputable and never a stored value). Comparison is on NFC-normalized single
// characters; a base that inputs a letter only as base+combining (never the
// precomposed exemplar form) will read as not covering it — a known, documented
// limitation of a character-set measure.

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

/** The honest sentinel for "no CLDR exemplar set exists for this tag" (≠ 0.0). */
export const NOT_DERIVABLE = "not-derivable";

// data/cldr-exemplars.json: exemplar characters per lower-cased locale.
let snapshot: { cldrVersion: string; locales: Record<string, string[]> } | undefined;

const nfcSet = (chars: Iterable<string>): Set<string> => new Set([...chars].map((ch) => ch.normalize("NFC")));

/**
 * Content-derived orthography coverage ratio, or `not-derivable` when no declared
 * tag resolves to a CLDR exemplar set. Returns null only when the base produces
 * nothing at all (empty/opaque-only) so the caller falls through to the fallback.
 * Never throws.
 */
export function classifyOrthographyCoverageRatio(
  ir: KeyboardIR,
  def: FacetDefinition,
  kb: ScannedKeyboard,
): Categorization | null {
  void def;
  // The base's produced-character set, NFC-normalized, with the spec-040 fall-through fold.
  const produced = nfcSet([...buildProducedSet(ir), ...(hasBaseLayerRuleSurface(ir) ? leakedChars(ir) : [])]);
  if (produced.size === 0) return null; // nothing produced — fall through.
  const { cldrVersion, locales } = (snapshot ??= JSON.parse(
    readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), "data/cldr-exemplars.json"), "utf8"),
  ));
  const tags = readKpsPackage(kb).languageTags;
  // The exemplar set for a declared tag, or undefined when the snapshot has no
  // entry. Tries the full tag lowercased, then the language subtag alone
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
    // No exemplar set for any declared tag — honest not-derivable (≠ 0.0).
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

/**
 * Fallback: the base produces nothing (empty/opaque-only) or `parse()` threw.
 * Coverage is a content-derived measurement, so this is an honest `undetermined`
 * (not a fabricated ratio).
 */
export function orthographyCoverageRatioFallback(kb: ScannedKeyboard, def: FacetDefinition): Categorization {
  void kb;
  void def;
  return undeterminedFallback("no produced characters (empty/opaque-only or parse failure); orthography coverage undetermined");
}
