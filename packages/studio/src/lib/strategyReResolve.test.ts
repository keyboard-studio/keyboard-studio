import { beforeEach, describe, expect, it } from "vitest";
import type { DiscoveryAxisVector } from "@keyboard-studio/contracts";
import { reResolveStrategy } from "@keyboard-studio/engine";
import { useDecisionLogStore } from "../decisions/decisionLogStore.ts";
import {
  acknowledgeStrategyReResolve,
  latestStrategyReResolve,
  recordStrategyReResolve,
} from "./strategyReResolve.ts";

const phaseB: DiscoveryAxisVector = {
  scale: "small",
  scriptClass: "alphabetic",
  phoneticIntuition: "strong",
  diacriticBehavior: "stacking-combining",
  multiMode: "single",
  constraintEnforcement: "none",
  spareKeyAvailability: "many",
};

const flipped = reResolveStrategy({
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

describe("strategyReResolve recording", () => {
  beforeEach(() => useDecisionLogStore.getState().reset());

  it("records a strategy change with provenance in the decision record", () => {
    expect(recordStrategyReResolve(flipped)).toBe(true);
    const latest = latestStrategyReResolve(
      useDecisionLogStore.getState().record,
    );
    expect(latest?.outcome).toBe("changed");
    expect(latest?.changedAxes.map((c) => c.axis)).toEqual(["A4-cycling"]);
    expect(latest?.previous.primary).toBe("S-02");
    expect(latest?.current.primary).toBe("S-07");
    expect(latest?.reproposeTargets).toEqual(["á"]);
    expect(latest?.acknowledged).toBe(false);
  });

  it("records a confirmation without needing a prompt, and dedupes repeats", () => {
    const confirmed = reResolveStrategy({
      previousAxes: phaseB,
      nextAxes: { ...phaseB, constraintEnforcement: "soft" },
    });
    expect(recordStrategyReResolve(confirmed)).toBe(true);
    // Re-entering the gallery with the same outcome records nothing new.
    expect(recordStrategyReResolve(confirmed)).toBe(false);
    expect(useDecisionLogStore.getState().record.entries).toHaveLength(1);
    expect(
      latestStrategyReResolve(useDecisionLogStore.getState().record)?.outcome,
    ).toBe("confirmed");
  });

  it("records nothing when no two-phase axis changed", () => {
    const none = reResolveStrategy({
      previousAxes: phaseB,
      nextAxes: { ...phaseB, scale: "medium" },
    });
    expect(recordStrategyReResolve(none)).toBe(false);
    expect(useDecisionLogStore.getState().record.entries).toHaveLength(0);
  });

  it("acknowledgement supersedes the change entry, keeping its provenance", () => {
    recordStrategyReResolve(flipped);
    expect(acknowledgeStrategyReResolve(flipped)).toBe(true);
    const latest = latestStrategyReResolve(
      useDecisionLogStore.getState().record,
    );
    expect(latest?.acknowledged).toBe(true);
    expect(latest?.previous.primary).toBe("S-02");
    expect(latest?.current.primary).toBe("S-07");
    // Both entries stay in the trail; the first is superseded history.
    expect(useDecisionLogStore.getState().record.entries).toHaveLength(2);
  });
});
