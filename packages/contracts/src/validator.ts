// see spec.md section 10 — validator service (Layer A + Layer B)
// see spec.md section 9 — 14 compiler checks (9 TS-portable + 5 WASM-only)

import type { KeyboardIR } from "./keyboard-ir.js";
import type { LintFinding } from "./lintFinding";
import { scanDeadkeyRefs, namedDeadkeyRawStoreNames } from "./ir/deadkeys.js";

/**
 * Spec §10 Layer A checks #2 (duplicate groups) and #3 (duplicate stores) are project-scoped.
 * All sets use case-insensitive comparison (the §10 checks are case-insensitive per the upstream
 * `validation.cpp` rules).
 * @see spec.md §10 Layer A checks #2, #3, #5, #6
 */
export interface FragmentValidationContext {
  existingStores: ReadonlySet<string>;
  existingGroups: ReadonlySet<string>;
  existingDeadkeys: ReadonlySet<string>;
}

/**
 * Layer A runs 9 TS-portable checks per-keystroke and 5 WASM-oracle checks per-compile, all within
 * a single 300 ms debounce cycle (Decision 3, §14).
 * @see spec.md §10
 * @see spec.md §9
 */
export interface ValidatorService {
  /** @see spec.md §10 Layer A / Layer B */
  validate(kmnSource: string): Promise<LintFinding[]>;

  /**
   * A validation failure here surfaces to the user as a slot-fill error, not a compiler error
   * (Decision 1, §14).
   * @see spec.md §6 placeholder substitution semantics
   * @see spec.md §10
   */
  validateFragment(
    kmnFragment: string,
    slots: Record<string, string>,
    projectContext?: FragmentValidationContext
  ): Promise<LintFinding[]>;
}

// Deadkey lifecycle validation (spec 083, Phase 1; issue #1849)

// Studio fan-out store naming: dk_<hex deadkey id>_<bases|output>.
const DEADKEY_STORE_RE = /^dk_([0-9A-Fa-f]+)_(bases|output)$/;

/**
 * Lifecycle regression guards for spec 083 (User Story 6): reports dangling numeric `dk(id)`
 * references (error), ids minted by more than one rule (warning) and `dk_*` fan-out stores no rule
 * references (error), in that order.
 * Pure and read-only: scans the IR, never mutates it (spec §5a). Named/opaque `dk(name)` deadkeys
 * (pre-076 FR-004) carry no numeric id and are out of scope for these numeric checks.
 * @see specs/083-deadkey-lifecycle/spec.md (User Story 6)
 * @see specs/083-deadkey-lifecycle/plan.md (Phase 1)
 */
export function validateDeadkeyLifecycle(ir: KeyboardIR): LintFinding[] {
  const refs = scanDeadkeyRefs(ir);
  const producers = new Map<number, number>();
  const consumed = new Set<number>();
  const ruleReferenced = new Set<number>();
  for (const { id, position } of refs) {
    if (position === "rule-output") producers.set(id, (producers.get(id) ?? 0) + 1);
    else consumed.add(id);
    if (position !== "store-item") ruleReferenced.add(id);
  }

  const findings: LintFinding[] = [];
  const report = (
    severity: LintFinding["severity"],
    code: LintFinding["code"],
    id: number,
    describe: (hex: string) => [message: string, hint: string],
  ) => {
    const [message, hint] = describe(id.toString(16).padStart(4, "0"));
    findings.push({ code, severity, layer: "A", message, hint });
  };
  for (const id of [...consumed].sort((a, b) => a - b)) {
    if (producers.has(id)) continue;
    report("error", "KM_ERROR_DANGLING_DEADKEY_REFERENCE", id, (hex) => [
      `dk(${hex}) is referenced but never produced: no rule outputs dk(${hex}), so the reference can never resolve at runtime.`,
      `Add a trigger rule '+ [KEY] > dk(${hex})' for this id, or remove the dangling reference.`,
    ]);
  }

  // A warning: several triggers arming one deadkey state is legal KMN.
  for (const [id, count] of [...producers].sort((a, b) => a[0] - b[0])) {
    if (count < 2) continue;
    report("warning", "KM_WARN_DUPLICATE_DEADKEY_ID", id, (hex) => [
      `dk(${hex}) is produced by ${count} rules; every trigger arms the same deadkey state, and the inventory lists this as one deadkey. This is legal KMN — but if these were meant to be different deadkeys, they share a state.`,
      "If every trigger should arm the same deadkey, no action is needed. If they were meant to be different deadkeys, re-assign a fresh id to one (spec 083 rename) and give it its own fan-out stores.",
    ]);
  }

  // Stores claimed by named-deadkey rules (typed since #2238; a fragment in pre-#2238 copies)
  // stay live: dk_<allhex>_* is ambiguous by name.
  const namedLive = namedDeadkeyRawStoreNames(ir);
  for (const { name } of ir.stores) {
    const match = DEADKEY_STORE_RE.exec(name);
    if (!match || namedLive.has(name)) continue;
    const id = parseInt(match[1] ?? "", 16);
    if (ruleReferenced.has(id)) continue;
    report("error", "KM_ERROR_ORPHANED_DEADKEY_STORE", id, (hex) => [
      `Store '${name}' looks like a deadkey fan-out store, but no rule references dk(${hex}); it is orphaned dead weight.`,
      `Delete '${name}' (spec 083 delete removes the whole entity), or reattach it to a live deadkey.`,
    ]);
  }

  return findings;
}
