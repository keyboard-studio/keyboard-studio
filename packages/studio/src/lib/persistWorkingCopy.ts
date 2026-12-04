// persistWorkingCopy — snapshot/rehydrate the working copy across OAuth redirects.
//
// OAuth connect() calls (GitHub + Google) do a full-page redirect, wiping the
// in-memory Zustand store. This module snapshots all serializable data fields
// to sessionStorage before the redirect, then rehydrates (and clears) on
// re-entry, restoring the author's in-progress working copy.
//
// Idiom mirrors the existing PKCE scratch: setOAuthScratch/clearOAuthScratch
// in githubOAuth.ts — write a namespaced sessionStorage key before the redirect;
// consume-and-clear on callback return.
//
// Serialization contracts:
//   - VirtualFS entries whose content is a Uint8Array (the icon, fonts): bytes →
//     Base64 for JSON. Raw JSON.stringify of a Uint8Array produces a corrupt
//     sparse object. Keyed off the content type, NOT the entry's isBinary flag —
//     see serializeEntry.
//   - Set<string> fields: spread to [] for storage, new Set(arr) on rehydrate.
//   - KeyboardIR (startIr, ir): plain objects, safe for direct JSON round-trip.
//
// Derived-field policy — fields NOT stored; RE-DERIVED on rehydration:
//   - removalCapabilities: Map<string, RemovalCapability> — re-derived from the
//     restored `startIr` via classifyRemovalCapabilities(startIr) in
//     rehydrateWorkingCopyFromSession. Source: startIr (NOT the carve working
//     `ir`) — this mirrors the store invariant that the capability map is
//     computed once at instantiation from the base IR and never recomputed on
//     carve edits. If startIr is null, stays empty Map.
//   - session: SurveySession — re-derived from the restored `irAxes` +
//     `phaseResults` via mergePhaseResults(irAxes, phaseResults).
//     Source: irAxes + phaseResults.
//   Never snapshot these fields — recompute them so they can't drift from their inputs.
//
//   - Action functions from the Zustand factory: excluded automatically (not in
//     the data fields enumerated here).
//
// NOT this module's concern — FR-033b re-derivation resilience: `keyEditOverlay`
// itself round-trips here verbatim (tolerant-read fallback per T058, below), but
// naming an orphaned operation's LOST CHARACTER (spec 063 FR-033b; contracts/
// key-edit-overlay.md §8) needs the PRIOR touch layout the overlay was authored
// against — a live, in-session value this snapshot does not retain (a snapshot's
// `ir`/`startIr`/`touchLayoutJson`/`keyEditOverlay` are always saved and restored
// TOGETHER, so a restore never by itself produces a seed-A/seed-B mismatch; that
// mismatch is a live event — the author navigates back, changes physical
// assignments, and returns — owned by the touch step's own re-derivation memo,
// not by snapshot/rehydrate).
//
// Reuse (spec 034 US3): `WorkingCopySnapshot`, `serializeEntry`/`deserializeEntry`,
// and the `snapshotWorkingCopyData`/`applyWorkingCopySnapshot` builder/applier are
// exported so the durable localStorage draft (../lib/draftPersistence.ts) builds
// and restores its `workingCopy` envelope field through this exact code — never
// a second enumeration of the WorkingCopyData field list.

import type {
  KeyboardIR,
  FallbackPolicy,
  RemovalCapability,
  VirtualFS,
  VirtualFSEntry,
  WelcomeFolderImage,
} from "@keyboard-studio/contracts";
import { createVirtualFS, mergePhaseResults } from "@keyboard-studio/contracts";
import { languagesFromKps } from "./kpsLanguages.ts";
import { classifyRemovalCapabilities, rewriteKpsBuildEntries } from "@keyboard-studio/engine";
import { modelsFromKmnText } from "./modelsFromKmnText.ts";
import { devLog } from "@keyboard-studio/contracts/dev-log";
import { findTouchLayoutPath } from "./findTouchLayoutPath.ts";
import type { KeyEditOverlay, StartDocCssText } from "@keyboard-studio/engine";
import type { DeadkeyOverlay } from "./deadkeyOps.ts";
import { useWorkingCopyStore } from "../stores/workingCopyStore.ts";
import type { WorkingCopyData, TouchEditorMode } from "../stores/workingCopyStore.ts";
import { useGuardIntentStore } from "../stores/guardIntentStore.ts";
import { clearOpenSession } from "../stores/openUndoStore.ts";
import { pinnedProxyBase, pinnedSourceFor } from "./openSourceChoice.ts";
import { isLiveOpen } from "./openMode.ts";
import { migrateFallbackPolicy } from "../survey/carve/fallbackPolicyMigration.ts";

// ---------------------------------------------------------------------------
// Key
// ---------------------------------------------------------------------------

/** sessionStorage key for the working-copy draft snapshot. */
const DRAFT_KEY = "ks.working-copy.draft";

// ---------------------------------------------------------------------------
// Serialization helpers
// ---------------------------------------------------------------------------

/** Serializable form of a VirtualFSEntry (binary content as Base64 string). */
export interface SerializedEntry {
  path: string;
  content: string; // Base64 if isBinary, verbatim string otherwise
  /** True iff `content` is Base64 — derived from the payload, see {@link serializeEntry}. */
  isBinary: boolean;
}

/**
 * Full serializable snapshot of working-copy data fields.
 *
 * Derived from the store's `WorkingCopyData` so completeness is compiler-enforced:
 * when a new data field lands on the store, it appears here automatically and the
 * snapshot/rehydrate object literals fail to compile until they account for it —
 * no silent omission that would rehydrate at a default after a redirect.
 *
 * The base type is narrowed by serialization overrides:
 *   - `startVfs` (a VirtualFS instance) → `startVfsEntries` (Base64-encoded plain array)
 *   - `deletedNodeIds` / `deletedItemIds` / `deletedTouchKeyIds` / `staleSteps`
 *     / `disabledFamilyIds` (Set<string>) → `string[]`
 * and two derived fields are dropped entirely (`removalCapabilities`, `session`)
 * because they are re-derived on rehydration, never stored.
 *
 * `validatorFindings` (LintFinding[]) and `axisFills` (AxisFill[], #890) flow
 * through unchanged — both are plain, JSON-safe data, so they round-trip
 * directly with no override. The spec 104 identity records
 * (`keyIdentityDecisions`, `keyTransplants`, `guardSpecification`) flow the
 * same way.
 *
 * Exported (spec 034 US3): the durable localStorage draft
 * (`../lib/draftPersistence.ts`) reuses this exact type — and the
 * `snapshotWorkingCopyData`/`applyWorkingCopySnapshot` builder/applier below —
 * for its `workingCopy` envelope field, rather than re-enumerating the field
 * list a second time.
 */
export type WorkingCopySnapshot = Omit<
  WorkingCopyData,
  | "startVfs"
  | "deletedNodeIds"
  | "deletedItemIds"
  | "deletedTouchKeyIds"
  | "carveChars"
  | "staleSteps"
  | "removalCapabilities"
  | "session"
  | "keyEditOverlay"
  // spec 083: the deadkey lifecycle overlay round-trips verbatim with the
  // working IR it was authored against (same as keyEditOverlay above) —
  // dropping the log while restoring the IR would silently lose deadkey
  // edits across a reload.
  | "deadkeyOverlay"
  | "touchEditorMode"
  // Recomputed after every preview compile (spec 078); never stored.
  | "contextTolerance"
  | "contextToleranceOverlay"
  | "contextNormalizationStep"
  // Republished by every preview compile (spec 108); never stored.
  | "previewProjection"
  | "startWelcomeImages"
  | "disabledFamilyIds"
  | "keptGuardRuleIds"
  | "dismissedMissingGroups"
  | "narrowedGuardQuestions"
  | "fallbackPolicy"
> & {
  /**
   * Keyboard-wide fallback policy. Absent in drafts written before it
   * existed; those carry the legacy `closedKeyboardCard` / `carveDispositions`
   * below instead, and the read side folds them into a policy
   * (`migrateFallbackPolicy`). Never written in the legacy shape.
   */
  fallbackPolicy?: FallbackPolicy;
  /** LEGACY (read-only): the closed-keyboard card outcome of a pre-policy draft. */
  closedKeyboardCard?: unknown;
  /** LEGACY (read-only): the per-combination dispositions of a pre-policy draft. */
  carveDispositions?: unknown;
  startVfsEntries: SerializedEntry[];
  deletedNodeIds: string[];
  deletedItemIds: string[];
  deletedTouchKeyIds: string[];
  /** Issue #1809: the aggregated-R carve character set, serialized. Absent in pre-change drafts; restores as empty. */
  carveChars: string[];
  staleSteps: string[];
  /** spec 082 FR-018: disabled rule families (Set<string>) → string[]. */
  disabledFamilyIds: string[];
  /**
   * spec 082 FR-020/FR-022: durable guard-intent dispositions (Set<string>) →
   * string[]. Keep on an over-broad question and dismissals of missing-guard
   * groups survive draft resume so the author is never re-asked.
   */
  keptGuardRuleIds: string[];
  dismissedMissingGroups: string[];
  /**
   * spec 082 FR-022: over-broad-guard questions the author Narrowed
   * (Set<string>) → string[]. Survives draft resume so a narrowed question
   * is never re-asked.
   */
  narrowedGuardQuestions: string[];
  /**
   * Optional (spec 080 US2): the base's welcome-folder images, Base64-encoded
   * through the same `serializeEntry` path as binary VFS entries. Absent from
   * a pre-080 snapshot, and ALSO absent when the images exceed
   * {@link BASE_WELCOME_IMAGES_BUDGET_BYTES} — the durable draft shares one
   * localStorage quota with the base VFS, and a multi-megabyte image set would
   * evict the whole draft rather than persist. Absent restores as `null`, and
   * the over-budget case also sets `startWelcomeImagesDropped` so the projection
   * names the loss in its warnings and the documentation checklist reports it
   * rather than hides it. `DRAFT_VERSION` does not bump (additive; VR-1
   * discards a version-mismatched draft).
   */
  startWelcomeImages?: SerializedEntry[];
  /**
   * Optional (spec 063 T058 / R10.3): a snapshot written before this field
   * existed has no `keyEditOverlay` key at all. `prepareWorkingCopySnapshot`
   * falls back to an empty log rather than clobbering the store default with
   * `undefined` — same tolerant-read idiom as `deletedTouchKeyIds` above.
   * `DRAFT_VERSION` deliberately does NOT bump for this addition (VR-1
   * discards a version-mismatched draft rather than migrating it, so a bump
   * would throw away every author's in-progress keyboard).
   */
  keyEditOverlay?: KeyEditOverlay;
  /**
   * Optional (spec 083): same tolerant-read idiom as `keyEditOverlay` —
   * a snapshot written before this field existed has no key, which reads
   * as "no deadkey edits committed". `DRAFT_VERSION` deliberately does NOT
   * bump (VR-1 discards a version-mismatched draft rather than migrating
   * it, so a bump would throw away every author's in-progress keyboard).
   */
  deadkeyOverlay?: DeadkeyOverlay;
  /** Optional for the same reason as `keyEditOverlay` above — see its comment. */
  touchEditorMode?: TouchEditorMode;
  /**
   * The applied context-tolerance fix (spec 078). Optional for the same
   * reason as `keyEditOverlay`: older snapshots have no key, which reads as
   * "no fix applied".
   */
  contextToleranceOverlay?: WorkingCopyData["contextToleranceOverlay"];
  /**
   * The cached normalization step (spec 086 FR-016). Optional: older
   * snapshots have no key, which reads as "nothing cached". Reused only when
   * its `cacheKey` matches the current source. `DRAFT_VERSION` does not bump.
   */
  contextNormalizationStep?: WorkingCopyData["contextNormalizationStep"];
};

export function serializeEntry(entry: VirtualFSEntry): SerializedEntry {
  // Encode off the CONTENT TYPE, not the `isBinary` flag. VirtualFS.set defaults
  // isBinary to false, so any producer that writes bytes as `vfs.set(path, bytes)`
  // yields an entry holding a Uint8Array while claiming to be text. Trusting the
  // flag ran that array through `as string`; JSON.stringify then emitted a sparse
  // `{"0":137,…}` object and the rehydrated entry was no longer bytes at all.
  // The keyboard icon (&BITMAP) is the file this silently destroyed: kmcmplib
  // emits ZERO artifacts — reported only as a *warning* — when it cannot read an
  // icon a header store names, so a resumed draft compiled to nothing.
  //
  // `isBinary` in the SERIALIZED record therefore means exactly "content is
  // Base64", derived from the payload rather than copied from the entry. A
  // string-content entry that claims isBinary=true (no producer writes one
  // today) round-trips as text rather than through a Base64 encode that would
  // mangle it — the flag only drives the zip compression level downstream.
  if (typeof entry.content !== "string") {
    // Uint8Array → Base64
    const bytes = entry.content;
    let binary = "";
    for (let i = 0; i < bytes.length; i++) {
      binary += String.fromCharCode(bytes[i]!);
    }
    return { path: entry.path, content: btoa(binary), isBinary: true };
  }
  return { path: entry.path, content: entry.content, isBinary: false };
}

export function deserializeEntry(raw: SerializedEntry): VirtualFSEntry {
  if (raw.isBinary) {
    const binary = atob(raw.content);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return { path: raw.path, content: bytes, isBinary: true };
  }
  return { path: raw.path, content: raw.content, isBinary: false };
}

/**
 * Size budget for persisting the base's welcome-folder images (spec 080 US2,
 * contracts/studio-surfaces.md store table). Raw byte total, before Base64
 * (which inflates by a third). Corpus welcome folders are typically a few
 * hundred KB of PNG screenshots; 2 MB keeps the draft comfortably inside the
 * ~5 MB localStorage quota alongside the base VFS.
 */
export const BASE_WELCOME_IMAGES_BUDGET_BYTES = 2 * 1024 * 1024;

/**
 * Size budget for the persisted normalization step (JSON characters). The step
 * duplicates the overlay's stores and rules, so a large keyboard could push the
 * draft past the localStorage quota and lose the whole write; over budget, the
 * step is dropped and regenerated on demand (it is a cache, not state).
 */
export const NORMALIZATION_STEP_PERSIST_BUDGET_CHARS = 512 * 1024;

/**
 * The step entry as persisted: `maps` (large, used only while generating) is
 * dropped. A draft written before this carried `maps` and still loads; one
 * written now reads back with an empty `maps`, which no consumer reads.
 */
export function serializeNormalizationStep(
  step: WorkingCopyData["contextNormalizationStep"],
): WorkingCopyData["contextNormalizationStep"] {
  if (step === null || step === undefined) return null;
  const slim = step.result.kind === "step" ? { ...step, result: { ...step.result, maps: [] } } : step;
  return JSON.stringify(slim).length > NORMALIZATION_STEP_PERSIST_BUDGET_CHARS ? null : slim;
}

/** Base64 the images for the snapshot, or `undefined` when over budget. */
function serializeWelcomeImages(
  images: WelcomeFolderImage[] | null,
): SerializedEntry[] | undefined {
  if (images === null || images.length === 0) return undefined;
  const total = images.reduce((sum, img) => sum + img.bytes.byteLength, 0);
  if (total > BASE_WELCOME_IMAGES_BUDGET_BYTES) return undefined;
  return images.map((img) => serializeEntry({ path: img.path, content: img.bytes, isBinary: true }));
}

/** The inverse of {@link serializeWelcomeImages}; tolerant of an absent field. */
function deserializeWelcomeImages(
  raw: SerializedEntry[] | undefined,
): WelcomeFolderImage[] | null {
  if (raw === undefined || raw.length === 0) return null;
  const images: WelcomeFolderImage[] = [];
  for (const entry of raw) {
    const decoded = deserializeEntry(entry);
    // A text-typed record cannot be an image; skip rather than store a string
    // where bytes are expected (the same shape-over-flag rule as serializeEntry).
    if (typeof decoded.content === "string") continue;
    images.push({ path: decoded.path, bytes: decoded.content });
  }
  return images.length > 0 ? images : null;
}

// ---------------------------------------------------------------------------
// Shared snapshot builder / applier (spec 034 US3)
//
// Extracted so BOTH the OAuth-redirect sessionStorage snapshot below AND the
// durable localStorage draft (../lib/draftPersistence.ts) build/apply the
// working-copy portion of their envelope through the exact same code — no
// second enumeration of the WorkingCopyData field list.
// ---------------------------------------------------------------------------

// Base-VFS serialization cache (efficiency): the base VFS is set once at
// instantiation (workingCopyStore.instantiateFromStart/FromExisting) and never
// mutated in place, so its Base64 serialization is invariant for the life of a
// working copy. The durable-draft autosave calls snapshotWorkingCopyData on
// every ~500ms debounced change during authoring, and re-encoding the whole
// (potentially hundreds of KB) base file tree each time is pure wasted work.
// Memoize on the startVfs OBJECT REFERENCE: a cache hit while the same working
// copy is active, an automatic recompute when a new instantiation replaces the
// reference (or a reset sets it back to null).
let _cachedStartVfsRef: VirtualFS | null = null;
let _cachedStartVfsEntries: SerializedEntry[] = [];

function serializeStartVfsEntries(startVfs: VirtualFS | null): SerializedEntry[] {
  if (startVfs === null) return [];
  if (startVfs !== _cachedStartVfsRef) {
    _cachedStartVfsRef = startVfs;
    _cachedStartVfsEntries = startVfs.entries().map(serializeEntry);
  }
  return _cachedStartVfsEntries;
}

/**
 * Build a serializable snapshot of the CURRENT working-copy store state.
 *
 * Does NOT guard on instantiationMode/ir — callers that only want to persist
 * a real working copy (both callers in this module, and
 * draftPersistence.saveDraft's VR-2 guard) check that themselves before
 * calling, since each caller's guard condition is otherwise identical and the
 * check is cheap to repeat at the call site rather than hide in here.
 *
 * The base-VFS serialization is memoized on the startVfs reference (see
 * `serializeStartVfsEntries`) so the debounced autosave does not re-Base64 the
 * immutable base file tree on every write.
 */
export function snapshotWorkingCopyData(): WorkingCopySnapshot {
  const snapshot = buildWorkingCopySnapshot();
  // A keyboard opened for update is saved as its current files (`startVfsEntries`)
  // plus the record; state held for the Copy path is never written (spec 111 FR-049).
  return isLiveOpen(useWorkingCopyStore.getState()) ? { ...snapshot, ...OPEN_UNUSED_HELD_STATE } : snapshot;
}

/**
 * Held state a keyboard opened for update no longer uses: its edits live in the
 * files, and no live-Open path writes or reads these (the values are the store
 * defaults). `keyEditOverlay`, `deletedTouchKeyIds` and `deadkeyOverlay` are
 * deliberately NOT here: the touch-layout and deadkey decisions are derived from
 * them. `narrowedGuardQuestions` / `dismissedMissingGroups` / `keptGuardRuleIds`
 * are also kept: they are keyed by question text, group name or rule id, and a
 * restore that re-reads changed rules clears the rule-id set
 * (`clearGuardRuleIdsIfModelsChanged`).
 */
const OPEN_UNUSED_HELD_STATE = {
  customCss: null,
  iconIcoBase64: null,
  authoredWelcomeHtm: null,
  authoredReadmeHtm: null,
  authoredReadmeMd: null,
  authoredHelpPhp: null,
  carveTouchKeepInert: [] as string[],
  contextToleranceOverlay: null,
  deletedNodeIds: [] as string[],
  deletedItemIds: [] as string[],
  carveChars: [] as string[],
} satisfies Partial<WorkingCopySnapshot>;

/**
 * The restore-side rules for a keyboard opened for update, applied to a patch
 * (or state) BEFORE it is committed so a restore stays atomic. Held state
 * unused on Open is reset, and the models (`startIr`, `ir`, capabilities) are
 * read from the `.kmn` text in the files so they stay the one truth (FR-043,
 * FR-049); id-keyed sets are reset as a file edit's wipe would. An unreadable
 * `.kmn` keeps the saved models. Not live Open: returned unchanged.
 */
export function withOpenRestoreRules(patch: Partial<WorkingCopyData>): Partial<WorkingCopyData> {
  if (!isLiveOpen(patch as Parameters<typeof isLiveOpen>[0])) return patch;
  const out: Partial<WorkingCopyData> = {
    ...patch,
    customCss: null,
    // The icon is in the files on Open (written when applied, #2927).
    iconIcoBase64: null,
    authoredWelcomeHtm: null,
    authoredReadmeHtm: null,
    authoredReadmeMd: null,
    authoredHelpPhp: null,
    carveTouchKeepInert: [],
    contextToleranceOverlay: null,
    deletedNodeIds: new Set<string>(),
    deletedItemIds: new Set<string>(),
    carveChars: new Set<string>(),
    undoStack: (patch.undoStack ?? []).filter((e) => e.k === "k" || e.k === "kb"),
    ...(patch.carveSuggestion ? { carveSuggestion: { ...patch.carveSuggestion, derived: [] } } : {}),
  };
  const vfs = patch.startVfs;
  const id = patch.startKeyboard?.id;
  if (vfs === null || vfs === undefined || id === undefined) return out;
  try {
    const text = vfs.get(`source/${id}.kmn`)?.content;
    if (typeof text !== "string") return out;
    const touchPath = findTouchLayoutPath(vfs);
    const touchContent = touchPath === undefined ? undefined : vfs.get(touchPath)?.content;
    const models = modelsFromKmnText(
      text,
      id,
      // No touch file in the saved files means no layout: a stale saved layout is not kept.
      typeof touchContent === "string" ? touchContent : null,
      undefined,
    );
    if (!models.ok) {
      devLog.error("open restore: the saved .kmn could not be read; keeping the saved models", models.error);
      return out;
    }
    return { ...out, startIr: models.ir, ir: models.ir, removalCapabilities: models.capabilities };
  } catch (err) {
    devLog.error("open restore: the saved .kmn could not be read; keeping the saved models", err);
    return out;
  }
}

/**
 * After a restore or repair re-read an opened keyboard's models: when the rules
 * and stores differ from the saved ones (a stale draft), the rule ids the guard
 * intent holds point at other rules, so clear them as a live file edit's wipe
 * does. Only the id-keyed state; question and group dispositions stay.
 */
export function clearGuardRuleIdsIfModelsChanged(
  saved: KeyboardIR | null | undefined,
  patch: Partial<WorkingCopyData>,
): void {
  if (!isLiveOpen(patch as Parameters<typeof isLiveOpen>[0])) return;
  const shape = (ir: KeyboardIR | null | undefined): string => JSON.stringify([ir?.stores, ir?.groups]);
  if (shape(saved) === shape(patch.startIr)) return;
  useGuardIntentStore.setState({ keptGuardRuleIds: new Set(), narrowUndoStack: [] });
}

function buildWorkingCopySnapshot(): WorkingCopySnapshot {
  const s = useWorkingCopyStore.getState();
  const startWelcomeImages = serializeWelcomeImages(s.startWelcomeImages);
  return {
    instantiationMode: s.instantiationMode,
    startKeyboard: s.startKeyboard,
    startVfsEntries: serializeStartVfsEntries(s.startVfs),
    startIr: s.startIr,
    identity: s.identity,
    // spec 064: plain JSON, so it round-trips with no custom handling. Present
    // here because WorkingCopySnapshot is Omit-derived from WorkingCopyData —
    // the compiler required this line, which is the point of that derivation.
    attribution: s.attribution,
    // spec 064 D5: both are plain JSON. The override in particular MUST persist —
    // an author who supplied the original holder should not have to re-enter it
    // after a reload, or the download block would reappear on resume.
    licenseUnparseable: s.licenseUnparseable,
    startHolderOverride: s.startHolderOverride,
    startLicenseText: s.startLicenseText,
    // spec 061: plain JSON / strings, straight passthrough — same reasoning as
    // attribution/startLicenseText above.
    helpDocs: s.helpDocs,
    startWelcomeHtmText: s.startWelcomeHtmText,
    startHelpPhpText: s.startHelpPhpText,
    // Issue #2206: the extraction-only base help text round-trips with
    // the draft — a resumed copy session must be offered the same
    // troubleshooting suggestions the original session was. It stays
    // extraction-only on restore exactly as in the live store.
    baseHelpPhpTextForExtraction: s.baseHelpPhpTextForExtraction,
    // spec 080 US2: plain strings / a string literal, straight passthrough; the
    // images go through the Base64 path (budgeted — see WorkingCopySnapshot).
    startReadmeMdText: s.startReadmeMdText,
    startHistoryMdText: s.startHistoryMdText,
    // Issue #2139: plain JSON pairs, straight passthrough — a resumed draft
    // must judge 11.8 against the same kb.css the live session saw.
    startDocCssTexts: s.startDocCssTexts,
    startPackageFonts: s.startPackageFonts,
    startWelcomeConvention: s.startWelcomeConvention,
    ...(startWelcomeImages !== undefined ? { startWelcomeImages } : {}),
    // Over budget => the images are omitted AND the omission is recorded, so a
    // resumed draft can say so instead of silently shipping without them.
    startWelcomeImagesDropped:
      s.startWelcomeImagesDropped ||
      (s.startWelcomeImages !== null && s.startWelcomeImages.length > 0 && startWelcomeImages === undefined),
    // spec 080 US3/US5/US6: plain JSON documentation decisions, straight passthrough.
    historyEntryState: s.historyEntryState,
    chartPreference: s.chartPreference,
    // Spec 108 FR-027: the LDML export choices, plain JSON passthrough.
    ldmlProfile: s.ldmlProfile,
    ldmlBaseLayout: s.ldmlBaseLayout,
    // Issue #1908: the recorded documentation-fix proposal answers.
    docFixProposals: s.docFixProposals,
    // Spec 104: the touch key-identity record set — plain JSON spine
    // records, straight passthrough; a resumed draft must not re-present
    // choices the author already answered (FR-017).
    touchKeyIdentity: s.touchKeyIdentity,
    startDocProfile: s.startDocProfile,
    baselineDocFindings: s.baselineDocFindings,
    startSource: s.startSource,
    ir: s.ir,
    deletedNodeIds: [...s.deletedNodeIds],
    deletedItemIds: [...s.deletedItemIds],
    deletedTouchKeyIds: [...s.deletedTouchKeyIds],
    disabledFamilyIds: [...s.disabledFamilyIds],
    // spec 082 FR-020/FR-022: the guard-intent store is separate from the
    // working-copy store, so the snapshot reads it explicitly.
    keptGuardRuleIds: [...useGuardIntentStore.getState().keptGuardRuleIds],
    dismissedMissingGroups: [...useGuardIntentStore.getState().dismissedMissingGroups],
    narrowedGuardQuestions: [...useGuardIntentStore.getState().narrowedGuardQuestions],
    carveChars: [...s.carveChars],
    undoStack: s.undoStack,
    phaseResults: s.phaseResults,
    irAxes: s.irAxes,
    desktopLocked: s.desktopLocked,
    sequenceFlaggedChars: s.sequenceFlaggedChars,
    touchLayoutJson: s.touchLayoutJson,
    customCss: s.customCss,
    iconIcoBase64: s.iconIcoBase64,
    authoredWelcomeHtm: s.authoredWelcomeHtm,
    authoredReadmeHtm: s.authoredReadmeHtm,
    authoredReadmeMd: s.authoredReadmeMd,
    authoredHelpPhp: s.authoredHelpPhp,
    touchDraft: s.touchDraft,
    galleryIntrosSeen: s.galleryIntrosSeen,
    staleSteps: [...s.staleSteps],
    validatorFindings: s.validatorFindings,
    axisFills: s.axisFills,
    // Spec 104 identity records: plain JSON-safe data, straight passthrough
    // like axisFills above (the read side below is the tolerant half).
    keyIdentityDecisions: s.keyIdentityDecisions,
    keyTransplants: s.keyTransplants,
    guardSpecification: s.guardSpecification,
    // Keyboard-wide fallback policy (076 FR-019): a plain JSON string. The
    // read side is the tolerant half: a pre-policy snapshot carries the
    // legacy card/dispositions fields instead and is migrated on read.
    fallbackPolicy: s.fallbackPolicy,
    // 076 FR-023 T020 keep-inert overrides: plain JSON-safe string array,
    // same passthrough + tolerant-read idiom as axisFills above.
    carveTouchKeepInert: s.carveTouchKeepInert,
    displacedDeclined: s.displacedDeclined,
    carveSuggestion: s.carveSuggestion,
    // Both fields are plain JSON-safe data (spec 063 T058) — straight
    // passthrough on write. The read side (prepareWorkingCopySnapshot, below)
    // is the tolerant half: it falls back when a pre-058 snapshot has neither
    // key at all (R10.3).
    keyEditOverlay: s.keyEditOverlay,
    deadkeyOverlay: s.deadkeyOverlay,
    touchEditorMode: s.touchEditorMode,
    contextToleranceOverlay: s.contextToleranceOverlay,
    contextNormalizationStep: serializeNormalizationStep(s.contextNormalizationStep),
  };
}

/**
 * Build the working-copy store patch from a snapshot WITHOUT mutating the
 * store. This is where all the FALLIBLE work lives — `deserializeEntry`'s
 * `atob()` can throw on a corrupt Base64 VFS entry, and the re-derivation of
 * the dropped fields runs here too (`removalCapabilities` from `startIr`,
 * `session` from `irAxes` + `phaseResults`; see the derived-field policy in the
 * module header). Separated from the commit so a caller restoring MORE than one
 * store (draftPersistence.loadDraft restores the working-copy AND survey-session
 * stores) can do every throwing step BEFORE mutating anything — a throw then
 * leaves both stores untouched rather than one patched and the other not.
 */
/**
 * Snapshot keys renamed by the #1810 identifier rename (the starting-point
 * family: `base*` -> `start*`). A snapshot written before the rename carries
 * the old keys at the SAME `DRAFT_VERSION` (VR-1 discards a version-mismatched
 * draft, so bumping the version to force this rename would throw away every
 * author's in-progress keyboard — the tolerant-read idiom used for additive
 * fields applies here too): on read, an absent new key falls back to the old
 * key's value. New snapshots are only ever written under the new keys.
 */
const LEGACY_SNAPSHOT_KEYS: Readonly<Record<string, string>> = {
  startKeyboard: "baseKeyboard",
  startIr: "baseIr",
  startVfsEntries: "baseVfsEntries",
  startHolderOverride: "baseHolderOverride",
  startLicenseText: "baseLicenseText",
  startWelcomeHtmText: "baseWelcomeHtmText",
  startHelpPhpText: "baseHelpPhpText",
  startReadmeMdText: "baseReadmeMdText",
  startHistoryMdText: "baseHistoryMdText",
  startWelcomeConvention: "baseWelcomeConvention",
  startWelcomeImages: "baseWelcomeImages",
  startWelcomeImagesDropped: "baseWelcomeImagesDropped",
  startDocProfile: "baseDocProfile",
};

function withLegacySnapshotKeys(snapshot: WorkingCopySnapshot): WorkingCopySnapshot {
  const raw = snapshot as unknown as Record<string, unknown>;
  let patched: Record<string, unknown> | null = null;
  for (const [newKey, oldKey] of Object.entries(LEGACY_SNAPSHOT_KEYS)) {
    if (raw[newKey] === undefined && raw[oldKey] !== undefined) {
      patched ??= { ...raw };
      patched[newKey] = raw[oldKey];
    }
  }
  return (patched ?? raw) as unknown as WorkingCopySnapshot;
}

/**
 * The `startDocCssTexts` slice entries gained their stylesheet path after
 * drafts were already being saved with plain texts. A legacy string entry
 * names no path, so it cannot be written back at serialize time and is
 * dropped on restore; well-formed `{ path, text }` entries pass through.
 * An absent or fully-legacy value restores as null.
 */
function normalizeStartDocCssTexts(
  value: StartDocCssText[] | null | undefined,
): StartDocCssText[] | null {
  if (value === null || value === undefined) return null;
  const entries = (value as unknown[]).filter(
    (entry): entry is StartDocCssText =>
      typeof entry === "object" &&
      entry !== null &&
      typeof (entry as StartDocCssText).path === "string" &&
      typeof (entry as StartDocCssText).text === "string",
  );
  return entries.length > 0 ? entries : null;
}

export function prepareWorkingCopySnapshot(input: WorkingCopySnapshot): Partial<WorkingCopyData> {
  return withOpenRestoreRules(prepareSnapshotPatch(input));
}

function prepareSnapshotPatch(input: WorkingCopySnapshot): Partial<WorkingCopyData> {
  const snapshot = withLegacySnapshotKeys(input);
  const startVfs = createVirtualFS(snapshot.startVfsEntries.map(deserializeEntry));

  const removalCapabilities =
    snapshot.startIr !== null
      ? classifyRemovalCapabilities(snapshot.startIr)
      : new Map<string, RemovalCapability>();

  const session = mergePhaseResults(snapshot.irAxes, snapshot.phaseResults);

  return {
    instantiationMode: snapshot.instantiationMode,
    startKeyboard: snapshot.startKeyboard,
    startVfs,
    startIr: snapshot.startIr,
    identity: snapshot.identity,
    // Tolerate snapshots saved before these fields existed (spec 064 landed
    // after the durable draft): an absent value must not clobber the store's
    // null default with undefined. `startHolderOverride` in particular decides
    // whether the download block reappears, so it has to restore as a real null.
    attribution: snapshot.attribution ?? null,
    licenseUnparseable: snapshot.licenseUnparseable ?? null,
    startHolderOverride: snapshot.startHolderOverride ?? null,
    startLicenseText: snapshot.startLicenseText ?? null,
    // Tolerate snapshots saved before spec 061 landed: an absent value must
    // not clobber the store defaults with undefined.
    helpDocs: snapshot.helpDocs ?? null,
    startWelcomeHtmText: snapshot.startWelcomeHtmText ?? null,
    startHelpPhpText: snapshot.startHelpPhpText ?? null,
    // Tolerate snapshots saved before issue #2206 landed: absent
    // restores as null (no extraction source — facet proposals only).
    baseHelpPhpTextForExtraction: snapshot.baseHelpPhpTextForExtraction ?? null,
    // Tolerate pre-080 snapshots the same way: absent restores as null.
    startReadmeMdText: snapshot.startReadmeMdText ?? null,
    startHistoryMdText: snapshot.startHistoryMdText ?? null,
    // Tolerate snapshots saved before issue #2139 landed: absent restores
    // as null. Snapshots saved while the slice held plain texts (no path)
    // restore with those entries dropped — a text whose stylesheet path is
    // unknown cannot be written back, so it is not guessed at.
    startDocCssTexts: normalizeStartDocCssTexts(snapshot.startDocCssTexts),
    // Absent from a draft saved before the slice existed.
    startPackageFonts: snapshot.startPackageFonts ?? null,
    startWelcomeConvention: snapshot.startWelcomeConvention ?? null,
    startWelcomeImages: deserializeWelcomeImages(snapshot.startWelcomeImages),
    startWelcomeImagesDropped: snapshot.startWelcomeImagesDropped === true,
    // Tolerate snapshots saved before the documentation decisions existed.
    historyEntryState: snapshot.historyEntryState ?? null,
    chartPreference: snapshot.chartPreference ?? null,
    // Tolerate snapshots saved before the LDML export choices existed (no version bump).
    ldmlProfile: snapshot.ldmlProfile ?? null,
    ldmlBaseLayout: snapshot.ldmlBaseLayout ?? null,
    // Tolerate snapshots saved before the #1908 proposal answers existed.
    docFixProposals: snapshot.docFixProposals ?? null,
    // Tolerate snapshots saved before the spec 104 record set existed.
    touchKeyIdentity: snapshot.touchKeyIdentity ?? null,
    startDocProfile: snapshot.startDocProfile ?? null,
    baselineDocFindings: snapshot.baselineDocFindings ?? null,
    // Absent from a draft saved before the source choice existed.
    startSource: snapshot.startSource ?? null,
    ir: snapshot.ir,
    removalCapabilities,
    deletedNodeIds: new Set(snapshot.deletedNodeIds),
    deletedItemIds: new Set(snapshot.deletedItemIds),
    // Tolerate snapshots saved before this field existed (dev-branch drafts):
    // an absent value must not clobber the store default with undefined.
    deletedTouchKeyIds: new Set(snapshot.deletedTouchKeyIds ?? []),
    disabledFamilyIds: new Set(snapshot.disabledFamilyIds ?? []),
    // Issue #1809: tolerate snapshots saved before carveChars existed.
    carveChars: new Set(snapshot.carveChars ?? []),
    undoStack: snapshot.undoStack,
    phaseResults: snapshot.phaseResults,
    irAxes: snapshot.irAxes,
    session,
    desktopLocked: snapshot.desktopLocked,
    // Tolerate snapshots saved before this field existed (dev-branch drafts):
    // an absent value must not clobber the store default with undefined.
    sequenceFlaggedChars: snapshot.sequenceFlaggedChars ?? [],
    touchLayoutJson: snapshot.touchLayoutJson,
    // Drafts saved before the CSS step wrote a value carry no key.
    customCss: snapshot.customCss ?? null,
    // Drafts saved before the icon step wrote a value carry no key (#2927).
    iconIcoBase64: snapshot.iconIcoBase64 ?? null,
    // Drafts saved before the Documentation step wrote a value carry no key. A keyboard opened for
    // update ignores these (the pages are in the files; no migration of older Open drafts, spec 111 FR-049).
    authoredWelcomeHtm: snapshot.authoredWelcomeHtm ?? null,
    authoredReadmeHtm: snapshot.authoredReadmeHtm ?? null,
    authoredReadmeMd: snapshot.authoredReadmeMd ?? null,
    authoredHelpPhp: snapshot.authoredHelpPhp ?? null,
    touchDraft: snapshot.touchDraft,
    galleryIntrosSeen: snapshot.galleryIntrosSeen,
    staleSteps: new Set(snapshot.staleSteps),
    validatorFindings: snapshot.validatorFindings,
    axisFills: snapshot.axisFills,
    // Tolerate snapshots saved before these fields existed (spec 104): an
    // absent value reads as "no identity decisions recorded", never as a
    // clobbering undefined — same idiom as carveTouchKeepInert below.
    keyIdentityDecisions: snapshot.keyIdentityDecisions ?? [],
    keyTransplants: snapshot.keyTransplants ?? [],
    guardSpecification: snapshot.guardSpecification ?? null,
    // Tolerate snapshots saved before these fields existed (076 FR-022):
    // an absent value must not clobber the store defaults with undefined —
    // same idiom as deletedTouchKeyIds/sequenceFlaggedChars above.
    // Fallback policy: a current snapshot carries it; a pre-policy snapshot
    // (closed-keyboard card / per-combo dispositions) is folded into one
    // policy and the legacy fields are dropped. Never throws; an absent or
    // unrecognised shape reads as the default. The choice is recorded once
    // here and never re-prompted.
    fallbackPolicy: migrateFallbackPolicy(snapshot),
    carveTouchKeepInert: snapshot.carveTouchKeepInert ?? [],
    displacedDeclined: snapshot.displacedDeclined ?? [],
    carveSuggestion: snapshot.carveSuggestion ?? null,
    // Tolerate snapshots saved before these fields existed (spec 063 T058 /
    // R10.3): an absent value must not clobber the store defaults with
    // undefined — same idiom as deletedTouchKeyIds/sequenceFlaggedChars above.
    keyEditOverlay: snapshot.keyEditOverlay ?? { ops: [] },
    // spec 083: tolerant read, same idiom as keyEditOverlay above — a
    // pre-083 snapshot has no key, which reads as "no deadkey edits".
    deadkeyOverlay: snapshot.deadkeyOverlay ?? { ops: [] },
    touchEditorMode: snapshot.touchEditorMode ?? "key",
    contextToleranceOverlay: snapshot.contextToleranceOverlay ?? null,
    contextNormalizationStep: snapshot.contextNormalizationStep ?? null,
    // spec 090 T063: a pre-090 snapshot may still carry the retired
    // per-step answer sidecar (spec 079 D-4) — it is deliberately not
    // read here, so the field is dropped on restore and never re-saved.
  };
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * The ONE restore of the working-copy slice: the working copy itself, plus the
 * state that is saved inside that slice or tied to it. Shared by the durable
 * draft restore (its `workingCopy` slice) and the OAuth-return rehydrate, so
 * the two cannot drift.
 *
 *   - the working copy store (Article III: patched in place, never a second copy);
 *   - the applied-change session (undo log, Removed list, assignment session),
 *     emptied: a restored project has none of the previous session's changes;
 *   - the guard intent store (spec 082 FR-020/FR-022), whose dispositions ride
 *     in this slice. A pre-082 snapshot has none (absent -> empty). Its Narrow
 *     undo stack is transient and is emptied, never persisted.
 *
 * The one fallible step (`prepareWorkingCopySnapshot`, e.g. `atob()` on a
 * corrupt Base64 entry) runs first, so a throw leaves every store untouched.
 */
export function applyWorkingCopySnapshotToStores(snapshot: WorkingCopySnapshot): void {
  const patch = prepareWorkingCopySnapshot(snapshot);
  useWorkingCopyStore.setState(patch);
  clearOpenSession();
  useGuardIntentStore.setState({
    keptGuardRuleIds: new Set(snapshot.keptGuardRuleIds ?? []),
    dismissedMissingGroups: new Set(snapshot.dismissedMissingGroups ?? []),
    narrowedGuardQuestions: new Set(snapshot.narrowedGuardQuestions ?? []),
    narrowUndoStack: [],
  });
  clearGuardRuleIdsIfModelsChanged(snapshot.startIr, patch);
}

/**
 * Snapshot the working copy to sessionStorage before an OAuth redirect.
 *
 * Only snapshots when the working copy is actually instantiated
 * (instantiationMode is non-null and ir is non-null) — a guest who clicks
 * "Sign up" with no in-progress keyboard gets nothing written.
 *
 * Wraps sessionStorage.setItem in try/catch: on quota failure the snapshot is
 * silently skipped so the redirect proceeds normally (the author will lose
 * their in-progress work, which is the pre-existing behaviour — not a regression).
 */
export function snapshotWorkingCopyToSession(): void {
  const s = useWorkingCopyStore.getState();

  // Guard: only snapshot when there is a real working copy.
  if (s.instantiationMode === null || s.ir === null) {
    return;
  }

  const snapshot = snapshotWorkingCopyData();

  try {
    sessionStorage.setItem(DRAFT_KEY, JSON.stringify(snapshot));
  } catch {
    // Quota exceeded or private-browsing restriction — skip, don't crash.
  }
}

/**
 * Rehydrate the working copy from sessionStorage after an OAuth redirect return.
 *
 * Consumes (reads + clears) the snapshot so subsequent normal loads don't
 * accidentally clobber a freshly-instantiated working copy.
 *
 * Returns true if a snapshot was found and applied, false otherwise.
 *
 * Call this once after the auth hook rehydrates its token (i.e. from the
 * useEffect in useGitHubAuth / the mount in StudioShell), but only on paths
 * that follow an OAuth return. The consume-and-clear nature means a stale
 * snapshot from a prior interrupted session does not persist beyond the first
 * re-entry.
 *
 * spec 034 US3 / research D4: `main.tsx` calls `loadDraft()` (the durable
 * localStorage draft) BEFORE this function, so on an OAuth-return boot this
 * may legitimately layer the pre-redirect sessionStorage snapshot on top of
 * whatever the durable draft already restored.
 */
export function rehydrateWorkingCopyFromSession(): boolean {
  const raw = sessionStorage.getItem(DRAFT_KEY);
  if (raw === null) return false;

  // Always clear first so a malformed snapshot doesn't loop.
  sessionStorage.removeItem(DRAFT_KEY);

  // P2 back-port of the draftPersistence.loadDraft P0 fix: the ENTIRE
  // parse-through-apply body is one try/catch, not just JSON.parse. A
  // snapshot can be valid JSON but wrong-shaped (missing/null
  // `instantiationMode`, non-object value), or `applyWorkingCopySnapshot` can
  // throw deep inside `deserializeEntry`'s `atob()` on a corrupt Base64 VFS
  // entry. Either failure mode must not crash the OAuth-return boot.
  try {
    const snapshot = JSON.parse(raw) as WorkingCopySnapshot;

    // Basic sanity: must have instantiationMode set.
    if (
      snapshot === null ||
      typeof snapshot !== "object" ||
      snapshot.instantiationMode === null
    ) {
      return false;
    }

    // instantiationMode was already checked non-null above.
    applyWorkingCopySnapshotToStores(snapshot);

    return true;
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------------------
// Old Adapt drafts (spec 111): bring the keyboard's own package descriptor in
// ---------------------------------------------------------------------------

/** What {@link repairOpenDraftDescriptor} did, for the caller to surface. */
export interface OpenDraftRepairReport {
  /** True when the descriptor was fetched and added to the working copy. */
  restored: boolean;
  /** Why nothing was restored, when `restored` is false and a restore was due. */
  reason?: string;
  /**
   * Documentation files the earlier Adapt output regenerated from slices and
   * that now travel as the keyboard's own text instead. The draft does not
   * store a regenerated copy (output is built on demand), so there is nothing
   * to revert, only these to keep as carried.
   */
  carriedFiles: string[];
}

/**
 * A draft saved before Open carried the `.kps` holds the starting files
 * without it. Fetch it for the draft's starting keyboard, rewrite its
 * `..\build\` entries to the studio's build paths, add it to the working
 * copy's starting files and seed the language list from it, so output patches
 * the keyboard's own descriptor in place. A fetch failure leaves the draft
 * as it was (the earlier Adapt behaviour) and reports why.
 *
 * Fetches from the copy chosen at Open, at its pinned commit, when the draft
 * records one; otherwise from the proxy's default branch, since a draft that
 * predates Open records no starting commit.
 */
export async function repairOpenDraftDescriptor(deps?: {
  fetchImpl?: (url: string) => Promise<{ ok: boolean; text(): Promise<string> }>;
  proxyBase?: string;
}): Promise<OpenDraftRepairReport> {
  const state = useWorkingCopyStore.getState();
  const { instantiationMode, startKeyboard, startVfs } = state;
  const none: OpenDraftRepairReport = { restored: false, carriedFiles: [] };
  if (instantiationMode !== "adapt-existing" || startKeyboard === null || startVfs === null) return none;
  const kpsPath = `source/${startKeyboard.id}.kps`;
  if (startVfs.get(kpsPath) !== undefined) return none;

  const pinned = pinnedSourceFor(startKeyboard, state.startSource);
  const proxyBase = deps?.proxyBase ?? (pinned !== null ? pinnedProxyBase(pinned) : "/kbd-proxy");
  const fetchImpl = deps?.fetchImpl ?? ((url: string) => globalThis.fetch(url));
  let text: string;
  try {
    const response = await fetchImpl(`${proxyBase}/${startKeyboard.path}/${kpsPath}`);
    if (!response.ok) return { ...none, reason: "the package descriptor could not be fetched" };
    text = await response.text();
  } catch {
    return { ...none, reason: "the package descriptor could not be fetched" };
  }

  // The author may have switched keyboards while the fetch ran.
  const current = useWorkingCopyStore.getState();
  if (current.startKeyboard?.id !== startKeyboard.id || current.startVfs === null) return none;

  const vfs = createVirtualFS(current.startVfs.entries());
  vfs.set(kpsPath, rewriteKpsBuildEntries(text, startKeyboard.id), false);
  const languages = languagesFromKps(text);
  const identity = current.identity;
  // The keyboard is now live Open: apply the same restore rules as a restore.
  const repaired = withOpenRestoreRules({
      ...current,
      startVfs: vfs,
      ...(identity !== null && identity.languages === undefined && languages.length > 0
        ? { identity: { ...identity, languages } }
        : {}),
  });
  useWorkingCopyStore.setState(repaired);
  clearGuardRuleIdsIfModelsChanged(current.startIr, repaired);

  const carriedFiles: string[] = [];
  if (current.startReadmeMdText !== null) carriedFiles.push("README.md");
  if (current.startWelcomeHtmText !== null) {
    carriedFiles.push(current.startWelcomeConvention === "flat" ? "source/welcome.htm" : "source/welcome/welcome.htm");
  }
  if (current.startHelpPhpText !== null) carriedFiles.push(`source/help/${startKeyboard.id}.php`);
  return { restored: true, carriedFiles };
}
