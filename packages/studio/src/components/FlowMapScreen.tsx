// FlowMapScreen — the Flow Map route's host.
//
// Reads the stores the map needs and passes plain props to the store-free
// FlowMapView (`dashboard/` has no `stores/` import — the depcruise
// dashboard-layer rule), the CriteriaScreen precedent. Living here rather than
// in StudioShell means these computations run only while the route is mounted,
// not on every route.

import { useCallback, useMemo } from "react";
import { FlowMapView } from "../dashboard/DashboardView.tsx";
import { runCompleteness } from "../dashboard/completeness.ts";
import { buildPathOverlay } from "../dashboard/pathOverlay.ts";
import { resolveImpact } from "../decisions/impact.ts";
import { useDecisionLogStore } from "../decisions/decisionLogStore.ts";
import { manifest, screenTrails } from "../steps/manifest.ts";
import { useWorkingCopyStore } from "../stores/workingCopyStore.ts";
import { useViewStateStore } from "../stores/viewStateStore.ts";
import { useImpactDeps } from "./useImpactDeps.ts";

export function FlowMapScreen() {
  // Completeness report — T042/US3.
  const desktopLocked = useWorkingCopyStore((s) => s.desktopLocked);
  const touchLayoutJson = useWorkingCopyStore((s) => s.touchLayoutJson);
  const staleSteps = useWorkingCopyStore((s) => s.staleSteps);
  // spec-014 US5/T034: the real Layer-A validator findings flow into the single
  // `runCompleteness` call so a blocking finding live-strands the lock-reaching
  // spine prefixes. The single debounced `useValidator` cycle lives in
  // SurveyView and publishes into `useWorkingCopyStore.validatorFindings`; this
  // is the ONE `runCompleteness` call site and it consumes that output via the
  // store bridge — no second 300 ms timer. Before any validation cycle resolves
  // the slice is `[]`, i.e. the pure structural proxy.
  const validatorFindings = useWorkingCopyStore((s) => s.validatorFindings);
  // #890 — default-fill provenance, published by MechanismGallery's
  // pattern-loading effect.
  const axisFills = useWorkingCopyStore((s) => s.axisFills);
  const completenessReport = useMemo(
    () =>
      runCompleteness(
        manifest,
        { desktopLocked, touchLayoutJson },
        staleSteps,
        validatorFindings,
        // Spec 091 T014: the derived screen trails (completeness.ts
        // cannot import steps/manifest.ts — the documented cycle).
        screenTrails,
      ),
    [desktopLocked, touchLayoutJson, staleSteps, validatorFindings],
  );

  // Spec 057 US5 (FR-050): the selected section is view state, passed as a
  // read-once initial value plus a change notification — the same shape
  // `useResizablePanes` takes.
  const flowMapSection = useViewStateStore((s) => s.flowMapSection);
  const setFlowMapSection = useViewStateStore((s) => s.setFlowMapSection);

  // Flow-map walked path (spec 053 US3, FR-023/FR-026). Passed only while a
  // keyboard identity exists: with none selected the prop is `undefined` and
  // the map renders as it always has (FR-024's identity, not an empty-set
  // decoration that renders the same).
  const { decisionRecord, impactDeps } = useImpactDeps();
  const pathOverlay = useMemo(
    () =>
      decisionRecord.keyboardId === null
        ? undefined
        : buildPathOverlay(decisionRecord),
    [decisionRecord],
  );
  // FR-026: the alternative at ONE inspected node. `resolveImpact` is reused
  // with an explicit `requestedValue`, so "what would this other answer have
  // produced?" runs the same derivation as "what did this decision do?".
  // Returns `null` when this step recorded no survey decision to vary, which
  // the map reports as a reason rather than a failure (FR-028).
  const resolveStepAlternative = useCallback(
    (stepId: string, alternativeValue: string) => {
      const entries = useDecisionLogStore.getState().record.entries;
      // The LIVE decision for the step: scan backwards, so a revisited step is
      // asked about the answer that currently stands.
      for (let i = entries.length - 1; i >= 0; i--) {
        const entry = entries[i]!;
        if (entry.stepId === stepId && entry.payload.kind === "survey-answer") {
          return resolveImpact(entry, impactDeps, alternativeValue);
        }
      }
      return null;
    },
    [impactDeps],
  );

  return (
    <FlowMapView
      completeness={completenessReport}
      axisFills={axisFills}
      {...(pathOverlay !== undefined ? { pathOverlay } : {})}
      resolveAlternative={resolveStepAlternative}
      initialSection={flowMapSection}
      onSectionChange={setFlowMapSection}
    />
  );
}
