// TrailScreen — the decision trail route's host (spec 053 US1).
//
// Reads the stores the trail needs and passes plain values and functions to the
// store-free DecisionTrailView (`decisions/` has no `stores/` import — the
// depcruise decisions-layer rule), the CriteriaScreen precedent. The trail is
// therefore renderable against a fixture record in tests.
//
// `resolveEntryImpact` is passed as a FUNCTION, not as resolved impacts — that
// is what makes FR-010 structural: mounting the list resolves nothing, and
// expanding one row resolves exactly that row.

import { useCallback, useMemo } from "react";
import type { DecisionEntry } from "@keyboard-studio/contracts";
import { DecisionTrailView } from "../decisions/DecisionTrailView.tsx";
import { useDecisionLogStore } from "../decisions/decisionLogStore.ts";
import { resolveImpact, resolveImpactAsync } from "../decisions/impact.ts";
import { liveResolveContext } from "../lib/jumpToLocation.ts";
import { projectWorkingCopyForOutput } from "../lib/serializeWorkingCopy.ts";
import { useSurveyAnswerStore } from "../stores/surveyAnswerStore.ts";
import { useViewStateStore } from "../stores/viewStateStore.ts";
import { useWorkingCopyStore } from "../stores/workingCopyStore.ts";
import { useImpactDeps } from "./useImpactDeps.ts";

export function TrailScreen() {
  // Spec 057 US5 (FR-050): per-stage collapse and the replaced-decisions toggle
  // are view state.
  const trailCollapsedSteps = useViewStateStore((s) => s.trailCollapsedSteps);
  const toggleTrailStage = useViewStateStore((s) => s.toggleTrailStage);
  const trailShowSuperseded = useViewStateStore((s) => s.trailShowSuperseded);
  const setTrailShowSuperseded = useViewStateStore(
    (s) => s.setTrailShowSuperseded,
  );

  const { decisionRecord, impactDeps } = useImpactDeps();
  const decisionDroppedCount = useDecisionLogStore((s) => s.droppedCount);
  // spec 080 FR-068 (T065): each step's current `StepStatus`, so a `not-asked`
  // step's stage group can read "passed — {reason}" instead of either
  // rendering nothing or a fabricated answer.
  const trailAnswerSteps = useSurveyAnswerStore((s) => s.steps);
  const trailStepStatuses = useMemo(() => {
    const out: Record<string, (typeof trailAnswerSteps)[string]["status"]> = {};
    for (const [stepId, step] of Object.entries(trailAnswerSteps))
      out[stepId] = step.status;
    return out;
  }, [trailAnswerSteps]);
  const resolveEntryImpact = useCallback(
    (entry: DecisionEntry) => resolveImpact(entry, impactDeps),
    [impactDeps],
  );

  // spec 059 FR-009/FR-010: the async resolver, for a decision recorded before a
  // working copy existed. It re-derives the effect by projecting the working
  // copy twice through `projectWorkingCopyForOutput` — the SAME function the
  // download zip and the pull-request path use. That is FR-010, not a
  // convenience: both sides of the comparison must come from the function that
  // produces the shipped keyboard, or the trail can disagree with the artifact
  // (SC-005). Passed as a FUNCTION for the same reason as `resolveEntryImpact`.
  const asyncImpactDeps = useMemo(
    () => ({
      ...impactDeps,
      project: projectWorkingCopyForOutput,
      hasWorkingCopy: () => useWorkingCopyStore.getState().startVfs !== null,
      getRecord: () => useDecisionLogStore.getState().record,
    }),
    [impactDeps],
  );
  const resolveEntryImpactAsync = useCallback(
    (entry: DecisionEntry) => resolveImpactAsync(entry, asyncImpactDeps),
    [asyncImpactDeps],
  );

  return (
    <DecisionTrailView
      record={decisionRecord}
      droppedCount={decisionDroppedCount}
      resolveImpact={resolveEntryImpact}
      resolveImpactAsync={resolveEntryImpactAsync}
      initialCollapsedSteps={trailCollapsedSteps}
      onToggleStage={toggleTrailStage}
      initialShowSuperseded={trailShowSuperseded}
      onShowSupersededChange={setTrailShowSuperseded}
      // Spec 057 FR-035: pre-resolve each row's jump target so an entry whose
      // target is unreachable states the reason INSTEAD of offering a link that
      // fails on activation. Composed from the exported `liveResolveContext()`
      // so a row can never disagree with `jumpToLocation` about whether its own
      // jump is possible. Read at render time — a pure, store-free computation
      // that resolves no impact (FR-036 is about impact, not location).
      resolveCtx={liveResolveContext()}
      stepStatuses={trailStepStatuses}
    />
  );
}
