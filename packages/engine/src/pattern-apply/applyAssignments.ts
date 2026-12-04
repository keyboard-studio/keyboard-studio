// Pattern-apply engine: resolves MechanismAssignment[] to substituted .kmn text.
// Spec references: §5 (slot substitution), §7.7 (assignment-map), §10 (Layer A).
//
// KMN INJECTION STRATEGY — MERGE-BY-GROUP-NAME, ON THE IR
//
//   The merge itself lives in applyAssignmentsToIr.ts (fragments lowered
//   through the codec, merged by group name, stores hoisted before `begin`,
//   a repeat adds nothing). This file is the text entry point: parse the
//   source, apply on the IR, splice the change back onto the original text.
//   A fragment's bare rule lines (no group header) belong to group(main) by
//   convention.
//
// DIVISION OF LABOUR:
//   applyAssignments   — raw injection; accepts a flat MechanismRef[].
//   resolveRenderableMechanisms — applies §7.7 precedence so default-scope
//     mechanisms are NOT emitted when an individual assignment overrides them.
//   applyAssignmentsToVfs — VFS adapter; reads, applies, writes back.

import type {
  MechanismAssignment,
  MechanismRef,
  Modality,
} from "@keyboard-studio/contracts";
import { effectiveMechanisms } from "@keyboard-studio/contracts";
import type { Pattern } from "@keyboard-studio/contracts";
import type { DeadkeyConflict } from "../deadkey-lifecycle/index.js";
import { mechanismKey, resolveAssignmentFragments } from "./assignmentFragments.js";
import type { KeyboardIR } from "@keyboard-studio/contracts";
import { parse } from "../codec/parse.js";
import { applyAssignmentsToIr, projectAssignedKmn } from "./applyAssignmentsToIr.js";
import type { OutputFormOptions } from "./outputFormSeam.js";

/**
 * Result returned by {@link applyAssignments}.
 */
export interface ApplyAssignmentsResult {
  /** The updated .kmn source text with all resolvable fragments injected. */
  kmn: string;
  /**
   * Human-readable warnings for skipped fragments (unknown pattern id, missing
   * required slot, etc.). Empty array means everything applied cleanly.
   */
  warnings: string[];
  /**
   * Explicit deadkey identity conflicts detected during assignment resolution
   * (spec 083 US6 — explicit-over-silent). Currently: `deadkey_single_tap`
   * refs with different `deadkeyName` values sharing one trigger key. Each
   * name-group still merges internally so no pairs are lost, but the
   * collision is reported instead of silently merged; the studio must surface
   * the merge / reassign / cancel choice. Empty array means no conflicts.
   * Backward compatible: additive field, always present.
   */
  conflicts: DeadkeyConflict[];
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Resolve the **renderable** mechanisms for a full inventory of targets,
 * applying §7.7 precedence (individual > character-class > keyboard-default)
 * via {@link effectiveMechanisms} from \@keyboard-studio/contracts.
 *
 * Division of labour:
 *   - `resolveRenderableMechanisms` owns precedence: it ensures a
 *     default-scope mechanism is NOT emitted when an individual-scope
 *     assignment overrides it for the same target.
 *   - `applyAssignments` owns injection: it receives the deduplicated
 *     winning MechanismRef[] and splices them into the .kmn source text.
 *
 * @param assignments  Merged assignment list (from {@link mergeAssignments}).
 * @param inventory    All characters / targets to cover (NFC graphemes).
 * @param classesOf    Returns the class ids a target belongs to (precedence order).
 * @param modality     Which modality to resolve for (default `"physical"`).
 * @returns Deduplicated list of winning MechanismRefs across all inventory targets.
 */
export function resolveRenderableMechanisms(
  assignments: ReadonlyArray<MechanismAssignment>,
  inventory: ReadonlyArray<string>,
  classesOf: (char: string) => ReadonlyArray<string>,
  modality: Modality = "physical"
): MechanismRef[] {
  const seen = new Map<string, MechanismRef>();
  for (const target of inventory) {
    const refs = effectiveMechanisms(
      assignments,
      target,
      modality,
      classesOf(target)
    );
    for (const ref of refs) {
      const key = mechanismKey(ref);
      if (!seen.has(key)) {
        seen.set(key, ref);
      }
    }
  }
  return [...seen.values()];
}

/**
 * Apply a set of physical {@link MechanismAssignment}s to `kmnSource` text:
 * the source is read through the codec, the assignments are applied on the IR
 * ({@link applyAssignmentsToIr}), and the change is projected back onto the
 * original text with `spliceKmn`, so every line outside the edits is kept.
 *
 * A source the codec cannot read, or a change the splice cannot place, leaves
 * the text unchanged and says so in `warnings` (it never throws).
 *
 * @param assignments - Physical assignment map. Touch-modality entries are ignored.
 * @param getPattern  - Resolver: returns the Pattern for a given id, or `undefined`.
 * @param kmnSource   - Current .kmn source text (scaffolder output or empty string).
 * @param options     - The keyboard-wide output form and the marks attachment
 *                      matrix (spec 106 US3). Omitted = output unchanged.
 */
export function applyAssignments(
  assignments: ReadonlyArray<MechanismAssignment>,
  getPattern: (id: string) => Pattern | undefined,
  kmnSource: string,
  options: OutputFormOptions = {},
): ApplyAssignmentsResult {
  let startIr: KeyboardIR;
  try {
    startIr = parse(kmnSource, "assignments").ir;
  } catch (err) {
    const { warnings, conflicts } = resolveAssignmentFragments(assignments, getPattern, options);
    return {
      kmn: kmnSource,
      warnings: [...warnings, `[pattern-apply] the .kmn source could not be read (${String(err)}) — left unchanged`],
      conflicts,
    };
  }
  const applied = applyAssignmentsToIr(startIr, assignments, getPattern, options);
  if (applied.edits.length === 0) {
    return { kmn: kmnSource, warnings: applied.warnings, conflicts: applied.conflicts };
  }
  const projected = projectAssignedKmn(kmnSource, startIr, applied.edits);
  if (!projected.ok) {
    return {
      kmn: kmnSource,
      warnings: [...applied.warnings, `[pattern-apply] could not place the fragments in the .kmn source (${projected.reason}) — left unchanged`],
      conflicts: applied.conflicts,
    };
  }
  return { kmn: projected.text, warnings: applied.warnings, conflicts: applied.conflicts };
}
