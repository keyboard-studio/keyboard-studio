// Cause-predicate library (spec 041 US1, T005; FR-002/003/004, research R4).
// fit, the set is `gap-omission` — the residue (FR-002), not a predicate.
// (FR-003). Ordering is significant (first-match-wins, FR-006) — more specific,
// Starter library (FR-003):
// than a gap (FR-004). On abugida/abjad the guard fails and the set falls
import type { CauseTag, ClassifierContext, ExceptionSite } from "./types.js";

// ISO-15924 codes for the alphabetic-with-diacritics families (FR-004).
const ALPHABETIC_DIACRITIC_FAMILIES = ["Latn", "Cyrl", "Grek"];

export interface CausePredicate {
  id: Exclude<CauseTag, "gap-omission">;
  guard(ctx: ClassifierContext): boolean;
  fits(exceptions: ExceptionSite[], ctx: ClassifierContext): boolean;
}

export const CAUSE_PREDICATES: readonly CausePredicate[] = [
  {
    id: "principled-split",
    guard: (ctx) => ALPHABETIC_DIACRITIC_FAMILIES.includes(ctx.scriptFamily!),
    fits: (exceptions) => exceptions.length > 0 && exceptions.every((e) => /^\p{M}+$/u.test(e.observedValue)),
  },
  {
    id: "capacity-forced",
    guard: () => true,
    fits: (exceptions) => exceptions.length > 0 && exceptions.every((e) => e.location.startsWith("overflow")),
  },
];

// `CAUSE_PREDICATES`); `gap-omission` when no predicate fits (FR-002). An empty
export function tagExceptionSet(
  exceptions: ExceptionSite[],
  ctx: ClassifierContext,
  predicates: readonly CausePredicate[] = CAUSE_PREDICATES,
): CauseTag | null {
  if (exceptions.length === 0) return null;
  return predicates.find((p) => p.guard(ctx) && p.fits(exceptions, ctx))?.id ?? "gap-omission";
}
