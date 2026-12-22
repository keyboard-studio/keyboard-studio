// see spec.md section 10 — validator service (Layer A + Layer B)
// see spec.md section 9 — 14 compiler checks (9 TS-portable + 5 WASM-only)

import type { KeyboardIR } from "./keyboard-ir.js";
import type { LintFinding } from "./lintFinding";
import { scanDeadkeyRefs, namedDeadkeyRawStoreNames } from "./ir/deadkeys.js";

/**
 * Cross-fragment project state {@link ValidatorService.validateFragment} can use to detect
 * collisions a fragment cannot see in isolation.
 *
 * Spec §10 Layer A checks #2 (duplicate groups) and #3 (duplicate stores) are project-scoped; a
 * fragment that declares `store(graveK)` validates in isolation but conflicts at merge time if the
 * project already has a store of the same name. Pass the project's current declared names here so
 * the fragment validator can flag the collision BEFORE merge.
 *
 * All sets use case-insensitive comparison (the §10 checks are case-insensitive per the upstream
 * `validation.cpp` rules); implementations should normalize before adding to the sets.
 * @see spec.md §10 Layer A checks #2, #3, #5, #6
 */
export interface FragmentValidationContext {
  /** Store names already declared in the project (case-insensitive). */
  existingStores: ReadonlySet<string>;
  /** Group names already declared in the project (case-insensitive). */
  existingGroups: ReadonlySet<string>;
  /** Deadkey names already declared. Empty set is fine for new projects. */
  existingDeadkeys: ReadonlySet<string>;
}

/**
 * Service contract for the Layer A (validity) and Layer B (style) validator, packaged as
 * `@keymanapp/kmn-validator`.
 *
 * Layer A runs 9 TS-portable checks per-keystroke and 5 WASM-oracle checks per-compile, all within
 * a single 300 ms debounce cycle (Decision 3, §14). Layer B style rules (AST-based canonical-form
 * checks) share the compile pass.
 *
 * Implementations MUST run the 9 TS-portable checks (identifier validation, duplicate group/store
 * names, deprecated store IDs, deadkey resolution, if()-store resolution, codepoint validation,
 * context statement ordering, index(store,N) offset validity) without invoking the WASM binary.
 * The 5 WASM-only checks (CAPS/NCAPS consistency, unreachable rules, platform() parsing,
 * context(N) offset, named code constants) are deferred to the compile microtask. A TS-check error
 * suppresses the WASM call.
 *
 * @see spec.md §10
 * @see spec.md §9
 */
export interface ValidatorService {
  /**
   * Validate a complete KMN source string: the 9 TS-portable Layer A checks run immediately, then
   * (if no fatal TS error) the WASM oracle for the 5 deferred checks and the Layer B style pass.
   * WASM diagnostics always supersede conflicting TS diagnostics for the same location.
   *
   * @returns Findings deduplicated by (code, location), sorted errors first, then warnings, then hints.
   * @see spec.md §10 Layer A / Layer B
   */
  validate(kmnSource: string): Promise<LintFinding[]>;

  /**
   * Validate a KMN fragment after slot substitution: called right after `{{slotId}}` placeholders
   * are filled, before the fragment is merged into the project `.kmn`. Runs the same Layer A
   * TS-portable checks as `validate()` scoped to the fragment; the WASM oracle runs only when no
   * TS-fatal finding is present.
   *
   * A validation failure here surfaces to the user as a slot-fill error, not a compiler error
   * (Decision 1, §14).
   * @param slots - The substitution map (slotId -> resolved value) for diagnostic context
   *   messages; not re-applied here, just carried forward.
   * @param projectContext - When provided, checks #2 and #3 consult the project's existing names
   *   and flag declarations that would collide at merge time. When omitted, the fragment is
   *   validated in isolation: fine for the first fragment, but downstream merges may surface late.
   * @returns Findings scoped to the fragment; locations are fragment-relative.
   * @see spec.md §6 placeholder substitution semantics
   * @see spec.md §10
   * @see FragmentValidationContext
   */
  validateFragment(
    kmnFragment: string,
    slots: Record<string, string>,
    projectContext?: FragmentValidationContext
  ): Promise<LintFinding[]>;
}

// Deadkey lifecycle validation (spec 083, Phase 1; issue #1849)

// The studio's own fan-out store naming convention (see the `deadkey-single-tap` pattern:
// `store(dk_{{deadkeyName}}_bases)`): dk_<hex>_<bases|output>, the hex group being the numeric
// deadkey id the store belongs to.
const DEADKEY_STORE_RE = /^dk_([0-9A-Fa-f]+)_(bases|output)$/;

/**
 * Lifecycle regression guards for spec 083 (User Story 6): after any deadkey
 * define/rename/delete/retarget mutation, the IR must satisfy, in this order:
 *
 * (a) **No dangling `dk(id)` references.** Every numeric id referenced in a rule context or store
 *     item must be produced by some rule's output; a reference with no producer can never resolve
 *     at runtime. (error)
 * (b) **No silent duplicate numeric ids.** More than one rule minting the same id is a warning:
 *     several triggers arming one state is legal KMN (every trigger works). The warning flags the
 *     intent ambiguity (triggers meant to be *different* deadkeys silently share a state) and the
 *     inventory offers an author-initiated re-mint repair, never a silent rewrite. The studio's own
 *     mutations never produce this (allocate/rename guard ids), so it fires only on imported or
 *     hand-edited keyboards.
 * (c) **No orphaned `dk_*` stores.** A `dk_<hex>_bases` / `dk_<hex>_output` store whose id no rule
 *     references is dead weight left by a half-deleted deadkey, unless an opaque named-deadkey
 *     rule claims it. (error)
 *
 * Pure and read-only: scans the IR, never mutates it (spec §5a). Named/opaque `dk(name)` deadkeys
 * (pre-076 FR-004) carry no numeric id and are out of scope for these numeric checks.
 * Returns one {@link LintFinding} per violation (Layer A); an empty array means the IR is clean.
 *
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

  // A warning, not an error: several triggers arming one deadkey state (e.g. plain + SHIFT
  // variants) is legal KMN, the keyboard compiles and types correctly; only the intent is ambiguous.
  for (const [id, count] of [...producers].sort((a, b) => a[0] - b[0])) {
    if (count < 2) continue;
    report("warning", "KM_WARN_DUPLICATE_DEADKEY_ID", id, (hex) => [
      `dk(${hex}) is produced by ${count} rules; every trigger arms the same deadkey state, and the inventory lists this as one deadkey. This is legal KMN — but if these were meant to be different deadkeys, they share a state.`,
      "If every trigger should arm the same deadkey, no action is needed. If they were meant to be different deadkeys, re-assign a fresh id to one (spec 083 rename) and give it its own fan-out stores.",
    ]);
  }

  // Stores claimed by named-deadkey rules count as live: the numeric-only scan cannot see a
  // name-keyed referrer (typed since #2238; a fragment in persisted pre-#2238 copies), and a store
  // shaped dk_<allhex>_* is ambiguous by name alone.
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
