// draftPersistence — durable localStorage draft so an in-progress authoring
// session survives a hard reload / tab reopen / OAuth redirect return.
//
// This module is the reload-survival counterpart to persistWorkingCopy.ts
// (which snapshots to sessionStorage across an OAuth redirect only). The
// durable draft persists BOTH the working copy AND the traversal state (the
// "where am I in the walk" position), keyed per-project so the multi-project
// index (US3a / FR-014) is additive rather than a key-scheme migration. The
// one thing additive-ness does NOT give for free: drafts written before the
// index existed have no index row, so "My keyboards" would not list them.
// `reconcileProjectIndex` adopts those on read (US3 / SC-003).
//
// See specs/034-mvp-authoring-walk/contracts/persistence.md (the UI contract)
// and specs/034-mvp-authoring-walk/data-model.md (the DurableDraft envelope).
//
// Article IV: installDraftAutosave's debounce is a SEPARATE lightweight timer,
// never the 300ms validator/WASM-oracle debounce cycle and never a second
// validation path — see the comment on installDraftAutosave below.

import {
  AnswerTypeSchema,
  DecisionProposalSourceSchema,
  type DecisionPayload,
  type DeclaredRole,
} from "@keyboard-studio/contracts";
import {
  clearGuardRuleIdsIfModelsChanged,
  prepareWorkingCopySnapshot,
  repairOpenDraftDescriptor,
  snapshotWorkingCopyData,
} from "./persistWorkingCopy.ts";
import { useWorkingCopyStore } from "../stores/workingCopyStore.ts";
import { useGuardIntentStore } from "../stores/guardIntentStore.ts";
import { clearOpenSession, useOpenUndoStore, type OpenUndoRecord } from "../stores/openUndoStore.ts";
import { useTestingStore, mergeTestingRecords } from "../stores/testingStore.ts";
import type { WorkingCopyData } from "../stores/workingCopyStore.ts";
import {
  applyTraversalSnapshot,
  snapshotTraversal,
  useSurveySessionStore,
} from "../stores/surveySessionStore.ts";
import {
  getCharacterInventoryValue,
  inventoryOps,
  restoreInventoryFromSnapshot,
} from "../survey/useInventoryDraft.ts";
import type {
  DraftProvenance,
  InvisibleDecision,
  PhaseBDraftSnapshotShape,
} from "../survey/phaseBDraftOps.ts";
import {
  applySurveyAnswerSnapshot,
  getSurveyAnswerSnapshot,
  useSurveyAnswerStore,
  type SavedAnswer,
  type StepAnswers,
  type StepStatus,
  type SurveyAnswerSnapshot,
} from "../stores/surveyAnswerStore.ts";
import { DEFAULT_PHASE_B_FONT, isPhaseBFontValue } from "../survey/surveyStyles.ts";
import { deriveProjectLabel } from "./projectLabel.ts";
import { answerFilledIds } from "../survey/questions/answerFilledIds.ts";
import {
  applyDecisionRecordSnapshot,
  snapshotDecisionRecord,
  useDecisionLogStore,
} from "../decisions/decisionLogStore.ts";
import { parseDecisionRecord, shedDecisionDetail } from "@keyboard-studio/engine";
import { alphabetKeyOf } from "../steps/evidence.ts";
import { questionRegistry, RETIRED_QUESTION_DECISIONS } from "../survey/questions/registry.ts";
import {
  applyDecisionSnapshot,
  getDecisionSnapshot,
  peekDecision,
  useDecisionStore,
} from "../stores/decisionStore.ts";
import {
  applyCriteriaRecordSnapshot,
  getCriteriaRecordSnapshot,
  useCriteriaRecordStore,
  EMPTY_CRITERIA_RECORD,
} from "../stores/criteriaRecordStore.ts";
import { deriveIdentityResult, deriveScaffoldSpec } from "../decisions/identitySelectors.ts";
import { stepHasSettles } from "../decisions/screenSettles.ts";
import { answerProvenance } from "../decisions/answerProvenance.ts";
import type { Decision, DecisionId, DecisionSet } from "../decisions/decisionTypes.ts";
import type { MigrationOrphan } from "./draftTypes.ts";
// Re-exported (not just imported) so existing external consumers of this
// module (draftPersistence.test.ts, StudioShell.tsx, etc.) keep importing
// `DurableDraft`/`ProjectIndexEntry`/`DraftMeta` from here unchanged, even
// though all three now LIVE in the dependency-free draftTypes.ts leaf — see
// that module's header for why `DurableDraft` moved out of this file (a
// depcruise-flagged type-only cycle through serverDraftStore.ts).
export type { DurableDraft, ProjectIndexEntry, DraftMeta } from "./draftTypes.ts";
import type { DurableDraft, ProjectIndexEntry, DraftMeta, TestingRecord } from "./draftTypes.ts";
import {
  saveServerDraft,
  saveServerDraftBeacon,
  clearServerDraft,
  type ServerDraftMeta,
} from "./serverDraftStore.ts";

// ---------------------------------------------------------------------------
// Key scheme (T004) — per-project, versioned localStorage keys.
// ---------------------------------------------------------------------------

/**
 * localStorage key namespace for durable drafts. The full key for a project is
 * `${DRAFT_KEY_PREFIX}${projectKey}.v${DRAFT_VERSION}` (see draftKey). The
 * per-project namespace (not one global key) is what lets a future draft index
 * (`ks.draftIndex.v1`) enumerate drafts without a data migration (FR-014).
 */
export const DRAFT_KEY_PREFIX = "ks.draft." as const;

/**
 * Current draft envelope version. On boot, a draft whose stored version does
 * not equal this is discarded, not migrated (VR-1) — an MVP-appropriate policy
 * that prevents a stale-shape draft from rehydrating into a changed store.
 *
 * Spec 088 FR-007 bumped this 1 → 2 (the `decisions` slice). The bump is
 * safe by construction, not by the old policy: every reader migrates a v1
 * envelope before any version gate runs and also looks under the legacy
 * `.v1` key suffix (see `migrateDraftEnvelope` / `readRawDraft`, plan
 * Risk R-1), so no existing author's draft is discarded by the bump.
 */
export const DRAFT_VERSION = 2 as const;

/**
 * The namespaced, versioned localStorage key for a project's durable draft.
 *
 * @param projectKey  A stable per-project id (derived from the working copy's
 *                    keyboard id at instantiation). The MVP only ever reads/
 *                    writes one such key at a time.
 * @returns e.g. `ks.draft.my_kbd.v2`.
 */
export function draftKey(projectKey: string): string {
  return `${DRAFT_KEY_PREFIX}${projectKey}.v${DRAFT_VERSION}`;
}

/**
 * localStorage key for the single "which project is active" pointer. Lets
 * boot resolve the one durable draft to load without a full index (G-3). The
 * multi-project index below (`DRAFT_INDEX_KEY`) is the "My keyboards" list
 * this pointer was always meant to be the one-project special case of.
 */
const ACTIVE_PROJECT_KEY = "ks.draft.active" as const;

/**
 * localStorage key for the multi-project index (US3a / FR-014 — "My
 * keyboards"). Stores a `ProjectIndexEntry[]`: a lightweight per-project row
 * (no working-copy payload) so the list can render without deserializing
 * every project's full `DurableDraft`. Kept up to date by `saveDraft` (upsert)
 * and `clearDraft` (remove) — every write to a per-project draft record has a
 * matching write to this index, so no new drift can originate in this build.
 * Drafts written before this key existed are backfilled by
 * `reconcileProjectIndex` (US3 / SC-003).
 */
export const DRAFT_INDEX_KEY = "ks.draftIndex.v1" as const;

/**
 * Reserved projectKey for a survey session with no instantiated working copy
 * yet. Ported from the dev reference implementation (draftAutosave.ts) for
 * interface parity, but NOT currently produced by any call site on main:
 * `saveDraft`'s VR-2 guard already refuses to persist before instantiation,
 * and `installDraftAutosave` is only ever installed with a real
 * `deriveProjectKeyFromWorkingCopy` result (see StudioShell's `doCommit`) —
 * so main never actually writes a draft keyed under this sentinel today.
 * Exported so a future pre-instantiation persistence build (or a caller
 * migrating a dev-shaped index) has a stable name to check against, and so
 * `MyKeyboardsList`'s ported display-label fallback (which treats this key as
 * "not a real name") continues to compile.
 */
export const PENDING_PROJECT_KEY = "__pending__" as const;

// ---------------------------------------------------------------------------
// DurableDraft envelope (data-model.md) — the type itself now lives in
// draftTypes.ts (imported/re-exported above); see that module's header for
// why. This module still owns all its read/write LOGIC (save/load/clear/
// index maintenance) below, unchanged.
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// projectKey derivation
//
// "A stable per-project id derived from the working copy's keyboard id at
// instantiation" (data-model.md). `identity.keyboardId` is the authoritative
// source once set, but for Track 1 (instantiateFromStart) `identity` is reset
// to null immediately at instantiation and only gains `keyboardId` later (at
// the project_name step) — so `startKeyboard.id` is the immediate fallback,
// available from the first instant of EITHER track's instantiation. Track 2
// (instantiateFromExisting) sets identity.keyboardId = keyboard.id right away,
// so both sources agree there.
// ---------------------------------------------------------------------------

/** Narrow slice of WorkingCopyData needed to derive the per-project key. */
export type ProjectKeySource = Pick<WorkingCopyData, "identity" | "startKeyboard">;

/**
 * Derive the stable per-project key from working-copy state. Returns null
 * before any instantiation (both sources absent).
 */
export function deriveProjectKeyFromWorkingCopy(wc: ProjectKeySource): string | null {
  return wc.identity?.keyboardId ?? wc.startKeyboard?.id ?? null;
}

// ---------------------------------------------------------------------------
// Active-project pointer
// ---------------------------------------------------------------------------

/**
 * Read the currently-active project key, or null if none is recorded (fresh
 * install, or cleared by start-over). Used at boot to resolve which draft to
 * load without an index (G-3).
 */
export function resolveActiveProjectKey(): string | null {
  try {
    return localStorage.getItem(ACTIVE_PROJECT_KEY);
  } catch {
    // Security/quota restriction reading localStorage — treat as "no active project".
    return null;
  }
}

/**
 * Record `projectKey` as the active project. Called at draft-write time
 * (saveDraft) and at autosave-install time (installDraftAutosave) so the
 * pointer exists even before the first debounced save completes.
 */
export function setActiveProjectKey(projectKey: string): void {
  try {
    localStorage.setItem(ACTIVE_PROJECT_KEY, projectKey);
  } catch {
    // VR-4-equivalent: quota/security failure — never throw into the authoring flow.
  }
}

/**
 * Unconditionally clear the active-project pointer (start-over, research D5).
 * Clearing regardless of the current value is intentional: after start-over
 * there should be no active project, full stop.
 */
export function clearActiveProjectKey(): void {
  try {
    localStorage.removeItem(ACTIVE_PROJECT_KEY);
  } catch {
    // VR-4: quota/security failure — never throw into the authoring flow.
  }
}

// ---------------------------------------------------------------------------
// Multi-project index ("My keyboards", US3a / FR-014) — storage primitives.
//
// Ported from the dev reference implementation's project-index scheme
// (draftAutosave.ts) onto main's `ks.draftIndex.v1` key. Every helper here is
// a plain localStorage read/write over `ProjectIndexEntry[]`; the actual
// upsert/remove call sites live in `saveDraft`/`clearDraft` below, so no NEW
// drift from the set of `ks.draft.<key>.v1` records can originate in this
// build. Records written BEFORE the index existed (main has persisted
// per-project drafts since spec 034) are the one pre-existing source of drift,
// and `reconcileProjectIndex` below adopts them on read — see its doc comment.
// ---------------------------------------------------------------------------

function readProjectIndex(): ProjectIndexEntry[] {
  try {
    const raw = localStorage.getItem(DRAFT_INDEX_KEY);
    if (raw === null) return [];
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as ProjectIndexEntry[]) : [];
  } catch {
    return [];
  }
}

function writeProjectIndex(entries: ProjectIndexEntry[]): void {
  try {
    localStorage.setItem(DRAFT_INDEX_KEY, JSON.stringify(entries));
  } catch {
    // VR-4: quota/security failure — never throw into the authoring flow.
  }
}

/** Insert or replace a project's index row (matched by projectKey). */
function upsertIndexEntry(entry: ProjectIndexEntry): void {
  const entries = readProjectIndex();
  const idx = entries.findIndex((e) => e.projectKey === entry.projectKey);
  if (idx === -1) entries.push(entry);
  else entries[idx] = entry;
  writeProjectIndex(entries);
}

function removeIndexEntry(projectKey: string): void {
  writeProjectIndex(readProjectIndex().filter((e) => e.projectKey !== projectKey));
}

/** Carry over an existing project's status/prUrl so autosave never downgrades a submitted project back to "draft". */
function existingStatusOverrides(
  projectKey: string,
): { status?: "draft" | "submitted"; prUrl?: string | null } | undefined {
  const existing = readProjectIndex().find((e) => e.projectKey === projectKey);
  return existing === undefined ? undefined : { status: existing.status, prUrl: existing.prUrl };
}

/**
 * Merge two rows' lifecycle fields, keeping the STRONGEST status
 * ("submitted" beats "draft") and that side's `prUrl`, regardless of which
 * side (`a` or `b`) happens to be the one physically surviving a
 * `reconcileRenamedProjectRows` merge (Finding 2 fix).
 *
 * Before this helper existed, a merge only ever consulted the SURVIVOR's own
 * current row (`existingStatusOverrides(survivorKey)`) — so a submission
 * filed under the STALE key (an author who submitted under the original
 * base-id filing, then kept editing under a since-renamed key) vanished
 * outright the moment the stale row was `clearDraft`-ed: no code path ever
 * read `stale`'s own `status`/`prUrl` before deleting it. Comparing both
 * sides here and keeping whichever is "submitted" (falling back to `a` when
 * neither is) closes that gap for BOTH of the function's branches — the
 * "stale is newer, relocate" branch and the far more common "survivor is
 * already newer, no relocate" branch, which previously did not call this at
 * all.
 */
function strongestStatusOverrides(
  a: { status?: "draft" | "submitted"; prUrl?: string | null } | undefined,
  b: { status?: "draft" | "submitted"; prUrl?: string | null } | undefined,
): { status?: "draft" | "submitted"; prUrl?: string | null } | undefined {
  if (a?.status === "submitted") return a;
  if (b?.status === "submitted") return b;
  return a ?? b;
}

/**
 * Whether `projectKey`'s stored "My keyboards" index row is already
 * `status: "submitted"` — i.e. FROZEN against further autosave/cloud-sync
 * writes (a submitted project is not re-editable). Used by `saveDraft` and
 * `startCloudSync` to veto a write before it can overwrite the submitted
 * snapshot.
 */
function isProjectFrozen(projectKey: string): boolean {
  return readProjectIndex().some((e) => e.projectKey === projectKey && e.status === "submitted");
}

/** `{ testing }` when there is a record, `{}` otherwise (exactOptionalPropertyTypes). */
function testingField(record: TestingRecord | undefined): { testing?: TestingRecord } {
  return record !== undefined ? { testing: record } : {};
}

/** The testing record stored locally under `projectKey`, without applying anything (spec 094 R6). */
function readStoredTestingRecord(projectKey: string): TestingRecord | undefined {
  try {
    const raw = localStorage.getItem(draftKey(projectKey));
    if (raw === null) return undefined;
    const testing = (JSON.parse(raw) as Partial<DurableDraft>).testing;
    return testing !== null && typeof testing === "object" ? testing : undefined;
  } catch {
    return undefined;
  }
}

/** Build the ProjectIndexEntry mirror of a DurableDraft for a given project key. */
function buildIndexEntry(
  projectKey: string,
  draft: DurableDraft,
  overrides?: { status?: "draft" | "submitted"; prUrl?: string | null },
): ProjectIndexEntry {
  return {
    projectKey,
    savedAt: draft.savedAt,
    activeStepId: draft.traversal.activeStepId,
    label: draft.displayName,
    langTag: draft.languageTag,
    status: overrides?.status ?? "draft",
    prUrl: overrides?.prUrl ?? null,
  };
}

/**
 * Derive the server metadata row for one project. `projectKey` becomes the
 * server's `draftId` (and, when it's a real key rather than the reserved
 * pending slot, also `keyboardId` — display-only on the server).
 */
function buildServerMeta(
  draft: DurableDraft,
  projectKey: string,
  overrides?: { status?: "draft" | "submitted"; prUrl?: string | null },
): ServerDraftMeta {
  return {
    savedAt: draft.savedAt,
    activeStepId: draft.traversal.activeStepId,
    label: draft.displayName,
    keyboardId: projectKey === PENDING_PROJECT_KEY ? null : projectKey,
    schemaVersion: draft.version,
    draftId: projectKey,
    status: overrides?.status ?? "draft",
    prUrl: overrides?.prUrl ?? null,
  };
}

/**
 * Adopt every `ks.draft.<projectKey>.v1` record that has no matching
 * `ks.draftIndex.v1` row into the index. Returns how many rows were adopted
 * (0 in the steady state).
 *
 * WHY THIS EXISTS (US3 / SC-003 — zero silent data loss). `saveDraft` and
 * `clearDraft` keep the index in lockstep with the draft records *they* write,
 * so no drift can originate here. But the per-project draft records predate
 * the index: main's draft engine has been writing `ks.draft.<key>.v1` since
 * spec 034 while `DRAFT_INDEX_KEY` only arrives with "My keyboards" (US3a).
 * Every draft an author saved before this feature ships therefore exists on
 * disk with no index row, and since `listDrafts` reads only the index, those
 * drafts would be invisible in "My keyboards" — present in localStorage,
 * unreachable from the UI — until the author happened to re-save that exact
 * project. This is the real shape of the legacy-draft gap; there is no
 * separate legacy single-slot key to migrate (main never had one — see the
 * key-scheme note in specs/072-my-keyboards/spec.md).
 *
 * Read-only with respect to draft records: unlike `loadDraft`, a record this
 * pass cannot adopt is SKIPPED, never deleted. Enumeration is not the place to
 * destroy data — a version-mismatched record is still `loadDraft`'s to discard
 * (VR-1) at the point the author actually opens it.
 *
 * Skipped (and why):
 * - version mismatch (VR-1) — not resumable under this build's envelope.
 * - malformed / unparseable (VR-3) — no trustworthy row to synthesize.
 * - `workingCopy` not really instantiated (VR-2) — `loadDraft` refuses these,
 *   so a card for one would render a Resume button that does nothing.
 *   `saveDraft` CAN now write such a record (the F6 pending-slot relaxation,
 *   `PENDING_PROJECT_KEY` + `hasMeaningfulProgress()`), but that write never
 *   reaches the index in the first place — `saveDraft` gates its
 *   `upsertIndexEntry` call to real project keys.
 * - the reserved `PENDING_PROJECT_KEY` slot, EXPLICITLY by name (not merely
 *   as a side effect of the VR-2 check above). An earlier version of this
 *   comment claimed the pending slot's record is always uninstantiated, so
 *   the VR-2 check alone was "enough" to exclude it — that is false: the F6
 *   relaxation can write a pending-slot record whose `workingCopy` IS already
 *   instantiated (pre-instantiation identity progress recorded while an
 *   EARLIER, still-active real project's working copy happens to be the one
 *   loaded), which would pass the VR-2 check and get adopted as a phantom "My
 *   keyboards" card. See this module's test suite for the adversarial case
 *   this closes.
 *
 * Idempotent: a second call adopts nothing, because the first gave every
 * record an index row. Adopted rows land as `status: "draft"` / `prUrl: null`
 * — a pre-index record carries no submission state by construction.
 */
export function reconcileProjectIndex(): number {
  // Snapshot the key list BEFORE touching the index: adopting a row writes
  // DRAFT_INDEX_KEY, which can itself change localStorage's key ordering
  // mid-enumeration.
  const keys: string[] = [];
  try {
    for (let i = 0; i < localStorage.length; i += 1) {
      const key = localStorage.key(i);
      if (key !== null) keys.push(key);
    }
  } catch {
    return 0; // VR-4: a security/quota failure must never throw into boot.
  }

  // Spec 088 (C-4.2): the boot scan also finds envelopes under the legacy
  // `.v1` suffix, so a pre-bump draft is adopted (and migrated on load)
  // instead of becoming invisible when DRAFT_VERSION moves to 2.
  const suffixes =
    (DRAFT_VERSION as number) === LEGACY_DRAFT_VERSION
      ? [`.v${DRAFT_VERSION}`]
      : [`.v${DRAFT_VERSION}`, `.v${LEGACY_DRAFT_VERSION}`];
  const indexed = new Set(readProjectIndex().map((e) => e.projectKey));
  let adopted = 0;

  for (const key of keys) {
    // `ks.draft.active` (no `.v1` suffix) and `ks.draftIndex.v1` (different
    // prefix — "ks.draftI" !== "ks.draft.") both fall out here.
    const suffix = suffixes.find((s) => key.endsWith(s));
    if (!key.startsWith(DRAFT_KEY_PREFIX) || suffix === undefined) continue;
    const projectKey = key.slice(DRAFT_KEY_PREFIX.length, key.length - suffix.length);
    if (projectKey === "" || indexed.has(projectKey)) continue;
    // The reserved pending-slot record is excluded from the index BY NAME,
    // not merely by the VR-2 instantiationMode-null check below. This
    // module's own doc comment used to claim those two things always
    // coincide ("the only uninstantiated record on disk is the pending slot
    // itself"), but `saveDraft`'s F6 relaxation can write a PENDING_PROJECT_KEY
    // record whose `workingCopy` IS already instantiated (identity-only
    // progress recorded while a working copy from an EARLIER, still-active
    // real project happens to be loaded) — that record would otherwise pass
    // the instantiationMode check below and get adopted as a phantom "My
    // keyboards" card. Excluding it here, unconditionally, is the same rule
    // `saveDraft` itself already applies before ever calling `upsertIndexEntry`.
    if (projectKey === PENDING_PROJECT_KEY) continue;

    try {
      const raw = localStorage.getItem(key);
      if (raw === null) continue;
      const parsed = JSON.parse(raw) as DurableDraft;
      if (parsed === null || typeof parsed !== "object") continue;
      // Spec 088 (C-4.2): migrate before the version gate.
      const envelope = migrateIfLegacy(parsed);
      if (envelope.version !== DRAFT_VERSION) continue;
      if (typeof envelope.savedAt !== "number") continue;
      if (envelope.traversal === null || typeof envelope.traversal !== "object") continue;
      if (
        envelope.workingCopy === null ||
        typeof envelope.workingCopy !== "object" ||
        envelope.workingCopy.instantiationMode === null
      ) {
        continue;
      }
      upsertIndexEntry(buildIndexEntry(projectKey, envelope));
      indexed.add(projectKey);
      adopted += 1;
    } catch {
      continue; // VR-3: unparseable/wrong-shaped — skip, leave the record alone.
    }
  }

  return adopted;
}

/**
 * Read + shape-validate one project's draft envelope for reconciliation
 * purposes only (NOT `loadDraft` — never mutates a store, never touches the
 * active pointer, never discards a bad record). Returns null for anything
 * that isn't a well-formed, version-matched envelope with a real working
 * copy: a reconciliation pass has no business acting on a record it can't
 * trust.
 */
function readEnvelopeForReconciliation(projectKey: string): DurableDraft | null {
  try {
    const raw = readRawDraft(projectKey);
    if (raw === null) return null;
    const parsed = JSON.parse(raw) as DurableDraft;
    if (parsed === null || typeof parsed !== "object") return null;
    // Spec 088 (C-4.2): migrate before the version gate, legacy key included.
    const envelope = migrateIfLegacy(parsed);
    if (envelope.version !== DRAFT_VERSION) return null;
    if (typeof envelope.savedAt !== "number") return null;
    if (envelope.workingCopy === null || typeof envelope.workingCopy !== "object") return null;
    return envelope;
  } catch {
    return null;
  }
}

/**
 * One-time (idempotent) reconciliation, sibling to `reconcileProjectIndex`,
 * for "My keyboards" index rows left duplicated by the pre-fix defect this
 * module now closes at the source (see `migrateProjectKeyIfChanged` /
 * `installDraftAutosave`): an author who renamed a project mid-session,
 * before this fix shipped, could end up with the SAME project filed under
 * BOTH its original key and its renamed key, because `upsertIndexEntry` only
 * ever matches an exact `projectKey` — it has no notion of "these two rows
 * are the same project." This pass finds and merges exactly that shape.
 * Steady-state cost after the first pass on a given browser is a linear scan
 * that merges nothing.
 *
 * MERGE PREDICATE — deliberately conservative (a missed merge is a cosmetic
 * annoyance; a wrong merge destroys an author's work), and NEVER consults
 * `displayName`. Two distinct index rows `stale` (key K1) and `survivor` (key
 * K2, K1 !== K2) are merged only when BOTH hold:
 *
 *   1. `deriveProjectKeyFromWorkingCopy(stale's OWN stored envelope) === K2`
 *      — `stale`'s own on-disk content (its `identity.keyboardId ??
 *      startKeyboard.id`, the exact lineage `deriveProjectKeyFromWorkingCopy`
 *      already uses everywhere else in this module) says it belongs under
 *      K2, not the K1 it happens to be filed under. This is a POSITIVE claim
 *      from the stale record's own content, not an outside guess.
 *   2. `deriveProjectKeyFromWorkingCopy(survivor's OWN stored envelope) ===
 *      K2` — `survivor` is SELF-consistent: it is filed exactly where its own
 *      content says it belongs.
 *
 * Two genuinely distinct keyboards that happen to share a display name are
 * each self-consistent under condition 2 (their own derived key equals their
 * own filed key) — self-consistency is the NORMAL case, not evidence of
 * relatedness — so condition 1 never holds for either of them against the
 * other, and this predicate never even considers merging them. See this
 * module's test suite for the negative case pinning exactly that.
 *
 * On a match, keeps the newer-`savedAt` content under the SURVIVOR key K2
 * (ordinarily already K2's own row — see the defect mechanism above — but
 * compared rather than assumed, in case of an unusual/hand-edited pair),
 * merges the STRONGEST lifecycle status + `prUrl` from either side
 * (`strongestStatusOverrides` — Finding 2 fix: a submission recorded under
 * EITHER key must survive the merge, not just one filed under the survivor),
 * and removes K1's record + index row entirely via `clearDraft`.
 *
 * CHAIN RESOLUTION (multi-hop pile-up fix). An author who was renamed TWICE
 * before this fix shipped (base -> mid -> final, each rename's stale
 * autosave subscription overwriting its OLD key with the NEXT identity)
 * leaves `mid`'s own on-disk content pointing at `final`, not at `mid`
 * itself — so `base`'s one-hop target (`mid`) is not self-consistent by the
 * time this scan runs, and treating that as a plain refusal (as a single-hop
 * check would) leaves `base` a permanent orphan: it can never be re-examined
 * once `mid`'s own row is later merged away, because `base`'s stored content
 * still names a key (`mid`) that no longer has a row OR a record to read.
 * `resolveSurvivorKey` below walks the CURRENT chain (`stale` -> its target
 * -> that target's own target -> …) to the first self-consistent link before
 * this function commits to a destination, so `base` resolves directly to
 * `final` in the SAME pass `mid` does — see this module's test suite for the
 * three-row pile-up this closes.
 *
 * Returns the number of rows merged away (0 in the steady state).
 */
function resolveSurvivorKey(
  startKey: string,
  remainingKeys: ReadonlySet<string>,
): { key: string; envelope: DurableDraft } | null {
  const visited = new Set<string>();
  let candidate = startKey;
  for (;;) {
    if (visited.has(candidate) || !remainingKeys.has(candidate)) return null; // cycle or dead end
    visited.add(candidate);
    const envelope = readEnvelopeForReconciliation(candidate);
    if (envelope === null) return null;
    const derived = deriveProjectKeyFromWorkingCopy(envelope.workingCopy);
    if (derived === candidate) return { key: candidate, envelope }; // self-consistent — the true survivor
    if (derived === null) return null;
    candidate = derived; // chase the next hop
  }
}

export function reconcileRenamedProjectRows(): number {
  const entries = readProjectIndex();
  if (entries.length < 2) return 0;

  const remainingKeys = new Set(entries.map((e) => e.projectKey));
  let merged = 0;

  for (const stale of entries) {
    if (!remainingKeys.has(stale.projectKey)) continue; // already merged away this pass

    const staleEnvelope = readEnvelopeForReconciliation(stale.projectKey);
    if (staleEnvelope === null) continue;

    const derivedFromStale = deriveProjectKeyFromWorkingCopy(staleEnvelope.workingCopy);
    if (derivedFromStale === null || derivedFromStale === stale.projectKey) continue; // self-consistent — not a stale duplicate

    const survivor = resolveSurvivorKey(derivedFromStale, remainingKeys);
    if (survivor === null || survivor.key === stale.projectKey) continue; // missed merge, never a wrong one

    const { key: survivorKey, envelope: survivorEnvelope } = survivor;
    const mergedOverrides = strongestStatusOverrides(
      existingStatusOverrides(survivorKey),
      { status: stale.status, prUrl: stale.prUrl },
    );

    if (staleEnvelope.savedAt > survivorEnvelope.savedAt) {
      // Unusual ordering (the stale key happens to hold the newer content) —
      // carry that content over to the survivor key before dropping the stale
      // record, so "keeps the newer savedAt" holds regardless of which side
      // happened to be written to more recently.
      const relocated: DurableDraft = { ...staleEnvelope, projectKey: survivorKey };
      try {
        localStorage.setItem(draftKey(survivorKey), JSON.stringify(relocated));
      } catch {
        continue; // VR-4: leave both records exactly as found rather than merge half-way.
      }
      upsertIndexEntry(buildIndexEntry(survivorKey, relocated, mergedOverrides));
    } else if (mergedOverrides?.status === "submitted") {
      // The common ordering (survivor already newer) previously left the
      // survivor's row untouched here — fine when neither side carries a
      // submission, but a silent status/prUrl loss when `stale` was the
      // submitted side (Finding 2). Write the merged lifecycle fields onto
      // the survivor's EXISTING content without disturbing that content.
      upsertIndexEntry(buildIndexEntry(survivorKey, survivorEnvelope, mergedOverrides));
    }

    clearDraft(stale.projectKey);
    remainingKeys.delete(stale.projectKey);
    merged += 1;
  }

  return merged;
}

/**
 * localStorage key marking that the one-time boot rename-reconciliation
 * (`runBootRenameReconciliation`, FINDING 3 fix) has already run on this
 * browser. Versioned (`.v1`) the same way `DRAFT_VERSION`/`DRAFT_INDEX_KEY`
 * are: if a FUTURE defect is ever found to leave a new class of duplicate
 * row behind, shipping the fix alongside a bumped suffix (`.v2`) is what
 * re-triggers reconciliation for every browser on its next boot, rather than
 * a runtime self-check trying to infer "did something go wrong since last
 * time" with no reliable signal to do so from.
 */
const RENAME_RECONCILED_KEY = "ks.draftIndex.renameReconciled.v1" as const;

/**
 * One-time boot migration (FINDING 3 fix): runs `reconcileRenamedProjectRows`
 * (a DESTRUCTIVE merge — it `clearDraft`s the losing side) exactly once per
 * browser, gated by `RENAME_RECONCILED_KEY`, rather than on every `listDrafts()`
 * call.
 *
 * BEFORE this fix, `listDrafts()` ran the merge itself, and `listDrafts()` is
 * called from a `useState` LAZY INITIALIZER in `MyKeyboardsList.tsx` and
 * `CurrentKeyboardIndicator.tsx` — i.e. DURING RENDER — and re-runs on every
 * `hashchange` (`CurrentKeyboardIndicator`'s own refresh effect). A migration
 * documented as "one-time" was therefore actually running for the app's whole
 * lifetime, on every in-app navigation: a React render-purity violation (a
 * render path must not mutate/delete external state as a side effect) that
 * also amplified FINDINGs 1 and 2 — every extra invocation is another chance
 * for a stale subscription's fallout (Finding 1) or a merge that runs before
 * `existingStatusOverrides` reflects the CURRENT true state (Finding 2) to
 * fire.
 *
 * Called once from `main.tsx`, alongside the existing pre-mount `loadDraft`
 * call — never from a render path. `listDrafts()` keeps calling the
 * NON-destructive `reconcileProjectIndex` (it only ADOPTS orphaned records
 * with no index row; it never deletes anything) inline, because that one is
 * genuinely idempotent-and-cheap-enough to run on every read, and adopting a
 * newly-discovered legacy draft the moment "My keyboards" is opened (rather
 * than only at the last boot) is the whole point of it — see its own doc
 * comment.
 */
export function runBootRenameReconciliation(): number {
  try {
    if (localStorage.getItem(RENAME_RECONCILED_KEY) === "1") return 0;
  } catch {
    return 0; // VR-4: a security/quota failure must never throw into boot.
  }
  const merged = reconcileRenamedProjectRows();
  try {
    localStorage.setItem(RENAME_RECONCILED_KEY, "1");
  } catch {
    // VR-4: quota/security failure — never throw into boot; worst case this
    // pass simply runs again next boot, which is safe (idempotent).
  }
  return merged;
}

/**
 * The local "My keyboards" project list, newest-saved first. Public entry
 * point for `MyKeyboardsList` (ported from the dev reference implementation).
 *
 * Reconciles the ADDITIVE gap only (see `reconcileProjectIndex`'s own doc
 * comment) so a pre-index draft is listed on the author's very first visit
 * to "My keyboards" rather than depending on a boot hook having run. The
 * DESTRUCTIVE rename-duplicate merge (`reconcileRenamedProjectRows`) is
 * deliberately NOT run here any more — see `runBootRenameReconciliation`'s
 * doc comment (FINDING 3 fix) for why a render-triggered read path must never
 * be the thing that deletes a "My keyboards" row.
 */
export function listDrafts(): ProjectIndexEntry[] {
  reconcileProjectIndex();
  return [...readProjectIndex()].sort((a, b) => b.savedAt - a.savedAt);
}

// ---------------------------------------------------------------------------
// save / load / clear (T018, T019, T020)
// ---------------------------------------------------------------------------

/**
 * F6 fix: whether the CURRENT survey-session state has meaningful
 * pre-instantiation progress worth persisting under the reserved
 * `PENDING_PROJECT_KEY` slot (identity answers, an in-progress base preview,
 * or any forward movement off the very first step) — a pristine, untouched
 * survey must not leave behind a resumable-but-empty draft record.
 *
 * The single, exported "has meaningful progress" predicate (#1451
 * consolidation): the former draftAutosave.ts engine restated this same check
 * as its own `hasMeaningfulProgress(survey, workingCopy)` — near-identical
 * except it also consulted `workingCopy !== null` directly, since that
 * engine's callers could run either before or after instantiation. This one
 * deliberately does NOT consult the working-copy store: every internal caller
 * (`saveDraft`'s pending-key branch) already runs only when the working copy
 * is NOT instantiated. An external caller that needs to cover BOTH cases
 * (e.g. StudioShell's cloud-restore check) combines this with its own
 * `instantiationMode !== null` read rather than this function growing a
 * second, differently-scoped parameter list.
 */
export function hasMeaningfulProgress(): boolean {
  const session = useSurveySessionStore.getState();
  return (
    // Spec 089: "identity completed" is the target-script decision existing
    // (the same condition deriveIdentityResult keys on).
    peekDecision("target-script") !== undefined ||
    session.history.length > 0 ||
    session.activeStepId !== "identity" ||
    session.localStart !== null
  );
}

/**
 * Save the current working copy + traversal state as this project's durable
 * draft.
 *
 * Guard (VR-2): no-op when the working copy is not really instantiated
 * (`instantiationMode === null`) or has no working IR yet (`ir === null`) — a
 * guest who has not picked a keyboard has nothing worth persisting — UNLESS
 * `projectKey` is the reserved `PENDING_PROJECT_KEY` slot AND there is
 * meaningful pre-instantiation progress (`hasMeaningfulProgress`) — F6 fix
 * (docs/design-notes/switch-base-popup-behavior-log.md): identity answers and
 * an un-confirmed base preview (wizard levels L1/L2) are real authoring
 * progress that would otherwise never reach `main.tsx`'s silent boot-restore,
 * which resolves its project key from THIS module's own `ks.draft.active`
 * pointer and therefore never learns about progress persisted anywhere else.
 *
 * FROZEN guard (US3a): a project already recorded as `status: "submitted"`
 * (see `recordProjectSubmission`) is read-only — this is a no-op, so an
 * author who keeps editing in the same tab after submitting can't silently
 * overwrite the submitted snapshot or re-pin the active pointer onto it.
 *
 * Wraps the localStorage write in try/catch (VR-4): a quota/security failure
 * is skipped silently so the authoring flow never throws; worst case a reload
 * loses the most recent edits, never a crash.
 */
export function saveDraft(projectKey: string): void {
  if (isProjectFrozen(projectKey)) return;

  const wc = useWorkingCopyStore.getState();
  const isInstantiated = wc.instantiationMode !== null && wc.ir !== null;
  // Pending-slot progress written past this guard still never reaches the
  // "My keyboards" index — see the `projectKey !== PENDING_PROJECT_KEY` gate
  // around the `upsertIndexEntry` call below — so this relaxation is scoped
  // to the record + active pointer only, deliberately.
  if (!isInstantiated && (projectKey !== PENDING_PROJECT_KEY || !hasMeaningfulProgress())) {
    return; // VR-2 (relaxed for the pending slot per the F6 doc comment above)
  }

  // displayName: Track-1 scaffoldSpec (project_name step) first, then the
  // identity patch's displayName (Track 2 / post-Phase-A Track 1), then the
  // base keyboard's own display name as a last resort.
  //
  // Spec 057 FR-041: that order is now stated once, in lib/projectLabel.ts, so
  // the footer is not a third derivation. This call is a pure substitution —
  // deriveProjectLabel implements exactly the precedence that was inlined here
  // (with the addition of a blank-string skip, which the `??` chain could not
  // express).
  const decisions = getDecisionSnapshot();
  const displayName = deriveProjectLabel({
    scaffoldSpec: deriveScaffoldSpec(decisions),
    identity: wc.identity,
    startKeyboard: wc.startKeyboard,
  });

  // languageTag: identity-lite's computed BCP47 tag first (may be "" if the
  // step hasn't completed or the language subtag was left blank — normalize
  // that to null), then the identity patch's own bcp47 field.
  const rawLanguageTag = deriveIdentityResult(decisions)?.bcp47 ?? wc.identity?.bcp47 ?? null;
  const languageTag = rawLanguageTag !== null && rawLanguageTag !== "" ? rawLanguageTag : null;

  const envelope: DurableDraft = {
    version: DRAFT_VERSION,
    savedAt: Date.now(),
    projectKey,
    displayName,
    languageTag,
    workingCopy: snapshotWorkingCopyData(),
    traversal: snapshotTraversal(),
    // spec 053 FR-005: the decision trail survives a reload. Written unshed —
    // localStorage has room, and the author's own machine should keep the full
    // detail. The cloud-size shed happens on the sync path only (see the flush
    // in startCloudSync), so a large record degrades what SYNCS, never what is
    // saved locally.
    decisionRecord: snapshotDecisionRecord(),
    // spec 079 R-01: saved answers and within-step positions survive a reload.
    // Spec 088 FR-006: survey-question answers are NOT persisted here — the
    // `decisions` slice below is their only saved record. The filter keeps
    // position/status and gallery-step answers (090 retires those).
    surveyAnswers: filterSurveyAnswersForDraft(getSurveyAnswerSnapshot()),
    // spec 088 FR-007: the live decision set, keyed by decision id.
    decisions: getDecisionSnapshot(),
    // spec 094: test builds and tester reports. Omitted until there is one.
    ...testingField(useTestingStore.getState().snapshot()),
    // spec 084 D5: the author's criteria attestations and confirmations,
    // keyed by criterion id.
    criteriaRecord: getCriteriaRecordSnapshot(),
  };

  try {
    localStorage.setItem(draftKey(projectKey), JSON.stringify(envelope));
    setActiveProjectKey(projectKey);
    // Keep the "My keyboards" index in lockstep with every successful write —
    // see the module note above the index primitives — but ONLY for a real
    // project key. `PENDING_PROJECT_KEY` is deliberately excluded: it is a
    // pre-instantiation slot (an author who has only answered the identity
    // question has no keyboard yet), and `MyKeyboardsList` is the index's
    // exclusive consumer — an index row for it would render a phantom
    // "Untitled keyboard" card with nothing real to resume into. Boot-resume
    // of the pending slot is unaffected: it resolves via the
    // `ks.draft.active` pointer (`setActiveProjectKey` above), never via this
    // index.
    if (projectKey !== PENDING_PROJECT_KEY) {
      upsertIndexEntry(buildIndexEntry(projectKey, envelope, existingStatusOverrides(projectKey)));
    }
  } catch {
    // VR-4: quota/security failure — skip silently, author keeps working.
  }
}

/**
 * Whether `loadDraft()` successfully restored a draft THIS page boot.
 *
 * `main.tsx` calls `loadDraft()` exactly once, before React mounts, so this
 * flag is set (if at all) before any component ever renders — including
 * before StrictMode's double-invoked mount effects, which therefore both see
 * the same stable value (deviation 2, research D4).
 */
let _draftRestoredThisBoot = false;

/** Reader for the module-level "restored this boot" flag — see above. */
export function wasDraftRestoredThisBoot(): boolean {
  return _draftRestoredThisBoot;
}

/**
 * The `savedAt` timestamp of the draft envelope `loadDraft()` restored THIS
 * boot, or `null` if `wasDraftRestoredThisBoot()` is false. Set alongside
 * `_draftRestoredThisBoot` (same restore, same lifetime — before React
 * mounts, stable across StrictMode's double-invoked mount effects) so a
 * caller can compare freshness against some OTHER draft source (e.g.
 * StudioShell's cloud-restore offer — F5 fix) without re-reading
 * localStorage itself; this module already parsed the envelope once.
 */
let _restoredDraftSavedAt: number | null = null;

/** Reader for the module-level "restored draft's savedAt" value — see above. */
export function restoredDraftSavedAt(): number | null {
  return _restoredDraftSavedAt;
}

/**
 * Discard an unusable draft record found during load (version-mismatched or
 * corrupt) AND clear the active-project pointer when it names this key.
 *
 * `loadDraft` is always called with the key `main.tsx` resolved from the active
 * pointer, so discarding just the record (bare `clearDraft`) would leave
 * `ks.draft.active` dangling at a now-deleted record — every subsequent boot
 * would resolve to a key with no record until the next instantiation happened
 * to repoint it. Clearing the pointer here (only when it matches, so a future
 * caller passing a non-active key can't wipe the real active project) keeps a
 * bad draft from lingering as a dead pointer. VR-2 ("no real work") does NOT
 * route through here — that record is intentionally left in place.
 */
function discardCorruptDraft(projectKey: string): void {
  clearDraft(projectKey);
  if (resolveActiveProjectKey() === projectKey) {
    clearActiveProjectKey();
  }
}

/** True for a plain JSON object (not null, not an array). */
function isPlainRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/** The string-valued entries of a plain record, dropping anything malformed. */
function stringEntries(v: unknown): Record<string, string> {
  if (!isPlainRecord(v)) return {};
  const out: Record<string, string> = {};
  for (const [k, val] of Object.entries(v)) if (typeof val === "string") out[k] = val;
  return out;
}

/**
 * A draft saved before spec 079 carries a built alphabet but no
 * `alphabetEvidenceKey`. Unstamped means "first build" to the characters
 * prefill confirm, which would wipe it; the alphabet was built from the
 * identity and base restored alongside it, so stamp their key here instead
 * (spec 079 R-07, FR-032). Runs after the traversal restore it reads.
 */
function stampPre079Alphabet(): void {
  const draft = getCharacterInventoryValue();
  if (draft.alphabetEvidenceKey !== undefined || draft.chars.length === 0) return;
  const { localStart } = useSurveySessionStore.getState();
  const identityResult = deriveIdentityResult(getDecisionSnapshot());
  if (identityResult === null || localStart === null) return;
  inventoryOps("characters").setAlphabetEvidenceKey(alphabetKeyOf(identityResult, localStart));
}

/**
 * Append migration orphans to the decision trail (spec 088 T030;
 * OPEN-088-1 ruled by the owner 2026-10-06, km-lead proposals Q1: the
 * trail is the surface). Each orphan — a value this build could not map
 * — is appended as an ordinary survey-answer entry carrying its value,
 * so the author can see what the old draft held and re-answer it in the
 * current questions. The entry uses the trail's existing shape
 * throughout: the unresolvable question id renders through the trail's
 * normal degraded-label path (FR-035), and provenance is "hand-set" —
 * the truthful floor for a value the author gave, with no proposal
 * evidence surviving migration (the same floor recordSurveyAnswers
 * uses). Appending is idempotent: the log's append() no-ops an
 * identical (slot, payload, provenance) revisit, so re-applying the
 * same migrated envelope cannot duplicate entries.
 */
function appendMigrationOrphans(orphans: readonly MigrationOrphan[]): void {
  for (const orphan of orphans) {
    const value = orphan.value;
    // DecisionPayload's survey-answer variant is discriminated by
    // answerType, so the payload is built per value shape.
    const payload: DecisionPayload =
      typeof value === "boolean"
        ? { kind: "survey-answer", questionId: orphan.questionId, answerType: "boolean", value }
        : Array.isArray(value)
          ? {
              kind: "survey-answer",
              questionId: orphan.questionId,
              answerType: "char-list",
              value: value as string[],
            }
          : {
              kind: "survey-answer",
              questionId: orphan.questionId,
              answerType: "text",
              value: value as string,
            };
    useDecisionLogStore.getState().append({
      stepId: orphan.stepId,
      payload,
      provenance: { agency: "hand-set" },
    });
  }
}

/**
 * Migrate a legacy `phaseBDraft` slice into the inventory decision
 * values (spec 090 T025): parse tolerantly and record the mapped
 * values. The unmappable entries are RETURNED, not appended here: the
 * caller appends them after the decisionRecord restore, whose hydrate
 * would otherwise replace the log and erase them (the same reason the
 * envelope's own migrationOrphans append runs last). A record with no
 * slice migrates nothing.
 */
function migratePhaseBDraftSlice(raw: unknown): MigrationOrphan[] {
  if (raw === undefined) return [];
  const { snapshot, orphans } = parsePhaseBDraftSlice(raw);
  restoreInventoryFromSnapshot(snapshot);
  return orphans;
}

/** The slice fields the v2 phase-B draft slice could carry (spec 090 T025). */
const PHASE_B_SLICE_KEYS: ReadonlySet<string> = new Set([
  "chars",
  "declaredRoles",
  "provenance",
  "exemplarDigraphs",
  "loanwordChars",
  "rejected",
  "proposalConfidence",
  "proposalRelease",
  "exemplarMethodDeclined",
  "seededProposals",
  "invisibleDecisions",
  "alphabetEvidenceKey",
  "selectedFont",
]);

/**
 * Parse a legacy `phaseBDraft` slice (spec 090 T025 migration) field by
 * field and tolerantly — the retired `restorePhaseBDraftSnapshot`
 * semantics: a malformed field restores to its empty default and keeps
 * everything else. The one change T025 makes: entries the tolerant parse
 * cannot map into the decision values are no longer dropped silently —
 * each is returned as a {@link MigrationOrphan} so the restore can
 * surface it in the decision trail (the 088 T030 surface; never dropped,
 * 087 Q5 precedent).
 */
function parsePhaseBDraftSlice(raw: unknown): {
  snapshot: PhaseBDraftSnapshotShape;
  orphans: MigrationOrphan[];
} {
  const orphans: MigrationOrphan[] = [];
  const orphan = (field: string, value: unknown): void => {
    orphans.push({
      questionId: `phaseBDraft.${field}`,
      stepId: "characters",
      value: Array.isArray(value) ? value.map((v) => String(v)) : String(value),
    });
  };
  const pb = isPlainRecord(raw) ? raw : {};
  for (const key of Object.keys(pb)) {
    if (!PHASE_B_SLICE_KEYS.has(key)) orphan(key, pb[key]);
  }
  /** The string members of an array field; unmappable members become orphans. */
  const keptStrings = (field: string, v: unknown): string[] => {
    if (!Array.isArray(v)) {
      if (v !== undefined) orphan(field, v);
      return [];
    }
    const dropped = v.filter((x) => typeof x !== "string");
    if (dropped.length > 0) orphan(field, dropped);
    return v.filter((x): x is string => typeof x === "string");
  };
  /** The string entries of a record field; non-string values become orphans. */
  const keptEntries = (field: string, v: unknown): Record<string, string> => {
    const out: Record<string, string> = {};
    if (!isPlainRecord(v)) {
      if (v !== undefined) orphan(field, v);
      return out;
    }
    for (const [k, val] of Object.entries(v)) {
      if (typeof val === "string") out[k] = val;
      else orphan(`${field}.${k}`, val);
    }
    return out;
  };
  const declaredRoles: Record<string, DeclaredRole> = {};
  for (const [k, v] of Object.entries(keptEntries("declaredRoles", pb.declaredRoles))) {
    if (v === "letter" || v === "mark") declaredRoles[k] = v;
    else orphan(`declaredRoles.${k}`, v);
  }
  const invisibleDecisions: Record<string, InvisibleDecision> = {};
  for (const [k, v] of Object.entries(keptEntries("invisibleDecisions", pb.invisibleDecisions))) {
    if (v === "accepted" || v === "declined") invisibleDecisions[k] = v;
    else orphan(`invisibleDecisions.${k}`, v);
  }
  if (pb.alphabetEvidenceKey !== undefined && typeof pb.alphabetEvidenceKey !== "string") {
    orphan("alphabetEvidenceKey", pb.alphabetEvidenceKey);
  }
  if (pb.selectedFont !== undefined && !isPhaseBFontValue(pb.selectedFont)) {
    orphan("selectedFont", pb.selectedFont);
  }
  return {
    orphans,
    snapshot: {
      chars: keptStrings("chars", pb.chars),
      declaredRoles,
      // Provenance values are an open string union at the storage boundary; the
      // store only ever compares them against "author", so an unknown origin
      // simply renders as a proposal from an unnamed source rather than being
      // dropped and silently re-attributed to the author.
      provenance: keptEntries("provenance", pb.provenance) as Record<string, DraftProvenance>,
      // Kept OUT of `chars` on the way back in, exactly as on the way out — the
      // clusters' constituent letters are the alphabet; the clusters are a note
      // about it.
      exemplarDigraphs: keptStrings("exemplarDigraphs", pb.exemplarDigraphs),
      // Loanword-tier letters: also kept out of `chars`, for the same reason —
      // they are needed, but they are not the alphabet.
      loanwordChars: keptStrings("loanwordChars", pb.loanwordChars),
      rejected: keptStrings("rejected", pb.rejected),
      proposalConfidence: keptEntries("proposalConfidence", pb.proposalConfidence),
      proposalRelease: keptEntries("proposalRelease", pb.proposalRelease),
      exemplarMethodDeclined: pb.exemplarMethodDeclined === true,
      // spec 075 sticky fields — same tolerant treatment, same reason.
      seededProposals: keptStrings("seededProposals", pb.seededProposals),
      invisibleDecisions,
      // spec 079 R-07: a non-string key is dropped, never coerced — an absent
      // key reads as "not yet stamped", which the prefill confirm handles.
      ...(typeof pb.alphabetEvidenceKey === "string" ? { alphabetEvidenceKey: pb.alphabetEvidenceKey } : {}),
      selectedFont: isPhaseBFontValue(pb.selectedFont) ? pb.selectedFont : DEFAULT_PHASE_B_FONT,
    },
  };
}

function isSavedValue(value: unknown): value is SavedAnswer["value"] {
  return (
    typeof value === "string" ||
    typeof value === "boolean" ||
    (Array.isArray(value) && value.every((v) => typeof v === "string"))
  );
}

/**
 * A stored answer's pre-filled proposal, or `undefined` when it is absent or
 * malformed. Dropping a bad proposal keeps the answer itself: the value is what
 * the author has, and losing the proposal only loses the "kept the default"
 * reading of it.
 */
function restoreAnswerProposal(raw: unknown): SavedAnswer["proposal"] {
  if (!isPlainRecord(raw) || !isSavedValue(raw.value)) return undefined;
  if (raw.source === undefined) return { value: raw.value };
  const source = DecisionProposalSourceSchema.safeParse(raw.source);
  return source.success ? { value: raw.value, source: source.data } : undefined;
}

/** One stored answer, or `null` when any field is malformed — never a guess. */
function restoreSavedAnswer(raw: unknown): SavedAnswer | null {
  if (!isPlainRecord(raw)) return null;
  const { value, answerType, origin, stage, evidenceKey, screenId, savedAt } = raw;
  if (!isSavedValue(value)) return null;
  // Bound to AnswerTypeSchema so a new AnswerType can't silently desync here.
  if (!AnswerTypeSchema.safeParse(answerType).success) return null;
  if (
    origin !== "proposed" &&
    origin !== "confirmed" &&
    origin !== "overturned" &&
    origin !== "migrated-from-guard" &&
    origin !== "imported"
  )
    return null;
  if (stage !== "draft" && stage !== "confirmed") return null;
  if (evidenceKey !== null && typeof evidenceKey !== "string") return null;
  if (typeof screenId !== "string") return null;
  const proposal = restoreAnswerProposal(raw.proposal);
  return {
    value,
    answerType: answerType as SavedAnswer["answerType"],
    origin,
    ...(proposal !== undefined ? { proposal } : {}),
    stage,
    evidenceKey,
    screenId,
    savedAt: typeof savedAt === "number" ? savedAt : 0,
  };
}

function restoreStepStatus(raw: unknown): StepStatus {
  if (isPlainRecord(raw)) {
    if (raw.kind === "finished") return { kind: "finished" };
    if (
      raw.kind === "not-asked" &&
      isPlainRecord(raw.reason) &&
      typeof raw.reason.code === "string" &&
      typeof raw.evidenceKey === "string"
    ) {
      return { kind: "not-asked", reason: { code: raw.reason.code }, evidenceKey: raw.evidenceKey };
    }
  }
  return { kind: "in-progress" };
}

/**
 * Rebuild the {@link SurveyAnswerSnapshot} a stored envelope carries, modelled
 * on {@link parsePhaseBDraftSlice} (spec 079 FR-032): an unknown step id is
 * kept verbatim (forward-compat), a malformed answer is DROPPED so that one
 * question shows its proposal, and a missing field yields an empty store.
 */
export function restoreSurveyAnswerSnapshot(raw: unknown): SurveyAnswerSnapshot {
  const sa = isPlainRecord(raw) ? raw : {};
  const steps: Record<string, StepAnswers> = {};
  if (isPlainRecord(sa.steps)) {
    for (const [stepId, rawStep] of Object.entries(sa.steps)) {
      if (!isPlainRecord(rawStep)) continue;
      const answers: Record<string, SavedAnswer> = {};
      if (isPlainRecord(rawStep.answers)) {
        for (const [answerId, rawAnswer] of Object.entries(rawStep.answers)) {
          const answer = restoreSavedAnswer(rawAnswer);
          if (answer !== null) answers[answerId] = answer;
        }
      }
      steps[stepId] = {
        answers,
        position: typeof rawStep.position === "string" ? rawStep.position : null,
        status: restoreStepStatus(rawStep.status),
        lastRecorded: stringEntries(rawStep.lastRecorded),
      };
    }
  }
  return { steps, recordedScreenOf: stringEntries(sa.recordedScreenOf) };
}

/**
 * The draft format version spec 088 migrates FROM (FR-007: 1 → 2). Kept as a
 * named constant so the boot scan and the legacy-key fallback can find v1
 * envelopes after `DRAFT_VERSION` flips — the version is embedded in the
 * localStorage key suffix, so a v1 draft under `.v1` is invisible to a reader
 * that only looks under the current suffix (research §1a, plan Risk R-1).
 */
export const LEGACY_DRAFT_VERSION = 1 as const;

/** localStorage key for `projectKey`'s legacy (v1) draft, if one exists. */
function legacyDraftKey(projectKey: string): string {
  return `${DRAFT_KEY_PREFIX}${projectKey}.v${LEGACY_DRAFT_VERSION}`;
}

export interface MigrateDraftResult {
  envelope: DurableDraft;
  migrationOrphans: MigrationOrphan[];
}

/**
 * Spec 088 (FR-007 / US3, contract C-4): migrate a stored envelope to the
 * current draft version. Pure — no store or localStorage access.
 *
 * A v1 envelope's survey-question answers become decision records: each
 * answer's question id resolves through `questionRegistry[qid].provides`
 * (research D-08 — the registry is the only question→decision map), with
 * provenance per the D-05 mapping and `step` set from the v1 step key. A
 * retired question whose answer still maps onto a live decision resolves
 * through `RETIRED_QUESTION_DECISIONS` instead — `track_choice` was
 * removed with the track step, but a v1 draft's answer is the only record
 * of an "adapt" walk, and orphaning it would silently resume that draft
 * on the copy track. The
 * session copies become records too: `traversal.selectedTrack` →
 * `authoring-track`, `traversal.touchSeedSource` → `touch-seed-source`; on a
 * disagreement with an answer-derived record the session field wins (it is
 * what the author last saw) and the mismatch is logged to the console
 * (C-4.4 — no on-screen warning). Answers on gallery/editor steps (steps
 * with `settles`) are retained in the migrated `surveyAnswers` slice until
 * spec 090 retires them; an answer that resolves nowhere else is collected
 * into `migrationOrphans`, never dropped (C-4.3).
 *
 * Any non-v1 envelope is returned unchanged (the caller's version gates then
 * apply exactly as before), and a non-object input returns null.
 *
 * The migrated envelope is stamped with the CURRENT `DRAFT_VERSION`: while
 * the writer still writes v1 this keeps native v1 loading behaviour
 * unchanged (tasks T010 before T018); once the writer flips to 2, migrated
 * envelopes are indistinguishable from native v2 envelopes downstream.
 */
/**
 * Retired questions whose answers still map onto live decisions during v1
 * migration — see `RETIRED_QUESTION_DECISIONS` in survey/questions/registry.ts
 * (the one map, shared with the decision-record replay).
 */

export function migrateDraftEnvelope(raw: unknown): MigrateDraftResult | null {
  if (!isPlainRecord(raw)) return null;
  const source = raw as unknown as DurableDraft;
  if (source.version !== LEGACY_DRAFT_VERSION) {
    return { envelope: source, migrationOrphans: [] };
  }

  const decisions: Partial<Record<DecisionId, Decision<unknown>>> = {};
  const orphans: MigrationOrphan[] = [];
  const wc = isPlainRecord(raw.workingCopy) ? raw.workingCopy : null;
  // #1810 rename: a v1 working copy stores the starting keyboard under the
  // legacy `baseKeyboard` key; current snapshots use `startKeyboard`.
  const startKeyboard =
    wc !== null && isPlainRecord(wc.startKeyboard)
      ? wc.startKeyboard
      : wc !== null && isPlainRecord(wc.baseKeyboard)
        ? wc.baseKeyboard
        : null;
  const baseSourceName = typeof startKeyboard?.id === "string" ? startKeyboard.id : undefined;

  // 1. Answers → records (or retained gallery answers, or orphans).
  let migratedSurveyAnswers = source.surveyAnswers;
  if (source.surveyAnswers !== undefined && isPlainRecord(raw.surveyAnswers)) {
    const rawSteps = isPlainRecord(raw.surveyAnswers.steps) ? raw.surveyAnswers.steps : {};
    const steps: Record<string, StepAnswers> = {};
    for (const [stepId, rawStep] of Object.entries(rawSteps)) {
      const step = source.surveyAnswers.steps[stepId] as StepAnswers | undefined;
      if (step === undefined || !isPlainRecord(rawStep)) continue;
      const retained: Record<string, SavedAnswer> = {};
      const rawAnswers = isPlainRecord(rawStep.answers) ? rawStep.answers : {};
      for (const [questionId, rawAnswer] of Object.entries(rawAnswers)) {
        if (!isPlainRecord(rawAnswer) || !("value" in rawAnswer)) continue;
        const answer = step.answers[questionId] as SavedAnswer | undefined;
        if (answer === undefined) continue;
        const mod = questionRegistry[questionId];
        const provides =
          mod !== undefined && mod.provides !== undefined && mod.provides.length > 0
            ? answerFilledIds(mod)
            : RETIRED_QUESTION_DECISIONS[questionId];
        if (provides !== undefined && provides.length > 0) {
          const mapped = answerProvenance(answer.value, answer.proposal, baseSourceName);
          for (const id of provides) {
            decisions[id] = {
              id,
              value: answer.value,
              provenance: mapped.provenance,
              ...(mapped.source !== undefined && { source: mapped.source }),
              ...(mapped.offered !== undefined && { offered: mapped.offered }),
              step: stepId,
            };
          }
        } else if (stepHasSettles(stepId)) {
          retained[questionId] = answer;
        } else {
          orphans.push({ questionId, stepId, value: answer.value });
        }
      }
      steps[stepId] = { ...step, answers: retained };
    }
    migratedSurveyAnswers = { ...source.surveyAnswers, steps };
  }

  // 2. Session fields → records; the session field wins a disagreement.
  const traversal = isPlainRecord(raw.traversal) ? raw.traversal : null;
  const sessionRecord = (
    id: DecisionId,
    value: unknown,
    fallbackStep: string,
  ): void => {
    const existing = decisions[id];
    if (existing !== undefined && !Object.is(existing.value, value)) {
      console.warn(
        `[WARN] draft migration: session field for ${id} disagrees with the saved answer; the session field wins.`,
      );
    }
    decisions[id] = {
      id,
      value,
      provenance: "asked",
      ...(existing?.step !== undefined ? { step: existing.step } : { step: fallbackStep }),
    };
  };
  if (typeof traversal?.selectedTrack === "string") {
    sessionRecord("authoring-track", traversal.selectedTrack, "track");
  }
  if (typeof traversal?.touchSeedSource === "string") {
    sessionRecord("touch-seed-source", traversal.touchSeedSource, "touch_seed_source");
  }

  const envelope: DurableDraft = {
    ...source,
    version: DRAFT_VERSION,
    decisions: decisions as DecisionSet,
    ...(migratedSurveyAnswers !== undefined && { surveyAnswers: migratedSurveyAnswers }),
    ...(orphans.length > 0 && { migrationOrphans: orphans }),
  };
  return { envelope, migrationOrphans: orphans };
}


/**
 * Reader-side migration gate (C-4.2): migrate only an envelope whose
 * version is not the current one. While `DRAFT_VERSION` is still 1, native
 * v1 drafts load exactly as before (T010 precedes the T018 writer flip);
 * once the writer flips to 2, every stored v1 envelope is legacy and is
 * migrated before any version gate sees it.
 */
function migrateIfLegacy(envelope: DurableDraft): DurableDraft {
  if (envelope.version === DRAFT_VERSION) return envelope;
  const migrated = migrateDraftEnvelope(envelope);
  return migrated !== null ? migrated.envelope : envelope;
}

/**
 * Read a project's raw stored draft text, current-version key first and —
 * once `DRAFT_VERSION` has moved past 1 — the legacy `.v1` key second, so a
 * v1 draft written before the version bump is still found and migrated
 * (contract C-4.2). Returns null when neither key holds a draft.
 */
function readRawDraft(projectKey: string): string | null {
  try {
    const current = localStorage.getItem(draftKey(projectKey));
    if (current !== null) return current;
    if ((DRAFT_VERSION as number) !== LEGACY_DRAFT_VERSION) {
      return localStorage.getItem(legacyDraftKey(projectKey));
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Spec 088 FR-006 (T015): the draft writer's `surveyAnswers` slice keeps
 * within-step position, step status, and GALLERY-step answers (spec 090
 * retires those); survey-question answers are removed — their only saved
 * record is the envelope's `decisions` slice. An answer counts as a
 * survey-question answer iff its id is a question-registry module id.
 */
export function filterSurveyAnswersForDraft(snapshot: SurveyAnswerSnapshot): SurveyAnswerSnapshot {
  const steps: Record<string, StepAnswers> = {};
  for (const [stepId, step] of Object.entries(snapshot.steps)) {
    const answers: Record<string, SavedAnswer> = {};
    for (const [answerId, answer] of Object.entries(step.answers)) {
      if (questionRegistry[answerId] === undefined) answers[answerId] = answer;
    }
    steps[stepId] = { ...step, answers };
  }
  return { steps, recordedScreenOf: snapshot.recordedScreenOf };
}

/** decision id → the question id that provides it (087: exactly one provider per decision). */
function questionIdByDecisionId(): Map<string, string> {
  const map = new Map<string, string>();
  for (const [questionId, mod] of Object.entries(questionRegistry)) {
    for (const id of answerFilledIds(mod)) {
      if (!map.has(id)) map.set(id, questionId);
    }
  }
  return map;
}

const PROPOSAL_SOURCE_LABELS: ReadonlySet<string> = new Set([
  "langtags", "cldr", "corpus", "axis-fill", "base", "identity", "region", "derived-from-axis", "analysis",
]);

/**
 * Spec 088 (T018): rebuild the survey-answer store's question answers from
 * the restored decision records, so a reload shows the author the answers
 * they gave (SC-001) even though the persisted `surveyAnswers` slice no
 * longer carries them. The decision store remains the only SAVED record;
 * this is a load-time projection into the runner's working state, exactly
 * as `restoreSurveyAnswerSnapshot` is for the persisted slice. Records
 * without a `step`, or whose decision no live question provides, are not
 * projected (they stay visible in the decision trail). A persisted answer
 * already present for the same question wins.
 */
export function rehydrateAnswersFromDecisions(
  decisions: DecisionSet,
  base: SurveyAnswerSnapshot,
  savedAt: number,
): SurveyAnswerSnapshot {
  const byDecision = questionIdByDecisionId();
  const steps: Record<string, StepAnswers> = { ...base.steps };
  for (const record of Object.values(decisions)) {
    if (record === undefined || record.step === undefined) continue;
    const questionId = byDecision.get(record.id);
    if (questionId === undefined) continue;
    const stepId = record.step;
    const existing = steps[stepId];
    if (existing !== undefined && existing.answers[questionId] !== undefined) continue;
    const value = record.value as SavedAnswer["value"];
    let answer: SavedAnswer;
    if (record.offered !== undefined) {
      answer = {
        value,
        answerType: typeof value === "boolean" ? "boolean" : Array.isArray(value) ? "char-list" : "text",
        origin: "overturned",
        proposal: {
          value: record.offered as SavedAnswer["value"],
          ...(record.provenance === "extracted" ? { source: "base" as const } : {}),
        },
        stage: "confirmed",
        evidenceKey: null,
        screenId: questionId,
        savedAt,
      };
    } else if (record.provenance === "extracted" || record.provenance === "default") {
      const proposalSource =
        record.provenance === "extracted"
          ? ("base" as const)
          : record.source !== undefined && PROPOSAL_SOURCE_LABELS.has(record.source)
            ? (record.source as NonNullable<SavedAnswer["proposal"]>["source"])
            : undefined;
      answer = {
        value,
        answerType: typeof value === "boolean" ? "boolean" : Array.isArray(value) ? "char-list" : "text",
        origin: "proposed",
        proposal: proposalSource !== undefined ? { value, source: proposalSource } : { value },
        stage: "confirmed",
        evidenceKey: null,
        screenId: questionId,
        savedAt,
      };
    } else {
      answer = {
        value,
        answerType: typeof value === "boolean" ? "boolean" : Array.isArray(value) ? "char-list" : "text",
        origin: "confirmed",
        stage: "confirmed",
        evidenceKey: null,
        screenId: questionId,
        savedAt,
      };
    }
    steps[stepId] = {
      answers: { ...(existing?.answers ?? {}), [questionId]: answer },
      position: existing?.position ?? null,
      status: existing?.status ?? { kind: "in-progress" },
      lastRecorded: existing?.lastRecorded ?? {},
    };
  }
  return { steps, recordedScreenOf: base.recordedScreenOf };
}

/**
 * Outcome of {@link applyEnvelopeToStores}. `"no-real-work"` (VR-2) is
 * distinguished from `"corrupt"` (VR-1 version mismatch, VR-3 bad traversal
 * shape, or a throw during the store-apply itself) because `loadDraft`
 * discards the stored record for one but not the other — see its doc
 * comment.
 */
type ApplyEnvelopeOutcome =
  | { readonly ok: true }
  | { readonly ok: false; readonly reason: "no-real-work" | "corrupt" };

/**
 * The VR-1/VR-2/VR-3 shape validation and store-apply core shared by
 * `loadDraft` (a local record, keyed by `projectKey`) and `applyRemoteDraft`
 * (a server-fetched envelope, keyed by `envelope.projectKey`) — both restore
 * the SAME two stores from the SAME envelope shape and must reject the same
 * malformed shapes the same way. `pendingSlotKey` is whichever project key
 * the caller is restoring INTO, so the `PENDING_PROJECT_KEY` VR-2 exception
 * (F6 fix) reads the right key for each caller.
 *
 * Deliberately never touches localStorage, the active-project pointer, or
 * the `wasDraftRestoredThisBoot()` / `restoredDraftSavedAt()` boot flags —
 * those are `loadDraft`-only side effects layered on top by its caller.
 */
// Keep in step with RevisionSnapshot: a store restored here must also be captured and restored there, and vice versa.
function applyEnvelopeToStores(input: DurableDraft, pendingSlotKey: string): ApplyEnvelopeOutcome {
  // Spec 088 (C-4.2): a v1 envelope is migrated BEFORE any version gate
  // runs, so the VR-1 check below only ever sees current-version envelopes
  // or genuinely foreign versions.
  const envelope: DurableDraft = migrateIfLegacy(input);
  if (envelope.version !== DRAFT_VERSION) {
    // VR-1: version mismatch — discard, do not attempt to migrate.
    return { ok: false, reason: "corrupt" };
  }

  if (
    envelope.workingCopy === null ||
    typeof envelope.workingCopy !== "object" ||
    (envelope.workingCopy.instantiationMode === null && pendingSlotKey !== PENDING_PROJECT_KEY)
  ) {
    // VR-2: "no real work" (or the field is missing/wrong-shaped) — ignored
    // (not removed; mirrors the sessionStorage snapshot guard's semantics
    // of "nothing worth restoring"). The pending slot is the one deliberate
    // exception (F6 fix) — see `loadDraft`'s doc comment.
    return { ok: false, reason: "no-real-work" };
  }

  // VR-3 (traversal shape): a version-matched record with a valid working
  // copy but a missing/malformed `traversal` is genuinely corrupt — but
  // `applyTraversalSnapshot`'s object-spread never THROWS on a non-object
  // (`{...null}`/`{...undefined}` = `{}`), so without this guard it would
  // slip past the catch below, restore the working copy, and leave the walk
  // position silently defaulted to the initial "identity" step — an
  // inconsistent resume. Validate the traversal shape symmetrically with the
  // workingCopy guard above and, since it can't self-heal, treat as corrupt
  // rather than resume broken. Placed BEFORE the first
  // `applyWorkingCopySnapshot` so a bad record never partially patches the
  // stores.
  if (envelope.traversal === null || typeof envelope.traversal !== "object") {
    return { ok: false, reason: "corrupt" };
  }

  try {
    // Atomic multi-store restore: do ALL fallible work FIRST —
    // `prepareWorkingCopySnapshot` is the only step that can throw (e.g.
    // `atob()` on a corrupt Base64 VFS entry) — before mutating either store.
    // The two commits below are pure (`setState` / object-spread) and cannot
    // throw, so a failure can never leave the working-copy store patched while
    // the survey-session store is not.
    const workingCopyState = prepareWorkingCopySnapshot(envelope.workingCopy);
    useWorkingCopyStore.setState(workingCopyState);
    clearOpenSession();
    // spec 082 FR-020/FR-022: guard-intent dispositions ride in the working-copy
    // slice but live in their own store. Restored BEFORE the clear below, which
    // drops the rule-id set when the re-read rules differ from the saved ones.
    // A pre-082 draft has none (absent -> empty); the Narrow undo stack is
    // transient and is emptied, never persisted.
    useGuardIntentStore.setState({
      keptGuardRuleIds: new Set(envelope.workingCopy.keptGuardRuleIds ?? []),
      dismissedMissingGroups: new Set(envelope.workingCopy.dismissedMissingGroups ?? []),
      narrowedGuardQuestions: new Set(envelope.workingCopy.narrowedGuardQuestions ?? []),
      narrowUndoStack: [],
    });
    clearGuardRuleIdsIfModelsChanged(envelope.workingCopy.startIr, workingCopyState);
    applyTraversalSnapshot(envelope.traversal);

    // The legacy phaseBDraft slice (P0 fix; removed from the written
    // envelope by spec 090 T025): a record saved before T025 may carry
    // one, and a malformed field is tolerated rather than discarding an
    // otherwise-good record, since it's not load-bearing for
    // working-copy/traversal correctness the way `traversal`'s shape is.
    // `selectedFont` is validated the same tolerant way — an
    // unrecognized value falls back to the default rather than
    // discarding the record (and is surfaced as a migration orphan).
    //
    // The STICKY decision fields ride along the same way (spec 044 FR-017;
    // the gap was surfaced by spec 075 US4): `saveDraft` has always written
    // `rejected`, `provenance`, `proposalConfidence`, `exemplarMethodDeclined`
    // and `declaredRoles`, but this path used to rebuild the snapshot from
    // `chars`/`exemplarDigraphs`/`selectedFont` alone, so a reload silently
    // re-proposed every character the author had removed and flattened every
    // proposed chip to "author". Each field is validated individually and
    // degrades to its empty default, never discarding the record.
    // decisions (spec 088 FR-007): the decision store is restored from the
    // envelope's `decisions` slice — for a migrated v1 envelope, the records
    // the migration built. Applied even when absent ({}), so a project
    // switch never inherits another project's decisions.
    //
    // ORDER (specs 089 T017 + 090 T021, both landed on this): the
    // decisions restore runs BEFORE the phase-B slice migration below.
    // Spec 089: stampPre079Alphabet derives the identity it stamps from
    // the decision store (it read the traversal-restored session field
    // before T017, which is why this ordering used to be safe).
    // Spec 090: since T021 the Phase B draft IS the character-inventory /
    // invisibles-inventory decision records. T025 removed the slice from
    // the written envelope; a record saved between the P0 fix and T025
    // may still carry one. When the envelope's decisions already carry
    // the inventory records they are canonical (the slice was folded
    // from them at save time) and the slice is a stale duplicate — it is
    // ignored. When they don't (every pre-090 draft), the slice holds
    // the only copy and migrates into the values, with unmappable
    // entries surfaced as decision-trail orphans, never dropped.
    applyDecisionSnapshot(envelope.decisions ?? {});
    // criteriaRecord (spec 084 D5): optional/additive, restored the same
    // way — applied even when absent (the empty record), so a pre-084
    // draft (or a project switch) starts from an empty record rather than
    // inheriting another project's attestations or confirmations.
    applyCriteriaRecordSnapshot(envelope.criteriaRecord ?? EMPTY_CRITERIA_RECORD);
    const decisionsCarryInventory =
      envelope.decisions?.["character-inventory"] !== undefined ||
      envelope.decisions?.["invisibles-inventory"] !== undefined;
    let sliceOrphans: MigrationOrphan[] = [];
    if (!decisionsCarryInventory) {
      sliceOrphans = migratePhaseBDraftSlice((envelope as unknown as Record<string, unknown>).phaseBDraft);
    }
    stampPre079Alphabet();

    // surveyAnswers (spec 079 R-01, FR-032): optional/additive, restored the
    // same tolerant way. Applied even when absent, so a pre-079 draft (or a
    // project switch) starts from an empty store rather than inheriting another
    // project's answers. Spec 088: the persisted slice no longer carries
    // survey-question answers, so they are projected back from the restored
    // decision records (rehydrateAnswersFromDecisions) — the decisions stay
    // the only saved record.
    applySurveyAnswerSnapshot(
      rehydrateAnswersFromDecisions(
        envelope.decisions ?? {},
        restoreSurveyAnswerSnapshot(envelope.surveyAnswers),
        envelope.savedAt,
      ),
    );

    // decisionRecord (spec 053 FR-005): optional/additive, restored the same
    // tolerant way as phaseBDraft above — a record written before the field
    // existed, or one written by a build whose entry shape this build does not
    // recognise, restores as far as it validates and never discards an otherwise
    // good draft (SC-009).
    //
    // Routed through the engine's `parseDecisionRecord` rather than a second
    // validator written here: that function is the one place the contract's
    // version-tolerance table is implemented, and it takes text, so the stored
    // object is re-stringified to reach it. One tolerant reader for both the
    // draft path and the packaged-sidecar path is worth a JSON round-trip.
    if (envelope.decisionRecord !== undefined) {
      const decisions = parseDecisionRecord(JSON.stringify(envelope.decisionRecord));
      if (!decisions.unreadable) {
        applyDecisionRecordSnapshot(decisions.record, decisions.droppedCount);
      }
    }

    // testing (spec 094 R6): optional/additive, applied even when absent so a
    // project switch never inherits another project's builds. A submitted
    // project's record restores read-only.
    useTestingStore.getState().hydrate(envelope.testing, { frozen: isProjectFrozen(pendingSlotKey) });
    // migrationOrphans → the decision trail (spec 088 T030; OPEN-088-1
    // ruled by the owner 2026-10-06, km-lead proposals Q1: the trail is
    // the surface) — see appendMigrationOrphans. The legacy phase-B
    // slice's orphans (spec 090 T025) join them here, after the
    // decisionRecord hydrate above, for the same reason.
    appendMigrationOrphans([...sliceOrphans, ...(envelope.migrationOrphans ?? [])]);

    // An Adapt draft saved before Open carried the package descriptor gets it
    // back in the background; a failure leaves the draft as it was.
    void repairOpenDraftDescriptor().catch(() => undefined);

    return { ok: true };
  } catch {
    // VR-3: malformed/wrong-shaped/corrupt (a throw from
    // `prepareWorkingCopySnapshot` BEFORE any store was touched).
    return { ok: false, reason: "corrupt" };
  }
}

// ---------------------------------------------------------------------------
// Revision snapshot — "Discard changes and go back" (spec 094 research R3)
// ---------------------------------------------------------------------------

/**
 * Everything a revision from Output can change, taken in memory when the
 * author arrives at the step: the same stores a draft restore covers, minus
 * the traversal (the return jump owns where the author lands). A pane step
 * writes its decisions, survey answers and the decision record as well as the
 * working copy, so a working-copy-only snapshot would leave those behind on
 * Discard. Since spec 090 the decision store also holds what the phase-B draft
 * used to (the character and invisibles inventories).
 *
 * Never persisted. It is the same in-memory form the autosave already takes,
 * restored into the SAME stores — a rollback of the one working copy, not a
 * second copy (Article III).
 */
// Keep in step with applyEnvelopeToStores: a store captured here must also be restored by the draft restore, and vice versa.
export interface RevisionSnapshot {
  workingCopy: DurableDraft["workingCopy"];
  decisions: DecisionSet;
  surveyAnswers: SurveyAnswerSnapshot;
  decisionRecord: NonNullable<DurableDraft["decisionRecord"]>;
  /**
   * The Open undo log on arrival (spec 111 FR-045). Discard restores the file
   * text and puts the log back to exactly this: its depth at arrival, and the
   * same steps even if some were undone meanwhile, so no step can be undone onto
   * text it no longer matches. In memory only; not in the draft.
   */
  openUndo: OpenUndoRecord[];
}

export function captureRevisionSnapshot(): RevisionSnapshot {
  // Cloned so a later in-place mutation of a live object can never reach the
  // snapshot it is meant to roll back to.
  const cloned = structuredClone({
    workingCopy: snapshotWorkingCopyData(),
    decisions: getDecisionSnapshot(),
    surveyAnswers: getSurveyAnswerSnapshot(),
    decisionRecord: snapshotDecisionRecord(),
  });
  // The records are immutable once pushed: copy the array, keep them by reference.
  return { ...cloned, openUndo: [...useOpenUndoStore.getState().records] };
}

/**
 * Put every store back as `captureRevisionSnapshot` found it. The one fallible
 * step (`prepareWorkingCopySnapshot`) runs before any store is touched, the
 * same atomic order `applyEnvelopeToStores` uses. Records no decision.
 */
export function restoreRevisionSnapshot(snapshot: RevisionSnapshot): void {
  const workingCopyState = prepareWorkingCopySnapshot(snapshot.workingCopy);
  useWorkingCopyStore.setState(workingCopyState);
  // Not `clearOpenSession`: the steps from before the revision stay undoable.
  // The caches (Removed list, assignment session) are rebuilt from the log.
  useOpenUndoStore.getState().replace(snapshot.openUndo);
  useGuardIntentStore.setState({
    keptGuardRuleIds: new Set(snapshot.workingCopy.keptGuardRuleIds ?? []),
    dismissedMissingGroups: new Set(snapshot.workingCopy.dismissedMissingGroups ?? []),
    narrowedGuardQuestions: new Set(snapshot.workingCopy.narrowedGuardQuestions ?? []),
  });
  applyDecisionSnapshot(snapshot.decisions);
  applySurveyAnswerSnapshot(snapshot.surveyAnswers);
  applyDecisionRecordSnapshot(snapshot.decisionRecord);
}

/**
 * Load `projectKey`'s durable draft (if any) and rehydrate both stores.
 *
 * - Returns false if no draft is stored under this key.
 * - VR-3: a malformed/unparseable draft is removed and treated as absent.
 * - VR-1: a version mismatch is removed and treated as absent (discard, not
 *   migrate).
 * - VR-2: a draft with no real instantiation is treated as absent (left in
 *   place — not removed; nothing to migrate away from) — UNLESS `projectKey`
 *   is the reserved `PENDING_PROJECT_KEY` slot, whose whole point (F6 fix) is
 *   a resumable record with no working copy yet; that case restores the
 *   working-copy store to its (already-empty) snapshot shape and the
 *   survey-session traversal normally.
 * - G-1/G-5: on success, patches the SAME single working-copy store and the
 *   SAME single survey-session store — never constructs a second working
 *   copy — then returns true so the caller can resume at
 *   `traversal.activeStepId`.
 *
 * The VR-1/VR-2/VR-3 shape checks and the store-apply itself live in
 * {@link applyEnvelopeToStores}, shared with `applyRemoteDraft`; this
 * function adds the localStorage read, the VR-1/VR-3 discard side effect,
 * and the boot-restore flags on top.
 */
export function loadDraft(projectKey: string): boolean {
  // Spec 088 (C-4.2): readRawDraft also finds the legacy `.v1` key, and
  // applyEnvelopeToStores migrates a v1 envelope before its version gate.
  const raw = readRawDraft(projectKey);
  if (raw === null) return false;

  // VR-3 (P0 fix): the ENTIRE parse-through-apply body is one try/catch, not
  // just the JSON.parse call. A record can be valid JSON but wrong-shaped
  // (e.g. `{"version":1}` with `workingCopy` missing/null), which
  // `applyEnvelopeToStores` reports as `"corrupt"` rather than throwing, but
  // `JSON.parse` itself can still throw on unparseable JSON — that must be
  // treated exactly like a corrupt draft — clear + treat as absent — never
  // thrown into `main.tsx`'s pre-mount, unguarded call.
  try {
    const envelope = JSON.parse(raw) as DurableDraft;
    const outcome = applyEnvelopeToStores(envelope, projectKey);

    if (!outcome.ok) {
      if (outcome.reason === "corrupt") {
        discardCorruptDraft(projectKey);
      }
      return false;
    }

    _draftRestoredThisBoot = true;
    _restoredDraftSavedAt = envelope.savedAt;
    return true;
  } catch {
    // Unparseable JSON — remove and treat as absent so it doesn't loop or
    // crash boot.
    discardCorruptDraft(projectKey);
    return false;
  }
}

/**
 * Restore both stores from an explicit `DurableDraft` envelope fetched from
 * the server (the cloud-restore banner's Resume), rather than reading
 * localStorage by key. Validates the record shape/version first — a stale or
 * malformed cloud envelope is rejected (returns false) rather than hydrating
 * the stores at the wrong shape.
 *
 * Shares `loadDraft`'s VR-1/VR-2/VR-3 shape checks and store-apply core via
 * `applyEnvelopeToStores`, but never discards or mutates localStorage — there
 * is no LOCAL record to discard for a remote payload, and this is an
 * explicit, mid-session user action, not the pre-mount boot restore, so it
 * never touches the `wasDraftRestoredThisBoot()` / `restoredDraftSavedAt()`
 * flags either.
 */
export function applyRemoteDraft(envelope: DurableDraft | null): boolean {
  if (envelope === null || typeof envelope !== "object") return false;
  // spec 094 R6: sync is last-write-wins on the whole envelope, so a remote
  // record could drop builds made on this device. Merge with the LOCAL record
  // stored under the same project key — never with the live testing store,
  // which may hold a different project when the cloud-restore banner fires.
  const local = readStoredTestingRecord(envelope.projectKey);
  const merged =
    local === undefined
      ? envelope.testing
      : envelope.testing === undefined
        ? local
        : mergeTestingRecords(local, envelope.testing);
  return applyEnvelopeToStores({ ...envelope, ...testingField(merged) }, envelope.projectKey).ok;
}

/**
 * Load ONE project's decision record into the decision log, without restoring
 * anything else about that project (spec 053 US1, T032).
 *
 * This is why the trail is reachable from "My keyboards" for a `submitted` project
 * too: the record is read-only after submission, and reading it must not resume,
 * repoint, or otherwise disturb the project. Nothing here touches the working-copy
 * store, the traversal, or the active-project pointer — the ONLY state it writes
 * is the decision log.
 *
 * Returns false when the project has no record to show (never written, or written
 * before the field existed), so the caller can leave the author where they are
 * rather than navigating to an empty trail.
 */
export function loadDecisionRecordForProject(projectKey: string): boolean {
  // readRawDraft: a v1 record's decisionRecord passes through migration
  // unchanged (spec 088 data-model §5.4), so the legacy key is a valid source.
  const raw = readRawDraft(projectKey);
  if (raw === null) return false;
  try {
    const envelope = JSON.parse(raw) as DurableDraft;
    if (envelope.decisionRecord === undefined) return false;
    const parsed = parseDecisionRecord(JSON.stringify(envelope.decisionRecord));
    if (parsed.unreadable) return false;
    applyDecisionRecordSnapshot(parsed.record, parsed.droppedCount);
    return true;
  } catch {
    return false;
  }
}

/**
 * Remove `projectKey`'s durable draft AND its "My keyboards" index row. Does
 * NOT touch the active-project pointer — callers that also want the pointer
 * cleared (start-over) call `clearActiveProjectKey()` alongside this (see
 * `resetSession` in lib/freshSession.ts), so
 * the two concerns stay independently callable per the persistence contract.
 *
 * Removing the index row here (not just the record) keeps every discard path
 * — start-over, an explicit "My keyboards" delete, and the VR-1/VR-3
 * corrupt-draft discard in `discardCorruptDraft` — from leaving a "My
 * keyboards" card pointing at a record that no longer exists.
 */
export function clearDraft(projectKey: string): void {
  try {
    localStorage.removeItem(draftKey(projectKey));
    // Spec 088 (C-4.2): a pre-flip draft may still live under the legacy
    // `.v1` key — a delete must remove the project's record wherever it
    // is, or the boot scan would re-adopt the orphaned legacy key and
    // resurrect the deleted project in "My keyboards".
    if ((DRAFT_VERSION as number) !== LEGACY_DRAFT_VERSION) {
      localStorage.removeItem(legacyDraftKey(projectKey));
    }
  } catch {
    // VR-4: quota/security failure — never throw into the authoring flow.
  }
  removeIndexEntry(projectKey);
}

// REMOVED (spec 072 US3a supersedes spec 034 VR-5):
// `replaceActiveDraftIfDifferentProject(newProjectKey)` used to clear the
// previously-active project's draft whenever a working copy was instantiated
// under a different projectKey — the single-project MVP's answer to "two
// projects, one draft slot: replace, never silently merge."
//
// "My keyboards" removes the premise. Several drafts now co-exist by design,
// so a project switch is no longer evidence that the previous project was
// abandoned, and clearing it would violate SC-001 (an author starts keyboard B
// and finds keyboard A gone from their list). Deleting a draft is now always
// something the author asked for, which is what `discardActiveDraft` is for.
//
// Deliberately deleted rather than kept as an uncalled export: a live function
// whose whole contract is "destroy the other project's draft" is a hazard for
// the next caller who reaches for it by name.

/**
 * Discard the currently-active project's persisted draft entirely: clears
 * the project-scoped draft record (if the active pointer resolves to one)
 * and unconditionally clears the active-project pointer itself.
 *
 * Extracted (P2 synthesis) from two identical inline call sites —
 * the start/welcome screens and StudioShell's start-over, now all
 * through `resetSession` — so the "resolve active projectKey -> clearDraft ->
 * clearActiveProjectKey" sequence is written once. Resolves the target via
 * `resolveActiveProjectKey()` rather than requiring the caller to derive it,
 * so every caller discards the SAME draft the active pointer names.
 */
export function discardActiveDraft(): void {
  const projectKey = resolveActiveProjectKey();
  if (projectKey !== null) {
    clearDraft(projectKey);
  }
  clearActiveProjectKey();
}

/**
 * If `fromProjectKey` names a real project DIFFERENT from `toProjectKey`,
 * remove `fromProjectKey`'s draft record + "My keyboards" index row — its
 * content has been re-filed under `toProjectKey`, so the record left behind
 * under the old key is a stale duplicate of the SAME project, not a second
 * project. No-op when either key is null or the two are equal: nothing to
 * migrate (spec 072 US3a's SC-001 — "start keyboard B, keyboard A survives"
 * — is about two genuinely DISTINCT projects; this function never touches
 * that case, because every caller only ever supplies two keys for the SAME
 * project — see `installDraftAutosave`'s doc comment for why that holds).
 *
 * Extracted from what used to be `doCommit`'s own inline
 * rebase-migration check (StudioShell.tsx) so a key change is handled
 * wherever it is discovered, not only on a genuine base switch. The bug this
 * closes (duplicate "My keyboards" row after Resume/reload on a renamed
 * project — StudioShell.resumeRename.test.tsx /
 * draftPersistence.resumeRename.test.ts) is exactly the same shape as a
 * rebase: "the project I'm about to install autosave for is filed under a
 * DIFFERENT key than the one already on record" — doCommit's rebase path is
 * simply the one call site that already had both keys in hand explicitly.
 * `installDraftAutosave` below now performs the same check for EVERY
 * install, not just doCommit's.
 */
export function migrateProjectKeyIfChanged(
  fromProjectKey: string | null,
  toProjectKey: string | null,
): void {
  if (fromProjectKey !== null && toProjectKey !== null && fromProjectKey !== toProjectKey) {
    clearDraft(fromProjectKey);
  }
}

// ---------------------------------------------------------------------------
// installDraftAutosave (T021)
// ---------------------------------------------------------------------------

/**
 * Debounce window for the autosave write — see the Article IV note below. This
 * is deliberately distinct from the validator's 300ms `DEBOUNCE_MS` (Decision
 * D3): the autosave is a SEPARATE, lightweight timer, never a second validate
 * cycle. Exported so a regression test can pin the two windows apart.
 */
export const AUTOSAVE_DEBOUNCE_MS = 500;

/**
 * Subscribe to the working-copy store, the survey-session store, AND the
 * phase-B draft store (P0 fix — the build-list alphabet must autosave the
 * same way the other two traversal-relevant stores already do); on any
 * change, debounce ~500ms then write this project's durable draft.
 *
 * Article IV (critical): this debounce timer is an INDEPENDENT, lightweight
 * `setTimeout` — it is NOT the 300ms validator/WASM-oracle debounce cycle
 * (owned by useValidator/km-validator's single-cycle contract) and it starts
 * no second validation path. It only decides when to persist the three stores'
 * already-computed state to localStorage. Do not fold this into the validator
 * debounce, and do not add a THIRD (or fourth) debounce timer alongside it for
 * some other concern without going through km-validator first — the phase-B
 * draft store's changes route through this SAME existing debounce/subscribe
 * mechanism rather than introducing a new one.
 *
 * Returns a teardown function that unsubscribes all three stores and clears
 * any pending timer. Call it on app unmount (and before installing a new
 * autosave for a different project).
 *
 * P1 fix (G-1 gap): performs ONE synchronous `saveDraft(projectKey)` here, at
 * install time — not just the active-pointer write — so a draft RECORD exists
 * immediately at instantiation, before the first debounced store mutation.
 * Without this, a reload in the window between "instantiation succeeded" and
 * "the author's first edit" found only the active pointer and no draft
 * record, so `loadDraft` returned false and the just-instantiated project was
 * silently discarded on reload. `saveDraft`'s own VR-2 guard still applies
 * (no-ops if the working copy is somehow not yet instantiated), so this is
 * safe to call unconditionally.
 *
 * Key-change migration (closes the duplicate-row defect —
 * StudioShell.resumeRename.test.tsx / draftPersistence.resumeRename.test.ts):
 * every install compares the project THIS module already considered active
 * (`resolveActiveProjectKey()`, read BEFORE it is overwritten below) against
 * `projectKey`, and migrates via `migrateProjectKeyIfChanged` when they
 * differ. This is intended for (a) the same project (no-op) or (b) the SAME
 * project's own prior filing under a since-changed derived key: a genuine
 * base switch, or a résumé/reload that rehydrates a renamed identity —
 * never two genuinely UNRELATED "My keyboards" projects (SC-001).
 *
 * CORRECTION (P0 fix — this paragraph used to claim the invariant above was
 * already guaranteed by every caller; it was not). `resumeProject()`
 * (draftPersistence.ts) re-pins `resolveActiveProjectKey()` to the resumed
 * project's OWN key, but does NOT itself reinstall this module's autosave
 * subscription — that lives in a React ref (StudioShell's `SurveyView`,
 * `autosaveTeardownRef`) this module has no handle on. When the résumé
 * happens while `SurveyView` is ALREADY mounted (the top-bar
 * `CurrentKeyboardIndicator` switcher, reachable from every step, not just
 * `MyKeyboardsList`'s profile-page Resume button — see FINDING 1), no route
 * change occurs, so `SurveyView` never remounts and `installDraftAutosave`
 * is never called again for the newly-resumed project. The OLD subscription
 * — still closed over the ABANDONED project's key — stays subscribed to the
 * SAME stores, which now hold the NEWLY-resumed project's data. Its next
 * debounced tick would, absent the guard below, `saveDraft(oldKey)` with the
 * new project's live content — silently overwriting the abandoned project's
 * own record with someone else's data AND re-pinning the active pointer back
 * onto the abandoned key — so that a LATER, unrelated `installDraftAutosave`
 * call (e.g. starting a brand-new keyboard) sees that stale re-pinned key as
 * "the project already considered active" and `migrateProjectKeyIfChanged`
 * deletes it as a false "stale rename filing". That is the FINDING 1
 * mechanism end-to-end: a caller-sequencing gap turning into real data loss.
 *
 * The fix does not try to make every caller sequence the pointer perfectly
 * (the same fragility that produced the original duplicate-row defect) —
 * it makes the ORPHANED subscription itself inert. See the guard inside
 * `scheduleSave` below: a debounced tick only writes when
 * `resolveActiveProjectKey()` STILL names `projectKey`, i.e. nothing has
 * repointed the active project since this closure was installed. An orphaned
 * subscription becomes a harmless no-op (a missed autosave tick, recovered by
 * the next genuine install for that key) instead of a wrong-project write.
 */
export function installDraftAutosave(projectKey: string): () => void {
  // Read BEFORE overwriting below — see the key-change migration note above.
  const priorProjectKey = resolveActiveProjectKey();

  // Record the active project immediately — a reload before the first
  // debounced save still resolves the correct draft on next boot.
  setActiveProjectKey(projectKey);

  // Synchronous initial save (P1 fix) — see the doc comment above.
  saveDraft(projectKey);

  // Migrate a stale prior filing only AFTER the new key's record is
  // confirmed on disk (the line above) — never delete the only copy of the
  // author's work before its replacement exists.
  migrateProjectKeyIfChanged(priorProjectKey, projectKey);

  let timer: ReturnType<typeof setTimeout> | null = null;

  const scheduleSave = () => {
    if (timer !== null) {
      clearTimeout(timer);
    }
    timer = setTimeout(() => {
      timer = null;
      // Orphan guard (FINDING 1 fix — see the doc comment above): if the
      // active project has been repointed to a DIFFERENT key since this
      // closure was installed (a résumé/switch that happened while the
      // component owning this subscription stayed mounted, so nothing ever
      // tore it down), this subscription is stale. Writing now would file the
      // CURRENT (someone else's) live content under THIS closure's old key —
      // silently corrupting that project's own record and re-pinning the
      // pointer back onto it. Skip the write instead: a missed autosave tick
      // is recoverable (the next real install for this key resumes normal
      // saves); a wrong-project write is not.
      //
      // Cross-reference: for the `switchActiveProject()` path specifically,
      // `useProjectSwitchStore`'s generation-keyed remount (projectSwitchStore.ts)
      // closes this same hole structurally — it tears down and reinstalls this
      // whole subscription, so no orphan is ever created for THAT path. This
      // guard still earns its place as the backstop for any OTHER orphaned
      // subscription (any call path that repoints the active project without
      // tearing down the component that owns this closure). The two overlap
      // by design on the switch path, not by accident.
      if (resolveActiveProjectKey() !== projectKey) return;
      saveDraft(projectKey);
    }, AUTOSAVE_DEBOUNCE_MS);
  };

  const unsubscribeWorkingCopy = useWorkingCopyStore.subscribe(scheduleSave);
  const unsubscribeSurveySession = useSurveySessionStore.subscribe(scheduleSave);
  const unsubscribePhaseBDraft = useDecisionStore.subscribe(scheduleSave);
  // spec 079 FR-034: saved answers ride this same timer — no second one.
  const unsubscribeSurveyAnswers = useSurveyAnswerStore.subscribe(scheduleSave);
  // spec 094: test builds and reports ride this same timer — no second one.
  const unsubscribeTesting = useTestingStore.subscribe(scheduleSave);
  // Every other store whose state is written into the envelope rides the same
  // timer too: a lone change to one of these would otherwise schedule no save.
  const unsubscribeGuardIntent = useGuardIntentStore.subscribe(scheduleSave);
  const unsubscribeCriteriaRecord = useCriteriaRecordStore.subscribe(scheduleSave);
  const unsubscribeDecisionLog = useDecisionLogStore.subscribe(scheduleSave);

  // spec 079 FR-030: a reload or tab close inside the debounce window would
  // drop the last answer. `pagehide` flushes a PENDING save only — no new
  // timer, and nothing is written when no change is waiting.
  const flushPending = (): void => {
    if (timer === null) return;
    clearTimeout(timer);
    timer = null;
    if (resolveActiveProjectKey() !== projectKey) return;
    saveDraft(projectKey);
  };
  if (typeof window !== "undefined") window.addEventListener("pagehide", flushPending);

  return () => {
    unsubscribeWorkingCopy();
    unsubscribeSurveySession();
    unsubscribePhaseBDraft();
    unsubscribeSurveyAnswers();
    unsubscribeTesting();
    unsubscribeGuardIntent();
    unsubscribeCriteriaRecord();
    unsubscribeDecisionLog();
    if (typeof window !== "undefined") window.removeEventListener("pagehide", flushPending);
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
  };
}

// ---------------------------------------------------------------------------
// flushActiveDraft — synchronous pre-redirect save
// ---------------------------------------------------------------------------

/**
 * Synchronously persist the active project's draft right now, bypassing the
 * ~500ms autosave debounce.
 *
 * Called before an OAuth redirect (see useGitHubAuth / useGoogleAuth) so the
 * durable draft is never STALER than the synchronous pre-redirect
 * sessionStorage snapshot (`snapshotWorkingCopyToSession`). Without this, a
 * sign-in within 500ms of a step advance would leave the durable draft holding
 * the pre-advance working copy AND traversal while the OAuth snapshot holds the
 * post-advance working copy; on return, loadDraft restores the stale traversal
 * and the working-copy-only sessionStorage rehydrate then layers the fresher
 * working copy on top — leaving `activeStepId` lagging the working copy by a
 * step. Flushing here captures both stores at the same instant the OAuth
 * snapshot is taken, so the two agree.
 *
 * No-op when there is no active project; `saveDraft`'s own VR-2 guard also
 * applies (nothing written if the working copy is not instantiated).
 */
export function flushActiveDraft(): void {
  const projectKey = resolveActiveProjectKey();
  if (projectKey !== null) {
    saveDraft(projectKey);
  }
}

// ---------------------------------------------------------------------------
// "My keyboards" (US3a / FR-014) — resume / delete / submit by project.
//
// `listDrafts()` (the list read) lives up near the index primitives, next to
// the helpers it shares with `saveDraft`. The three functions below are the
// project-scoped write actions `MyKeyboardsList` and `ManagedPRSubmitPanel`
// call, ported from the dev reference implementation (draftAutosave.ts)
// onto main's engine.
// ---------------------------------------------------------------------------

/**
 * Resume a SPECIFIC project (not necessarily the currently-active one): load
 * its `DurableDraft` into both stores via `loadDraft`, and — only on a
 * successful apply — pin it as the active project.
 *
 * Reuses `loadDraft` rather than re-implementing the parse/validate/apply
 * sequence.
 *
 * Spec 057 (FR-005): this docstring used to explain that a "Resume" click
 * worked *because* `loadDraft` sets the `wasDraftRestoredThisBoot()` flag that
 * `SurveyView`'s mount effect read before deciding whether to reset the
 * session store. That was an apology for a defect, not a design: resume was
 * the one wizard entry point that happened to work, and it worked only by
 * tripping the guard on someone else's reset. A navigation primitive that
 * requires an unrelated durable-storage read to have happened first is not a
 * primitive.
 *
 * The reset is gone (D-1), so nothing here depends on that flag any more.
 * This function now does exactly what it says: load the project's draft into
 * the stores, and pin it active if that succeeded.
 *
 * A corrupt/wrong-shaped draft fails the whole resume (returns false,
 * pointer left untouched) rather than silently pinning a project whose
 * working copy never actually loaded.
 */
export function resumeProject(projectKey: string): boolean {
  const applied = loadDraft(projectKey);
  if (applied) {
    setActiveProjectKey(projectKey);
  }
  return applied;
}

/**
 * Delete a SPECIFIC project: its local draft record + "My keyboards" index
 * row (via `clearDraft`), the active-project pointer (if it was pointing at
 * this project), and — for a signed-in caller — the server-side row via
 * `DELETE /drafts?draftId=<key>`. The server call is fire-and-soft-fail
 * (`clearServerDraft` already swallows every transport error): a guest or an
 * offline signed-in caller still gets the local removal.
 */
export async function deleteProject(projectKey: string, token: string | null): Promise<void> {
  clearDraft(projectKey);
  if (resolveActiveProjectKey() === projectKey) {
    clearActiveProjectKey();
  }
  if (token !== null && token !== "") {
    await clearServerDraft(token, projectKey);
  }
}

/**
 * Transition the ACTIVE project to `status: "submitted"` with the given PR
 * URL — called on a successful managed-PR submit (see
 * `ManagedPRSubmitPanel.tsx`) INSTEAD of discarding the draft. The project's
 * index row is updated in place and, for a signed-in caller, PUT to the
 * server with the same status/prUrl; the existing draft payload is sent
 * unchanged so the project keeps its full working-copy record — this is not
 * a deletion. The active-project pointer is cleared afterward — the survey
 * session that just submitted is over — but the project's own storage/index
 * row is NOT removed, so it keeps appearing in "My keyboards" as a Submitted
 * card. From this point on, `saveDraft`'s frozen-project guard refuses any
 * further write to this projectKey.
 *
 * No-op (but still clears the pointer) when the active project's draft
 * record is missing or unparseable — there is nothing to transition.
 */
export async function recordProjectSubmission(prUrl: string, token: string | null): Promise<void> {
  const projectKey = resolveActiveProjectKey();
  if (projectKey === null) return;

  let raw: string | null;
  try {
    raw = localStorage.getItem(draftKey(projectKey));
  } catch {
    raw = null;
  }
  if (raw === null) {
    clearActiveProjectKey();
    return;
  }

  let envelope: DurableDraft;
  try {
    envelope = JSON.parse(raw) as DurableDraft;
  } catch {
    clearActiveProjectKey();
    return;
  }

  const overrides = { status: "submitted" as const, prUrl };
  upsertIndexEntry(buildIndexEntry(projectKey, envelope, overrides));
  // spec 094: test builds and reports become read-only with the project.
  useTestingStore.getState().markFrozen();

  if (token !== null && token !== "") {
    const meta = buildServerMeta(envelope, projectKey, overrides);
    void saveServerDraft(token, meta, envelope, projectKey);
  }

  clearActiveProjectKey();
}

/**
 * Peek at the ACTIVE project's stored draft WITHOUT applying it — a
 * lightweight summary for a future resume affordance, and (#1451) what
 * `defaultLandingRoute()` (StudioShell.tsx) checks to decide whether a
 * resumable draft should lift the first-visit newcomer gate. Returns null
 * when there is no active project, or its record is missing/wrong-shaped.
 * Unlike `loadDraft`, never mutates storage or the stores — a pure read.
 *
 * Mirrors `loadDraft`'s VR-2 tolerance for the reserved `PENDING_PROJECT_KEY`
 * slot: a workingCopy of `{ instantiationMode: null }` is normally "no real
 * work" (rejected), but is exactly what a pending-slot record's pre-
 * instantiation progress looks like (F6 fix) — rejecting it here would make a
 * genuinely resumable identity-only draft invisible to both the landing gate
 * and a future resume-affordance reader.
 */
export function loadDraftMeta(): DraftMeta | null {
  const projectKey = resolveActiveProjectKey();
  if (projectKey === null) return null;

  const raw = readRawDraft(projectKey);
  if (raw === null) return null;

  try {
    const parsed = JSON.parse(raw) as DurableDraft;
    // Spec 088 (C-4.2): migrate before the version gate, legacy key included.
    const envelope = migrateIfLegacy(parsed);
    if (
      envelope.version !== DRAFT_VERSION ||
      envelope.workingCopy === null ||
      typeof envelope.workingCopy !== "object" ||
      (envelope.workingCopy.instantiationMode === null && projectKey !== PENDING_PROJECT_KEY)
    ) {
      return null;
    }
    return {
      savedAt: envelope.savedAt,
      activeStepId: envelope.traversal.activeStepId,
      label: envelope.displayName,
    };
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// startCloudSync — signed-in cloud-draft backup (US3a).
//
// Mirrors the in-progress ACTIVE project's draft to the server for a
// signed-in author, alongside (never instead of) `installDraftAutosave`'s
// localStorage write — localStorage stays the instant local-first cache; this
// adds a durable server-side backup so the draft survives a cleared browser,
// a new tab, or a different device.
//
// SIMPLIFICATION vs the dev reference implementation's `startCloudSync`: dev
// tracks its own `buildStudioDraft()` snapshot; this port instead re-reads
// whatever `saveDraft` most recently wrote to `ks.draft.<projectKey>.v1`, so
// there is exactly one place (`saveDraft`) that knows how to build a
// `DurableDraft` from the live stores. The tradeoff: a cloud push can only
// ever be as fresh as the last local autosave (≤ AUTOSAVE_DEBOUNCE_MS old),
// never fresher — acceptable for a "durable backup", not a live sync target.
//
// Article IV / decision D3 scope note: this is a SECOND lightweight timer
// alongside `installDraftAutosave`'s ~500ms one, exactly as
// `AUTOSAVE_DEBOUNCE_MS` already is relative to the validator's 300ms cycle —
// neither touches the validation path or produces preview feedback, so
// neither is "a second debounce cycle" in the D3 sense. That reading is now
// RATIFIED rather than argued from here: D3's scope clause (CLAUDE.md, and the
// dated clarification under D3 in docs/spec-signoff.md) states the test
// explicitly — a timer falls under D3 iff it emits diagnostics. This one does
// not. This timer is
// deliberately coarser (20s) than the local autosave: the server push only
// needs to be eventually-consistent, so requests are batched aggressively.
// Two checkpoints — the tab becoming hidden and page unload (keepalive
// fetch) — flush sooner so a close/navigation doesn't lose a full window.
//
// `getToken` returns the current GitHub access token or null — read lazily on
// each flush so signing in mid-session begins syncing without restarting the
// subscription, and signing out stops it (a guest, token null, never pushes).
// A content hash suppresses redundant pushes when nothing changed since the
// last one; an oversized draft is kept local-only (the sibling autosave still
// has it) since the server would reject it anyway.
//
// Returns an unsubscribe that removes the listeners and cancels any pending
// timer. Call it on sign-out and on unmount, alongside the local autosave's
// own teardown (see StudioShell.tsx).
// ---------------------------------------------------------------------------

// Exported (same rationale as AUTOSAVE_DEBOUNCE_MS) so a regression test can
// pin the cloud-sync window without duplicating the literal.
export const CLOUD_SYNC_DEBOUNCE_MS = 20_000;

/**
 * Client-side ceiling on a cloud-synced draft (bytes), mirroring the
 * server's own limit. A draft above this is kept in localStorage but NOT
 * pushed — the server would reject it anyway. No console log on this path
 * (matches this module's convention — see saveDraft's VR-4 comment): the
 * local autosave already has the draft, so this is a benign skip, not an
 * error worth surfacing.
 */
export const MAX_CLOUD_DRAFT_BYTES = 4 * 1024 * 1024;

/**
 * Small, fast, non-cryptographic string hash (djb2). Used only to detect "did
 * the stored draft change since the last successful push?" so redundant cloud
 * writes are skipped — never for integrity or security.
 */
function simpleHash(s: string): string {
  let h = 5381;
  for (let i = 0; i < s.length; i++) {
    h = ((h << 5) + h) ^ s.charCodeAt(i);
  }
  return (h >>> 0).toString(36); // >>> 0 -> unsigned; base36 keeps it short.
}

/**
 * Return `raw` with its decision-record detail shed to fit
 * {@link MAX_CLOUD_DRAFT_BYTES}, or `raw` unchanged when it already fits or
 * carries no record (spec 053, research D-09).
 *
 * Budgets the WHOLE envelope, not the record alone: the working copy is the bulk
 * of a draft, so the record's allowance is whatever is left over — which is the
 * only budget that actually determines whether the push succeeds.
 *
 * Never throws. A malformed local record is left exactly as found; `loadDraft`
 * and `discardCorruptDraft` own that cleanup, and this function's one job is size.
 */
function shedDraftDecisionDetail(raw: string): string {
  if (new TextEncoder().encode(raw).length <= MAX_CLOUD_DRAFT_BYTES) return raw;
  try {
    const envelope = JSON.parse(raw) as DurableDraft;
    if (envelope.decisionRecord === undefined) return raw;
    // Bytes the rest of the envelope already spends. Serializing the envelope
    // without the record gives the real remainder rather than a guess.
    const { decisionRecord: _omitted, ...withoutRecord } = envelope;
    const overhead = new TextEncoder().encode(JSON.stringify(withoutRecord)).length;
    const budget = MAX_CLOUD_DRAFT_BYTES - overhead;
    if (budget <= 0) return raw; // The working copy alone is over — nothing to shed for.
    const shed = shedDecisionDetail(envelope.decisionRecord, budget);
    if (shed === envelope.decisionRecord) return raw;
    return JSON.stringify({ ...envelope, decisionRecord: shed });
  } catch {
    return raw;
  }
}

export function startCloudSync(getToken: () => string | null): () => void {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let lastPushedHash: string | null = null;
  let disposed = false;

  const flush = (viaBeacon: boolean): void => {
    const token = getToken();
    if (token === null || token === "") return;

    const projectKey = resolveActiveProjectKey();
    if (projectKey === null || isProjectFrozen(projectKey)) return;
    // The reserved pending slot is a LOCAL-ONLY holding pen for
    // pre-instantiation progress (see PENDING_PROJECT_KEY / hasMeaningfulProgress
    // above). It is deliberately excluded from the local project index, and it
    // must be excluded from the cloud push for the same reason: a pushed
    // pending record comes back through listServerDrafts() and merges into "My
    // keyboards" as a phantom "Untitled keyboard" card. Promotion to the real
    // project key (promotePendingAutosave) is what makes a draft cloud-eligible.
    if (projectKey === PENDING_PROJECT_KEY) return;

    let raw: string | null;
    try {
      raw = localStorage.getItem(draftKey(projectKey));
    } catch {
      return;
    }
    if (raw === null) return;

    // spec 053 research D-09: shed decision DETAIL before the size check below,
    // so an oversized record degrades the sync to "less detail" instead of
    // failing it to "no sync at all". Only diff payloads are given up — never an
    // entry, never a decision — and the shed record states its own truncation, so
    // the trail says detail was dropped rather than presenting a thinned record
    // as complete.
    //
    // Deliberately shedding a COPY for the push only: the local record keeps its
    // full detail (see saveDraft), so the author's own trail is unaffected by
    // whatever the server will accept. No new timer — this runs inside the
    // existing cloud-sync flush (Constitution Article IV).
    raw = shedDraftDecisionDetail(raw);

    if (new TextEncoder().encode(raw).length > MAX_CLOUD_DRAFT_BYTES) {
      // Kept in localStorage by the sibling autosave; skip the server push
      // silently — this module never logs to console (see saveDraft's VR-4
      // and every other quota/security-failure branch above), so a bare
      // console.warn here would be the one call site that doesn't match.
      return;
    }

    const hash = simpleHash(raw);
    if (hash === lastPushedHash) return; // nothing changed since the last push

    let envelope: DurableDraft;
    try {
      envelope = JSON.parse(raw) as DurableDraft;
    } catch {
      return; // Malformed local record — `loadDraft`/`discardCorruptDraft` handle cleanup elsewhere.
    }

    const meta = buildServerMeta(envelope, projectKey, existingStatusOverrides(projectKey));
    if (viaBeacon) {
      // Unload path: fire-and-forget; assume it lands so we don't re-push.
      saveServerDraftBeacon(token, meta, envelope, projectKey);
      lastPushedHash = hash;
    } else {
      void saveServerDraft(token, meta, envelope, projectKey).then((ok) => {
        if (ok) lastPushedHash = hash;
      });
    }
  };

  const schedule = (): void => {
    if (disposed) return;
    if (timer !== null) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = null;
      flush(false);
    }, CLOUD_SYNC_DEBOUNCE_MS);
  };

  const onVisibilityChange = (): void => {
    if (typeof document !== "undefined" && document.visibilityState === "hidden") {
      flush(false);
    }
  };
  const onBeforeUnload = (): void => flush(true);

  const unsubscribeWorkingCopy = useWorkingCopyStore.subscribe(schedule);
  const unsubscribeSurveySession = useSurveySessionStore.subscribe(schedule);
  const unsubscribePhaseBDraft = useDecisionStore.subscribe(schedule);
  // The push reads the local record, which installDraftAutosave writes from
  // these stores too; watching the same set keeps a lone change to one of them
  // from waiting for the visibility/unload flush to reach the cloud.
  const unsubscribeOtherStores = [
    useSurveyAnswerStore.subscribe(schedule),
    useTestingStore.subscribe(schedule),
    useGuardIntentStore.subscribe(schedule),
    useCriteriaRecordStore.subscribe(schedule),
    useDecisionLogStore.subscribe(schedule),
  ];
  if (typeof document !== "undefined") {
    document.addEventListener("visibilitychange", onVisibilityChange);
  }
  if (typeof window !== "undefined") {
    window.addEventListener("beforeunload", onBeforeUnload);
  }

  // Immediate flush at install time (mirrors installDraftAutosave's P1 fix):
  // a signed-in author who already has a local draft gets its first cloud
  // push right away rather than waiting a full CLOUD_SYNC_DEBOUNCE_MS.
  flush(false);

  return () => {
    disposed = true;
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
    unsubscribeWorkingCopy();
    unsubscribeSurveySession();
    unsubscribePhaseBDraft();
    for (const unsubscribe of unsubscribeOtherStores) unsubscribe();
    if (typeof document !== "undefined") {
      document.removeEventListener("visibilitychange", onVisibilityChange);
    }
    if (typeof window !== "undefined") {
      window.removeEventListener("beforeunload", onBeforeUnload);
    }
  };
}
