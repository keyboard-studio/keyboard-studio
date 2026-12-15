import { describe, expect, it } from "vitest";
import type {
  DiscoveryAxisVector,
  MechanismAssignment,
} from "@keyboard-studio/contracts";
import { reResolveStrategy, twoPhaseAxisChanges } from "./re-resolve.js";

// A Phase B vector: small alphabetic keyboard, stacking marks, strong
// phonetic intuition. Rule 7 fires (A4=stacking-combining, A1=small):
// primary S-02, secondary S-04.
const phaseB: DiscoveryAxisVector = {
  scale: "small",
  scriptClass: "alphabetic",
  phoneticIntuition: "strong",
  diacriticBehavior: "stacking-combining",
  multiMode: "single",
  constraintEnforcement: "none",
  spareKeyAvailability: "many",
};

const deadkeyAssignment: MechanismAssignment = {
  scope: "individual",
  target: "á",
  modality: "physical",
  mechanisms: [{ patternId: "deadkey_single_tap", strategyId: "S-02" }],
  source: "user",
};

describe("reResolveStrategy (GC -> SS edge)", () => {
  it("flips the strategy when A4 resolves to replacing-cycling at the gallery", () => {
    const record = reResolveStrategy({
      previousAxes: phaseB,
      nextAxes: { ...phaseB, diacriticBehavior: "replacing-cycling" },
    });
    expect(record.outcome).toBe("changed");
    expect(record.changedAxes).toEqual([
      {
        axis: "A4-cycling",
        field: "diacriticBehavior",
        from: "stacking-combining",
        to: "replacing-cycling",
      },
    ]);
    // Provenance: what Phase B chose, what re-resolution chose instead.
    expect(record.previous.primary).toBe("S-02");
    expect(record.previous.triggeredRule).toBe(7);
    expect(record.current.primary).toBe("S-07");
    expect(record.current.triggeredRule).toBe(3);
  });

  it("confirms the strategy when a two-phase change does not move the set", () => {
    // A6 none -> soft: rule 9 only fires on loud, so the set stands.
    const record = reResolveStrategy({
      previousAxes: phaseB,
      nextAxes: { ...phaseB, constraintEnforcement: "soft" },
    });
    expect(record.outcome).toBe("confirmed");
    expect(record.changedAxes.map((c) => c.axis)).toEqual(["A6"]);
    expect(record.current).toEqual(record.previous);
    expect(record.assignmentsToRepropose).toEqual([]);
  });

  it("retains author assignments across a flip and flags the ones to re-propose", () => {
    const cycleAssignment: MechanismAssignment = {
      scope: "individual",
      target: "à",
      modality: "physical",
      mechanisms: [{ patternId: "diacritic_cycling", strategyId: "S-07" }],
      source: "user",
    };
    const record = reResolveStrategy({
      previousAxes: phaseB,
      nextAxes: { ...phaseB, diacriticBehavior: "replacing-cycling" },
      assignments: [deadkeyAssignment, cycleAssignment],
    });
    expect(record.outcome).toBe("changed");
    // Nothing dropped or rewritten: both assignments survive verbatim.
    expect(record.retainedAssignments).toEqual([
      deadkeyAssignment,
      cycleAssignment,
    ]);
    // Only the deadkey (S-02, no longer recommended) is re-proposed.
    expect(record.assignmentsToRepropose).toEqual([deadkeyAssignment]);
  });

  it("does not fire when no two-phase axis changed", () => {
    const record = reResolveStrategy({
      previousAxes: phaseB,
      // A1 is not a two-phase axis; A4 stacking -> multi-family neither
      // enters nor leaves replacing-cycling.
      nextAxes: { ...phaseB, scale: "medium", diacriticBehavior: "multi-family" },
      assignments: [deadkeyAssignment],
    });
    expect(record.outcome).toBe("no-two-phase-change");
    expect(record.changedAxes).toEqual([]);
    expect(record.retainedAssignments).toEqual([deadkeyAssignment]);
    expect(record.assignmentsToRepropose).toEqual([]);
  });

  it("fires on A5, A2a and A7a resolving", () => {
    const a5 = reResolveStrategy({
      previousAxes: phaseB,
      nextAxes: { ...phaseB, multiMode: "two-orthography" },
    });
    expect(a5.changedAxes.map((c) => c.axis)).toEqual(["A5"]);
    // Rule 4 (A5=two-orthography) fires before rule 7: primary flips to S-11.
    expect(a5.outcome).toBe("changed");
    expect(a5.current.primary).toBe("S-11");
    expect(a5.current.triggeredRule).toBe(4);

    const abugida: DiscoveryAxisVector = {
      ...phaseB,
      scriptClass: "abugida",
      diacriticBehavior: "none",
    };
    const a2a = reResolveStrategy({
      previousAxes: abugida,
      nextAxes: { ...abugida, clusterSensitivity: true },
    });
    expect(a2a.changedAxes).toEqual([
      { axis: "A2a", field: "clusterSensitivity", from: null, to: "true" },
    ]);
    expect(a2a.outcome).toBe("changed");
    expect(a2a.current.primary).toBe("S-09");
    expect(a2a.current.triggeredRule).toBe(2);

    // A7a full-remap on a vector no earlier rule claims: rule 8 fires.
    const unclaimed: DiscoveryAxisVector = {
      ...phaseB,
      scale: "large",
      phoneticIntuition: "weak",
      diacriticBehavior: "none",
    };
    const a7a = reResolveStrategy({
      previousAxes: unclaimed,
      nextAxes: { ...unclaimed, remapPosture: "full-remap" },
    });
    expect(a7a.changedAxes.map((c) => c.axis)).toEqual(["A7a"]);
    expect(a7a.outcome).toBe("changed");
    expect(a7a.current.primary).toBe("S-06");
    expect(a7a.current.triggeredRule).toBe(8);
  });

  it("reports every changed two-phase axis in spec order", () => {
    const changes = twoPhaseAxisChanges(phaseB, {
      ...phaseB,
      remapPosture: "full-remap",
      constraintEnforcement: "loud",
      diacriticBehavior: "replacing-cycling",
    });
    expect(changes.map((c) => c.axis)).toEqual(["A4-cycling", "A6", "A7a"]);
  });
});
