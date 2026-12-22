// orth.display-difficulty derivation (spec 041 P3, FR-030/031).
// boundaries are ALSO recorded as derivation params in the facet YAML (FR-031),
import { firstVersionOfScript } from "./ucd/generated/scriptLookup.js";

export type DisplayDifficulty = "well-supported" | "partially-supported" | "poorly-supported";

// content/facets/orth/display-difficulty.yaml (FR-031):
export const DISPLAY_DIFFICULTY_ERA_BOUNDARIES = {
  partiallyFromMajor: 6,
  poorlyFromMajor: 11,
} as const;

export function displayDifficultyOfScript(
  script: string,
  { puaObserved }: { puaObserved: boolean },
): DisplayDifficulty {
  const { partiallyFromMajor, poorlyFromMajor } = DISPLAY_DIFFICULTY_ERA_BOUNDARIES;
  if (puaObserved) return "poorly-supported";
  const version = firstVersionOfScript(script);
  if (!version || (version[0] >= partiallyFromMajor && version[0] < poorlyFromMajor)) return "partially-supported";
  return version[0] < partiallyFromMajor ? "well-supported" : "poorly-supported";
}
