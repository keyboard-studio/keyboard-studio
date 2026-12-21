import type { PatternLibraryService } from "../patternLibrary";
import type { Pattern } from "../pattern";
import { toPatternMatch } from "../patternMatch";
import { samplePatterns } from "../fixtures/index";

const byId = new Map(samplePatterns.map((p) => [p.id, p] as const));

export const mockPatternLibrary: PatternLibraryService = {
  listAll() {
    return Promise.resolve([...samplePatterns].sort((a, b) => a.id.localeCompare(b.id)));
  },
  getById(id) {
    return Promise.resolve(byId.get(id));
  },
  // With axes given, S-02 patterns rank first as primaries when diacriticBehavior is "multi-family".
  filterFor(base, axes) {
    const isPrimary = (p: Pattern) => axes?.diacriticBehavior === "multi-family" && p.strategyId === "S-02";
    const qualified = samplePatterns.filter(
      (p) => p.appliesTo.length === 0 || p.appliesTo.includes(base.script) || p.appliesTo.includes(base.id),
    );
    return Promise.resolve(
      [...qualified.filter(isPrimary), ...qualified.filter((p) => !isPrimary(p))].map((p, i) =>
        toPatternMatch(p, i + 1, isPrimary(p) ? "primary-strategy" : "appliesTo-match"),
      ),
    );
  },
};
