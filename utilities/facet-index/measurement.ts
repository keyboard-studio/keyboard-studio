// Shared measurement assembly for the construction classifiers (spec 041 US1,
// T006; contract measurement-model.md; FR-001/005/006).
import { ImportStatus, type KeyboardIR } from "@keyboard-studio/contracts";
import { deriveCasingFacet } from "../../packages/engine/src/facets/casing.js";
import { classifyScript } from "./script-classifier.js";
import { mapImportStatus, computeAnalyzedCoverage } from "./outcome.js";
import { tagExceptionSet, type CausePredicate } from "./cause-predicates.js";
import type { Categorization, ClassifierContext, ExceptionSite, FacetDefinition } from "./types.js";

export interface AnalyzedSite {
  location: string;
  value: string;
  observed?: string;
}

export interface MeasurementInput {
  sites: AnalyzedSite[];
  ctx: ClassifierContext;
  ir: KeyboardIR;
  dominant?: string;
  notes?: string;
  mixedValue?: string;
  predicates?: readonly CausePredicate[];
}

export const CONFIDENT_CONSISTENCY = 0.8;

// determinism (FR-006). Undefined when there are no sites.
function pluralityValue(sites: AnalyzedSite[]): string | undefined {
  const counts = new Map<string, number>();
  for (const s of sites) counts.set(s.value, (counts.get(s.value) ?? 0) + 1);
  let best: string | undefined;
  for (const value of [...counts.keys()].sort()) {
    if (best === undefined || counts.get(value)! > counts.get(best)!) best = value;
  }
  return best;
}

// summarizes it (FR-002/005). Returns a value within the facet's limits by
export function assembleMeasurement(input: MeasurementInput): Categorization {
  const { sites, ctx, ir } = input;
  const dominant = input.dominant ?? pluralityValue(sites);
  const exceptions: ExceptionSite[] =
    dominant === undefined
      ? []
      : sites
          .filter((s) => s.value !== dominant)
          .map((s): ExceptionSite => ({ location: s.location, observedValue: s.observed ?? s.value, causeTag: "gap-omission" }));
  const matching = dominant === undefined ? 0 : sites.length - exceptions.length;
  const consistency = sites.length === 0 ? 1 : matching / sites.length;
  const tag = tagExceptionSet(exceptions, ctx, input.predicates);
  // the consistency/causeTagCounts above still describe the split (FR-001).
  const split = input.mixedValue !== undefined && new Set(sites.map((s) => s.value)).size > 1;
  return {
    value: split ? input.mixedValue : dominant,
    confidence: null,
    confidenceClass: sites.length === 0 ? "undetermined" : consistency >= CONFIDENT_CONSISTENCY ? "confident" : "mixed",
    provenanceTier: "content-derived",
    evidenceSize: sites.length,
    analyzedCoverage: computeAnalyzedCoverage(ir),
    analysisOutcome: mapImportStatus(ir.raw.length > 0 ? ImportStatus.CleanWithOpaque : ImportStatus.Clean),
    consistency,
    ...(tag ? { causeTagCounts: { [tag]: exceptions.length } } : {}),
    ...(input.notes ? { notes: input.notes } : {}),
  };
}

export function notApplicableMeasurement(notes: string): Categorization {
  return {
    value: undefined,
    notApplicable: true,
    confidence: null,
    confidenceClass: "undetermined",
    provenanceTier: "content-derived",
    evidenceSize: 0,
    analyzedCoverage: 1,
    analysisOutcome: "fully",
    notes,
  };
}

// `fallback-only` outcome at a non-content tier (X4-consistent).
export function undeterminedFallback(notes: string): Categorization {
  return {
    value: undefined,
    confidence: null,
    confidenceClass: "undetermined",
    provenanceTier: "default-fallback",
    evidenceSize: 0,
    analyzedCoverage: 0,
    analysisOutcome: "fallback-only",
    notes,
  };
}

export function neutralContext(ir: KeyboardIR): ClassifierContext {
  return { scriptFamily: null, casing: "caseless", analyzedCoverage: computeAnalyzedCoverage(ir) };
}

// `deriveCasingFacet` (spec 048 FR-008) — the single shared casing-derivation
export function deriveScriptContext(ir: KeyboardIR, scriptDef: FacetDefinition): ClassifierContext {
  const script = classifyScript(ir, scriptDef)?.value;
  return {
    scriptFamily: typeof script === "string" ? script : null,
    casing: deriveCasingFacet(ir),
    analyzedCoverage: computeAnalyzedCoverage(ir),
  };
}
