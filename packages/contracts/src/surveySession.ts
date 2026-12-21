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

const unique = (values: string[]) => [...new Set(values)];

export function mergePhaseResults(
  irAxes: Partial<DiscoveryAxisVector>,
  phaseResults: SurveyPhaseResult[],
): SurveySession {
  return {
    axes: phaseResults.reduce<Partial<DiscoveryAxisVector>>((acc, phase) => Object.assign(acc, phase.computedAxes), {
      ...irAxes,
    }),
    irAxes: { ...irAxes },
    phaseResults,
    selectedPatternIds: unique(phaseResults.flatMap((p) => p.selectedPatternIds ?? [])),
    assignments: mergeAssignments(phaseResults.map((p) => p.assignments)),
    confirmedInventory: unique(
      phaseResults.flatMap((p) => p.confirmedInventory ?? []).map((raw) => raw.normalize("NFC").trim()),
    ).filter((g) => g.length > 0),
  };
}

export function updateIrAxes(session: SurveySession, newIrAxes: Partial<DiscoveryAxisVector>): SurveySession {
  return mergePhaseResults(newIrAxes, session.phaseResults);
}
