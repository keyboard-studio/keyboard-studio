// see spec.md §7.7 — Gallery output and assignment-map precedence (v1.2.0).
//
// ADDITIVE STEP (issue #368). The gallery's output is a scoped, multi-valued
// mechanism assignment map. This module carries that map as an OPTIONAL field
// on SurveyPhaseResult (see surveyPhaseResult.ts) ALONGSIDE the existing flat
// `selectedPatternIds` — a non-breaking, additive change (minor bump). The
// breaking redesign that collapses `selectedPatternIds` into this map is
// deferred to the #5b joint engine+content session per spec §17; see
// docs/proposal-assignment-map-contract.md.

import type { StrategyId } from "./strategy";

/**
 * Granularity of a {@link MechanismAssignment}, resolved most-specific-first.
 * Precedence: `individual` > `character-class` > `keyboard-default` (§7.7).
 */
export type AssignmentScope =
  | "keyboard-default"
  | "character-class"
  | "individual";

/**
 * The map is computed once per modality (§7.7, §8 "Gallery instantiation").
 * `physical` assignments emit `.kmn` rules + `.kvks`; `touch` assignments
 * emit `.keyman-touch-layout` and are derived from the locked hardware layout.
 */
export type Modality = "physical" | "touch";

/** Who chose this assignment — DISCUS suggestion vs. an explicit author override (§7.7). */
export type AssignmentSource = "discus-suggested" | "user";

/**
 * One access mechanism reaching a target: the pattern that implements it plus
 * the resolved slot values for this instance.
 *
 * @see spec.md §5 (placeholder substitution) §7.3 (strategy cards / mechanisms)
 */
export interface MechanismRef {
  /** The `Pattern.id` implementing this mechanism. */
  patternId: string;
  /**
   * The strategy the pattern implements (`StrategyId`), denormalized from the
   * pattern for ranking/grouping in the gallery. Optional — derivable from the
   * pattern, but cheap to carry.
   */
  strategyId?: StrategyId;
  /**
   * Resolved `{{slotId}} → value` map for this mechanism instance, fed to the
   * scaffolder's placeholder substitution (§5). Absent for slot-less patterns.
   */
  slotValues?: Record<string, string>;
}

/**
 * A scoped assignment: which mechanism(s) produce a target, at what scope, in
 * which modality. The `mechanisms` relation is **many-to-many** — a single
 * target may be reachable by several mechanisms at once (multi-access raises
 * discoverability; §7.7 DISCUS arbitration).
 */
export interface MechanismAssignment {
  /** Precedence level (§7.7): individual > character-class > keyboard-default. */
  scope: AssignmentScope;
  /**
   * What this assignment applies to:
   * - `keyboard-default` → `""` (applies to the whole inventory),
   * - `character-class`  → a class id (e.g. `"tone-vowels"`),
   * - `individual`       → a single character (the NFC grapheme).
   *
   * For a `character-class` assignment the member characters are recorded
   * on the assignment itself ({@link MechanismAssignment.members}) — the
   * author's confirmed class definition, so resolution, coverage, and
   * persistence all read the same membership. Callers may still supply
   * membership explicitly to {@link effectiveMechanisms}.
   */
  target: string;
  /**
   * `character-class` scope only: the member characters (NFC graphemes) the
   * author confirmed for this class, in authoring order. Absent on other
   * scopes, and absent on class assignments recorded before membership was
   * carried here — those resolve only through caller-supplied membership.
   */
  members?: string[];
  /** Desktop vs. touch — assignments are produced once per modality. */
  modality: Modality;
  /** One or more mechanisms reaching the target. Non-empty in a covered map. */
  mechanisms: MechanismRef[];
  /** Whether DISCUS suggested this assignment or the author set it. */
  source?: AssignmentSource;
}

/** Stable identity of an assignment for last-wins merging across phases. */
function assignmentKey(a: MechanismAssignment): string {
  return `${a.modality}\x00${a.scope}\x00${a.target}`;
}

/**
 * Merge assignments from chronologically-ordered phases into one list, with
 * **last-wins** semantics per `(modality, scope, target)` — mirroring the axis
 * merge in {@link mergePhaseResults}. A later phase re-assigning the same target
 * at the same scope replaces the earlier assignment; distinct scopes/targets
 * accumulate. Order within the result is first-appearance of each key.
 */
export function mergeAssignments(
  perPhase: ReadonlyArray<ReadonlyArray<MechanismAssignment> | undefined>
): MechanismAssignment[] {
  // A Map keeps first-insertion order while `set` on an existing key updates the
  // value in place — exactly first-appearance order with last-wins values.
  const byKey = new Map<string, MechanismAssignment>();
  for (const phase of perPhase) {
    for (const a of phase ?? []) {
      byKey.set(assignmentKey(a), a);
    }
  }
  return [...byKey.values()];
}

/**
 * Resolve the **effective** mechanisms reaching `target` in `modality`, applying
 * §7.7 precedence: an `individual` assignment for the target wins; else the
 * first matching `character-class` assignment (for a class the target belongs
 * to); else the `keyboard-default`. Returns `[]` when nothing covers the target.
 *
 * Class membership may be caller-supplied (`classes` = the class ids the
 * target belongs to, most-preferred first); when the caller does not know
 * it, {@link classIdsForChar} derives it from the `members` recorded on the
 * class assignments themselves. Multi-class tie-breaking beyond "first
 * match" is deferred to the joint session.
 *
 * Assumes `assignments` has been deduplicated via {@link mergeAssignments};
 * with duplicate `(modality, scope, target)` keys the first occurrence is used,
 * which may diverge from the merge's last-wins result.
 *
 * @param assignments  The merged assignment list (see {@link mergeAssignments}).
 * @param target       The character (NFC grapheme) to resolve.
 * @param modality     Which modality's assignments to consider.
 * @param classes      Class ids `target` belongs to, in precedence order. Default `[]`.
 */
export function effectiveMechanisms(
  assignments: ReadonlyArray<MechanismAssignment>,
  target: string,
  modality: Modality,
  classes: ReadonlyArray<string> = []
): MechanismRef[] {
  const inModality = assignments.filter((a) => a.modality === modality);

  const individual = inModality.find(
    (a) => a.scope === "individual" && a.target === target
  );
  if (individual) return individual.mechanisms;

  for (const cls of classes) {
    const classMatch = inModality.find(
      (a) => a.scope === "character-class" && a.target === cls
    );
    if (classMatch) return classMatch.mechanisms;
  }

  const dflt = inModality.find((a) => a.scope === "keyboard-default");
  return dflt ? dflt.mechanisms : [];
}

/**
 * Convenience alias for a {@link MechanismAssignment} that is scoped to the
 * touch modality (Phase E output). The type is identical to
 * {@link MechanismAssignment} — `modality` must be `"touch"`. Named separately
 * so Phase E consumers can import a self-documenting type without adding a new
 * interface (the contract field set is sufficient for touch; any touch-specific
 * additions land as optional fields on {@link MechanismAssignment} per §17).
 *
 * @see spec.md §8 Phase E (touch gallery), §7.7 (assignment-map precedence)
 */
export type TouchAssignment = MechanismAssignment;

/**
 * The class ids `char` belongs to, derived from the `members` recorded on
 * the `character-class` assignments in `assignments` (optionally restricted
 * to one modality), in assignment order — the precedence order
 * {@link effectiveMechanisms} expects. Membership comparison is NFC-based so
 * a member recorded in a different normalization form still matches.
 */
export function classIdsForChar(
  assignments: ReadonlyArray<MechanismAssignment>,
  char: string,
  modality?: Modality
): string[] {
  const wanted = char.normalize("NFC");
  const ids: string[] = [];
  for (const a of assignments) {
    if (a.scope !== "character-class") continue;
    if (modality !== undefined && a.modality !== modality) continue;
    if ((a.members ?? []).some((m) => m.normalize("NFC") === wanted)) {
      ids.push(a.target);
    }
  }
  return ids;
}

/**
 * The coverage dead-end check behind criterion **18.6 `KM_LINT_INVENTORY_UNCOVERED`**
 * (§7.7). Returns the inventory characters that resolve to **zero** mechanisms in
 * `modality` after precedence is applied — these are uncoverable dead-ends. An
 * empty result means the assignment map covers the inventory.
 *
 * @param assignments  The merged assignment list.
 * @param inventory    Confirmed inventory characters (NFC graphemes).
 * @param modality     Which modality to check.
 * @param classesOf    Maps a character to the class ids it belongs to (precedence order).
 *                     Defaults to the membership recorded on the class
 *                     assignments themselves ({@link classIdsForChar}), so a
 *                     character covered only via a class assignment is
 *                     credited without the caller threading membership in.
 */
export function uncoveredTargets(
  assignments: ReadonlyArray<MechanismAssignment>,
  inventory: ReadonlyArray<string>,
  modality: Modality,
  classesOf?: (char: string) => ReadonlyArray<string>
): string[] {
  const resolveClasses =
    classesOf ?? ((char: string) => classIdsForChar(assignments, char, modality));
  return inventory.filter(
    (char) =>
      effectiveMechanisms(assignments, char, modality, resolveClasses(char)).length === 0
  );
}
