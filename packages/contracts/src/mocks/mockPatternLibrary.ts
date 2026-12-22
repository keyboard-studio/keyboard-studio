// see spec.md section 5 / section 7.2 / section 8 step 4 — PatternLibraryService mock

import type { PatternLibraryService } from "../patternLibrary";
import type { Pattern } from "../pattern";
import { toPatternMatch } from "../patternMatch";
import { samplePatterns } from "../fixtures/index";

/** In-memory index keyed by Pattern.id. */
const byId = new Map<string, Pattern>(
  samplePatterns.map((p) => [p.id, p])
);

/** @see spec.md §5 / §7.2 / §8 step 4 */
export const mockPatternLibrary: PatternLibraryService = {
  listAll: () =>
    Promise.resolve([...samplePatterns].sort((a, b) => a.id.localeCompare(b.id))),

  getById: (id) => Promise.resolve(byId.get(id)),

  filterFor(base, axes) {
    // MOCK ONLY — not a faithful subset of §7.2; the real service must run the full 12-rule decision
    // tree. With axes, "multi-family" ranks S-02 patterns first as "primary-strategy" so unit tests
    // can observe rank changes; the mapping itself is NOT in spec.md §7.2 and must not be treated as
    // authoritative. Qualified means `appliesTo` includes base.script or base.id, or is empty. Every
    // other qualified pattern gets "appliesTo-match", and without axes all do. Reorder patterns are
    // always included (the mock applies no Three-group exclusion).
    const isPrimary = (p: Pattern) =>
      axes?.diacriticBehavior === "multi-family" && p.strategyId === "S-02";
    const qualified = samplePatterns.filter(
      (p) =>
        p.appliesTo.length === 0 ||
        p.appliesTo.includes(base.script) ||
        p.appliesTo.includes(base.id)
    );
    return Promise.resolve(
      [...qualified.filter(isPrimary), ...qualified.filter((p) => !isPrimary(p))].map(
        (p, i) => toPatternMatch(p, i + 1, isPrimary(p) ? "primary-strategy" : "appliesTo-match")
      )
    );
  },
};

/**
 * Synchronous counterpart to `mockPatternLibrary.getById()` over the same fixture index, for
 * pure/non-async call sites (see `browserPatternLibrary.ts`'s and `services.ts`'s
 * `getPatternByIdSync`, which switches between the two on `USE_REAL`).
 */
export function mockPatternByIdSync(id: string): Pattern | undefined {
  return byId.get(id);
}
