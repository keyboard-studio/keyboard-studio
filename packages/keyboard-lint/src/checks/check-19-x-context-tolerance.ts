// Check 19.x — KM_WARN_CONTEXT_NOT_TOLERANT / KM_HINT_CONTEXT_NOT_ANALYSED
// (spec 062 US2, diagnose only): classify a precomputed ToleranceReport into
// Layer C findings. The both-forms comparison needs the simulator and runs
// in packages/engine; this package must not import engine
// (`lint-not-to-engine`), so it only classifies.
//
// KNOWN GAP (FR-012): characters are named by codepoint ONLY, not codepoint
// AND Unicode name — the name table is engine-side/async, across the same
// forbidden boundary. Intended resolution is a studio-side renderer
// decorating U+XXXX at display time; no such wiring exists yet.

import {
  toUPlusNotation, type KeyboardIR, type LintFinding, type RuleToleranceFinding, type ToleranceReport,
} from "@keyboard-studio/contracts";

const describeOutput = (text: string): string => `"${text}" (${[...text].map(toUPlusNotation).join(" ")})`;

function gapFinding(finding: RuleToleranceFinding): LintFinding {
  return {
    code: "KM_WARN_CONTEXT_NOT_TOLERANT",
    severity: "warning",
    layer: "C",
    message:
      `Rule "${finding.ruleId}" produces different output depending on how the text before ` +
      `the key was entered: ${describeOutput(finding.precomposedOutput ?? "")} in one case and ` +
      `${describeOutput(finding.decomposedOutput ?? "")} in the other.`,
    location: finding.location,
    hint: "Generate a matching rule for the other input form so this key behaves the same " +
      "regardless of how the preceding text was typed.",
  };
}

function notAnalysedFinding(finding: RuleToleranceFinding): LintFinding {
  return {
    code: "KM_HINT_CONTEXT_NOT_ANALYSED",
    severity: "hint",
    layer: "C",
    message: `Rule "${finding.ruleId}" could not be checked for canonical-equivalence context tolerance` +
      `${finding.notAnalysedReason ? `: ${finding.notAnalysedReason}` : ""}.`,
    location: finding.location,
  };
}

/** Absent report -> no-op, mirroring the inventory/touchLayout gating in lintContext.ts. */
export function checkContextTolerance(ir: KeyboardIR, toleranceReport: ToleranceReport | undefined): LintFinding[] {
  if (toleranceReport === undefined) return [];
  return toleranceReport.findings
    .filter((f) => f.status !== "tolerant" && f.status !== "made-tolerant")
    .map((f) => (f.failingKeystrokes !== undefined ? gapFinding(f) : notAnalysedFinding(f)));
}
