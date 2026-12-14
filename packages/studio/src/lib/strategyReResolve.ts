// strategyReResolve: the studio half of the GC -> SS re-resolve edge.
//
// The engine seam (reResolveStrategy) decides, purely, whether a two-phase
// axis resolving at the gallery confirms or changes the strategy Phase B
// chose. This module records that outcome in the decision record as an
// ordinary `decision` entry — the same shape suggestion dispositions use —
// so a strategy change is a visible, provenance-carrying choice in the
// trail, never a silent flip of the gallery ranking. A confirmation is
// recorded the same way (and prompts nobody); a no-two-phase-change
// outcome records nothing.
//
// The author's acknowledgement of a change ("keep my assignments as they
// are") supersedes the entry with acknowledged: true. Assignments
// themselves are never touched here: re-resolution retains them verbatim
// and only flags the ones to re-propose.

import type {
  DecisionEntry,
  DecisionPayload,
  DecisionProvenance,
  DecisionRecord,
  JsonValue,
  StrategyRecommendation,
} from "@keyboard-studio/contracts";
import type {
  StrategyReResolveRecord,
  TwoPhaseAxisChange,
} from "@keyboard-studio/engine";

import { MECHANISMS_STEP_ID } from "../steps/stepIds.ts";

// The decision log is reached through a registration, not an import: the
// log store imports the question registry, which imports the gallery, so
// a gallery -> log-store import would close a cycle that breaks module
// load (the same arrangement lib/decisionJournal.ts uses for trail
// rollback). decisionLogStore registers its append here when it loads;
// until then recording is a no-op rather than a crash.
type DecisionAppender = (input: {
  stepId: string;
  payload: DecisionPayload;
  provenance: DecisionProvenance;
}) => boolean;
let appendDecision: DecisionAppender | null = null;

export function setStrategyReResolveAppender(next: DecisionAppender): void {
  appendDecision = next;
}

/** The decision id every re-resolution is recorded under. */
export const STRATEGY_RE_RESOLVE_DECISION_ID = "strategy-re-resolve";

/** The recorded value: the engine record's provenance, as JSON. */
export interface StrategyReResolveValue {
  outcome: "confirmed" | "changed";
  changedAxes: TwoPhaseAxisChange[];
  previous: StrategyRecommendation;
  current: StrategyRecommendation;
  /** Targets of retained assignments flagged for re-proposal. */
  reproposeTargets: string[];
  /** True once the author has seen a change and kept their assignments. */
  acknowledged: boolean;
}

function valueOf(
  record: StrategyReResolveRecord,
  acknowledged: boolean,
): StrategyReResolveValue | null {
  if (record.outcome === "no-two-phase-change") return null;
  return {
    outcome: record.outcome,
    changedAxes: record.changedAxes,
    previous: record.previous,
    current: record.current,
    reproposeTargets: record.assignmentsToRepropose.map((a) => a.target),
    acknowledged,
  };
}

function summaryOf(value: StrategyReResolveValue): string {
  const axes = value.changedAxes.map((c) => c.axis).join(", ");
  const text =
    value.outcome === "changed"
      ? `Strategy re-resolved at the gallery (${axes}): ${value.previous.primary} -> ${value.current.primary}; assignments kept` +
        (value.reproposeTargets.length > 0
          ? `, ${value.reproposeTargets.length} to re-check`
          : "")
      : `Strategy confirmed at the gallery (${axes}): ${value.current.primary} stands`;
  return text.slice(0, 200);
}

function appendValue(value: StrategyReResolveValue): boolean {
  if (appendDecision === null) return false;
  return appendDecision({
    stepId: MECHANISMS_STEP_ID,
    payload: {
      kind: "decision",
      decisionId: STRATEGY_RE_RESOLVE_DECISION_ID,
      // The value is plain JSON by construction; the cast states that for
      // the record's JsonValue contract.
      value: value as unknown as JsonValue,
      summary: summaryOf(value),
    },
    // The re-resolution is the tool's analysis of the author's own axis
    // answers; acknowledging it is the author's hand-set choice, with the
    // tool's proposal kept as provenance.
    provenance: value.acknowledged
      ? { agency: "hand-set", proposed: { value: "changed" } }
      : { agency: "tool-proposed", source: "analysis" },
  });
}

/**
 * Record one pass through the GC -> SS edge. Returns false when nothing
 * was written (no two-phase change, or the identical outcome was already
 * the latest entry — re-entering the gallery must not inflate the trail).
 */
export function recordStrategyReResolve(
  record: StrategyReResolveRecord,
): boolean {
  const value = valueOf(record, false);
  if (value === null) return false;
  return appendValue(value);
}

/**
 * Record the author's acknowledgement of a strategy change: they have
 * seen it and keep their assignments as they are. Supersedes the
 * unacknowledged entry for the same re-resolution.
 */
export function acknowledgeStrategyReResolve(
  record: StrategyReResolveRecord,
): boolean {
  const value = valueOf(record, true);
  if (value === null) return false;
  return appendValue(value);
}

/** The latest recorded re-resolution, or null when none was recorded. */
export function latestStrategyReResolve(
  record: Pick<DecisionRecord, "entries">,
): StrategyReResolveValue | null {
  let latest: StrategyReResolveValue | null = null;
  for (const entry of record.entries as readonly DecisionEntry[]) {
    const p = entry.payload;
    if (p.kind !== "decision" || p.decisionId !== STRATEGY_RE_RESOLVE_DECISION_ID) {
      continue;
    }
    if (typeof p.value === "object" && p.value !== null && !Array.isArray(p.value)) {
      latest = p.value as unknown as StrategyReResolveValue;
    }
  }
  return latest;
}
