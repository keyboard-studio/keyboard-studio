import type { Criterion } from "./criteria";
import { CriterionSchema } from "./schemas";
import data from "../data/criteria.json" with { type: "json" };

export const ALL_CRITERIA: readonly Criterion[] = CriterionSchema.array().parse(data) as readonly Criterion[];

export const CRITERIA_BY_BAND: Readonly<Record<Criterion["band"], readonly Criterion[]>> = (() => {
  const inBand = (band: Criterion["band"]) => ALL_CRITERIA.filter((c) => c.band === band);
  return {
    "scaffolder-bake": inBand("scaffolder-bake"),
    "layer-c-enforce": inBand("layer-c-enforce"),
    "yellow-survey": inBand("yellow-survey"),
    "red-checklist": inBand("red-checklist"),
  };
})();
