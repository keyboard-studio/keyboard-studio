// projectWorkingCopyVfs — pure (non-React) helper that applies the working-copy
// projection layers onto a VirtualFS.
//
// Called by both:
//   - useWorkingCopyTransform (hook, React path) — for the live OSK preview;
//     the caller passes the VFS already scoped to the current compile cycle.
//   - serializeWorkingCopy (async function, output path) — for the download zip;
//     the caller passes a freshly cloned VFS so the base is not mutated.
//
// This shared helper is the single definition of the projection ordering, so the
// preview and the downloaded artifact are guaranteed equivalent for any given
// working-copy state.
//
// Projection order (spec §12 "re-projected layers"):
//   0. Touch layout     — inject Phase E touchLayoutJson into .keyman-touch-layout
//   1. Carve deletions  — applyCarveToVfs (re-emits filtered IR into .kmn)
//                         Also drops the starting rules an assignment shadows
//                         (claimedInputs.ts, spec 106 US4) — per projection only.
//   1.5 Carve keycaps   — applyCarveKeycapRemovalsToVfs (blanks carved chars off
//                         .kvks / .keyman-touch-layout keycaps in place)
//   1.6 Touch method deletions — applyTouchKeycapRemovalsToVfs (blanks/drops
//                         individually deleted pre-existing touch methods —
//                         main key / longpress / multitap / flick — off
//                         .keyman-touch-layout, addressed by
//                         workingCopyStore.deletedTouchKeyIds; runs AFTER the
//                         carve keycap cascade so an address already
//                         neutralized by that step resolves to nothing here,
//                         never a double-blank)
//   1.7 Key edit overlay (layout half) — applyKeyEditsToVfs splices the
//                         committed KeyEditOperation[] overlay (spec 063)
//                         directly onto .keyman-touch-layout (Case B, never
//                         round-tripped through the IR — spec 035 R9). Runs
//                         AFTER step 1.6 so an id it already neutralized
//                         resolves to nothing here.
//   1.7b Key edit overlay (rule half) — a `rename` op's vkey-binding fix-up,
//                         re-emitted into the .kmn. Runs immediately after
//                         1.7 so a rename's layout half and rule half land
//                         in the SAME projection (contracts/
//                         key-edit-overlay.md §6.2, R10.2 — the working IR
//                         is never emitted into the artifact, so this pass
//                         cannot be inherited from the working IR). Rule
//                         SYNTHESIS policy (minting a new producing/guard
//                         rule pair for a freshly assigned character) is
//                         Phase 6/touchRuleSynthesis.ts, not this pass —
//                         see the step's own comment below for the seam.
//   2. Assignments      — applyAssignmentsToVfs (injects mechanism patterns).
//                         With a marks decision recorded, the output form and
//                         the mark attachment matrix ride along so every
//                         emitted string follows the one form (spec 106 US3);
//                         a uniformity scan then warns on wrong-form text the
//                         assignments introduced
//   2.2 Layout-tab edits — the `kmn-edits` entries other than `code-apply`
//                         (spec 117), before the generating steps 2.6-2.8 so
//                         they generate for the edited keyboard
//   2.5 Layer propagation — propagateDesktopLayersToTouch (surfaces S-08
//                         generalized modifier-combo layers onto the
//                         .keyman-touch-layout written by step 0; no-op when
//                         the VFS has no touch layout file)
//   2.6 Mark guards     — applyMarkGuards from the recorded marks-treatment
//                         decision (spec 106 FR-010/FR-011): the guard group
//                         and the backspace rules. The only place they are
//                         generated; after 2 so they see assignment rules,
//                         before 2.7 because that step repoints the entry group
//   2.7 Context tolerance — applyContextToleranceOverlay (spec 078)
//   2.8 Caps handling  — the recorded caps-handling decision (spec 112): the
//                         derived &CasedKeys store and the copied keyboard's
//                         CAPS/NCAPS rules (research R10). After 2.7 so the
//                         set is derived from the keyboard as the author left it
//   2.8b Touch form    — generated rules carrying the recorded output form to
//                         touch U_ ids (issue #2335), once the layout is final
//                         (after 2.5 propagation and the 2.8 caps-layer sync);
//                         rides the markGuards step, so Open behaviour is the
//                         marks apply run's, unchanged
//   2.9 Code-tab edits  — the `code-apply` entries of `kmn-edits` (spec 117
//                         US8, R15), replayed AFTER the generating steps so an
//                         edit to a generated rule stays in the build; so a code
//                         edit is applied after every Layout-tab edit
//   3. Identity        — applyIdentityStubMutation (writes &NAME)
//   3.1 Targets         — applyTargetsAnyMutation (always store(&TARGETS) 'any')
//   3.5 Keycap labels   — applyKeycapLabelsToVfs (see step 3.5 below)
//   3.6 Package descriptor — applyIdentityToKps writes the AUTHOR's language +
//                         display name into source/<keyboardId>.kps, generating
//                         the descriptor when the track has none (spec 059).
//                         Runs after the .kmn is final (the <Files> list derives
//                         from it) and before the step-4 rename (which owns <ID>
//                         and the <Files> paths).
//
// Touch layout is injected FIRST (step 0) so:
//   - Step 2.5 layer propagation patches the injected layout (or the base
//     VFS's shipped one, when no Phase E edits exist yet).
//   - Step 3.5 keycap-label patch (applyKeycapLabelsToVfs) patches the injected layout.
//   - Step 4 id-rename pass renames source/<keyboardId>.keyman-touch-layout →
//     source/<targetKeyboardId>.keyman-touch-layout when the author chose a new id.
// Previously the output path (serializeWorkingCopy) injected touchLayoutJson inline
// before calling this helper; centralizing it here ensures the preview path also
// receives the Phase E touch layout.
//
// The function mutates `vfs` in-place. Callers that need the original VFS
// preserved must clone it before calling (e.g. createVirtualFS(startVfs.entries())).

import { ruleContextElements } from "@keyboard-studio/contracts";
import { applyCustomCssToVfs } from "./customCss.ts";
import { applyIconToVfs } from "./iconWrite.ts";
import { applyAuthoredDocsToVfs, type AuthoredDocs } from "./authoredDocs.ts";
import {
  ruleConditions,
  ruleKeystroke,
  rulePreContext,
  withRuleParts,
} from "@keyboard-studio/contracts";
import type {
  AttestedStack,
  BackspaceBehaviour,
  ContextElement,
  KeyboardIR,
  OutputForm,
  PackageFontSet,
  Pattern,
  PlacementWorklist,
  VirtualFS,
} from "@keyboard-studio/contracts";
import type { MechanismAssignment } from "@keyboard-studio/contracts";
import type { FallbackPolicy } from "@keyboard-studio/contracts";
import type { KmnEditsValue } from "@keyboard-studio/contracts";
import type { KeyEditOperation, RenameKeyOp } from "@keyboard-studio/engine";
import type { DeadkeyOperation } from "./deadkeyOps.ts";
import {
  applyCarveToVfs,
  applyCarveKeycapRemovalsToVfs,
  applyStoreSlotRemovals,
  applyAssignmentsToVfs,
  applyIdentityStubMutation,
  applyTargetsAnyMutation,
  applyKeycapLabelsToVfs,
  applyTouchKeycapRemovalsToVfs,
  applyKeyEditsToVfs,
  parseTouchKeyAddress,
  parseKmn,
  parseKmnHeaderStores,
  emitKmn,
  projectKmnText,
  resetIdentity,
  renameFilesInVfs,
  parseSlotId,
  collectLayerCombosInUse,
  applyIdentityToKps,
  applyContextToleranceOverlay,
  applyMarkGuards,
  applyTouchOutputForm,
  replayKmnEdits,
  replaceCapsRules,
  writeCasedKeysStore,
  removeCasedKeysStore,
  removedTouchKeyRuleIds,
  TOUCH_LAYOUT_JSON_INDENT,
} from "@keyboard-studio/engine";
import type { ContextToleranceOverlay } from "@keyboard-studio/engine";
import type { OpenKpsOptions, PackageDescriptorIdentity } from "@keyboard-studio/engine";
import type { ApplyCarveToVfsResult } from "@keyboard-studio/engine";
import {
  applyCarveMutate,
  applyAddGalleryMutate,
  unionAggregatedCarveIds,
} from "../steps/editorMutate.ts";

import { findTouchLayoutPath } from "./findTouchLayoutPath.ts";
import { withLayoutFileStore, withScriptFileEntry } from "./layoutFileStore.ts";
import { surfaceLayerCombos, syncCapsLayer } from "./touchLayoutText.ts";
import { readVfsText } from "./vfsText.ts";
import { markAttachmentsFromWorklist } from "./markAttachments.ts";
import {
  formViolations,
  outputFormWarning,
  touchLayoutFormViolations,
  touchLayoutFormWarning,
} from "./outputFormUniformity.ts";
import { claimedInputRuleIds } from "./claimedInputs.ts";
import { deriveCasedKeys } from "./casedKeysDerivation.ts";
import { isMnemonicLayout } from "../survey/caps/capsLogic.ts";
import type { CapsHandlingValue } from "../decisions/decisionTypes.ts";

/** Violation scan that never throws: an unparseable .kmn is reported elsewhere. */
function safeFormViolations(
  kmn: string | undefined,
  keyboardId: string,
  form: OutputForm,
): Set<string> | undefined {
  if (kmn === undefined) return undefined;
  try {
    return formViolations(kmn, keyboardId, form);
  } catch {
    return undefined;
  }
}
import {
  spliceRuleAdditions,
  hasRuleAdditions,
  type DerivedRuleAdditions,
} from "../survey/rules/ruleAdditions.ts";
import { applyDeadkeyOpsToVfs } from "./deadkeyOps.ts";
import type { ProjectionStep } from "./projectionSteps.ts";

/** The projection stages {@link ProjectWorkingCopyVfsInput.kmnStageTap} reports, in build order. */
export type KmnStage =
  | "kmn-edits"
  | "mark-guards"
  | "context-tolerance"
  | "caps"
  | "touch-form"
  | "code-edits"
  | "identity"
  | "targets"
  | "id-rename";

/** Every vkey that appears in a rule testing CAPS or NCAPS (step 2.8's `none` mode). */
function allCapsRuleKeys(ir: KeyboardIR): Set<string> {
  const keys = new Set<string>();
  for (const group of ir.groups) {
    for (const rule of group.rules) {
      for (const el of ruleContextElements(rule)) {
        if (el.kind === "vkey" && (el.modifiers.includes("CAPS") || el.modifiers.includes("NCAPS"))) {
          keys.add(el.name);
        }
      }
    }
  }
  return keys;
}

/** Shared empty deletion set for the seam-path emit (the seam already filtered). */
const EMPTY_DELETION_SET: ReadonlySet<string> = new Set<string>();

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

/**
 * All inputs needed to project a working copy onto a VFS.
 *
 * - `vfs`             — the VFS to mutate in-place (clone before calling if you
 *                       need to preserve the original).
 * - `keyboardId`      — keyboard identifier used to derive source/<id>.kmn paths.
 * - `startIr`          — the source-of-truth IR (never mutated by projection).
 * - `deletedNodeIds`  — set of carve deletions.
 * - `assignments`     — mechanism assignments from phaseResults. Physical-only
 *                       filtering is applied inside this function defensively, so
 *                       callers may pass the full list or a pre-filtered physical one.
 * - `getPattern`      — synchronous pattern resolver for assignments.
 * - `touchLayoutJson` — optional Phase E touch layout JSON string to inject into
 *                       `source/<keyboardId>.keyman-touch-layout` before any other
 *                       projection step. When `null` or `undefined`, no touch layout
 *                       is written (the base VFS touch layout file, if any, is used).
 * - `identity`        — display name (and optionally other fields) to inject.
 */
export interface ProjectWorkingCopyVfsInput {
  vfs: VirtualFS;
  /**
   * Keyboard identifier used to locate `source/<keyboardId>.kmn` for the carve /
   * assignment / identity projection steps. This is the base keyboard's id while
   * the rest of the VFS still uses base-id filenames; the optional id rename
   * step (below) renames it to `targetKeyboardId` at the end.
   */
  keyboardId: string;
  /**
   * Optional new keyboard id chosen by the author (Track 1 identity rename or
   * Track 2 fork). When set and different from `keyboardId`, the projection
   * adds a final pass that:
   *   - rewrites the .kmn's sibling-file path stores (&KMW_EMBEDCSS,
   *     &KMW_HELPFILE, &VISUALKEYBOARD, &LAYOUTFILE, &BITMAP) via resetIdentity,
   *   - renames source/<keyboardId>.* → source/<targetKeyboardId>.* for
   *     `.kmn .kps .kvks .keyman-touch-layout .ico .css .htm .js` and the
   *     `help/<id>.php` sibling, and
   *   - rewrites `.kmw-keyboard-<keyboardId>` selectors in *.css and
   *     `<ID>` / `<kbdname>` references in *.kps and *.kvks.
   * Omit or pass the same value as `keyboardId` to skip the rename pass.
   */
  targetKeyboardId?: string;
  startIr: KeyboardIR;
  deletedNodeIds: ReadonlySet<string>;
  /** Individual rule nodeIds (and store-slot ids) removed via character-level carving. */
  deletedItemIds?: ReadonlySet<string>;
  /**
  /**
   * Keyboard-wide fallback policy (T015, FR-019) for the suppression stage.
   * The caller (useWorkingCopyTransform) reads it from the working-copy
   * store. The engine expands it over the live carve set, so it can never
   * rewrite an uncarved rule. Omitted degrades to the legacy carve behavior,
   * content-identical.
   */
  fallbackPolicy?: FallbackPolicy;
  /**
   * Ids inside `deletedItemIds` that are plain removals rather than carves
   * (disabled-family rules). They are removed outright, never rewritten into
   * suppression rules by the fallback policy.
   */
  suppressionExemptIds?: ReadonlySet<string>;
  /**
   * A6 loud/soft for the suppression stage (FR-009). Default false (soft).
   * Follows the A6 survey answer when it exists.
   */
  carveLoud?: boolean;
  /**
   * Touch-layout keep-inert overrides, 076 FR-023 (T020): carved NFC
   * characters to keep — visibly inert, "does nothing" — in the touch
   * layout instead of removed. Threaded to the step-1.5 keycap projection
   * as keepInertTouchChars. Omit or pass an empty set for the default
   * ("removed from the touch layout").
   */
  carveTouchKeepInert?: ReadonlySet<string>;
  /**
   * Issue #1809, ruling §1: the aggregated carved character set (NFC-normalized).
   * The projection runs ONE aggregated-R pass (`collectTaintedContributors`) and
   * unions it over `deletedItemIds`, because the per-character union is not
   * equivalent to the aggregated pass for whole-rule "no rows left" deletion
   * and fully-tainted literal outputs. Omit or pass an empty set when nothing
   * was carved via the gallery.
   */
  carveChars?: ReadonlySet<string>;

  /**
   * Individually-deleted pre-existing touch methods (main key / longpress /
   * multitap / flick), addressed by the `touchKeyAddress.ts` scheme. Applied
   * at step 1.6, after the carve keycap cascade. Omit or pass an empty set
   * when there are no touch-method deletions.
   */
  deletedTouchKeyIds?: ReadonlySet<string>;
  /**
   * The committed key-level touch layout edit overlay (spec 063
   * FR-031…FR-034), in commit order (`seq` ascending; this projection sorts
   * defensively, so an out-of-commit-order array is not required). Applied
   * at step 1.7 (layout half, via `applyKeyEditsToVfs` — Case B, never
   * round-tripped through the IR per spec 035 R9) and, for `rename` ops
   * only, at the rule-half pass immediately after (contracts/
   * key-edit-overlay.md §6.2, R10.2). Omit or pass an empty array when
   * there is no key-edit overlay yet.
   */
  keyEditOps?: readonly KeyEditOperation[];
  /**
   * The committed deadkey lifecycle overlay (spec 083): every define /
   * rename / delete / retarget / pair / name-token mutation the Deadkeys
   * step committed to the working IR, in commit order. Replayed at step
   * 1.8 (via `applyDeadkeyOpsToVfs`) so working-IR deadkey edits reach the
   * projected VFS — the working IR itself is never emitted into artifacts.
   * Omit or pass an empty array when no deadkey edits were committed.
   */
  deadkeyOps?: readonly DeadkeyOperation[];
  assignments: ReadonlyArray<MechanismAssignment>;
  /** Synchronous resolver. Pass `() => undefined` when no pattern library is available. */
  getPattern: (id: string) => Pattern | undefined;
  /**
   * Optional Phase E touch layout JSON string. When provided (non-null, non-undefined),
   * written into `source/<keyboardId>.keyman-touch-layout` at step 0, before carve,
   * assignments, identity, and the keycap-label + id-rename passes.
   *
   * Injecting first ensures the keycap-label patch (step 3.5) and the id-rename pass
   * (step 4) operate on the Phase E layout rather than the base VFS's layout.
   */
  touchLayoutJson?: string | null;
  /**
   * The author's OSK stylesheet from the CSS step, written at step 0b. Omit or
   * pass `null` to leave the start keyboard's own stylesheet as-is; "" removes
   * it (and its `&KMW_EMBEDCSS` store line).
   */
  customCss?: string | null;
  /**
   * The icon step's edited icon as base64 `.ico` bytes (#2927), written at
   * step 4c — after the id rename, so the file takes the effective id, and
   * after step 4b, the last `.kmn` writer, so the `&BITMAP` line it ensures
   * cannot be dropped by a later re-emit. Omit or pass `null` to leave the
   * start keyboard's own icon file as-is. Copy only: on Open the icon is
   * written to its file when applied (lib/openApply/icon via the write port), never replayed
   * here — the step is in no Open row (lib/projectionSteps).
   */
  iconIcoBase64?: string | null;
  /**
   * The Documentation step's authored overrides (specs/html-editor), written
   * at step 0b beside the custom CSS. Omit or pass all-null to leave the
   * generated/carried docs as-is.
   */
  authoredDocs?: AuthoredDocs;
  /**
   * Where an authored welcome edit is written (`welcomePagePath`); defaults to
   * the folder path. Set by projectionInputFromState so the projection and the
   * download's step 5c-ii write the same file.
   */
  welcomePath?: string;
  /**
   * The start keyboard's id. `customCss` is stored against it, so step 0b
   * relinks its `.kmw-keyboard-<startKeyboardId>` selectors to `keyboardId`.
   * That matters when the VFS was scaffolded under the new id already (the
   * Track 1 preview), where step 4 has nothing to rename. Omit when
   * `keyboardId` is the start id (the output path: step 4 relinks).
   */
  startKeyboardId?: string;
  /** Identity overlay. Pass `null` to skip identity projection. */
  identity: IdentityOverlay | null;
  /**
   * spec 079 FR-002/FR-006: bare names of the files the OUTPUT projection
   * ships in `source/welcome/` beside the page (inherited base images,
   * generated charts), so step 3.6's descriptor `<Files>` list names them.
   * Optional: the OSK preview path omits it — it builds no package, and the
   * files themselves are only written at output (step 5c of
   * `projectWorkingCopyForOutput`) — so its descriptor lists the page alone.
   */
  welcomeFolderFiles?: readonly string[];
  /**
   * The starting keyboard's packaged fonts, which step 3.6's
   * descriptor declares (`<Files>` + OSK/display selection; criteria 8/9/10).
   * Optional for the same reason as `welcomeFolderFiles`: the OSK preview
   * builds no package, so only the output projection passes it.
   */
  packageFonts?: PackageFontSet;
  /**
   * The base keyboard's own display name — the value the `.kmn`'s existing
   * `store(&NAME)` already holds. Step 3 treats the overlay's display name as an
   * EDIT and rewrites the name store ONLY when it DIFFERS from this. It is the
   * anchor that keeps the no-identity output byte-identical to the base: the
   * output path passes this same value as its display-name fallback, so the two
   * compare equal and the name store is left untouched.
   *
   * Optional. When omitted, the comparison falls back to `startIr.header.name`.
   * The gallery's `StartKeyboard.displayName` and the parsed `startIr.header.name`
   * are the same in practice; passing it explicitly lets a caller whose overlay
   * fallback is the gallery name (rather than the parsed `.kmn` name) match on
   * the exact value it fell back to.
   */
  baseDisplayName?: string;
  /**
   * The recorded marks-treatment decision's guard inputs (spec 106 FR-010),
   * generated into the .kmn by step 2.6. Absent or `null` when the marks
   * series has not completed.
   */
  marksGuards?: MarksGuardsInput | null;
  /**
   * The applied context-tolerance fix (spec 078): verified generated rules,
   * replayed by step 2.7. Absent or `null` when no fix is applied.
   */
  contextToleranceOverlay?: ContextToleranceOverlay | null;
  /**
   * The recorded caps-handling decision (spec 112), applied by step 2.8.
   * Absent or `null` when not asked (a caseless alphabet, or no decision
   * yet): the copied keyboard's caps handling is left exactly as it was.
   */
  capsHandling?: CapsHandlingValue | null;
  /**
   * The rules survey step's additions (spec 082: pack install, guard
   * synthesis, Narrow exceptions), pre-derived by the caller with
   * `deriveRuleAdditions(workingIr, startIr)`. Spliced into the
   * carve-filtered IR in working-IR order by step 1.8 before the `.kmn`
   * re-emit, so the additions take effect in the preview and download.
   *
   * Optional. When omitted (or empty), the projection stays byte-identical
   * to the no-additions path — the additions only ever widen the emitted
   * `.kmn`, never rewrite the no-edit fast path.
   */
  ruleAdditions?: DerivedRuleAdditions;
  /**
   * The `kmn-edits` decision value (spec 117). The Layout-tab entries replay at step 2.2 and the
   * `code-apply` entries at step 2.9, each only when it has entries, so an unedited keyboard keeps
   * a byte-identical artifact.
   */
  kmnEdits?: KmnEditsValue;
  /**
   * An observer of the `.kmn` as it stands after each step that can write rules at or after the
   * `kmn-edits` replay (spec 117, research R15). Called with the text after step 2.2 (`kmn-edits`:
   * the Layout-tab edits applied, nothing generated yet), then after 2.6 (`mark-guards`), 2.7
   * (`context-tolerance`), 2.8 (`caps`: the keyboard the Code-tab edits are replayed onto), 2.9
   * (`code-edits`), 3 (`identity`), 3.1 (`targets`) and 4 (`id-rename`, before the files are
   * renamed). It reads the VFS and changes nothing, so it cannot alter an output, and a tap that
   * throws is ignored; the Code tab uses it to tell which rules a generating step made. Omit it
   * and the projection does no extra work.
   */
  kmnStageTap?: (stage: KmnStage, text: string) => void;
  /**
   * Open mode (a keyboard opened for update, spec 111). Present only on the
   * Open track; absent for Copy, whose projection is unchanged.
   *
   * - The `.kmn` edit paths splice the changed nodes into the current text
   *   (`projectKmnText`) instead of re-emitting the whole file.
   * - The identity stub writes `&KEYBOARDVERSION` after `&VERSION` when absent.
   * - The package descriptor is patched in place (`kps`), never regenerated.
   */
  openMode?: {
    /** In-place descriptor options (author's language list, edited name/description). */
    kps: OpenKpsOptions;
    /**
     * The author agreed to a full re-emit of a file whose change cannot be
     * placed precisely. Without it such a file is left as it was and named in
     * the result's `reformatRequired`.
     */
    consentedReemit?: boolean;
    /**
     * Which projection steps this Open run executes (`PROJECTION_STEPS`): the
     * set for the one change an apply is writing into the files
     * (`lib/openApply`, one row per apply kind), or `PROJECTION_STEPS.output`
     * for the preview and download. Required: no run defaults to a row.
     */
    steps: ReadonlySet<ProjectionStep>;
  };
}

/** Step 2.6's input: the marks completion payload (buffer-start behaviour is per mark on the worklist, issue #2374). */
export interface MarksGuardsInput {
  worklist: PlacementWorklist;
  outputForm: OutputForm;
  backspace?: BackspaceBehaviour;
  stacks?: readonly AttestedStack[];
}

/**
 * Shape of the optional identity overlay accepted by {@link ProjectWorkingCopyVfsInput}.
 *
 * Exported so callers (e.g. serializeWorkingCopy) can type their local overlay
 * variable against this single source rather than repeating the inline literal.
 */
export type IdentityOverlay = {
  displayName?: string;
  copyright?: string;
  version?: string;
  /**
   * The author's composed BCP47 tag.
   *
   * Consumed by `resetIdentity` during the step-4 id rename AND, since spec 059,
   * by step 3.6 as the package descriptor's declared language tag. Taken whole
   * from the identity-lite result — never re-composed here (FR-001).
   */
  bcp47?: string;
  /**
   * The language's name in English, display text for the descriptor's
   * `<Language>` element (spec 059 FR-002).
   *
   * Descriptor-only: the codec does not serialize a language name, and teaching
   * it to is out of scope, so this never reaches the `.kmn`.
   */
  languageName?: string;
  /**
   * The project link, written into the descriptor's `<WebSite>` element
   * (spec 061 FR-012). Sourced from `HelpDocsAnswers.projectHomeUrl` only —
   * never the help-page line (research D-06). Omitted entirely when absent.
   */
  websiteUrl?: string;
  /**
   * Output-only `<Info>` fields for the package descriptor. The copyright and
   * author (spec 064 FR-003) come from the same holder block LICENSE.md is
   * written from (engine `packageAttributionFields`); unlike `copyright`, they
   * never touch `store(&COPYRIGHT)`, which carries the starting keyboard's
   * line, and a patched descriptor keeps its own. `description` is the
   * author's help-docs description, for `<Description>` on either path.
   */
  packageInfo?: {
    copyrightLine?: string;
    authorName?: string;
    authorEmail?: string;
    description?: string;
  };
};

export interface ProjectWorkingCopyVfsResult {
  /** Warnings from any of the three projection steps (empty when all is well). */
  warnings: string[];
  /**
   * The keyboard id the VFS actually ends up keyed under after projection —
   * i.e. `targetKeyboardId` when the Step 4 id-rename pass fired (author chose
   * a new id different from `keyboardId`), otherwise `undefined`.
   *
   * Callers that need to locate `source/<id>.kmn` (or any other id-derived
   * path) AFTER calling this function — most importantly the compile step —
   * must use this value when present instead of the `keyboardId` they passed
   * in, or they will look for the pre-rename filename and fail to find it.
   */
  effectiveKeyboardId?: string;
  /**
   * Open mode: the `.kmn` files a change could not be placed into precisely.
   * They were left unchanged, awaiting the author's consent to a full re-emit.
   * Absent when there are none (and always on Copy).
   */
  reformatRequired?: string[];
  /**
   * Apply runs only (`intendedCheck` step): the IR each changed `.kmn` was meant to become,
   * by path (the last `nextIr` handed to the splice point). The caller checks
   * the text it got against this.
   */
  intendedKmnIr?: Record<string, KeyboardIR>;
  /**
   * Apply runs only (`intendedCheck` step): the carve step's IR for the `.kmn` (it shares
   * node ids with `startIr`), before any later step wrote the file. Absent when
   * the carve step did not write it.
   */
  carvedKmnIr?: Record<string, KeyboardIR>;
}

// ---------------------------------------------------------------------------
// Implementation
// ---------------------------------------------------------------------------

/**
 * Re-indent a single-line `.keyman-touch-layout` string to the tabulated form
 * every writer now emits (`TOUCH_LAYOUT_JSON_INDENT`). `touchLayoutJson` is
 * persisted with the draft and restored verbatim, so a draft saved before the
 * writers were fixed still carries compact JSON — which Keyman Developer
 * cannot open. Already-multi-line input and unparseable input pass through
 * unchanged, so a current draft's bytes are never rewritten.
 */
export function tabulateTouchLayoutJson(json: string): string {
  if (json.includes("\n")) return json;
  try {
    return JSON.stringify(JSON.parse(json), null, TOUCH_LAYOUT_JSON_INDENT);
  } catch {
    return json;
  }
}

/**
 * Apply carve + assignments + identity projection layers onto `input.vfs`
 * in-place, returning any accumulated warnings.
 *
 * `input.vfs` IS mutated. Callers that need the original VFS preserved must
 * clone it before calling: `createVirtualFS(startVfs.entries())`.
 *
 * Projection steps are identical for both the OSK preview path
 * (`useWorkingCopyTransform`) and the output/serialization path
 * (`serializeWorkingCopy`), ensuring the two are always equivalent.
 */
export function projectWorkingCopyVfs(
  input: ProjectWorkingCopyVfsInput,
): ProjectWorkingCopyVfsResult {
  const {
    vfs,
    keyboardId,
    targetKeyboardId,
    startIr,
    deletedNodeIds,
    deletedItemIds = new Set<string>(),
    carveChars = new Set<string>(),
    deletedTouchKeyIds = new Set<string>(),
    fallbackPolicy,
    suppressionExemptIds,
    carveLoud = false,
    carveTouchKeepInert,
    keyEditOps = [],
    deadkeyOps = [],
    assignments,
    getPattern,
    identity,
    touchLayoutJson,
    customCss = null,
    iconIcoBase64 = null,
    authoredDocs,
    welcomePath,
    startKeyboardId,
    baseDisplayName,
    marksGuards = null,
    contextToleranceOverlay = null,
    capsHandling = null,
    ruleAdditions,
    kmnEdits,
    kmnStageTap,
  } = input;
  const tapKmn = (stage: KmnStage): void => {
    if (kmnStageTap === undefined) return;
    // An observer must never change the projection: a read or a throwing tap is swallowed.
    try {
      const text = readVfsText(vfs, `source/${keyboardId}.kmn`);
      if (text !== undefined) kmnStageTap(stage, text);
    } catch {
      // ignored by design
    }
  };

  const warnings: string[] = [];
  const openMode = input.openMode;
  // Open runs execute only the steps `openMode.steps` lists (lib/projectionSteps);
  // Copy has no `openMode` and runs them all.
  const runs = (step: ProjectionStep): boolean => openMode === undefined || openMode.steps.has(step);
  const reformatRequired: string[] = [];
  const intendedKmnIr: Record<string, KeyboardIR> = {};
  const carvedKmnIr: Record<string, KeyboardIR> = {};

  // Writes a changed `.kmn`: a splice into the current text on Open (FR-008),
  // a full emit otherwise. `currentText`/`currentIr` are the file as the VFS
  // holds it right now, so node ids and line spans agree by construction.
  const writeKmn = (
    path: string,
    currentText: string,
    currentIr: KeyboardIR,
    nextIr: KeyboardIR,
  ): void => {
    if (openMode !== undefined) intendedKmnIr[path] = nextIr;
    if (openMode === undefined) {
      vfs.set(path, emitKmn(nextIr), false);
      return;
    }
    const projected = projectKmnText(currentText, currentIr, nextIr);
    if (projected.ok) {
      vfs.set(path, projected.text, false);
      return;
    }
    if (openMode.consentedReemit === true) {
      vfs.set(path, emitKmn(nextIr), false);
      warnings.push(`[open] ${path} was reformatted with the author's agreement (${projected.reason})`);
      return;
    }
    reformatRequired.push(path);
    warnings.push(
      `[open] ${path} cannot be updated in place (${projected.reason}); it needs the author's agreement to be reformatted and was left unchanged`,
    );
  };

  // Step 0: Touch layout injection — write the Phase E touch layout JSON into
  // `source/<keyboardId>.keyman-touch-layout` before any other projection step.
  // Injecting here (rather than at each call site) ensures that:
  //   - the keycap-label patch (step 3.5) patches the injected layout, and
  //   - the id-rename pass (step 4) renames the file when the author chose a new id.
  // Previously serializeWorkingCopy injected this inline before calling this helper;
  // centralizing it here is the fix that makes the OSK preview equivalent to the ZIP.
  // An apply run leaves it out: the file's own text is already the layout.
  if (runs("touchInject") && touchLayoutJson !== null && touchLayoutJson !== undefined) {
    const touchPath = `source/${keyboardId}.keyman-touch-layout`;
    // Open (spec 111 FR-010): a layout the author did not change is the file's
    // own text, not a re-serialization of it.
    const unchangedOnOpen =
      openMode !== undefined && readVfsText(vfs, touchPath) === touchLayoutJson;
    if (!unchangedOnOpen) {
      vfs.set(touchPath, tabulateTouchLayoutJson(touchLayoutJson), false);
    }
  }

  // Step 0b: OSK stylesheet — the CSS step's text becomes the keyboard's
  // `&KMW_EMBEDCSS` file. Before the identity pass so a Track-1 id rename
  // carries the file and its store line along with the other siblings.
  // NOTE (#2578): this is NOT the final word on the line — any later step
  // that rebuilds the `.kmn` header from the IR (step 1 carve re-emit, steps
  // 2.6/2.7/2.8, step 4 itself) drops this text-level line, so step 4b
  // re-applies the CSS after the rename. Keep this call: steps 2–3.6 and the
  // preview's intermediate reads see the line from here on.
  // An apply run leaves it out: the stylesheet is a document the author's tools own.
  if (runs("css")) {
    warnings.push(...applyCustomCssToVfs(vfs, keyboardId, customCss, startKeyboardId));
  }

  // Step 0b-ii: Documentation overrides — the author's edited doc files
  // replace the generated/carried text in the projected VFS, so the OSK
  // preview and the zip read the same text. Untouched members change nothing.
  // An apply run leaves it out: authored documents are output overlays, never source edits.
  if (authoredDocs !== undefined && runs("authoredDocs")) applyAuthoredDocsToVfs(vfs, keyboardId, authoredDocs, welcomePath);

  // Step 1: Carve projection — re-emit IR with deleted nodes filtered out.
  //
  // deletedItemIds can carry two kinds of entries:
  //   a) Slot ids: "<storeNodeId>#<itemsIndex>" — parallel-store deadkey slots to
  //      replace with `nul` fillers (alignment-preserving; see applyStoreSlotRemovals).
  //   b) Whole-node item ids: bare rule/store nodeIds from glyph-level carving.
  //
  // Partition them so the two mechanisms receive the correct inputs.
  // An id that does not parse as a slot id (parseSlotId returns null — e.g. bare
  // rule nodeIds whose suffix is not an integer) falls through to wholeNodeItemIds
  // and is treated as a whole-node deletion. An id that does parse as a slot id
  // but whose store is not found in startIr also falls through to wholeNodeItemIds
  // and becomes a no-op whole-node deletion (applyStoreSlotRemovals never sees it).
  const storeNodeIdSet = new Set(startIr.stores.map((s) => s.nodeId));

  // Issue #1809, ruling §1: ONE aggregated carved set R, one nomination pass.
  // Union the aggregated pass over the incremental per-character union before
  // partitioning, so the .kmn slot pruning, the whole-node filter, and the
  // keycap projection below all consume the same pruned result (§11).
  // An Open output run carves nothing (a removal is written when applied), so it
  // reads none of the carve inputs.
  const aggregatedItemIds = runs("carve")
    ? unionAggregatedCarveIds(startIr, deletedItemIds, carveChars)
    : new Set<string>();

  // Spec 106 US4 (FR-040): starting rules an assignment shadows (same key,
  // same modifiers, merged ahead of them in step 2) are dropped here, fresh
  // every projection and never stored — removing the assignment restores
  // them. They are plain removals, not carves: exempt from the fallback
  // policy's suppression rewrite, and kept out of the keycap cascade (step
  // 1.5), whose key the assignment itself still needs.
  const claimedRuleIds = runs("assignments")
    ? claimedInputRuleIds(startIr, assignments, getPattern)
    : new Set<string>();
  const effectiveItemIds =
    claimedRuleIds.size === 0
      ? aggregatedItemIds
      : new Set([...aggregatedItemIds, ...claimedRuleIds]);

  const slotIds = new Set<string>();
  const wholeNodeItemIds = new Set<string>();

  for (const id of effectiveItemIds) {
    const parsed = parseSlotId(id);
    if (parsed !== null && storeNodeIdSet.has(parsed.storeNodeId)) {
      slotIds.add(id);
    } else {
      wholeNodeItemIds.add(id);
    }
  }

  // 1a/1b: Whole-node deletions + store-slot removals + VFS re-emit.
  //
  // T015 carve pipeline (suppression → slot removals → filter, carvePipeline.ts
  // in the engine). When a fallback policy is present, the pipeline derives the
  // carved IR from the PRE-carve startIr — the T013 constraint: guard selector
  // chars are read from the pre-removal stores and are unrecoverable after
  // slot removal. Since spec 089 T021 the pipeline runs through the mutate
  // seam (applyCarveMutate) whenever there is a projection edit; the legacy
  // derivation below survives only for the no-projection-edit case
  // (slot-item nul-rewrites first via applyStoreSlotRemovals, then whole-node
  // deletions inside applyCarveToVfs).
  //
  // The slot partition above is kept for that legacy path and for the keycap
  // cascade (step 1.5), which is driven off startIr.
  const allWholeNodeIds = new Set([...(runs("carve") ? deletedNodeIds : []), ...wholeNodeItemIds]);
  // The same set without the claimed-only rules (US4): the keycap cascade's
  // input. A rule the author also carved stays in it.
  const carvedWholeNodeIds =
    claimedRuleIds.size === 0
      ? allWholeNodeIds
      : new Set(
        [...allWholeNodeIds].filter(
          (id) => !claimedRuleIds.has(id) || deletedNodeIds.has(id) || aggregatedItemIds.has(id),
        ),
      );

  // spec-014 T016c — carve IR-projection via the single mutate() write seam.
  //
  // Derive the deletion-filtered carve IR through applyCarveMutate
  // (which routes the carve patch through applyMutatePatch / CARVE_WRITES) and
  // hand THAT pre-filtered IR to applyCarveToVfs with an empty deletion set so
  // the emit step only serializes — the seam, not applyCarveToVfs's internal
  // filter, is the canonical IR producer (M6/SC-001).
  //
  // The patch is built from startIr (never a slot-rewritten IR) so it is a
  // pure function of the overlay (idempotent + reversible). The entry-group
  // safety gate is preserved: when the deletion set would remove the entry group
  // we DEFER to the legacy applyCarveToVfs call, which warns and skips the
  // re-emit (the seam IR would otherwise have silently dropped it). This keeps
  // the emitted artifact byte-identical to the flag-off path.
  const entryGroup = startIr.groups.find((g) => !g.readonly);
  const entryGroupDeleted =
    entryGroup !== undefined && allWholeNodeIds.has(entryGroup.nodeId);

  // Whether carve has any edit at all. The legacy path re-emits the .kmn iff
  // there is a whole-node deletion OR a store-slot rewrite; with no edits it
  // leaves the fetched base .kmn untouched (no re-emit). The seam path must
  // match this exactly so an unedited working copy stays byte-identical.
  const hasCarveEdit = allWholeNodeIds.size > 0 || slotIds.size > 0;

  // Step 1.8 (spec 082): working-IR rule additions. The rules survey step
  // (pack install, guard synthesis, Narrow) writes its additions through
  // `setWorkingIR`, but this projection builds from the base IR plus
  // replayable overlays — so the additions are spliced into the
  // carve-filtered IR in working-IR order before emit. `deriveRuleAdditions`
  // collected them (marked `rulesStepAdded`, absent from the base IR); the
  // splice walks each group's working order so a Narrow exception stays
  // immediately BEFORE its guard (first-match semantics), and skips any
  // added rule the deletion set filtered out (carve deletions and
  // disabled-family members are never resurrected). Context-tolerance and
  // touch-synthesis rules carry no marker and are unaffected — they reach
  // the artifact through their own projection paths. With no additions the
  // splice is the identity and the emit gate below is unchanged, so the
  // no-additions path stays byte-identical.
  const additions = runs("ruleAdditions") ? ruleAdditions : undefined;
  const additionsPresent = additions !== undefined && hasRuleAdditions(additions);
  const hasProjectionEdit = hasCarveEdit || additionsPresent;

  let carveResult: ApplyCarveToVfsResult;
  // The post-carve IR, for the add-gallery mutate derivation (step 2) — only
  // used as the mutate base, never re-emitted. Spec 089 T021: the seam path
  // below is THE carve path (the flag that selected it is deleted, OI-1
  // ruled global); the legacy flag-off suppression branch it shadowed was
  // unreachable under the un-gated condition and is deleted with it.
  let carveIr: KeyboardIR;
  if (!entryGroupDeleted && hasProjectionEdit) {
    // Seam path (T015): applyCarveMutate runs the shared pipeline
    // (suppression → slot removals → filter) from the pre-carve startIr.
    // effectiveItemIds already carries the #1809 §1 aggregated union, so
    // carveChars takes the plain default (buildCarvePatch would union it
    // again idempotently).
    //
    // Issue #2418: the .kmn-side rule consequences of the touch keys this
    // carve removes from the touch surface (step 1.5's T020 default removal,
    // same inputs). Rules bound only to those gone keys are whole-node
    // deletions, not fallback-policy suppressions — their keystrokes can
    // never fire, so the suppression stage would leave dead `> nul` rules
    // behind. Unnamed binding rules (the `any()` guard lines) join the
    // deletion set fresh every projection, never stored (the spec 082
    // FR-018 precedent for projection-time deletions); named ones join
    // suppressionExemptIds.
    const touchKeyRules =
      fallbackPolicy === undefined
        ? null
        : removedTouchKeyRuleIds(startIr, touchLayoutJson, {
          slotIds,
          wholeNodeIds: carvedWholeNodeIds,
          ...(carveTouchKeepInert !== undefined
            ? { keepInertTouchChars: carveTouchKeepInert }
            : {}),
          ...(deletedTouchKeyIds.size > 0 ? { deletedTouchKeyIds } : {}),
        });
    const carveDeletedNodeIds =
      touchKeyRules !== null && touchKeyRules.additionalDeletedRuleIds.size > 0
        ? new Set([...deletedNodeIds, ...touchKeyRules.additionalDeletedRuleIds])
        : deletedNodeIds;
    const removedTouchExemptions =
      touchKeyRules !== null ? touchKeyRules.suppressionExemptIds : new Set<string>();
    const seamIr = applyCarveMutate(
      startIr,
      carveDeletedNodeIds,
      effectiveItemIds,
      undefined,
      {
        ...(fallbackPolicy !== undefined ? { fallbackPolicy } : {}),
        ...(suppressionExemptIds !== undefined ||
        claimedRuleIds.size > 0 ||
        removedTouchExemptions.size > 0
          ? {
            suppressionExemptIds: new Set([
              ...(suppressionExemptIds ?? []),
              ...claimedRuleIds,
              ...removedTouchExemptions,
            ]),
          }
          : {}),
        loud: carveLoud,
        // The pipeline's slot-removal warnings (blocked stores, skips) are
        // part of this projection's warning surface — the legacy path
        // pushed applyStoreSlotRemovals' warnings directly, and the seam
        // path must surface the same set (spec 089 T021 fix).
        onWarnings: (w) => warnings.push(...w),
      },
    );
    carveIr = seamIr;
    // The seam already filtered every node; hand it to emit with an empty
    // deletion set. irRewritten:true because there IS an edit (matching the
    // legacy emit-when-edited behavior) and the seam IR is already filtered,
    // not the parsed original; an unedited copy never reaches here.
    const mergedSeamIr =
      additions !== undefined
        ? spliceRuleAdditions(seamIr, additions, allWholeNodeIds)
        : seamIr;
    if (openMode !== undefined) {
      // Open (spec 111 FR-008): the carved IR reaches the text as a splice of
      // the changed nodes into the file as it stands, never a whole re-emit.
      const carveKmnPath = `source/${keyboardId}.kmn`;
      const carveKmnText = readVfsText(vfs, carveKmnPath);
      if (carveKmnText !== undefined) {
        writeKmn(carveKmnPath, carveKmnText, startIr, mergedSeamIr);
        carvedKmnIr[carveKmnPath] = mergedSeamIr;
      }
      carveResult = { warnings: [] };
    } else {
      carveResult = applyCarveToVfs(vfs, keyboardId, mergedSeamIr, EMPTY_DELETION_SET, {
        irRewritten: true,
      });
    }
  } else {
    // Legacy path without suppression — unchanged pre-T015 behavior:
    // slot-item nul-rewrites first, then whole-node deletions inside
    // applyCarveToVfs (filter+emit or text-splice).
    //     irRewritten: true when any slots were targeted — the nul-modified IR must
    //     be written into the VFS even if no whole-node deletions are present, and
    //     its node positions no longer match the .kmn text, so text-splice is off.
    //     When all slot ids are rejected by the transform's guards, irRewritten
    //     still triggers a (harmless, idempotent) re-emit of the unmodified IR.
    // Carve-scoped `notany()` hygiene (issue #1809, ruling §3).
    const removalResult = applyStoreSlotRemovals(startIr, slotIds, {
      carveNotAnyHygiene: true,
    });
    warnings.push(...removalResult.warnings);
    carveIr = removalResult.ir; // equals startIr when slotIds was empty
    // spec 082: splice the rules step's additions into the carve-filtered IR
    // (in working-IR order; carve-deleted and disabled-family rules are never
    // resurrected — spliceRuleAdditions skips anything in allWholeNodeIds).
    // With no additions the splice is the identity and this path is
    // byte-identical to pre-082.
    const mergedCarveIr =
      additions !== undefined
        ? spliceRuleAdditions(carveIr, additions, allWholeNodeIds)
        : carveIr;
    carveResult = applyCarveToVfs(vfs, keyboardId, mergedCarveIr, allWholeNodeIds, {
      irRewritten: slotIds.size > 0 || additionsPresent,
    });
  }
  warnings.push(...carveResult.warnings);

  // Step 1.5: Carve keycap projection — blank carved characters off the .kvks
  // keycaps IN PLACE (layer/row/key structure is never dropped), so the live
  // preview's visual keyboard keeps its full layout with just the carved caps
  // blank; on the .keyman-touch-layout a carved main key is REMOVED by
  // default (076 FR-023, T020) unless listed in carveTouchKeepInert, in which
  // case it is kept visibly inert ("does nothing"). Runs before Step 3.5 so a
  // subsequent assignment label re-populates a blanked keycap, and before
  // Step 4 so paths resolve against the pre-rename source/<keyboardId>.* filenames.
  if (runs("carveKeycaps") && (carvedWholeNodeIds.size > 0 || slotIds.size > 0)) {
    try {
      const keycapRemovalResult = applyCarveKeycapRemovalsToVfs(
        vfs,
        keyboardId,
        startIr,
        {
          slotIds,
          wholeNodeIds: carvedWholeNodeIds,
          // exactOptionalPropertyTypes: only pass the seam when non-empty —
          // an explicit undefined is not assignable to the optional field.
          ...(carveTouchKeepInert !== undefined && carveTouchKeepInert.size > 0
            ? { keepInertTouchChars: carveTouchKeepInert }
            : {}),
        },
      );
      warnings.push(...keycapRemovalResult.warnings);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      warnings.push(
        `[project-working-copy] carve keycap projection skipped: ${msg}`,
      );
    }
  }

  // Step 1.6: Touch method deletion projection — blank/drop individually
  // deleted pre-existing touch methods (main key / longpress / multitap /
  // flick) off `.keyman-touch-layout`, addressed by
  // workingCopyStore.deletedTouchKeyIds. Runs AFTER step 1.5 so an address
  // the carve keycap cascade already neutralized resolves to nothing here
  // (idempotent — never a double-blank or an error).
  if (runs("touchDeletions") && deletedTouchKeyIds.size > 0) {
    try {
      const touchKeycapRemovalResult = applyTouchKeycapRemovalsToVfs(
        vfs,
        keyboardId,
        deletedTouchKeyIds,
      );
      warnings.push(...touchKeycapRemovalResult.warnings);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      warnings.push(
        `[project-working-copy] touch method deletion projection skipped: ${msg}`,
      );
    }
  }

  // Step 1.7: Key edit overlay projection — layout half (spec 063
  // FR-031…FR-034, contracts/key-edit-overlay.md §6.1 "new step 1.7").
  // Splices the committed KeyEditOperation[] overlay directly onto
  // `.keyman-touch-layout` (Case B, never round-tripped through the IR —
  // spec 035 R9). Runs AFTER step 1.6 so an id it already neutralized
  // (blanked/dropped) resolves to nothing here rather than double-processing,
  // and gates on a non-empty overlay so an unedited working copy leaves the
  // file byte-identical (FR-033).
  if (runs("keyEdits") && keyEditOps.length > 0) {
    try {
      const keyEditResult = applyKeyEditsToVfs(vfs, keyboardId, keyEditOps);
      warnings.push(...keyEditResult.warnings);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      warnings.push(
        `[project-working-copy] key edit layout projection skipped: ${msg}`,
      );
    }
  }

  // Step 1.7b: Key edit overlay projection — rule half (contracts/
  // key-edit-overlay.md §6.2 "the rule pass — required, not inherited";
  // R10.2). The working IR (`store.ir`, written by `setWorkingIR`) is NEVER
  // emitted into the artifact — this VFS-mutating chain is the only path a
  // rule reaches the preview or the zip through — so a rule consequence
  // synthesized only into the working IR (e.g. by `applyMarkGuards`) would
  // be a silent no-op here. Runs immediately after step 1.7 so a rename's
  // LAYOUT half (above) and RULE half (here) land in the SAME projection,
  // never split across two debounce cycles.
  //
  // Scope, deliberately narrow: rule SYNTHESIS policy — minting a brand-new
  // producing/guard rule pair for a freshly assigned character, guard-store
  // reuse-vs-mint, CAPS triplication, idempotent dedup against a
  // hand-written rule, and propose-then-confirm removal of a now-orphaned
  // rule — is Phase 6 (`touchRuleSynthesis.ts`, not yet written) and is
  // deliberately NOT implemented here. What this pass DOES handle is the one
  // rule consequence that is purely mechanical, not policy: a `rename` op's
  // contractual obligation to "rewrite the vkey name on every binding for
  // the old id, guard and producing alike" (touch-key-rule-join.md §6.1) — a
  // reference fix-up, not a synthesis decision. `set` / `add` / `remove` /
  // `suppress` / `setSubKey` / `removeSubKey` carry no rule consequence this
  // pass can respond to without that policy, so they are a no-op here today;
  // Phase 6's touchRuleSynthesis.ts is the seam that extends this switch
  // with `ensure` (mint) and `remove` (orphan cleanup) passes of its own.
  //
  // One composition is NOT Phase 6 policy and does not wait for it: the
  // spec-104 key-identity commit (severance transplant composed with the
  // AssignPanel's synthesis by `mergeSeveranceWithSynthesis`). Its rules
  // are already fully decided in the working IR, so they reach the artifact
  // through the step-1.8 additions seam (stamped `rulesStepAdded`), and
  // this pass must not re-decide them — see the severance exception at the
  // `renameOps` filter below.
  // Severance exception (spec 104): the key-identity commit re-keys the
  // transplant's sibling layer occurrences with ordinary `rename` ops, but
  // those renames are NOT pure renames — their rule half was decided by
  // the severance composition in the working IR (the source key KEEPS its
  // bindings; the target's clones and synthesized rules are composed, not
  // copied), and that composition reaches this projection through the
  // step-1.8 additions seam (the composed delta is stamped
  // `rulesStepAdded` by `mergeSeveranceWithSynthesis`). Running the
  // mechanical fix-up for such a rename would rewrite the source key's
  // producing rule onto the target id — a guarded T_0301 minted from K_1
  // typed K_1's "&" in the OSK preview and the download (walk 1). So a
  // rename whose target id is already bound by a projected addition is
  // skipped here, loudly: its layout half (step 1.7) still applies, and
  // its rule half is the additions splice, never this rewrite. A rename
  // whose target carries no composed rules (the RenameDialog case) is
  // unaffected.
  const additionBoundIds = new Set<string>();
  if (additions !== undefined) {
    for (const group of additions.groups) {
      for (const rule of group.added) {
        for (const el of ruleContextElements(rule)) {
          if (el.kind === "vkey") additionBoundIds.add(el.name.toUpperCase());
        }
      }
    }
  }
  const renameOps = (runs("keyEdits") ? keyEditOps : []).filter((op): op is RenameKeyOp => {
    if (op.kind !== "rename") return false;
    if (additionBoundIds.has(op.toId.toUpperCase())) {
      warnings.push(
        `[project-working-copy] key edit rule projection: rename to "${op.toId}" ` +
          `skipped — the working IR already carries composed rules for this id ` +
          `(severance/synthesis); its rule half is projected via the rule additions.`,
      );
      return false;
    }
    return true;
  });
  if (renameOps.length > 0) {
    const kmnPathForRename = `source/${keyboardId}.kmn`;
    const kmnTextForRename = readVfsText(vfs, kmnPathForRename);
    if (kmnTextForRename !== undefined) {
      try {
        const parsedForRename = parseKmn(kmnTextForRename, keyboardId);
        const renameResult = applyKeyRenamesToRuleBindings(
          parsedForRename.ir,
          renameOps,
        );
        if (renameResult.changed) {
          writeKmn(kmnPathForRename, kmnTextForRename, parsedForRename.ir, renameResult.ir);
        }
        warnings.push(...renameResult.warnings);
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : String(err);
        warnings.push(
          `[project-working-copy] key edit rule projection skipped: ${msg}`,
        );
      }
    }
  }

  // Step 1.8: Deadkey lifecycle overlay projection (spec 083). Replays the
  // committed DeadkeyOperation[] log (define/rename/delete/retarget, pair
  // edits, name tokens, merge/repoint/repair, named-deadkey ops) onto the
  // projected .kmn via applyDeadkeyOpsToVfs. The working IR (`store.ir`,
  // written by `setWorkingIR`) is NEVER emitted into the artifact — this
  // replay is the only path a Deadkeys-step edit reaches the preview or
  // the zip through.
  //
  // ORDER IS LOAD-BEARING: this runs BEFORE step 2 (assignments), not
  // after. The ops were authored and validated against the working IR,
  // which never contains assignment overlays — replaying here keeps the
  // replay base closest to the editor's validation context. S-02
  // assignment ids are allocated to avoid working-IR ids
  // (MechanismGallery's allocateS02DeadkeyId seam note), so the assignment
  // layer then composes on top without id collision. An op whose
  // preconditions no longer hold is skipped with a warning inside
  // applyDeadkeyOpsToVfs — never a silent no-op, never a corrupt .kmn.
  if (runs("deadkeys") && deadkeyOps.length > 0) {
    try {
      const deadkeyResult = applyDeadkeyOpsToVfs(
        vfs,
        keyboardId,
        deadkeyOps,
        openMode !== undefined ? writeKmn : undefined,
      );
      warnings.push(...deadkeyResult.warnings);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      warnings.push(
        `[project-working-copy] deadkey overlay projection skipped: ${msg}`,
      );
    }
  }

  // Step 2: Assignments projection — inject mechanism pattern fragments.
  // Physical-only: touch assignments are handled by a separate gallery.
  // Skipped when there are no physical assignments.
  const physicalAssignments = assignments.filter(
    (a) => a.modality === "physical",
  );
  if (runs("assignments") && physicalAssignments.length > 0) {
    // Spec 106 US3: the recorded output form reaches the engine here, so every
    // string the assignments emit follows it (FR-020..FR-023). Stored
    // assignments stay form-independent; the engine picks the shape.
    const formOptions =
      marksGuards !== null
        ? {
            outputForm: marksGuards.outputForm,
            markAttachments: markAttachmentsFromWorklist(marksGuards.worklist, marksGuards.stacks ?? []),
          }
        : undefined;
    const kmnPathForForm = `source/${keyboardId}.kmn`;
    const violationsBefore =
      marksGuards !== null
        ? safeFormViolations(readVfsText(vfs, kmnPathForForm), keyboardId, marksGuards.outputForm)
        : undefined;
    const assignResult =
      formOptions === undefined
        ? applyAssignmentsToVfs(vfs, keyboardId, physicalAssignments, getPattern)
        : applyAssignmentsToVfs(vfs, keyboardId, physicalAssignments, getPattern, formOptions);
    warnings.push(...assignResult.warnings);
    // Plan P2.4 uniformity assertion: wrong-form text the assignments added
    // (runs already wrong before step 2 belong to the starting keyboard).
    if (marksGuards !== null && violationsBefore !== undefined) {
      const after = safeFormViolations(readVfsText(vfs, kmnPathForForm), keyboardId, marksGuards.outputForm);
      if (after !== undefined) {
        const warning = outputFormWarning(violationsBefore, after, marksGuards.outputForm);
        if (warning !== undefined) warnings.push(warning);
      }
    }

    // spec-014 T017 — add-gallery IR projection via the single mutate() seam.
    //
    // The reference emit above is text-based (applyAssignmentsToVfs writes the
    // injected .kmn directly). We ALSO derive the canonical assignment IR
    // through the mutate() write path — unconditionally since spec 089 T021
    // deleted the flag (OI-1 ruled global): parse the just-written .kmn back
    // to IR and route its physical-assignment arrays (groups[]/stores[])
    // through applyAddGalleryMutate (applyMutatePatch / ADD_GALLERY_WRITES).
    // This makes mutate() the single IR write route for the add surface
    // (M6/SC-001) and enforces declared-writes containment (M3) — the patch
    // can never reach header, comments, or the deferred keycap/touch targets.
    // The derived IR is intentionally NOT re-emitted: the text artifact is
    // the same one the pre-flag path produced. Keycap-label / touch-layout
    // projection is deferred to US2.
    const kmnText = readVfsText(vfs, `source/${keyboardId}.kmn`);
    if (kmnText !== undefined) {
      try {
        const assignedIr = parseKmn(kmnText, keyboardId).ir;
        // Route through the seam; a containment violation (M3) surfaces here.
        applyAddGalleryMutate(carveIr, assignedIr);
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : String(err);
        warnings.push(
          `[project-working-copy] add-gallery mutate-seam derivation skipped: ${msg}`,
        );
      }
    }
  }

  // Step 2.2: Layout-tab edits (spec 117, research R12). Replays the Layout-tab entries of the
  // `kmn-edits` log (every op except `code-apply`, which step 2.9 replays) over the projected
  // .kmn: parse, replayKmnEdits, write (a full emit in Copy, a splice on Open). After the deadkey
  // ops (1.8) and the assignments (2), so a key-first edit wins over an earlier character-first
  // one on the same key; before layer propagation (2.5), mark guards (2.6), context tolerance
  // (2.7) and caps handling (2.8), so those generate their rules for the edited keyboard (a
  // tolerance batch anchored on a rule an edit removed is skipped there, with its own warning).
  // Only when there are such entries: the .kmn is re-emitted, so an unedited keyboard must not
  // pass through it (the step 1.7b precedent).
  const layoutEntries = (kmnEdits?.entries ?? []).filter((e) => e.op !== "code-apply" && e.op !== "review-kept");
  const codeEntries = (kmnEdits?.entries ?? []).filter((e) => e.op === "code-apply");
  if (runs("layoutEdits") && layoutEntries.length > 0) {
    const kmnPathForLayout = `source/${keyboardId}.kmn`;
    const kmnTextForLayout = readVfsText(vfs, kmnPathForLayout);
    if (kmnTextForLayout !== undefined) {
      try {
        // Parse the text about to be spliced into, so node ids and line spans agree with it.
        // On Open (spec 111 FR-008) writeKmn splices only the changed rules.
        const parsedForLayout = parseKmn(kmnTextForLayout, keyboardId).ir;
        const replayed = replayKmnEdits(parsedForLayout, kmnEdits?.entries ?? [], "layout");
        writeKmn(kmnPathForLayout, kmnTextForLayout, parsedForLayout, replayed.ir);
        warnings.push(
          ...replayed.misses.map((m) => `[project-working-copy] layout edit ${m.seq} skipped: ${m.reason}`),
        );
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : String(err);
        warnings.push(`[project-working-copy] layout edit projection skipped: ${msg}`);
      }
    }
  }

  tapKmn("kmn-edits");

  // Step 2.5: Desktop -> touch layer propagation — surface any generalized
  // S-08 (modifier_as_layer_switch) combo layer already in the IR, or about
  // to be authored via a physical assignment just projected above, onto the
  // `.keyman-touch-layout` written by step 0 (or shipped by the base VFS).
  // A no-op when the VFS has no touch layout file, OR when there is no S-08
  // combo to surface at all — propagateDesktopLayersToTouch always
  // round-trips the JSON through JSON.parse/stringify even when nothing
  // changes, which would needlessly reformat (and break byte-identical
  // golden-artifact comparisons for) a keyboard that never touches this
  // pattern, so the cheap startIr/assignment check below gates the call.
  //
  // Re-parses the just-written .kmn (rather than reusing startIr/carveIr)
  // so a combo the author just added via step 2 gets real key text instead
  // of blanks — feeding propagateDesktopLayersToTouch a stale IR is a known
  // limitation of the engine helper. Runs AFTER step 2 (assignments) so it
  // sees those combos, and BEFORE step 4 (id rename) so the path it edits
  // still resolves under the pre-rename keyboardId; TouchGallery's own
  // step-0 edits are preserved — propagateDesktopLayersToTouch only ever
  // sets `text`/`output` on keys its own combo key-map defines, and never
  // deletes or restructures existing keys/rows/layers.
  const hasLayerSwitchAssignment = physicalAssignments.some((a) =>
    a.mechanisms.some((m) => m.patternId === "modifier_as_layer_switch"),
  );
  const hasLayerSwitchInStartIr = collectLayerCombosInUse(startIr).length > 0;
  // Open (spec 111 FR-010): a combo layer the keyboard already carries is the
  // file's own business; only a combo this session adds reaches the layout.
  if (runs("layerPropagation") && (hasLayerSwitchAssignment || (hasLayerSwitchInStartIr && openMode === undefined))) {
    const touchLayoutPath = findTouchLayoutPath(vfs);
    if (touchLayoutPath !== undefined) {
      const touchEntry = vfs.get(touchLayoutPath);
      const kmnEntryForPropagation = vfs.get(`source/${keyboardId}.kmn`);
      if (
        touchEntry !== undefined &&
        typeof touchEntry.content === "string" &&
        kmnEntryForPropagation !== undefined &&
        typeof kmnEntryForPropagation.content === "string"
      ) {
        try {
          const freshIr = parseKmn(
            kmnEntryForPropagation.content,
            keyboardId,
          ).ir;
          const propagateResult = surfaceLayerCombos(
            touchEntry.content,
            freshIr,
            physicalAssignments,
          );
          vfs.set(touchLayoutPath, propagateResult.json, false);
          warnings.push(...propagateResult.warnings);
        } catch (err: unknown) {
          const msg = err instanceof Error ? err.message : String(err);
          warnings.push(
            `[project-working-copy] desktop-to-touch layer propagation skipped: ${msg}`,
          );
        }
      }
    }
  }

  // Step 2.6: Mark guards (spec 106 FR-010/FR-011). The marks decision's
  // guard group and backspace rules are generated here and nowhere else:
  // the working IR never reaches the artifact (see step 1.7b), so a guard
  // generated only there would be missing from the preview and the zip.
  // After step 2 so the guards see the assignment rules; before step 2.7,
  // whose replay repoints the entry group the guard hop is added to.
  // applyMarkGuards strips and rebuilds its own artifacts, so a starting
  // keyboard that already carries them is not doubled; the .kmn is only
  // re-emitted when the IR changed.
  // On Open (spec 111 FR-042) the guards were written into the file when the
  // author finished the marks series (`openApply` kind `marks`), so the output
  // and the preview leave them alone; only the `marks` apply run lists the
  // `markGuards` step (lib/projectionSteps).
  if (marksGuards !== null && runs("markGuards")) {
    const kmnPathForGuards = `source/${keyboardId}.kmn`;
    const kmnTextForGuards = readVfsText(vfs, kmnPathForGuards);
    if (kmnTextForGuards !== undefined) {
      try {
        const parsedForGuards = parseKmn(kmnTextForGuards, keyboardId).ir;
        const guarded = applyMarkGuards(
          parsedForGuards,
          marksGuards.worklist,
          marksGuards.outputForm,
          marksGuards.backspace ?? "peel",
          marksGuards.stacks ?? [],
        );
        if (guarded.ir !== parsedForGuards) writeKmn(kmnPathForGuards, kmnTextForGuards, parsedForGuards, guarded.ir);
        if (guarded.guardHopSkipped === true) {
          warnings.push(
            "[project-working-copy] mark guards not reached: the entry group's match rule already ends in another use()",
          );
        }
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : String(err);
        warnings.push(`[project-working-copy] mark guard projection skipped: ${msg}`);
      }
    }
  }

  tapKmn("mark-guards");

  // Step 2.7: Context-tolerance projection (spec 078). Replays the author's
  // accepted fix: the generated rules were computed and verified once, by
  // hooks/useContextToleranceApply.ts, because generating them compiles and
  // simulates; here they are only inserted, synchronously, before the rule
  // each batch was verified against. After carve and assignments (so the
  // anchors reflect the keyboard as the author left it), before identity and
  // the id rename (so the path still resolves under the pre-rename id).
  // A batch whose anchor is gone is skipped with a warning, never misplaced.
  if (
    runs("tolerance") &&
    contextToleranceOverlay !== null &&
    contextToleranceOverlay.batches.length > 0
  ) {
    const kmnPathForTolerance = `source/${keyboardId}.kmn`;
    const kmnTextForTolerance = readVfsText(vfs, kmnPathForTolerance);
    if (kmnTextForTolerance !== undefined) {
      try {
        const parsedForTolerance = parseKmn(kmnTextForTolerance, keyboardId).ir;
        const replay = applyContextToleranceOverlay(
          parsedForTolerance,
          contextToleranceOverlay,
        );
        writeKmn(kmnPathForTolerance, kmnTextForTolerance, parsedForTolerance, replay.ir);
        warnings.push(
          ...replay.warnings.map((w) => `[project-working-copy] ${w}`),
        );
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : String(err);
        warnings.push(
          `[project-working-copy] context-tolerance projection skipped: ${msg}`,
        );
      }
    }
  }

  tapKmn("context-tolerance");

  // Step 2.8: Caps handling (spec 112, research R10). The caps-handling
  // decision is the only thing that decides the &CasedKeys store and the
  // copy's CAPS/NCAPS rules; the scaffolder no longer touches them. The key
  // set is derived here, from the .kmn as it now stands (assignments
  // included), so a key assigned later is covered without re-deciding.
  //   cased-keys     store written, rules rewritten on the set's keys
  //   explicit-rules rules and any declared store kept as copied; none written
  //   none           no store, every CAPS/NCAPS rule rewritten
  // A failure here warns and leaves the .kmn as the earlier steps made it.
  if (runs("caps") && capsHandling !== null) {
    const kmnPathForCaps = `source/${keyboardId}.kmn`;
    const kmnTextForCaps = readVfsText(vfs, kmnPathForCaps);
    if (kmnTextForCaps !== undefined) {
      try {
        const parsedForCaps = parseKmn(kmnTextForCaps, keyboardId).ir;
        // Compile safety: kmc rejects &CasedKeys with mnemonic layouts, so a
        // cased-keys decision meeting one skips the whole branch — no store
        // write, no CAPS-rule rewrite, no touch caps sync (the touch-caps
        // check exempts mnemonic layouts). The warning fails an Open apply
        // visibly instead of fake-succeeding. A pre-existing upstream
        // &CasedKeys + mnemonic pair is left exactly as authored: the
        // failure stays attributed upstream, never masked by stripping it.
        if (capsHandling.mode === "cased-keys" && isMnemonicLayout(parsedForCaps)) {
          warnings.push(
            "[project-working-copy] caps handling projection skipped: &CasedKeys is not supported with mnemonic layouts",
          );
        } else {
          // Open (spec 111 FR-008): the result is a splice into the file's own
          // text, never a whole re-emit; `currentIr` is a second parse of the
          // text the splice starts from, the edits below mutate `parsedForCaps`.
          const currentIrForCaps = openMode !== undefined ? parseKmn(kmnTextForCaps, keyboardId).ir : undefined;
          const bcp47 = identity?.bcp47 !== undefined && identity.bcp47 !== "" ? identity.bcp47 : undefined;
          if (capsHandling.mode === "cased-keys") {
            const set = deriveCasedKeys(parsedForCaps, { ...(bcp47 !== undefined ? { bcp47 } : {}) });
            writeCasedKeysStore(parsedForCaps, set.keys);
            replaceCapsRules(parsedForCaps, new Set(set.keys));
          } else if (capsHandling.mode === "none") {
            removeCasedKeysStore(parsedForCaps);
            replaceCapsRules(parsedForCaps, allCapsRuleKeys(parsedForCaps));
          }
          // explicit-rules leaves the copy exactly as it was: nothing to emit.
          if (capsHandling.mode !== "explicit-rules") {
            if (currentIrForCaps !== undefined) {
              writeKmn(kmnPathForCaps, kmnTextForCaps, currentIrForCaps, parsedForCaps);
            } else {
              vfs.set(kmnPathForCaps, emitKmn(parsedForCaps), false);
            }
          }
          // Touch caps: the same decision gives the touch layout its caps layer
          // (R8). Runs on the projected touch file, after the clean-touch clone
          // and the assignment propagation, so a letter assigned after
          // scaffolding is uppercase on caps too.
          if (capsHandling.mode === "cased-keys") {
            const touchPathForCaps = findTouchLayoutPath(vfs);
            const touchEntryForCaps = touchPathForCaps !== undefined ? vfs.get(touchPathForCaps) : undefined;
            if (
              touchPathForCaps !== undefined &&
              touchEntryForCaps !== undefined &&
              typeof touchEntryForCaps.content === "string"
            ) {
              const synced = syncCapsLayer(touchEntryForCaps.content, bcp47);
              if (synced !== touchEntryForCaps.content) vfs.set(touchPathForCaps, synced, false);
            }
          }
        }
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : String(err);
        warnings.push(`[project-working-copy] caps handling projection skipped: ${msg}`);
      }
    }
  }

  tapKmn("caps");

  // Step 2.8b: Touch output form (issue #2335). The touch layout has no
  // legal output member, so the recorded form reaches touch U_ ids through
  // generated KMN rules (a matching rule beats the U_ decode fallback).
  // Below &VERSION 15 a multi-part U_ id cannot compile in the layout, so
  // it ships renamed to a generated T_ id the generated rule keys.
  // After layer propagation (2.5) and the caps-layer sync (2.8) so the
  // layout read here is final; before code-tab edits (2.9), like the other
  // generating steps. Gated on the markGuards step: on Open the rules are
  // written when the author finishes the marks series (the `marks` apply
  // run), exactly like the guard rules, and no other Open run replays them.
  if (marksGuards !== null && runs("markGuards")) {
    const touchPathForForm = findTouchLayoutPath(vfs);
    const touchTextForForm =
      touchPathForForm !== undefined ? readVfsText(vfs, touchPathForForm) : undefined;
    const kmnPathForTouchForm = `source/${keyboardId}.kmn`;
    const kmnTextForTouchForm = readVfsText(vfs, kmnPathForTouchForm);
    if (touchTextForForm !== undefined && kmnTextForTouchForm !== undefined) {
      try {
        const parsedForTouchForm = parseKmn(kmnTextForTouchForm, keyboardId).ir;
        const touchForm = applyTouchOutputForm(
          parsedForTouchForm,
          touchTextForForm,
          marksGuards.outputForm,
        );
        if (touchForm.layoutParseFailed === true) {
          warnings.push(
            "[project-working-copy] touch output form skipped: touch layout did not parse",
          );
        } else if (touchForm.noEntryGroup === true) {
          warnings.push(
            "[project-working-copy] touch output form not applied: no writable using-keys group to host the generated rules",
          );
        } else {
          if (touchForm.ir !== parsedForTouchForm) {
            writeKmn(kmnPathForTouchForm, kmnTextForTouchForm, parsedForTouchForm, touchForm.ir);
          }
          // Below &VERSION 15 a multi-part U_ id cannot compile in the
          // layout at all, so it ships renamed to a generated T_ id ruled
          // by the generated rule above (&VERSION itself is not raised).
          if (touchPathForForm !== undefined && touchForm.touchLayoutJson !== touchTextForForm) {
            vfs.set(touchPathForForm, touchForm.touchLayoutJson, false);
          }
          if (touchForm.skippedRuledIds.length > 0) {
            warnings.push(
              `[project-working-copy] touch output form: hand-written rule already keys ${touchForm.skippedRuledIds.join(", ")}; generated rule skipped`,
            );
          }
          if (touchForm.orphanedRuledIds.length > 0) {
            const renamed = new Map(touchForm.renamedIds.map(({ from, to }) => [from, to]));
            warnings.push(
              `[project-working-copy] touch output form: hand-written rule keys ${touchForm.orphanedRuledIds
                .map((id) => `${id} (touch key renamed to ${renamed.get(id) ?? "?"})`)
                .join(", ")}, which cannot compile in a touch layout below &VERSION 15; the hand-written rule no longer fires from that touch key`,
            );
          }
          // Uniformity (diagnostic only): wrong-form touch ids no generated
          // rule covers — the skipped hand-ruled ids above, or a regression.
          // Checked against the shipped (possibly renamed) layout, so a
          // renamed T_ key is not flagged as uncovered.
          const finalKmn = readVfsText(vfs, kmnPathForTouchForm);
          if (finalKmn !== undefined) {
            const warning = touchLayoutFormWarning(
              touchLayoutFormViolations(
                touchForm.touchLayoutJson,
                finalKmn,
                keyboardId,
                marksGuards.outputForm,
              ),
              marksGuards.outputForm,
            );
            if (warning !== undefined) warnings.push(warning);
          }
        }
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : String(err);
        warnings.push(`[project-working-copy] touch output form projection skipped: ${msg}`);
      }
    }
  }

  tapKmn("touch-form");

  // Step 2.9: Code-tab edits (spec 117 US8, research R15, owner ruling 2026-11-13). The generated
  // rules (mark guards, context tolerance, caps handling, touch form) are ordinary text by the time the author
  // edits code, so a kept `code-apply` entry replays here, over the keyboard exactly as the author
  // was shown it, and an edit to a generated rule stays in the build. Consequence: a code edit is
  // applied after ALL Layout-tab edits, whatever order they were recorded in; a code change whose
  // rule a later generation changed no longer finds its anchor and is reported as a miss (the FR-063 b
  // flag), never applied to the wrong rule; a change a LATER Layout-tab entry supersedes (same key or
  // row, higher seq) is skipped, not a miss (engine layout-ops/supersede.ts: the most recent edit wins). Same warning text as
  // step 2.2's misses, so the review list and the candidate compile read both alike. Before the
  // identity steps (header stores only). Only when entries exist; on Open every write is a splice.
  if (runs("codeEdits") && codeEntries.length > 0) {
    const kmnPathForCode = `source/${keyboardId}.kmn`;
    const kmnTextForCode = readVfsText(vfs, kmnPathForCode);
    if (kmnTextForCode !== undefined) {
      try {
        const parsedForCode = parseKmn(kmnTextForCode, keyboardId).ir;
        const replayed = replayKmnEdits(parsedForCode, kmnEdits?.entries ?? [], "code");
        writeKmn(kmnPathForCode, kmnTextForCode, parsedForCode, replayed.ir);
        warnings.push(
          ...replayed.misses.map((m) => `[project-working-copy] layout edit ${m.seq} skipped: ${m.reason}`),
        );
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : String(err);
        warnings.push(`[project-working-copy] code edit projection skipped: ${msg}`);
      }
    }
  }

  tapKmn("code-edits");

  // Step 3: Identity projection — write &NAME (display name) into the .kmn.
  //
  // The display name is treated as an EDIT, reflected only when it CHANGES.
  // `store(&NAME)` is rewritten in place ONLY when the effective display name
  // DIFFERS from the base keyboard's own name (`baseDisplayName`, falling back
  // to `startIr.header.name`). When they match — which includes the no-identity-
  // set case, where `serializeWorkingCopy` passes the base's own display name
  // straight back as a fallback so the `.kmp` descriptor writer (step 3.6) has a
  // non-null overlay to key on — the name is NOT an edit and the base's name
  // store is left untouched, so the output `.kmn` stays byte-identical to the
  // base. The store is never deleted and never duplicated:
  // `applyIdentityStubMutation` rewrites the existing line in place (or, only on
  // a genuine change to a base that never had a &NAME store, inserts one).
  //
  // This is the single seam BOTH output paths (zip + pull request via
  // `serializeWorkingCopy`) and the OSK preview (`useWorkingCopyTransform`) pass
  // through, so they cannot disagree about whether the name changed.
  // An apply run leaves out steps 3, 3.6 and 4 (identity, descriptor, id rename): they
  // stamp the release identity onto the output, not the author's live files.
  if (runs("identity") && identity !== null) {
    const baseName = baseDisplayName ?? startIr.header.name;
    const identityArg: { name?: string; copyright?: string; version?: string } =
      {};
    if (
      identity.displayName !== undefined &&
      identity.displayName !== baseName
    ) {
      identityArg.name = identity.displayName;
    }
    if (identity.copyright !== undefined)
      identityArg.copyright = identity.copyright;
    if (identity.version !== undefined) identityArg.version = identity.version;

    if (Object.keys(identityArg).length > 0) {
      try {
        if (openMode !== undefined) {
          applyIdentityStubMutation(vfs, keyboardId, identityArg, { open: true });
        } else {
          applyIdentityStubMutation(vfs, keyboardId, identityArg);
        }
      } catch (err: unknown) {
        // The stub mutator throws if the file is missing (e.g. carve removed all
        // rules and the file was never written). Warn rather than abort.
        const msg = err instanceof Error ? err.message : String(err);
        warnings.push(
          `[project-working-copy] identity projection skipped: ${msg}`,
        );
      }
    }
  }

  tapKmn("identity");

  // Step 3.1: Target platforms — always `store(&TARGETS) 'any'` (product owner
  // ruling, 2026-11-07). Every produced keyboard ships desktop and touch, the
  // two outputs that adapt per OS, so none picks individual platforms; and the
  // preview, the Layout tab, and copied outputs all need the web build a
  // 'windows'-only keyboard never gets. Open preserves the existing source
  // unchanged unless the author edits it.
  if (openMode === undefined && vfs.get(`source/${keyboardId}.kmn`) !== undefined) {
    applyTargetsAnyMutation(vfs, keyboardId);
  }

  tapKmn("targets");

  // Step 3.5: Keycap label projection — patch .kvks and .keyman-touch-layout so
  // the desktop and touch OSK preview shows the swapped character on the keycap.
  // Runs after identity (which only touches .kmn) and before id-rename (which
  // renames source/<keyboardId>.* siblings — patched assets are carried along).
  if (runs("keycapLabels") && physicalAssignments.length > 0) {
    try {
      const keycapResult = applyKeycapLabelsToVfs(
        vfs,
        keyboardId,
        physicalAssignments,
      );
      warnings.push(...keycapResult.warnings);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      warnings.push(
        `[project-working-copy] keycap label projection skipped: ${msg}`,
      );
    }
  }

  // Step 3.6: Package-descriptor identity — write the AUTHOR's language and
  // display name into `source/<keyboardId>.kps`, generating the descriptor when
  // the track never had one (spec 059 FR-001…FR-006).
  //
  // ORDER IS LOAD-BEARING, in both directions:
  //
  //   After step 3/3.5, because the descriptor's `<Files>` list is derived from the
  //   final `.kmn` — a list that named artifacts this build does not emit fails
  //   `kmc`.
  //
  //   Before step 4, because `rewriteKpsFilePaths` owns `<ID>` and the `<Files>`
  //   paths. This step deliberately writes neither, under the PRE-rename keyboard
  //   id, so the rename pass composes with no new code. That pass's skip of
  //   non-path-shaped `<Name>` values is exactly what preserves the display names
  //   set here (research D-02). Inverting the two would either strand the
  //   descriptor under the old filename or have the rename mangle the author's
  //   name into a path.
  //
  // Runs for BOTH tracks and on BOTH the preview and output paths, which is what
  // makes FR-004/SC-005 true: the OSK preview, the zip, and the pull request all
  // see one descriptor because they all come through here.
  if (runs("descriptor") && identity !== null) {
    // Issue #2538: on Track 1 the scaffolder already renamed every file to
    // the target id, so the descriptor lives at `source/<target>.kps` and
    // there is none under the pre-rename id. Generating one under the
    // pre-rename id (from an absent `.kmn`, so with no .js/.kvk/.css
    // members) and letting step 4 rename it over the scaffolded descriptor
    // silently dropped the stylesheet — and the compiled .js/.kvk — from
    // the .kmp. When the VFS is already under the target id, patch that
    // descriptor in place instead.
    const descriptorId =
      targetKeyboardId !== undefined &&
      targetKeyboardId !== keyboardId &&
      vfs.get(`source/${keyboardId}.kps`) === undefined &&
      vfs.get(`source/${targetKeyboardId}.kps`) !== undefined
        ? targetKeyboardId
        : keyboardId;
    const kmnTextForKps = readVfsText(vfs, `source/${descriptorId}.kmn`) ?? "";
    // The carried OSK stylesheet is a package member (#2308): when this step
    // GENERATES the descriptor (the adapt track, whose loader never fetches
    // the base's `.kps`), the generated <Files> list must name it or the
    // .kmp drops the .css even though the zip carries it renamed. Derive it
    // from the VFS the same way the scaffolder derives it from the loader:
    // the file `&KMW_EMBEDCSS` names, else the id-named sibling. A ref under
    // the pre-rename id is rewritten by step 4 with the other file paths.
    const embedCssRef = parseKmnHeaderStores(kmnTextForKps)
      .find((s) => s.storeName === "KMW_EMBEDCSS")
      ?.path.replace(/\\/g, "/");
    const stylesheetRef =
      embedCssRef !== undefined && vfs.get(`source/${embedCssRef}`) !== undefined
        ? embedCssRef
        : vfs.get(`source/${descriptorId}.css`) !== undefined
          ? `${descriptorId}.css`
          : undefined;
    const kpsIdentity: PackageDescriptorIdentity = {
      // Passed through as-is, INCLUDING a blank: the writer owns the fallback
      // (`effectiveDisplayName`) so both its paths apply the same one. Note `??`
      // would not be enough here — an author who clears the display-name field
      // commits `""`, not `undefined`, and `""` is exactly the case that must not
      // leave the base keyboard's name standing in the descriptor.
      displayName: identity.displayName ?? "",
      ...(identity.bcp47 !== undefined && identity.bcp47 !== ""
        ? { languageTag: identity.bcp47 }
        : {}),
      ...(identity.languageName !== undefined && identity.languageName !== ""
        ? { languageName: identity.languageName }
        : {}),
      ...(identity.websiteUrl !== undefined && identity.websiteUrl !== ""
        ? { websiteUrl: identity.websiteUrl }
        : {}),
      ...(identity.packageInfo ?? {}),
    };
    // `applyIdentityToKps` never throws — an absent or unreadable descriptor
    // reports through its warnings, which merge into the projection's own. A
    // silent no-op here is the defect this step exists to remove (FR-006).
    const kpsResult = applyIdentityToKps(
      vfs,
      descriptorId,
      kpsIdentity,
      kmnTextForKps,
      identity.version,
      input.welcomeFolderFiles ?? [],
      // Warnings name the file the author will actually receive: step 4 renames
      // it, so the pre-rename (base) id must not appear in them.
      targetKeyboardId ?? keyboardId,
      input.packageFonts,
      stylesheetRef === undefined ? [] : [stylesheetRef],
      openMode?.kps,
    );
    warnings.push(...kpsResult.warnings);
  }

  // Step 4: Id rename — only when the author chose a different keyboard id.
  // Rewrites the .kmn's sibling-file path stores (so &KMW_EMBEDCSS et al. point
  // at the new filenames), renames source/<keyboardId>.* siblings, and rewrites
  // `.kmw-keyboard-<keyboardId>` selectors in *.css plus <ID> / <kbdname>
  // references in *.kps / *.kvks. Without this, a renamed keyboard ships with
  // CSS that targets the base id's wrapper class and never matches.
  //
  // When this pass fires, the VFS's `.kmn` (and siblings) now live under
  // `source/<targetKeyboardId>.*`, not `source/<keyboardId>.*`. Report the new
  // id via the result so callers that compile/re-read from the VFS after this
  // function returns know to use `targetKeyboardId`, not `keyboardId`.
  let effectiveKeyboardId: string | undefined;
  // On Open the keyboard's id cannot change (spec 111, Edge Cases): no Open row lists
  // `rename`, so the rename (it re-emits the whole `.kmn` and moves every file) never runs.
  const renameRequested = runs("rename") && targetKeyboardId !== undefined && targetKeyboardId !== keyboardId;
  if (renameRequested && targetKeyboardId !== undefined) {
    effectiveKeyboardId = targetKeyboardId;
    const kmnPath = `source/${keyboardId}.kmn`;
    const kmnText = readVfsText(vfs, kmnPath);
    if (kmnText !== undefined) {
      try {
        const parsed = parseKmn(kmnText, keyboardId);
        // The release version is the overlay's (serializeWorkingCopy always sets
        // it to the shipped version, spec 102 FR-009) or resetIdentity's "1.0"
        // default; the start keyboard's own version is never carried over.
        const overlayVersion = identity?.version;
        resetIdentity(parsed.ir, {
          keyboardId: targetKeyboardId,
          displayName:
            identity?.displayName ?? parsed.ir.header.name ?? targetKeyboardId,
          ...(identity?.bcp47 !== undefined && identity.bcp47 !== ""
            ? { bcp47: [identity.bcp47] }
            : {}),
          ...(overlayVersion !== undefined ? { version: overlayVersion } : {}),
          ...(identity?.copyright !== undefined
            ? { copyright: identity.copyright }
            : {}),
        });
        vfs.set(kmnPath, emitKmn(parsed.ir), false);
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : String(err);
        warnings.push(
          `[project-working-copy] id rename: .kmn store rewrite skipped: ${msg}`,
        );
      }
    }
    // Still under the pre-rename path, which is where the tap reads.
    tapKmn("id-rename");
    warnings.push(...renameFilesInVfs(vfs, keyboardId, targetKeyboardId));
  }

  // Step 4b: Custom CSS repair pass (#2578) — re-apply the author's CSS
  // AFTER the id rename, the last `.kmn` writer in this projection. Any
  // earlier step that rebuilds the `.kmn` header from the IR (step 1 carve
  // re-emit, steps 2.6/2.7/2.8, step 4 itself) drops the text-level
  // `&KMW_EMBEDCSS` line step 0b added, while the `.css` file survives —
  // an orphaned stylesheet nothing references. `applyCustomCssToVfs` is
  // idempotent: when the line survived, this writes the same file bytes and
  // changes nothing, so the no-carve path stays byte-identical. The
  // effective (post-rename) id names the renamed stylesheet; the stored
  // text is relinked from the start id, exactly as step 0b does.
  // An apply run leaves it out with step 0b: no stylesheet step ran, so nothing to repair.
  if (runs("css")) {
    warnings.push(
      ...applyCustomCssToVfs(
        vfs,
        effectiveKeyboardId ?? keyboardId,
        customCss,
        startKeyboardId ?? keyboardId,
      ),
    );
  }

  // Step 4c: Edited icon (#2927) — write the icon step's `.ico` bytes into
  // the working copy, AFTER the id rename and AFTER step 4b, the last
  // `.kmn` writer: any earlier text-level `&BITMAP` insert risks being
  // dropped by a later IR re-emit (the step-0b lesson, above). The file
  // takes the effective (post-rename) id when nothing names it yet; a
  // `&BITMAP` line already in the `.kmn` keeps its filename. Idempotent:
  // Keep passes the source bytes through, so a keyboard whose icon the
  // author kept writes the same bytes over the file they came from.
  // An apply run leaves it out with step 0b: on Open the icon is written
  // to its file when applied (lib/openApply/icon via the write port), never replayed here.
  if (runs("icon") && iconIcoBase64 !== null && iconIcoBase64 !== "") {
    const written = applyIconToVfs(vfs, effectiveKeyboardId ?? keyboardId, iconIcoBase64);
    if (written === null) {
      warnings.push("[project-working-copy] icon: the edited icon could not be decoded; the start icon ships as-is");
    }
  }

  // Step 4d: Name a built touch layout in the `.kmn` (issue #2924) — Copy only.
  // The author built a touch layout in the studio (Phase E `touchLayoutJson`,
  // injected at step 0), so the projected VFS carries
  // `source/<id>.keyman-touch-layout`; but the `.kmn` only names it when the
  // copied keyboard already had one, because no Copy step adds
  // `store(&LAYOUTFILE)`. kmc compiles the layout into the KeymanWeb `.js`
  // only when the `.kmn` names it, so an unnamed layout never reaches the
  // compiled keyboard. Reuse the Open path's helpers (`lib/layoutFileStore.ts`,
  // spec 111 T087b) rather than duplicating them: `withLayoutFileStore`
  // inserts the store after the last header store and `withScriptFileEntry`
  // lists the compiled `.js` in the `.kps` when the targets emit one. Both
  // are no-ops when there is nothing to add, so a keyboard that already names
  // its layout is byte-identical.
  // Runs after the id rename (step 4), the CSS repair (step 4b) and the icon write (step 4c): the last
  // `.kmn` writers in this projection. A text-level insert any earlier would
  // be dropped by the next IR re-emit (see step 0b's note).
  // Gated on `touchLayoutJson`, not on the file's presence: step 5b stubs an
  // empty layout file for a keyboard whose author built none, and naming that
  // stub would ship an empty touch layout to mobile. Open never runs this
  // step (it is in no Open row): on Open the author's file text is
  // authoritative and the reseed change already adds the store when it
  // creates the file.
  if (runs("layoutFileStore") && touchLayoutJson !== null && touchLayoutJson !== undefined) {
    const touchPath = findTouchLayoutPath(vfs);
    if (touchPath !== undefined) {
      const finalId = effectiveKeyboardId ?? keyboardId;
      const kmnPath = `source/${finalId}.kmn`;
      const kmnText = readVfsText(vfs, kmnPath);
      let kmnAfter = kmnText;
      if (kmnText !== undefined) {
        const named = withLayoutFileStore(kmnText, touchPath.slice(touchPath.lastIndexOf("/") + 1), finalId);
        if (named !== undefined) {
          kmnAfter = named;
          vfs.set(kmnPath, named, false);
        }
      }
      const kpsPath = `source/${finalId}.kps`;
      const kpsText = readVfsText(vfs, kpsPath);
      if (kpsText !== undefined && kmnAfter !== undefined) {
        const listed = withScriptFileEntry(kpsText, kmnAfter, finalId);
        if (listed !== undefined) {
          vfs.set(kpsPath, listed, false);
        }
      }
    }
  }

  return {
    warnings,
    ...(effectiveKeyboardId !== undefined ? { effectiveKeyboardId } : {}),
    ...(reformatRequired.length > 0 ? { reformatRequired } : {}),
    ...(openMode !== undefined ? { intendedKmnIr, carvedKmnIr } : {}),
  };
}

// ---------------------------------------------------------------------------
// Step 1.7b helper — the mechanical half of key-edit rule projection
// ---------------------------------------------------------------------------

/**
 * Rewrite every `vkey` context element in `ir` whose name case-insensitively
 * matches a `rename` op's PRE-rename id (the `keyId` its `address` parses
 * to) to that op's `toId`, across every group/rule — "guard and producing
 * alike" (touch-key-rule-join.md §6.1). Purely a reference fix-up: it does
 * not decide whether a rule is NEEDED (that's rule-synthesis policy, Phase
 * 6) — only that an EXISTING binding must not silently point at an id no key
 * carries any more once the layout half has renamed it.
 *
 * `renameOps` is sorted by `seq` before replay so a rename authored after an
 * upstream rename in the same overlay sees the upstream rewrite already
 * applied — the same ordering guarantee `replayKeyEditOverlay` gives the
 * layout side (contracts/key-edit-overlay.md §2, "ordered, not keyed").
 *
 * A malformed `address` is reported as a warning and skipped, never thrown —
 * matching every other resolver in this feature's never-throw convention. A
 * rename whose old id matches no `vkey` binding is NOT warned about: not
 * every key has a rule (e.g. a `U_` id that self-outputs), so this is the
 * ordinary case, not a sign of drift.
 */
export function applyKeyRenamesToRuleBindings(
  ir: KeyboardIR,
  renameOps: readonly RenameKeyOp[],
): { ir: KeyboardIR; changed: boolean; warnings: string[] } {
  const warnings: string[] = [];
  let currentIr = ir;
  let anyChanged = false;

  const orderedRenames = [...renameOps].sort((a, b) => a.seq - b.seq);

  for (const op of orderedRenames) {
    const parts = parseTouchKeyAddress(op.address);
    if (parts === undefined) {
      warnings.push(
        `[key-edit-rule-rename] op #${op.seq}: malformed address "${op.address}" — rule rewrite skipped`,
      );
      continue;
    }

    const oldUpper = parts.keyId.toUpperCase();
    const newId = op.toId;
    if (oldUpper === newId.toUpperCase()) continue; // nothing to rewrite

    let renameTouchedAnything = false;
    const nextGroups = currentIr.groups.map((group) => {
      let groupTouched = false;
      const nextRules = group.rules.map((rule) => {
        let ruleTouched = false;
        const rekey = (el: ContextElement): ContextElement => {
          if (el.kind === "vkey" && el.name.toUpperCase() === oldUpper) {
            ruleTouched = true;
            return { ...el, name: newId };
          }
          return el;
        };
        const keystroke = ruleKeystroke(rule, group);
        const nextConditions = ruleConditions(rule).map(rekey);
        const nextPreContext = rulePreContext(rule, group).map(rekey);
        const nextKeystroke = keystroke === undefined ? undefined : rekey(keystroke);
        if (!ruleTouched) return rule;
        groupTouched = true;
        return withRuleParts(rule, group, {
          conditions: nextConditions,
          preContext: nextPreContext,
          keystroke: nextKeystroke,
        });
      });
      if (!groupTouched) return group;
      renameTouchedAnything = true;
      return { ...group, rules: nextRules };
    });

    if (renameTouchedAnything) {
      currentIr = { ...currentIr, groups: nextGroups };
      anyChanged = true;
    }
  }

  return { ir: currentIr, changed: anyChanged, warnings };
}
