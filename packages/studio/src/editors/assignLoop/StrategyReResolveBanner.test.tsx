import { describe, expect, it, vi } from "vitest";
import { fireEvent, screen } from "@testing-library/react";
import type { DiscoveryAxisVector } from "@keyboard-studio/contracts";
import { reResolveStrategy } from "@keyboard-studio/engine";
import { render } from "../../test/renderWithI18n.tsx";
import { StrategyReResolveBanner } from "./StrategyReResolveBanner.tsx";

const phaseB: DiscoveryAxisVector = {
  scale: "small",
  scriptClass: "alphabetic",
  phoneticIntuition: "strong",
  diacriticBehavior: "stacking-combining",
  multiMode: "single",
  constraintEnforcement: "none",
  spareKeyAvailability: "many",
};

describe("StrategyReResolveBanner", () => {
  it("shows the change with provenance and keeps assignments on acknowledgement", () => {
    const record = reResolveStrategy({
      previousAxes: phaseB,
      nextAxes: { ...phaseB, diacriticBehavior: "replacing-cycling" },
      assignments: [
        {
          scope: "individual",
          target: "á",
          modality: "physical",
          mechanisms: [{ patternId: "deadkey_single_tap", strategyId: "S-02" }],
          source: "user",
        },
      ],
    });
    const onKeep = vi.fn();
    render(
      <StrategyReResolveBanner record={record} onKeepAssignments={onKeep} />,
    );
    expect(screen.getByText(/A4-cycling/)).toBeTruthy();
    expect(screen.getByText(/S-02 to S-07/)).toBeTruthy();
    expect(screen.getByText(/re-check á/)).toBeTruthy();
    fireEvent.click(screen.getByTestId("strategy-re-resolve-keep"));
    expect(onKeep).toHaveBeenCalledTimes(1);
  });

  it("renders nothing for a confirmation", () => {
    const record = reResolveStrategy({
      previousAxes: phaseB,
      nextAxes: { ...phaseB, constraintEnforcement: "soft" },
    });
    const { container } = render(
      <StrategyReResolveBanner record={record} onKeepAssignments={vi.fn()} />,
    );
    expect(container.textContent).toBe("");
  });
});
