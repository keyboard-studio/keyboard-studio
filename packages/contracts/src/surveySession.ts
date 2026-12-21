import type { DiscoveryAxisVector } from "./axes";
import type { AxisFill } from "./axisFill";
import type { SurveyPhaseResult } from "./surveyPhaseResult";
import type { MechanismAssignment } from "./assignmentMap";
import { mergeAssignments } from "./assignmentMap";

export interface SurveySession {
  // irAxes overlaid by each phase's computedAxes in order; later phases win.
  axes: Partial<DiscoveryAxisVector>;
  axisFills?: AxisFill[];
  irAxes: Partial<DiscoveryAxisVector>;
  phaseResults: SurveyPhaseResult[];
  selectedPatternIds: string[];
  assignments: MechanismAssignment[];
  // NFC graphemes, trimmed, non-empty, deduplicated in first-appearance order.
  confirmedInventory: string[];
}

export function mergePhaseResults(
  irAxes: Partial<DiscoveryAxisVector>,
  phaseResults: SurveyPhaseResult[],
): SurveySession {
  const axes = phaseResults.reduce<Partial<DiscoveryAxisVector>>((acc, phase) => ({ ...acc, ...phase.computedAxes }), {
    ...irAxes,
  });
  const selectedPatternIds = [...new Set(phaseResults.flatMap((p) => p.selectedPatternIds ?? []))];
  const assignments = mergeAssignments(phaseResults.map((p) => p.assignments));
  const confirmed = new Set<string>();
  for (const phase of phaseResults) {
    for (const raw of phase.confirmedInventory ?? []) {
      const g = raw.normalize("NFC").trim();
      if (g.length > 0) confirmed.add(g);
    }
  }
  return {
    axes,
    irAxes: { ...irAxes },
    phaseResults,
    selectedPatternIds,
    assignments,
    confirmedInventory: [...confirmed],
  };
}

export function updateIrAxes(session: SurveySession, newIrAxes: Partial<DiscoveryAxisVector>): SurveySession {
  return mergePhaseResults(newIrAxes, session.phaseResults);
}
