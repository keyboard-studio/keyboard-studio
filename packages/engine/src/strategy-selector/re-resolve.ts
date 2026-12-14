// The GC -> SS re-resolve edge: strategy re-selection when a two-phase axis
// resolves or changes at the gallery (Phase C).
//
// Phase B chooses a strategy from a partial axis vector. Five axis values
// only resolve later, at the gallery: A4=replacing-cycling, A5, A6, A2a and
// A7a. When one of them lands or changes, the Phase B choice can be
// invalidated — and until this module the only thing that happened was an
// incidental re-run of the pattern ranking, so the recommendation could
// flip with nothing recording that it had, why, or what it replaced.
//
// This is the one explicit, named seam for that loop-back. It is pure: it
// re-runs selectStrategy on the updated vector, diffs the two-phase axes,
// and returns a provenance record the caller records as a visible,
// changeable choice. It never touches the author's assignments: every
// assignment is retained verbatim, and the ones whose mechanism strategy
// the re-resolution no longer recommends are flagged for re-proposal
// instead of being dropped.
//
// Suitability is not re-derived here: the recommendation comes from the
// same selectStrategy tables (fed by the spec-043 facet-derived axes
// upstream), so there is no parallel computation to drift.

import type {
  DiscoveryAxisVector,
  MechanismAssignment,
  StrategyId,
  StrategyRecommendation,
} from "@keyboard-studio/contracts";
import { selectStrategy } from "./index.js";

/** The two-phase axes that resolve at the gallery, by their spec labels. */
export type TwoPhaseAxisId = "A4-cycling" | "A5" | "A6" | "A2a" | "A7a";

/** One two-phase axis whose value changed between the two vectors. */
export interface TwoPhaseAxisChange {
  axis: TwoPhaseAxisId;
  /** The DiscoveryAxisVector field that carries the axis. */
  field:
    | "diacriticBehavior"
    | "multiMode"
    | "constraintEnforcement"
    | "clusterSensitivity"
    | "remapPosture";
  /** Previous value, stringified; null when the axis was unelicited. */
  from: string | null;
  /** New value, stringified; null when the axis became unelicited. */
  to: string | null;
}

export interface StrategyReResolveInput {
  /** The axis vector the earlier (Phase B) selection ran on. */
  previousAxes: DiscoveryAxisVector;
  /** The axis vector after the gallery resolved/changed a two-phase axis. */
  nextAxes: DiscoveryAxisVector;
  /**
   * The author's current mechanism assignments. Retained verbatim in the
   * record; never filtered, rewritten or dropped by re-resolution.
   */
  assignments?: readonly MechanismAssignment[];
}

/**
 * The provenance record of one pass through the GC -> SS edge: what the
 * earlier selection chose, which two-phase axes the gallery changed, and
 * what re-resolution chose instead (or confirmed).
 */
export interface StrategyReResolveRecord {
  /**
   * - "no-two-phase-change": no two-phase axis changed; the edge did not
   *   fire and there is nothing to record.
   * - "confirmed": a two-phase axis changed and re-resolution confirms the
   *   earlier strategy set. Record the confirmation; do not prompt.
   * - "changed": re-resolution chose a different strategy set. Surface it
   *   as a recorded choice with this record as its provenance.
   */
  outcome: "no-two-phase-change" | "confirmed" | "changed";
  /** The two-phase axes that changed, in spec order. */
  changedAxes: TwoPhaseAxisChange[];
  /** What the earlier selection chose (selectStrategy on previousAxes). */
  previous: StrategyRecommendation;
  /** What re-resolution chose (selectStrategy on nextAxes). */
  current: StrategyRecommendation;
  /** Every author assignment, retained verbatim. */
  retainedAssignments: MechanismAssignment[];
  /**
   * Retained assignments to re-propose to the author: a mechanism whose
   * strategy was recommended before and no longer is. Flagged, never
   * dropped — the author keeps, edits or removes them in the gallery.
   */
  assignmentsToRepropose: MechanismAssignment[];
}

function axisValue(value: string | boolean | undefined): string | null {
  return value === undefined ? null : String(value);
}

/**
 * Diff the two-phase axes between two vectors. A4 counts only when
 * replacing-cycling enters or leaves: other diacritic-behaviour changes
 * are Phase B territory and do not fire this edge.
 */
export function twoPhaseAxisChanges(
  previousAxes: DiscoveryAxisVector,
  nextAxes: DiscoveryAxisVector,
): TwoPhaseAxisChange[] {
  const changes: TwoPhaseAxisChange[] = [];
  if (
    previousAxes.diacriticBehavior !== nextAxes.diacriticBehavior &&
    (previousAxes.diacriticBehavior === "replacing-cycling" ||
      nextAxes.diacriticBehavior === "replacing-cycling")
  ) {
    changes.push({
      axis: "A4-cycling",
      field: "diacriticBehavior",
      from: axisValue(previousAxes.diacriticBehavior),
      to: axisValue(nextAxes.diacriticBehavior),
    });
  }
  if (previousAxes.multiMode !== nextAxes.multiMode) {
    changes.push({
      axis: "A5",
      field: "multiMode",
      from: axisValue(previousAxes.multiMode),
      to: axisValue(nextAxes.multiMode),
    });
  }
  if (previousAxes.constraintEnforcement !== nextAxes.constraintEnforcement) {
    changes.push({
      axis: "A6",
      field: "constraintEnforcement",
      from: axisValue(previousAxes.constraintEnforcement),
      to: axisValue(nextAxes.constraintEnforcement),
    });
  }
  if (previousAxes.clusterSensitivity !== nextAxes.clusterSensitivity) {
    changes.push({
      axis: "A2a",
      field: "clusterSensitivity",
      from: axisValue(previousAxes.clusterSensitivity),
      to: axisValue(nextAxes.clusterSensitivity),
    });
  }
  if (previousAxes.remapPosture !== nextAxes.remapPosture) {
    changes.push({
      axis: "A7a",
      field: "remapPosture",
      from: axisValue(previousAxes.remapPosture),
      to: axisValue(nextAxes.remapPosture),
    });
  }
  return changes;
}

function strategySet(rec: StrategyRecommendation): Set<StrategyId> {
  return new Set([rec.primary, ...rec.secondaries]);
}

function sameStrategySet(
  a: StrategyRecommendation,
  b: StrategyRecommendation,
): boolean {
  const setA = strategySet(a);
  const setB = strategySet(b);
  return setA.size === setB.size && [...setA].every((s) => setB.has(s));
}

/**
 * Run the GC -> SS re-resolve edge: re-run strategy selection on the
 * updated axis vector and report, with provenance, whether the earlier
 * choice stands. Callers record the returned record (except the
 * no-two-phase-change outcome, which records nothing) and surface a
 * "changed" outcome to the author; assignments are always retained.
 */
export function reResolveStrategy(
  input: StrategyReResolveInput,
): StrategyReResolveRecord {
  const changedAxes = twoPhaseAxisChanges(input.previousAxes, input.nextAxes);
  const previous = selectStrategy(input.previousAxes);
  const current = selectStrategy(input.nextAxes);
  const retainedAssignments = [...(input.assignments ?? [])];

  if (changedAxes.length === 0) {
    return {
      outcome: "no-two-phase-change",
      changedAxes,
      previous,
      current,
      retainedAssignments,
      assignmentsToRepropose: [],
    };
  }

  const changed = !sameStrategySet(previous, current);
  const before = strategySet(previous);
  const after = strategySet(current);
  const assignmentsToRepropose = changed
    ? retainedAssignments.filter((assignment) =>
        assignment.mechanisms.some(
          (m) =>
            m.strategyId !== undefined &&
            before.has(m.strategyId) &&
            !after.has(m.strategyId),
        ),
      )
    : [];

  return {
    outcome: changed ? "changed" : "confirmed",
    changedAxes,
    previous,
    current,
    retainedAssignments,
    assignmentsToRepropose,
  };
}
