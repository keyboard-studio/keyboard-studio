// StrategyReResolveBanner — surface a GC -> SS strategy re-resolution.
//
// When a two-phase axis resolves at the gallery and re-resolution changes
// the strategy Phase B chose, the change is shown here with its
// provenance (which axes changed, what was chosen before, what is chosen
// now) instead of silently re-ranking the gallery. The author's
// assignments are kept exactly as they are; the ones built on a strategy
// that is no longer recommended are named so the author can re-check
// them, and "Keep my assignments" records the acknowledgement. Editing
// any assignment in the gallery remains available either way — this card
// never blocks and never removes anything.

import { Trans, useLingui } from "@lingui/react/macro";
import type { StrategyReResolveRecord } from "@keyboard-studio/engine";
import { FONT } from "../../lib/galleryTheme.ts";
import { ProposalCard } from "./parts/ProposalCard.tsx";

export interface StrategyReResolveBannerProps {
  record: StrategyReResolveRecord;
  /** Record that the author saw the change and keeps their assignments. */
  onKeepAssignments: () => void;
}

export function StrategyReResolveBanner({
  record,
  onKeepAssignments,
}: StrategyReResolveBannerProps) {
  const { t } = useLingui();
  if (record.outcome !== "changed") return null;
  const axes = record.changedAxes.map((c) => c.axis).join(", ");
  const repropose = record.assignmentsToRepropose.map((a) => a.target);
  return (
    <ProposalCard
      role="status"
      ariaLabel={t({
        id: "editor.assignLoop.strategyReResolve.ariaLabel",
        message: "Strategy re-resolved",
      })}
      message={
        repropose.length > 0 ? (
          <Trans id="editor.assignLoop.strategyReResolve.promptRepropose">
            Your answers here ({axes}) changed the recommended approach from{" "}
            {record.previous.primary} to {record.current.primary}. Your
            assignments are kept as they are — re-check {repropose.join(", ")},
            which used the earlier approach.
          </Trans>
        ) : (
          <Trans id="editor.assignLoop.strategyReResolve.prompt">
            Your answers here ({axes}) changed the recommended approach from{" "}
            {record.previous.primary} to {record.current.primary}. Your
            assignments are kept as they are.
          </Trans>
        )
      }
    >
      <div>
        <button
          type="button"
          data-testid="strategy-re-resolve-keep"
          onClick={onKeepAssignments}
          style={{ fontFamily: FONT, fontSize: 12, cursor: "pointer" }}
        >
          <Trans id="editor.assignLoop.strategyReResolve.keep">
            Keep my assignments
          </Trans>
        </button>
      </div>
    </ProposalCard>
  );
}
