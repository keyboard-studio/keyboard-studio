// Script classifier (spec 070 T015) — content-derived script categorization
// shape (spec 070 scope note); finer apportionment tuning is spec 037's job.
import { buildProducedSet, ImportStatus, type KeyboardIR } from "@keyboard-studio/contracts";
import { scriptOf, scriptExtensionsOf, latinProfileOf, type LatinProfile } from "./ucd/generated/scriptLookup.js";
import { mapImportStatus, computeAnalyzedCoverage } from "./outcome.js";
import { resolveBaseLayout, hasBaseLayerRuleSurface, leakedChars } from "./base-layout.js";
import type { Categorization, FacetDefinition } from "./types.js";

// any of these as a distribution key would fail the build-time limits check (X1),
const NEUTRAL_SCRIPTS = ["Zyyy", "Zinh", "Zzzz", "Zxxx"];

const CONFIDENT_DOMINANT_SHARE = 0.8;

// `plain`. A hint, not an orthography claim (data-model FR-010).
const LATIN_EXTENDED_FLOOR = 0.15;
const LATIN_IPA_FLOOR = 0.3;
const LATIN_IPA_MARGIN = 0.15;
const LATIN_MIN_EVIDENCE = 4;

function latinSubProfile(produced: Iterable<string>): LatinProfile | undefined {
  let total = 0;
  let ipa = 0;
  let extended = 0;
  for (const ch of produced) {
    const cp = ch.codePointAt(0);
    const profile = cp !== undefined && scriptOf(cp) === "Latn" ? latinProfileOf(cp) : undefined;
    if (profile === undefined) continue;
    total += 1;
    if (profile === "ipa") ipa += 1;
    else if (profile === "extended") extended += 1;
  }
  if (total === 0) return undefined;
  if (total < LATIN_MIN_EVIDENCE) return "plain";
  ipa /= total;
  extended /= total;
  if (ipa >= LATIN_IPA_FLOOR && ipa >= extended + LATIN_IPA_MARGIN) return "ipa";
  return ipa + extended >= LATIN_EXTENDED_FLOOR ? "extended" : "plain";
}

const bump = (hist: Map<string, number>, script: string, weight: number): void => {
  hist.set(script, (hist.get(script) ?? 0) + weight);
};

function sumOf(hist: Map<string, number>): number {
  let total = 0;
  for (const count of hist.values()) total += count;
  return total;
}

function sharesOf(hist: Map<string, number>): Record<string, number> {
  const total = sumOf(hist);
  return Object.fromEntries([...hist].map(([script, count]) => [script, count / total]));
}

export function classifyScript(ir: KeyboardIR, def: FacetDefinition): Categorization | null {
  void def;
  // limits check (validate.ts, X1) is the enforcing gate on that invariant.
  const produced = buildProducedSet(ir);
  const histogram = new Map<string, number>();
  const shared: (readonly string[])[] = [];
  let evidenceSize = 0;
  for (const ch of produced) {
    const cp = ch.codePointAt(0);
    if (cp === undefined) continue;
    const extensions = scriptExtensionsOf(cp);
    if (extensions !== undefined) {
      shared.push(extensions);
    } else if (!NEUTRAL_SCRIPTS.includes(scriptOf(cp))) {
      bump(histogram, scriptOf(cp), 1);
      evidenceSize += 1;
    }
  }
  // A multi-script character votes, in equal parts, for those of its scripts that unshared characters attest.
  const attested = [...histogram.keys()];
  for (const extensions of shared) {
    const matched = extensions.filter((script) => attested.includes(script));
    for (const script of matched) bump(histogram, script, 1 / matched.length);
    if (matched.length > 0) evidenceSize += 1;
  }
  if (evidenceSize === 0) return null;

  const [value, dominantCount] = [...histogram].reduce((best, entry) => (entry[1] > best[1] ? entry : best));
  // and are never re-derived from the post-fold histogram (spec 040 FR-004,
  const dominantShare = dominantCount / sumOf(histogram);

  // --- Desktop base-layout fall-through fold (spec 040) ---------------------
  let folded = histogram;
  let notes: string | undefined;
  const leaked = hasBaseLayerRuleSurface(ir) ? leakedChars(ir) : [];
  if (leaked.length > 0) {
    folded = new Map(histogram);
    for (const ch of leaked) {
      const script = scriptOf(ch.codePointAt(0)!);
      if (NEUTRAL_SCRIPTS.includes(script)) continue;
      bump(folded, script, 1);
      evidenceSize += 1;
    }
    const { branchesOn } = resolveBaseLayout(ir);
    notes = "base-layout: kbdus (default)" + (branchesOn.length > 0 ? `; branches-on: ${branchesOn.join(",")}` : "");
  }

  // Latin sub-profile hint (FR-010) — only meaningful when Latin is dominant.
  const latin = value === "Latn" ? latinSubProfile(produced) : undefined;
  return {
    value,
    distribution: sharesOf(folded),
    confidence: null,
    confidenceClass: dominantShare >= CONFIDENT_DOMINANT_SHARE ? "confident" : dominantShare > 0 ? "mixed" : "undetermined",
    provenanceTier: "content-derived",
    evidenceSize,
    analyzedCoverage: computeAnalyzedCoverage(ir),
    analysisOutcome: mapImportStatus(ir.raw.length > 0 ? ImportStatus.CleanWithOpaque : ImportStatus.Clean),
    ...(notes !== undefined ? { notes } : {}),
    ...(latin !== undefined ? { subProfile: { latin } } : {}),
  };
}
