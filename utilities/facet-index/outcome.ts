// Analysis-outcome + coverage mapping (spec 070 T016; FR-010). Reused by every
import { ImportStatus, type KeyboardIR } from "@keyboard-studio/contracts";
import type { AnalysisOutcome } from "./types.js";

// (research D5): Clean -> fully, CleanWithOpaque -> partially, ParseFailure ->
const OUTCOMES: Record<ImportStatus, AnalysisOutcome> = {
  [ImportStatus.Clean]: "fully",
  [ImportStatus.CleanWithOpaque]: "partially",
  [ImportStatus.ParseFailure]: "fallback-only",
  [ImportStatus.RoundTripDivergence]: "partially",
};

export function mapImportStatus(status: ImportStatus): AnalysisOutcome {
  return OUTCOMES[status];
}

export function computeAnalyzedCoverage(ir: KeyboardIR): number {
  let total = ir.stores.length + ir.raw.length;
  for (const g of ir.groups) total += g.rules.length;
  return total === 0 ? 1 : Math.min(1, Math.max(0, 1 - ir.raw.length / total));
}
