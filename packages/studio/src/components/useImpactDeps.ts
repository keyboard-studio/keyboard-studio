// useImpactDeps — the decision record and the live-store impact dependencies
// that BOTH route containers (FlowMapScreen, TrailScreen) feed into
// decisions/impact.ts.
//
// Read here, in components/, because `dashboard/` and `decisions/` may not
// import `stores/` (the depcruise layer rules); the containers pass plain
// values and functions down instead.

import { useMemo } from "react";
import { useWorkingCopyStore } from "../stores/workingCopyStore.ts";
import { useDecisionLogStore } from "../decisions/decisionLogStore.ts";

export function useImpactDeps() {
  const decisionRecord = useDecisionLogStore((s) => s.record);
  const impactDeps = useMemo(
    () => ({
      getWorkingIR: () => useWorkingCopyStore.getState().ir,
      isDesktopLocked: () => useWorkingCopyStore.getState().desktopLocked,
      // The touch lock's observable is a built touch layout — the same signal
      // runCompleteness reads, rather than a second notion of "locked".
      isTouchLocked: () =>
        useWorkingCopyStore.getState().touchLayoutJson !== null,
    }),
    [],
  );
  return { decisionRecord, impactDeps };
}
