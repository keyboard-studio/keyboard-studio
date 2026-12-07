// TouchGallery — Phase E "touch mechanisms" flow (character-by-character redesign).
//
// Mirrors MechanismGallery's character-by-character loop — adapted for touch
// modality assignments instead of physical key assignments.
//
// On first entry a brief intro splash explains the move from the desktop
// (physical) gallery to touch; "Get started" dismisses it for the rest of the
// working-copy session.
//
// LEFT pane: one-character-at-a-time iteration over session.confirmedInventory.
//   - When a suggestion applies (long-press / replace / "already in layout"),
//     shows a suggestion card: Accept records/applies the suggested method
//     but does NOT advance — the author stays on the character and may keep
//     editing; advancing to the next character always requires an explicit
//     click on the header's "Next character" button. Deny shows the method
//     chooser. When there is no suggestion, the method chooser is shown
//     directly (no intermediate card).
//   - Method chooser offers 4 expandable cards (longpress, flick, multitap,
//     replace). "Apply method" + "Next character →" + "Mark for later review"
//     follow MechanismGallery's pattern (mechanism-gallery-progression;
//     "Mark for later review" replaces the old "Skip this character" link —
//     see canGoNext's own doc comment for why). There is no manual "already
//     in layout" card: the auto-detected "already" suggestion records
//     inherited characters. "Mark for later review" is a per-character
//     TOGGLE (surveySessionStore.markedForLaterTouch, authoring metadata
//     only — never the working copy); a marked character stays uncovered for
//     Phase F / export purposes but is no longer "unaccounted for" here.
//   - Positional Back/Next/last-character navigation walks inventory by
//     index; an unaddressed character stays gated (see canGoNext) until it is
//     either configured or marked.
//   - Desktop work (carve removals + Phase C letter placements) IS replayed
//     onto the touch seed (spec 035 R3/R11): the touch layout is derived from
//     scaffoldTouchLayout(startIr) (reseed) or the shipped .keyman-touch-layout
//     (import-adapt), with the locked desktop modifications applied on BOTH
//     paths — see the `mods`/`touchLayoutJson` memos below.
//   - The "already in touch layout" detection seed (`detectionSeedLayout`,
//     powering the auto-detected "already" suggestion and the "already
//     covered" chars in the coverage guard below) is SEED-SOURCE-AWARE
//     (spec 035 contracts/simplification.md): import-adapt walks the shipped
//     layout with desktop mods replayed, reseed walks a fresh scaffold with
//     mods replayed — never the author's own Phase E edits (see
//     `deriveSeedLayout` in buildTouchLayoutJson.ts, and the
//     `detectionSeedLayout` memo below).
//
// RIGHT pane: live phone-mode OSK preview.
//   - useKeyboardArtifact + OSKFrame wiring. Runs exclusively in touch mode.
//   - VFS transform injects the derived touch layout per the spec 035 R11
//     emission matrix (reseed always; import-adapt when mods/edits warrant
//     it); a truly-untouched import-adapt leaves the shipped file verbatim.
//   - "Touch preview" label matches MechanismGallery's "Live preview" label style.
//
// The inline touch-lint panel that surfaced Layer C findings below the
// character cards has been removed; only the FR-008 completion gate remains.
// FR-008 completion gate: `uncoveredTouchChars`/`unaccountedTouchChars` (see
// `layoutForLintAndGate` below) re-run touchCoverage LIVE on every render
// (mechanism-gallery-progression) and disable the Continue control —
// proactively, not just on a click attempt — while any inventory char is
// both uncovered and unmarked.
//
// Single 300 ms debounce contract upheld — no second timer introduced.

import { devLog } from "@keyboard-studio/contracts/dev-log";
import {
  useState,
  useEffect,
  useMemo,
  useCallback,
  useId,
  useRef,
  lazy,
  Suspense,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
} from "react";
import type { I18n } from "@lingui/core";
import { msg, plural } from "@lingui/core/macro";
import { Trans, useLingui } from "@lingui/react/macro";
import { useShallow } from "zustand/react/shallow";
import { resolveMessage } from "../../lib/i18nResolve.ts";
import type {
  TouchAssignment,
  MechanismRef,
  TouchLayoutIR,
  KeyboardIR,
  TouchKeyRuleIndex,
  DiscoveryAxisVector,
  PlacementMap,
  TouchKeyFix,
  TouchKeyFinding,
  TransplantRecord,
} from "@keyboard-studio/contracts";
import {
  toUPlusNotation,
  isDecomposableAccented,
  formatUncoveredTouchMessage,
  computeTouchCoverage,
  buildTouchKeyRuleIndex,
  createKeyOccurrenceCounter,
  isSpacerKeyClass,
} from "@keyboard-studio/contracts";
import type {
  DesktopModifications,
  ModifierToken,
  KeyEditOperation,
  KeyIdRejectionReason,
} from "@keyboard-studio/engine";
import {
  parseTouchLayout,
  touchCoverage,
  resolveTouchLayerId,
  touchLayerForChar,
  enumerateTouchMethodsForChar,
  applyTouchKeycapRemovalsToLayout,
  applyTouchAssignmentsToRawJson,
  applyTouchKeycapRemovalsToRawJson,
  collectCompositionMethod,
  collectLayerCombosInUse,
  comboToTouchLayerId,
  canonicalizeCombo,
  addableTouchLayerTokens,
  optionsForTouchLayerSlot,
  caseCounterpart,
  replayKeyEditOverlay,
  parseTouchKeyAddress,
  resolveKeyAddress,
  touchKeyAddress,
  emitTouchLayout,
  applyKeyEditsToRawJson,
  proposeTouchKeyId,
  groupLayerFamilies,
  keyEditAffectsFamilyParallelism,
  planKeyDeletionRuleRemoval,
  applyKeyDeletionRuleRemoval,
  SEVERANCE_LINE_DESCRIPTOR_ID,
  SEVERANCE_LINE_NO_PHYSICAL_DESCRIPTOR_ID,
  relinkTouchKey,
} from "@keyboard-studio/engine";
import type {
  SeveranceNotice,
  TouchMethodDescriptor,
  TouchKeyIdProposal,
} from "@keyboard-studio/engine";
import { summarizeInventory } from "@keyboard-studio/engine/kmAssist";
import {
  buildTouchLayoutJson,
  deriveSeedLayout,
} from "../../lib/buildTouchLayoutJson.ts";
import {
  appendIdentityChoiceState,
  appendIdentityDecision,
  appendTransplantRecord,
  identityChoiceFingerprint,
  identityDecisionForAddress,
  identityTrackFor,
  mergeSeveranceWithSynthesis,
  mintRecordId,
  planInlineSeverance,
  standingIdentityChoice,
  type InlineSeverancePlan,
} from "../../lib/touchKeyIdentity.ts";
import { TouchKeyIdentityList } from "../../components/TouchKeyIdentityList.tsx";
import { resolveStartTouchJson } from "../../lib/resolveStartTouchJson.ts";
import { isLiveOpen } from "../../lib/openMode.ts";
import { findTouchLayoutPath } from "../../lib/findTouchLayoutPath.ts";
import { readVfsText } from "../../lib/vfsText.ts";
import { useApplyOnOpen } from "../../components/OpenApplyHost.tsx";
import { guardLeave } from "../../stores/unappliedTextStore.ts";
import { buildTouchReseedChange } from "../../lib/openApply/touchReseed.ts";
import { commitTouchEditOnOpen, commitTouchOpOnOpen, groupTouchCommitsOnOpen, installRulesOnOpen } from "./touchOpenCommit.ts";
import { useOpenUndoStore, type TouchKeyRestoreEntry } from "../../stores/openUndoStore.ts";
import { pendingTouchDeletions, putKeysBack } from "../../lib/openApply/touchRestore.ts";
import { TOUCH_STEP_ID } from "../../steps/stepIds.ts";
import { useCharWalkPosition } from "../../hooks/useCharWalkPosition.ts";
import { cursorCharIn } from "../../lib/stepWalk.ts";
import { peekStepCursor } from "../../stores/stepWalkStore.ts";
import {
  formatModifierCombo,
  MODIFIER_TOKEN_LABELS,
} from "../../lib/modifierTokenLabel.ts";
import { deriveDesktopModifications } from "../../lib/deriveDesktopModifications.ts";
import { extractMechanismBaseKey } from "../../lib/extractMechanismBaseKey.ts";
import { lowercaseFirst } from "../../lib/caseOrder.ts";
import { subtractMarked } from "../../lib/accountedForGate.ts";
import {
  shouldEmitTouchLayout,
  resolveTouchSeedSource,
} from "../../lib/touchEmission.ts";
import { useInventoryDiff } from "../../hooks/useInventoryDiff.ts";
import { useLoanwordSet } from "../../hooks/useLoanwordSet.ts";
import {
  usePlacementInventory,
  useTreatmentFilteredChars,
} from "../../hooks/usePlacementInventory.ts";
import { treatmentCreditedMarks } from "../../lib/placementInventory.ts";
import { ErrorText } from "../../ui/index.ts";
import {
  useWorkingCopyStore,
  type BulkAccentGroup,
  type TouchEditorMode,
  type UndoEntry,
  type PendingKeyEditOperation,
} from "../../stores/workingCopyStore.ts";
import {
  buildKeyGridViewModel,
  type KeyGridCellViewModel,
  type KeyGridViewModel,
} from "./keyGrid/keyGridViewModel.ts";
import {
  type KeyGridPlatformTab,
  type KeyGridProvenance,
} from "./keyGrid/KeyGrid.tsx";
import { useGridNav } from "./keyGrid/useGridNav.ts";
import { type TouchKeySpValue } from "./keyGrid/KeyInspector.tsx";
import {
  type KeyPropertyFieldChange,
} from "./keyGrid/KeyPropertyPanel.tsx";
import {
  buildKeyIdentityViewModel,
  type KeyIdentityViewModel,
} from "./keyGrid/keyIdentityViewModel.ts";
import { type AssignPanelCommitResult } from "./keyGrid/AssignPanel.tsx";
import {
  type GestureKind,
  type GestureSelection,
} from "./keyGrid/GesturePanel.tsx";
import {
  useKeyEditGuards,
  type KeyEditInvalidationWarning,
  type KeyEditRejectionNotice,
} from "./keyGrid/useKeyEditGuards.ts";
import {
  touchCoverageByPlatform,
  touchModePlatformLabel,
  type TouchPlatformCoverage,
} from "./touchPlatformCoverage.ts";
// TIKE touch-builder port (slice-spec): the "Code" tab pane. Phase 0 lands
// it as a stub; Phase 2 wires in the Monaco editor. Lazy-loaded so the
// Monaco bundle never lands in the main chunk.
const TouchCodePane = lazy(() =>
  import("./touchBuilder/TouchCodePane.tsx").then((m) => ({
    default: m.TouchCodePane,
  })),
);
// TIKE touch-builder port (slice-spec §3.2): the visual builder pane
// replacing the "By key" tab's old grid/inspector surface. Eager — it
// carries no Monaco weight, unlike the code tab above.
import { TouchBuilderPane } from "./touchBuilder/TouchBuilderPane.tsx";
import type { BuilderPaneDragApi } from "./touchBuilder/TouchBuilderPane.tsx";
import {
  PlacementBar,
} from "./touchBuilder/PlacementModal.tsx";
import { keycapFontFamily } from "./touchBuilder/touchBuilderModel.ts";
import {
  serializePanelDropSpec,
  type TrayDropTarget,
} from "./touchBuilder/placementOps.ts";
import {
  useKeyCommands,
  buildAddKeyAfterOutcome,
  type AddKeyAfterOutcome,
  type KeyGridCommandMenuAnchor,
} from "./keyGrid/useKeyCommands.ts";
import {
  computeProposedRemoveOutcome,
  type RemoveKeyDialogConfirmResult,
} from "./keyGrid/RemoveKeyDialog.tsx";
import { type RenameDialogConfirmResult } from "./keyGrid/RenameDialog.tsx";
import {
  enumerateFamilyApplyTargets,
  isFamilyApplicableOp,
  type FamilyApplyOp,
} from "./keyGrid/FamilyApplyDialog.tsx";
import { FindPanel, type FindPanelResult } from "./keyGrid/FindPanel.tsx";
import { useModeContextCarry } from "./keyGrid/useModeContextCarry.ts";
import { useSurveySessionStore } from "../../stores/surveySessionStore.ts";
import { selectTouchSeedSource, useDecisionStore } from "../../stores/decisionStore.ts";
import { useBareMarkAllowedByMark } from "../../hooks/useBareMarkAllowedByMark.ts";
import { collateInventory, loanwordsLast } from "../../survey/collation.ts";
import { nfcDedup } from "../../survey/charNormUtils.ts";
import {
  promoteOnManualEdit,
  casePairTouchTarget,
  type TouchLayerId,
} from "./touchBehavior.ts";
import {
  useCasePairCompanion,
  type CasePairProposalInput,
} from "./casePairCompanion.ts";
import { CasePairProposalBanner } from "./CasePairProposalBanner.tsx";
import {
  siblingAccentPlacements,
  isGatedAccentCompositionCandidate,
  type SiblingAccentPlacement,
} from "./siblingAccents.ts";
import {
  SiblingAccentProposalBanner,
  type SiblingAccentProposal,
} from "./SiblingAccentProposalBanner.tsx";
import { displayChar } from "../../lib/irToCarveNodes.ts";
import {
  appendNotDeletableSuffix,
  composeTouchMethodLabel,
  touchMethodNonDeletableReason,
  composeContributorLabel,
  compositionTooltip,
} from "./existingMethodLabels.ts";
import { useKeyboardArtifact } from "../../hooks/useKeyboardArtifact.ts";
import type { ScaffoldSpec } from "../../hooks/useKeyboardArtifact.ts";
import { useIsNarrow } from "../../hooks/useViewport.ts";
import { useWorkingCopyTransform } from "../../hooks/useWorkingCopyTransform.ts";
import { useTouchKeyDiagnostics } from "../../hooks/useValidatorFindings.ts";
import { GalleryPreviewPane } from "./PreviewPane.tsx";
import { KeyPickerField } from "./KeyPickerField.tsx";
import { GalleryIntroSplash } from "./IntroSplash.tsx";
import { PublishStepNav } from "../../hooks/usePublishStepNav.ts";
import type { StepNavSpec } from "../../stores/stepNavStore.ts";
import { visuallyHidden } from "../../survey/surveyStyles.ts";
import { usePositionalCharNav, nearestSurvivingChar, indexOfChar } from "./usePositionalCharNav.ts";
import { useCharCycleKeys } from "./useCharCycleKeys.ts";
import { AssignLoopShell } from "./AssignLoopShell.tsx";
import { CharScrollStrip } from "./parts/CharScrollStrip.tsx";
import { getProducerBadge, allCharsCovered } from "./parts/charMechanisms.ts";
import { UsesSequencesCard } from "./parts/UsesSequencesCard.tsx";
import { GalleryEmptyState } from "./parts/GalleryEmptyState.tsx";
import { GalleryCardApplyRow } from "./parts/GalleryCardApplyRow.tsx";
import { MethodCard } from "./parts/MethodCard.tsx";
import { ProposalCard } from "./parts/ProposalCard.tsx";
import {
  RemovableChipRow,
  HoverDangerChip,
  NonDeletableMethodChip,
  GREEN_CHIP_BG,
  GREEN_CHIP_BORDER,
  GREEN_CHIP_TEXT,
} from "./parts/RemovableChipRow.tsx";
import { SelectMenu, type SelectMenuOption } from "../../ui/SelectMenu.tsx";
import { KEY_OPTIONS } from "../../lib/keyOptions.ts";
import { stripVkeyPrefix } from "../../lib/keyLabel.ts";
import {
  resolveKeyPickerSelection,
  resolvedVkeyOf,
} from "../../lib/charInput.ts";
import {
  BORDER,
  ACCENT,
  TEXT_DIM,
  TEXT_MAIN,
  FONT,
  BG_CARD,
  galleryGhostBtn as ghostBtn,
  gallerySelectMenuStyle,
  galleryConfigStyle as configStyle,
} from "../../lib/galleryTheme.ts";
// T118 — the rejection banner's border. `galleryTheme.ts` has no error token of
// its own; `ui/theme.ts` is where the E/W/I severity palette lives, and this is
// the same token KeyGridCell/KeyInspector already use for an error severity.
import { ERROR_RED } from "../../ui/theme.ts";

const selectStyle: CSSProperties = gallerySelectMenuStyle(160);

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** The empty/no-op DesktopModifications — the mods memo's fallback when startIr is null. */
const EMPTY_MODS: DesktopModifications = { removals: [], placements: [] };

/**
 * Stable empty `TouchLayoutIR` — `useKeyEditGuards` (T088) takes a required
 * `layout`, but `effectiveKeyModeLayout` is `null` before the base keyboard
 * has loaded. Hooks cannot be called conditionally, so this is the same
 * "stable fallback so a hook always has a valid argument" idiom
 * `emptyKeyGridViewModel` already uses for `useGridNav` below.
 */
const EMPTY_TOUCH_LAYOUT: TouchLayoutIR = { platforms: [], nodeIds: [] };

/**
 * Stable empty `TouchKeyRuleIndex` — the same "hooks cannot be called
 * conditionally" idiom as `EMPTY_TOUCH_LAYOUT` above, for `useModeContextCarry`
 * (T013/T014), which takes a required `ruleIndex` but `keyModeRuleIndex` is
 * `undefined` before the working IR has loaded.
 */
const EMPTY_TOUCH_RULE_INDEX: TouchKeyRuleIndex = {
  byId: new Map(),
  spellings: new Map(),
  producingIds: new Set(),
  opaqueFragmentCount: 0,
};

/**
 * Whether a touch layer id carries a casing component (FR-013) — `"shift"`
 * or `"caps"` — and therefore implies an uppercase keycap. Layer ids are
 * hyphen-joined components (`comboToTouchLayerId`'s vocabulary, e.g.
 * `"rightalt-shift"`, `"shift-ctrl-alt"`); this matches whole components,
 * not substrings, so `"ncaps"` (a real, non-casing layer id) is never
 * mistaken for a `"caps"` component. Exported so the component-vs-substring
 * distinction is independently testable — every real vkey id is already
 * all-uppercase, so testing only through {@link baseKeyShortLabel}'s output
 * cannot distinguish a correct component match from an accidental substring
 * match (both produce the same uppercase letter for a real key id).
 */
export function isCasingBearingTouchLayer(layer: TouchLayerId): boolean {
  const components = layer.split("-");
  return components.includes("shift") || components.includes("caps");
}

/**
 * Strip the `K_` prefix from a key id for user-facing display, casing the
 * result to match the layer it targets (FR-013). A vkey name carries no case
 * of its own — `K_A` names *the* A key — so a placement's displayed keycap
 * must derive its case from `layer`, not from the vkey spelling.
 *
 * A layer id with no `shift` or `caps` component (`alt`, `ctrl`, `rightalt`,
 * `rightctrl`, `leftctrl`, `ncaps`) is out of scope for this amendment
 * (FR-013) and keeps rendering the raw uppercase vkey letter, unchanged from
 * today.
 */
export function baseKeyShortLabel(keyId: string, layer: TouchLayerId): string {
  const short = stripVkeyPrefix(keyId);
  if (layer === "default") return short.toLowerCase();
  if (isCasingBearingTouchLayer(layer)) return short.toUpperCase();
  return short;
}

/** Composite lookup key for a bulk-group member: the sibling character plus
 *  the host key it was placed on. One helper feeds both the built set and the
 *  chip-row membership test so their separators can never drift apart. */
function bulkMemberKey(char: string, baseKey: string): string {
  return `${char} ${baseKey}`;
}

/** Direction code to arrow character. */
function dirArrow(dir: string): string {
  if (dir === "n") return "↑"; // up
  if (dir === "s") return "↓"; // down
  if (dir === "e") return "→"; // right
  if (dir === "w") return "←"; // left
  return dir;
}

// ---------------------------------------------------------------------------
// Key mode (spec 063 T072/T073/T075) — shared helpers
// ---------------------------------------------------------------------------

/**
 * `K_SPACE` is the one established scaffold convention
 * (`scaffoldTouchLayout.ts`'s `buildLetterKey`/row builders) that legitimately
 * carries no `text`/`output` of its own and does not use the asterisk
 * convention every other functional key (`*Shift*`, `*BkSp*`, `*Enter*`, …)
 * uses — the space bar's output is a KMW base-keystroke identity, not
 * something a `.kmn` rule or a scaffolded `output` field ever states. Excluded
 * by id rather than by the asterisk check below, which does not apply to it.
 */
const KEY_MODE_NON_LETTER_ALLOWLIST = new Set(["K_SPACE"]);

/**
 * A cell counts as "no reachable output" (FR-036, FR-036d) when it is not a
 * non-interactive spacer/blank (`isSpacerKeyClass`), not a functional keycap
 * (the established `*Shift*`/`*BkSp*`/… asterisk convention `touch-
 * coverage.ts`'s own `collectKeyChars` push() already excludes on), not the
 * one allow-listed space-bar id above, AND `producedChars` — the SAME
 * single-source production semantics `keyGridViewModel.ts` derives and the
 * grid itself renders from — is empty. Reusing that exact field (rather than
 * re-deriving "does this key produce anything") is what keeps this predicate
 * and the grid's own display from ever disagreeing.
 */
function isNoOutputLetterCell(cell: KeyGridCellViewModel): boolean {
  if (isSpacerKeyClass(cell.sp)) return false;
  if (cell.keycap.startsWith("*")) return false;
  if (KEY_MODE_NON_LETTER_ALLOWLIST.has(cell.id)) return false;
  return cell.producedChars.length === 0;
}

/**
 * Structured description of what the top of the shared `undoStack` (spec 063
 * FR-036g — ONE chronological stack across both touch-step modes) is about to
 * undo. Deliberately data-only (no localized strings): the caller builds the
 * actual accessible label via `t()` calls in its own `useLingui()` scope (see
 * `touchMechanismLabel`'s doc comment on why a helper cannot own that part).
 *
 * `null` when the stack is empty, or (for a `'k'` entry) when the referenced
 * op has already been evicted from `keyEditOps` — an ordinary "nothing to
 * describe" outcome, never a crash (matches `parseTouchKeyAddress`'s own
 * never-throw convention).
 */
export type UndoTargetDescription =
  | { kind: "node"; id: string }
  | { kind: "item"; id: string }
  | { kind: "touchKey"; keyId: string }
  | { kind: "batch"; count: number }
  | { kind: "keyEdit"; keyId: string; opKind: KeyEditOperation["kind"] }
  | { kind: "keyEditBatch"; count: number }
  | null;

export function describeUndoTarget(
  entry: UndoEntry | undefined,
  keyEditOps: readonly KeyEditOperation[],
): UndoTargetDescription {
  if (entry === undefined) return null;
  switch (entry.k) {
    case "n":
      return { kind: "node", id: entry.id };
    case "i":
      return { kind: "item", id: entry.id };
    case "batch":
      return { kind: "batch", count: entry.nodeIds.length + entry.itemIds.length };
    case "t": {
      const parts = parseTouchKeyAddress(entry.id);
      return { kind: "touchKey", keyId: parts?.keyId ?? entry.id };
    }
    case "k": {
      const op = keyEditOps.find((o) => o.seq === entry.seq);
      if (op === undefined) return null;
      const parts = parseTouchKeyAddress(op.address);
      return { kind: "keyEdit", keyId: parts?.keyId ?? op.address, opKind: op.kind };
    }
    case "kb": {
      // Code-tab batch (TIKE touch-builder port): one Apply = one undo
      // step. Null when the batch's ops were removed out from under the
      // entry (mirrors the 'k' branch's never-crash convention).
      const ops = entry.seqs.map((seq) => keyEditOps.find((o) => o.seq === seq));
      if (ops.some((op) => op === undefined)) return null;
      return { kind: "keyEditBatch", count: entry.seqs.length };
    }
    default:
      return null;
  }
}

/** Produce a human-readable label for a single configured mechanism chip.
 * Takes an optional i18n + resolves via msg()/resolveMessage() rather than a
 * bare `t` parameter — Lingui's macro tracks the specific binding introduced
 * by useLingui(), so a re-bound `t` parameter is a distinct binding the
 * extractor does not follow (see resolveMessage in lib/i18nResolve.ts). */
function touchMechanismLabel(
  target: string,
  m: MechanismRef,
  i18n?: I18n,
): string {
  const patternId = m.patternId;
  const sv = m.slotValues ?? {};
  // resolveTouchLayerId, not a hand-rolled `?? "default"` — the absent-layer
  // rule lives in one place (touchLayer.ts), the same helper
  // normalizeTouchSlots already uses.
  const hkShort = sv["hostKey"]
    ? baseKeyShortLabel(sv["hostKey"], resolveTouchLayerId(sv))
    : "";
  if (patternId === "touch_inherited") {
    return `${target} · ${resolveMessage(i18n, msg({ id: "editor.assignLoop.touch.mechanismLabel.inherited", message: "inherited" }))}`;
  }
  if (patternId === "longpress_alternates") {
    return `${target} · ${resolveMessage(i18n, msg({ id: "editor.assignLoop.touch.mechanismLabel.longpress", message: "long-press" }))} ${hkShort}`;
  }
  if (patternId === "flick_gestures") {
    const dir = sv["direction"] ?? "";
    return `${target} · ${resolveMessage(i18n, msg({ id: "editor.assignLoop.touch.mechanismLabel.flick", message: "flick" }))} ${hkShort} ${dirArrow(dir)}`.trimEnd();
  }
  if (patternId === "multitap") {
    return `${target} · ${resolveMessage(i18n, msg({ id: "editor.assignLoop.touch.mechanismLabel.multitap", message: "multitap" }))} ${hkShort}`;
  }
  if (patternId === "touch_key_replace") {
    return `${target} · ${resolveMessage(i18n, msg({ id: "editor.assignLoop.touch.mechanismLabel.replace", message: "replace" }))} ${hkShort}`;
  }
  return target;
}


// ghostBtn and configStyle are imported
// (aliased) from ../../lib/galleryTheme.ts — shared byte-for-byte with
// MechanismGallery.tsx rather than redefined here. The card shell itself
// now lives in parts/MethodCard.tsx. The page-level wrapper
// style (pageStyle) is no longer imported directly here — it's used via
// GalleryEmptyState.tsx (the no-inventory guard) rather than inline.

// ---------------------------------------------------------------------------
// Touch method type
// ---------------------------------------------------------------------------

// Selectable methods in the chooser. `touch_inherited` is intentionally NOT a
// chooser option — a character already reachable on the seed layout is shown
// read-only via the "Existing methods" section and needs no click to keep;
// nothing is recorded for it. The pattern-apply engine still understands the
// touch_inherited patternId for a draft persisted from a prior build of this
// gallery, before the read-only display replaced the accept-to-record
// suggestion card.
export type TouchMethod =
  | "touch_key_replace"
  | "longpress_alternates"
  | "flick_gestures"
  | "multitap";

// ---------------------------------------------------------------------------
// buildTouchMechanismRef — pure mechanism builder (exported for direct unit
// testing of the resolved-vkey invariant below).
//
// Always writes the RESOLVED physical key into slotValues.hostKey (the pattern slot name) — never the
// raw "__custom__" sentinel or unresolved typed text. Returns null when
// `resolvedBaseKey` is null, so the invariant is enforced HERE rather than
// solely by the canApply gate at the call site (see TouchGallery's
// buildMechanismRef closure and handleApply below, which mirror
// MechanismGallery's `if (resolvedSwapVkey === null) return;` style).
// ---------------------------------------------------------------------------

/**
 * Seed the touch layer builder's slot state for `char` (requirement 6,
 * defaults-first). `touchLayerForChar` only ever returns `"default"` or
 * `"shift"`, so the inverse is trivial — no general
 * touch-layer-id-to-combo helper exists (`comboToTouchLayerId` has no
 * exported inverse), and building one for these two cases would be
 * over-general: `"default"` is the empty combo (zero slots — the builder
 * renders no rows, matching the pre-builder single-select's "Base" default),
 * `"shift"` is the single-token `["SHIFT"]` combo.
 */
function seedLayerTokensForChar(char: string | null): (ModifierToken | "")[] {
  if (char === null) return [];
  return touchLayerForChar(char) === "shift" ? ["SHIFT"] : [];
}

/**
 * Corpus longpress-host TIE-BREAKER (placement-priors v2's `PlacementMap.touch`
 * field — see `packages/engine/src/placement/touch-mining.ts`). Consulted by
 * the suggestion memo ONLY when the NFD-decomposition path finds nothing —
 * NFD stays authoritative; the corpus host is convenience/fallback data, not
 * a competing signal. Returns the best-attested (highest `priorCount`) host's
 * vkey, or `null` when `placementMap` is absent, carries no `touch` data, or
 * has no entry for `char`'s codepoint.
 *
 * Deliberately does not filter on `layerClass` — the caller only needs a host
 * vkey to hang a longpress off of; which of the corpus keyboards' layers that
 * host lived on is not meaningful to a longpress-alternates suggestion on
 * THIS keyboard's layout.
 */
function touchCorpusFallbackBaseKey(
  char: string,
  placementMap: PlacementMap | undefined,
): string | null {
  if (placementMap?.touch === undefined) return null;
  const codepoint = toUPlusNotation(char);
  const entry = placementMap.touch.find((e) => e.codepoint === codepoint);
  const best = entry?.hosts[0];
  return best !== undefined ? best.vkey : null;
}

/**
 * Slot values with an absent `layer` filled in as `"default"`.
 *
 * Both appliers treat an absent `layer` as `"default"`, and equality here has
 * to agree or the compatibility guarantee leaks: a ref stored in a draft
 * BEFORE the `layer` slot existed carries `{baseKey, char}`, while a freshly
 * built one carries `{baseKey, char, layer: "default"}`. Comparing raw key
 * sets would call those distinct and duplicate the chip on every revisit.
 * `{K_A, á, default}` vs `{K_A, Á, shift}` stay correctly distinct.
 */
function normalizeTouchSlots(
  slots: Record<string, string> | undefined,
): Record<string, string> {
  const base = slots ?? {};
  // Only mechanisms that actually carry a host key participate in layer
  // targeting; `touch_inherited` has no slotValues at all and must not gain
  // a phantom one.
  if (base["hostKey"] === undefined) return base;
  return base["layer"] === undefined
    ? { ...base, layer: resolveTouchLayerId(base) }
    : base;
}

export function buildTouchMechanismRef(
  method: TouchMethod,
  resolvedBaseKey: string | null,
  flickDirection: string,
  char: string,
  // Explicit touch-layer target for the layer combo builder (spec: "a layer
  // option just like the desktop does" — see `TouchMethodChooser`'s
  // `touchLayer` prop), now shared by all four methods. Absent (or "") falls
  // back to the case-derived default below, so a caller that doesn't pass it
  // (e.g. a pre-picker unit test) is byte-identical.
  explicitLayer?: string,
): MechanismRef | null {
  if (resolvedBaseKey === null) return null;
  const hk = resolvedBaseKey;
  // An absent `layer` means "default" to both appliers, but writing it
  // explicitly is what makes `{K_A, á, default}` and `{K_A, Á, shift}` two
  // distinct refs under mechanismRefEquals — which is exactly the distinction
  // a case pair needs.
  const layer =
    explicitLayer !== undefined && explicitLayer !== ""
      ? explicitLayer
      : touchLayerForChar(char);
  if (method === "longpress_alternates") {
    return {
      patternId: "longpress_alternates",
      slotValues: { hostKey: hk, char, layer },
    };
  }
  if (method === "flick_gestures") {
    return {
      patternId: "flick_gestures",
      slotValues: { hostKey: hk, direction: flickDirection, char, layer },
    };
  }
  if (method === "touch_key_replace") {
    return {
      patternId: "touch_key_replace",
      slotValues: { hostKey: hk, char, layer },
    };
  }
  // multitap
  return { patternId: "multitap", slotValues: { hostKey: hk, char, layer } };
}

// ---------------------------------------------------------------------------
// TouchMethodChooser — 4 expandable cards
// ---------------------------------------------------------------------------

interface TouchMethodChooserProps {
  currentChar: string;
  method: TouchMethod;
  onMethodChange: (m: TouchMethod) => void;
  baseKey: string;
  onBaseKeyChange: (v: string) => void;
  baseKeyCustomChar: string;
  onBaseKeyCustomCharChange: (v: string) => void;
  flickDirection: string;
  onFlickDirectionChange: (v: string) => void;
  /**
   * Touch-layer COMBO BUILDER state, shared by all four methods (#1
   * longpress, #2 flick, #3 multitap, #4 replace) — a stack of modifier
   * slots modeled on MechanismGallery's merged "Assign to a key" card's S-08
   * layer-combo picker (add/remove buttons, one dropdown per slot). Unlike
   * that picker's free/constructible pool, this builder may only assemble a combination
   * `validLayerCombos` (the desktop keyboard's own combos, from
   * `collectLayerCombosInUse`) already contains — see
   * `addableTouchLayerTokens`. An empty array is the base/default layer,
   * always valid.
   */
  layerTokens: (ModifierToken | "")[];
  onLayerTokenChange: (index: number, value: string) => void;
  onAddLayerSlot: () => void;
  onRemoveLayerSlot: (index: number) => void;
  /** The desktop keyboard's own combos — the builder's hard constraint pool. */
  validLayerCombos: ModifierToken[][];
  /** Whether the assembled combo (or the always-valid empty/base combo) is
   * currently a member of `validLayerCombos` — surfaced as an inline note
   * when false (a partial combo under construction); the parent gates Apply
   * on this via `canApply`. */
  layerComboValid: boolean;
  /** Human-friendly label for the currently assembled combo (e.g.
   * "Shift+RAlt", or "Base" for the empty combo) — see
   * `touchLayerComboLabel`. Shown as a preview line below the builder. */
  layerPreviewLabel: string;
  /** Gates the per-card Apply row below — see `canApply`'s own doc comment
   * at its definition site. */
  canApply: boolean;
  /** Commits the currently-open card's assignment — see `handleApply`. */
  onApply: () => void;
}

/**
 * Apply control for the open touch-method card — top-right of its header, on
 * the same line as the card's title. Both this and MechanismGallery's
 * `CardApplyRow` now delegate to the shared `GalleryCardApplyRow`: replaces
 * the single shared "Apply method" button that used to sit below all four
 * cards (Sequences card, then Apply + Mark row) with one control rendered
 * only inside the currently-open card's header, so exactly one Apply is
 * ever on screen and "which touch method does this commit?" stops being
 * ambiguous.
 *
 * Keeps the replaced button's `touch.applyMethodAriaLabel` /
 * `applyMethodButton` message ids verbatim — same accessible name, same
 * catalog keys, so screen readers, the en/fr catalogs, and every test that
 * queries this control by accessible name are unaffected by the move. This
 * wrapper's only job is computing that aria-label with its own static
 * message id, since the lingui `t` macro requires that id to be a literal,
 * not a variable — that's why the shared component itself takes a
 * ready-made `ariaLabel` string rather than a `currentChar`.
 */
function TouchCardApplyRow({
  currentChar,
  canApply,
  onApply,
  testId,
}: {
  currentChar: string;
  canApply: boolean;
  onApply: () => void;
  /** Per-method testid so a test can assert WHICH card holds the Apply. */
  testId: string;
}) {
  const { t } = useLingui();
  return (
    <GalleryCardApplyRow
      ariaLabel={t({
        id: "editor.assignLoop.touch.applyMethodAriaLabel",
        message: `Apply touch method for ${{ notation: toUPlusNotation(currentChar) }} ${{ char: currentChar }}`,
      })}
      canApply={canApply}
      onApply={onApply}
      testId={testId}
    />
  );
}

/**
 * Human-friendly label for a canonicalized modifier combo, e.g. "Shift+RAlt".
 * The empty combo is the desktop keyboard's base/default layer.
 *
 * The per-token label table (`MODIFIER_TOKEN_LABELS`) and the "+"-joined
 * formatting are shared with MechanismGallery's S-08 covered-chip badge via
 * `../../lib/modifierTokenLabel.ts` — only the "Base" fallback for the empty
 * combo stays local (TouchGallery's own synthetic base option).
 */
function touchLayerComboLabel(
  combo: readonly ModifierToken[],
  i18n?: I18n,
): string {
  if (combo.length === 0) {
    return resolveMessage(
      i18n,
      msg({ id: "editor.assignLoop.touch.layerBase", message: "Base" }),
    );
  }
  return formatModifierCombo(combo);
}

// ---------------------------------------------------------------------------
// Touch layer combo builder — a stack of modifier slots (mirrors the
// merged "Assign to a key" card's raltTokens/optionsForRaltSlot/
// MAX_RALT_SLOTS in MechanismGallery), but HARD-CONSTRAINED to combinations
// the desktop keyboard actually uses (collectLayerCombosInUse's report —
// "D" below) rather than that card's free/constructible per-family pool
// (computeModifierPool). The
// author may only assemble a combo the desktop already defines; there is no
// path to constructing a combo the desktop doesn't have.
// ---------------------------------------------------------------------------

// A combo draws at most one token from each of the four mutually-exclusive
// modifier families (SHIFT; ctrl: CTRL/RCTRL/LCTRL; alt: ALT/RALT/LALT; caps:
// CAPS/NCAPS — see MODIFIER_EXCLUSIONS), so no combo `collectLayerCombosInUse`
// can ever report exceeds 4 tokens. Same structural bound as
// MechanismGallery's S-08 `MAX_RALT_SLOTS` — a fixed property of the
// modifier vocabulary, not re-derived per keyboard.
const MAX_TOUCH_LAYER_SLOTS = 4;

// `addableTouchLayerTokens`/`optionsForTouchLayerSlot` — the combo-
// reachability constraint this builder is HARD-CONSTRAINED by — are pure
// combinatorics over `ModifierToken`/`MODIFIER_EXCLUSIONS`, not view logic,
// so they live in the engine beside `MODIFIER_EXCLUSIONS`/
// `collectLayerCombosInUse`/`canonicalizeCombo` (see
// `engine/src/pattern-apply/modifierCombos.ts`) and are imported from
// `@keyboard-studio/engine` above, same as those other three.

const layerSlotRemoveBtnStyle: CSSProperties = {
  background: "transparent",
  border: `1px solid ${BORDER}`,
  borderRadius: 4,
  color: TEXT_DIM,
  fontSize: 12,
  padding: "2px 8px",
  cursor: "pointer",
  fontFamily: FONT,
};

const layerAddBtnStyle: CSSProperties = {
  alignSelf: "flex-start",
  background: "transparent",
  border: `1px solid ${BORDER}`,
  borderRadius: 4,
  color: TEXT_DIM,
  fontSize: 12,
  padding: "2px 10px",
  cursor: "pointer",
  fontFamily: FONT,
};

interface TouchLayerBuilderProps {
  layerTokens: (ModifierToken | "")[];
  onLayerTokenChange: (index: number, value: string) => void;
  onAddLayerSlot: () => void;
  onRemoveLayerSlot: (index: number) => void;
  validLayerCombos: ModifierToken[][];
  layerComboValid: boolean;
  /** 1-based slot number -> aria-label; lets long-press/flick keep distinct
   * per-card labels (matching the existing per-card baseKey aria-label
   * convention) even though only one card's builder renders at a time. */
  slotAriaLabel: (n: number) => string;
  removeAriaLabel: (n: number) => string;
  addAriaLabel: string;
  selectPlaceholder: string;
  addButtonLabel: string;
  notYetValidNote: string;
}

/**
 * The add/remove modifier-slot stack shared by all four touch methods'
 * layer builder — one `SelectMenu` per slot (options constrained by
 * `optionsForTouchLayerSlot`), a remove button per slot (every slot is
 * removable, including the last — an empty stack is the valid base/default
 * layer, unlike S-08's `raltTokens`, which must always keep at least one
 * slot), and an add button shown only while `addableTouchLayerTokens` still
 * has room to extend the current selection toward a combo in
 * `validLayerCombos`.
 */
function TouchLayerBuilder({
  layerTokens,
  onLayerTokenChange,
  onAddLayerSlot,
  onRemoveLayerSlot,
  validLayerCombos,
  layerComboValid,
  slotAriaLabel,
  removeAriaLabel,
  addAriaLabel,
  selectPlaceholder,
  addButtonLabel,
  notYetValidNote,
}: TouchLayerBuilderProps) {
  const filledLayerTokens = layerTokens.filter(
    (tok): tok is ModifierToken => tok !== "",
  );
  const layerAllFilled =
    layerTokens.length === 0 ||
    filledLayerTokens.length === layerTokens.length;
  const layerHasRoomToAdd =
    layerTokens.length < MAX_TOUCH_LAYER_SLOTS &&
    layerAllFilled &&
    addableTouchLayerTokens(new Set(filledLayerTokens), validLayerCombos)
      .length > 0;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
      {layerTokens.map((token, index) => {
        const options = optionsForTouchLayerSlot(
          validLayerCombos,
          layerTokens,
          index,
        );
        const slotOptions: SelectMenuOption[] = [
          { value: "", label: selectPlaceholder },
          ...options.map((o) => ({
            value: o,
            label: MODIFIER_TOKEN_LABELS[o] ?? o,
          })),
        ];
        return (
          // key={index} intentionally kept: a layer-token slot's identity IS
          // its position (onLayerTokenChange/onRemoveLayerSlot both address
          // slots by index, and two slots can hold the identical value, e.g.
          // two empty "" slots) — not the array-index anti-pattern this
          // sweep otherwise targets. Same reasoning as MechanismGallery's
          // raltTokens.map.
          <div
            key={index}
            style={{ display: "flex", alignItems: "center", gap: 6 }}
          >
            <SelectMenu
              value={token}
              onChange={(v) => onLayerTokenChange(index, v)}
              ariaLabel={slotAriaLabel(index + 1)}
              options={slotOptions}
              style={selectStyle}
            />
            <button
              type="button"
              aria-label={removeAriaLabel(index + 1)}
              onClick={() => onRemoveLayerSlot(index)}
              style={layerSlotRemoveBtnStyle}
            >
              &times;
            </button>
          </div>
        );
      })}
      {layerHasRoomToAdd && (
        <button
          type="button"
          aria-label={addAriaLabel}
          onClick={onAddLayerSlot}
          style={layerAddBtnStyle}
        >
          {addButtonLabel}
        </button>
      )}
      {!layerComboValid && (
        <p
          role="status"
          style={{ margin: 0, fontSize: 11, color: "var(--app-warning-text)", fontFamily: FONT }}
        >
          {notYetValidNote}
        </p>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// TouchLayerBuilderSection — the "Layer:" heading + TouchLayerBuilder +
// "Resulting layer" preview block shared by all four method cards (longpress/
// flick/multitap/replace) in TouchMethodChooser below. The four cards were
// previously near-identical ~55-line copies of this block, differing only in
// the method slug baked into the heading id, the three per-method aria-label
// message ids, and the human method label — collapsed here to one
// parameterized component keyed by `method`.
// ---------------------------------------------------------------------------

/** Per-method slug (used in element ids) + human label (for reference/
 * documentation alongside the slug — the aria-label message TEXT itself
 * stays a literal per-method string below, not built from this label, so the
 * Lingui extractor keeps seeing stable, literal `t({id, message})` ids). */
const METHOD_META: Record<TouchMethod, { slug: string; label: string }> = {
  longpress_alternates: { slug: "longpress", label: "long-press" },
  flick_gestures: { slug: "flick", label: "flick" },
  multitap: { slug: "multitap", label: "multitap" },
  touch_key_replace: { slug: "replace", label: "replace" },
};

interface TouchLayerBuilderSectionProps {
  method: TouchMethod;
  layerTokens: (ModifierToken | "")[];
  onLayerTokenChange: (index: number, value: string) => void;
  onAddLayerSlot: () => void;
  onRemoveLayerSlot: (index: number) => void;
  validLayerCombos: ModifierToken[][];
  layerComboValid: boolean;
  selectPlaceholder: string;
  addButtonLabel: string;
  notYetValidNote: string;
  layerPreviewLabel: string;
}

/**
 * Renders the `role="group"` wrapper (`aria-labelledby` -> the per-method
 * heading id), the "Layer:" heading, the shared `TouchLayerBuilder`, and the
 * "Resulting layer" preview paragraph — byte-identical across all four method
 * cards except for the method-scoped heading id and aria-label ids/messages
 * below. Calls its own `useLingui()` (rather than accepting a `t` prop) so
 * the per-method `t({id, message})` calls below stay traceable to a
 * same-scope `useLingui()` binding for Lingui's macro extractor — a `t`
 * passed in as a parameter is a distinct binding the extractor does not
 * follow (see `touchMechanismLabel`'s note on the same constraint).
 */
function TouchLayerBuilderSection({
  method,
  layerTokens,
  onLayerTokenChange,
  onAddLayerSlot,
  onRemoveLayerSlot,
  validLayerCombos,
  layerComboValid,
  selectPlaceholder,
  addButtonLabel,
  notYetValidNote,
  layerPreviewLabel,
}: TouchLayerBuilderSectionProps) {
  const { t } = useLingui();
  const { slug } = METHOD_META[method];
  const headingId = `touch-layer-builder-heading-${slug}`;

  let slotAriaLabel: (n: number) => string;
  let removeAriaLabel: (n: number) => string;
  let addAriaLabel: string;

  switch (method) {
    case "longpress_alternates":
      slotAriaLabel = (n) =>
        t({
          id: "editor.assignLoop.touch.longpress.layerSlotAriaLabel",
          message: `Touch layer ${{ n }} for long-press`,
        });
      removeAriaLabel = (n) =>
        t({
          id: "editor.assignLoop.touch.longpress.removeLayerAriaLabel",
          message: `Remove touch layer ${{ n }} for long-press`,
        });
      addAriaLabel = t({
        id: "editor.assignLoop.touch.longpress.addLayerAriaLabel",
        message: "Add another touch layer for long-press",
      });
      break;
    case "flick_gestures":
      slotAriaLabel = (n) =>
        t({
          id: "editor.assignLoop.touch.flick.layerSlotAriaLabel",
          message: `Touch layer ${{ n }} for flick`,
        });
      removeAriaLabel = (n) =>
        t({
          id: "editor.assignLoop.touch.flick.removeLayerAriaLabel",
          message: `Remove touch layer ${{ n }} for flick`,
        });
      addAriaLabel = t({
        id: "editor.assignLoop.touch.flick.addLayerAriaLabel",
        message: "Add another touch layer for flick",
      });
      break;
    case "multitap":
      slotAriaLabel = (n) =>
        t({
          id: "editor.assignLoop.touch.multitap.layerSlotAriaLabel",
          message: `Touch layer ${{ n }} for multitap`,
        });
      removeAriaLabel = (n) =>
        t({
          id: "editor.assignLoop.touch.multitap.removeLayerAriaLabel",
          message: `Remove touch layer ${{ n }} for multitap`,
        });
      addAriaLabel = t({
        id: "editor.assignLoop.touch.multitap.addLayerAriaLabel",
        message: "Add another touch layer for multitap",
      });
      break;
    case "touch_key_replace":
      slotAriaLabel = (n) =>
        t({
          id: "editor.assignLoop.touch.replace.layerSlotAriaLabel",
          message: `Touch layer ${{ n }} for replace`,
        });
      removeAriaLabel = (n) =>
        t({
          id: "editor.assignLoop.touch.replace.removeLayerAriaLabel",
          message: `Remove touch layer ${{ n }} for replace`,
        });
      addAriaLabel = t({
        id: "editor.assignLoop.touch.replace.addLayerAriaLabel",
        message: "Add another touch layer for replace",
      });
      break;
  }

  return (
    <div
      role="group"
      aria-labelledby={headingId}
      style={{ display: "flex", flexDirection: "column", gap: 6 }}
    >
      <span id={headingId} style={{ fontSize: 12, color: TEXT_DIM, fontFamily: FONT }}>
        <Trans id="editor.assignLoop.touch.layerLabel">Layer:</Trans>
      </span>
      <TouchLayerBuilder
        layerTokens={layerTokens}
        onLayerTokenChange={onLayerTokenChange}
        onAddLayerSlot={onAddLayerSlot}
        onRemoveLayerSlot={onRemoveLayerSlot}
        validLayerCombos={validLayerCombos}
        layerComboValid={layerComboValid}
        slotAriaLabel={slotAriaLabel}
        removeAriaLabel={removeAriaLabel}
        addAriaLabel={addAriaLabel}
        selectPlaceholder={selectPlaceholder}
        addButtonLabel={addButtonLabel}
        notYetValidNote={notYetValidNote}
      />
      <p style={{ margin: 0, fontSize: 11, color: TEXT_DIM, fontFamily: FONT }}>
        <Trans id="editor.assignLoop.touch.layerResultPreview">
          Resulting layer: {layerPreviewLabel}
        </Trans>
      </p>
    </div>
  );
}

// Chrome (option labels); built per-render via the optional-i18n +
// msg()/resolveMessage() pattern (see lib/i18nResolve.ts) rather than
// a bare `t` parameter — Lingui's macro tracks the specific binding
// introduced by useLingui(), so a re-bound `t` parameter is a distinct
// binding the extractor does not follow.
function buildFlickDirections(
  i18n?: I18n,
): ReadonlyArray<{ value: string; label: string }> {
  return [
    {
      value: "",
      label: resolveMessage(
        i18n,
        msg({
          id: "editor.assignLoop.touch.flickChoosePlaceholder",
          message: "-- choose direction --",
        }),
      ),
    },
    {
      value: "n",
      label: resolveMessage(
        i18n,
        msg({ id: "editor.assignLoop.touch.flickUp", message: "Up (north)" }),
      ),
    },
    {
      value: "s",
      label: resolveMessage(
        i18n,
        msg({
          id: "editor.assignLoop.touch.flickDown",
          message: "Down (south)",
        }),
      ),
    },
    {
      value: "e",
      label: resolveMessage(
        i18n,
        msg({
          id: "editor.assignLoop.touch.flickRight",
          message: "Right (east)",
        }),
      ),
    },
    {
      value: "w",
      label: resolveMessage(
        i18n,
        msg({
          id: "editor.assignLoop.touch.flickLeft",
          message: "Left (west)",
        }),
      ),
    },
  ];
}

function TouchMethodChooser({
  currentChar,
  method,
  onMethodChange,
  baseKey,
  onBaseKeyChange,
  baseKeyCustomChar,
  onBaseKeyCustomCharChange,
  flickDirection,
  onFlickDirectionChange,
  layerTokens,
  onLayerTokenChange,
  onAddLayerSlot,
  onRemoveLayerSlot,
  validLayerCombos,
  layerComboValid,
  layerPreviewLabel,
  canApply,
  onApply,
}: TouchMethodChooserProps) {
  const { t, i18n } = useLingui();
  const layerSelectPlaceholder = t({
    id: "editor.assignLoop.touch.selectPlaceholder",
    message: "— Select —",
  });
  const layerAddButtonLabel = t({
    id: "editor.assignLoop.touch.addLayerButton",
    message: "+ Add layer",
  });
  const layerNotYetValidNote = t({
    id: "editor.assignLoop.touch.layerNotYetValidNote",
    message:
      "Not yet a layer this keyboard uses — finish the combination or remove a layer.",
  });
  const flickDirections = buildFlickDirections(i18n);
  // Named local for the dotted-circle-wrapped char used in the <Trans> macros
  // below — a simple identifier extracts as a NAMED lingui placeholder (e.g.
  // {currentCharDisplay}), whereas calling displayChar() inline inside the
  // macro collapses it to a POSITIONAL {0}/{1}, which is what broke the fr
  // catalog (see the module-level fix note near MechanismGallery's twin).
  const currentCharDisplay = displayChar(currentChar);
  // The card shell is MethodCard in parts/ (shared with MethodChooser).
  // Props shared by all four TouchLayerBuilderSection calls below — only
  // `method` differs per card, so each call is `method="…" {...props}`.
  const layerBuilderProps = {
    layerTokens,
    onLayerTokenChange,
    onAddLayerSlot,
    onRemoveLayerSlot,
    validLayerCombos,
    layerComboValid,
    selectPlaceholder: layerSelectPlaceholder,
    addButtonLabel: layerAddButtonLabel,
    notYetValidNote: layerNotYetValidNote,
    layerPreviewLabel,
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
      <p style={{ margin: 0, fontSize: 12, color: TEXT_DIM, fontFamily: FONT }}>
        <Trans id="editor.assignLoop.touch.howToReachIt">
          How to reach it on touch:
        </Trans>
      </p>

      {/* 1. Long-press on a key */}
      <MethodCard
        selected={method === "longpress_alternates"}
        onSelect={() => onMethodChange("longpress_alternates")}
        title={
          <Trans id="editor.assignLoop.touch.method.longpress.title">
            Long-press on a key
          </Trans>
        }
        summary={
          <Trans id="editor.assignLoop.touch.method.longpress.summary">
            Hold a key to reveal {currentCharDisplay} as a long-press option.
          </Trans>
        }
        applyRow={
          <TouchCardApplyRow
            currentChar={currentChar}
            canApply={canApply}
            onApply={onApply}
            testId="touch-apply-longpress"
          />
        }
      >
        {method === "longpress_alternates" && (
          <div style={configStyle}>
            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: 8,
                fontSize: 12,
                color: TEXT_DIM,
                fontFamily: FONT,
                flexWrap: "wrap",
              }}
            >
              <span>
                <Trans id="editor.assignLoop.touch.hostKeyLabel">
                  Host key:
                </Trans>
              </span>
              <KeyPickerField
                value={baseKey}
                onChange={onBaseKeyChange}
                customChar={baseKeyCustomChar}
                onCustomCharChange={onBaseKeyCustomCharChange}
                options={KEY_OPTIONS}
                selectAriaLabel={t({
                  id: "editor.assignLoop.touch.longpress.hostKeySelectAriaLabel",
                  message: "Host key for long-press",
                })}
                customInputAriaLabel={t({
                  id: "editor.assignLoop.touch.longpress.hostKeyCustomAriaLabel",
                  message: "Custom character for long-press host key",
                })}
              />
            </div>
            <TouchLayerBuilderSection
              method="longpress_alternates"
              {...layerBuilderProps}
            />
          </div>
        )}
      </MethodCard>

      {/* 2. Swipe a key (flick) */}
      <MethodCard
        selected={method === "flick_gestures"}
        onSelect={() => onMethodChange("flick_gestures")}
        title={
          <Trans id="editor.assignLoop.touch.method.flick.title">
            Swipe a key (flick)
          </Trans>
        }
        summary={
          <Trans id="editor.assignLoop.touch.method.flick.summary">
            Swipe a key in a direction to produce {currentCharDisplay}.
          </Trans>
        }
        applyRow={
          <TouchCardApplyRow
            currentChar={currentChar}
            canApply={canApply}
            onApply={onApply}
            testId="touch-apply-flick"
          />
        }
      >
        {method === "flick_gestures" && (
          <div style={configStyle}>
            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: 8,
                fontSize: 12,
                color: TEXT_DIM,
                fontFamily: FONT,
                flexWrap: "wrap",
              }}
            >
              <span>
                <Trans id="editor.assignLoop.touch.hostKeyLabel">
                  Host key:
                </Trans>
              </span>
              <KeyPickerField
                value={baseKey}
                onChange={onBaseKeyChange}
                customChar={baseKeyCustomChar}
                onCustomCharChange={onBaseKeyCustomCharChange}
                options={KEY_OPTIONS}
                selectAriaLabel={t({
                  id: "editor.assignLoop.touch.flick.hostKeySelectAriaLabel",
                  message: "Host key for flick",
                })}
                customInputAriaLabel={t({
                  id: "editor.assignLoop.touch.flick.hostKeyCustomAriaLabel",
                  message: "Custom character for flick host key",
                })}
              />
            </div>
            <label
              style={{
                display: "flex",
                alignItems: "center",
                gap: 8,
                fontSize: 12,
                color: TEXT_DIM,
                fontFamily: FONT,
              }}
            >
              <Trans id="editor.assignLoop.touch.directionLabel">
                Direction:
              </Trans>
              <SelectMenu
                value={flickDirection}
                onChange={onFlickDirectionChange}
                ariaLabel={t({
                  id: "editor.assignLoop.touch.flickDirectionAriaLabel",
                  message: "Flick direction",
                })}
                options={flickDirections}
                style={selectStyle}
              />
            </label>
            <TouchLayerBuilderSection
              method="flick_gestures"
              {...layerBuilderProps}
            />
          </div>
        )}
      </MethodCard>

      {/* 3. Tap multiple times (multitap) */}
      <MethodCard
        selected={method === "multitap"}
        onSelect={() => onMethodChange("multitap")}
        title={
          <Trans id="editor.assignLoop.touch.method.multitap.title">
            Tap multiple times (multitap)
          </Trans>
        }
        summary={
          <Trans id="editor.assignLoop.touch.method.multitap.summary">
            Tap a key rapidly more than once to reach {currentCharDisplay}.
          </Trans>
        }
        applyRow={
          <TouchCardApplyRow
            currentChar={currentChar}
            canApply={canApply}
            onApply={onApply}
            testId="touch-apply-multitap"
          />
        }
      >
        {method === "multitap" && (
          <div style={configStyle}>
            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: 8,
                fontSize: 12,
                color: TEXT_DIM,
                fontFamily: FONT,
                flexWrap: "wrap",
              }}
            >
              <span>
                <Trans id="editor.assignLoop.touch.hostKeyLabel">
                  Host key:
                </Trans>
              </span>
              <KeyPickerField
                value={baseKey}
                onChange={onBaseKeyChange}
                customChar={baseKeyCustomChar}
                onCustomCharChange={onBaseKeyCustomCharChange}
                options={KEY_OPTIONS}
                selectAriaLabel={t({
                  id: "editor.assignLoop.touch.multitap.hostKeySelectAriaLabel",
                  message: "Host key for multitap",
                })}
                customInputAriaLabel={t({
                  id: "editor.assignLoop.touch.multitap.hostKeyCustomAriaLabel",
                  message: "Custom character for multitap host key",
                })}
              />
            </div>
            <TouchLayerBuilderSection
              method="multitap"
              {...layerBuilderProps}
            />
          </div>
        )}
      </MethodCard>

      {/* 4. Replace a key */}
      <MethodCard
        selected={method === "touch_key_replace"}
        onSelect={() => onMethodChange("touch_key_replace")}
        title={
          <Trans id="editor.assignLoop.touch.method.replace.title">
            Replace a key
          </Trans>
        }
        summary={
          <Trans id="editor.assignLoop.touch.method.replace.summary">
            Make a key type {currentCharDisplay} directly on the touch keyboard.
          </Trans>
        }
        applyRow={
          <TouchCardApplyRow
            currentChar={currentChar}
            canApply={canApply}
            onApply={onApply}
            testId="touch-apply-replace"
          />
        }
      >
        {method === "touch_key_replace" && (
          <div style={configStyle}>
            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: 8,
                fontSize: 12,
                color: TEXT_DIM,
                fontFamily: FONT,
                flexWrap: "wrap",
              }}
            >
              <span>
                <Trans id="editor.assignLoop.touch.hostKeyLabel">
                  Host key:
                </Trans>
              </span>
              <KeyPickerField
                value={baseKey}
                onChange={onBaseKeyChange}
                customChar={baseKeyCustomChar}
                onCustomCharChange={onBaseKeyCustomCharChange}
                options={KEY_OPTIONS}
                selectAriaLabel={t({
                  id: "editor.assignLoop.touch.replace.hostKeySelectAriaLabel",
                  message: "Host key to replace",
                })}
                customInputAriaLabel={t({
                  id: "editor.assignLoop.touch.replace.hostKeyCustomAriaLabel",
                  message: "Custom character for the key to replace",
                })}
              />
            </div>
            <TouchLayerBuilderSection
              method="touch_key_replace"
              {...layerBuilderProps}
            />
          </div>
        )}
      </MethodCard>
    </div>
  );
}

// TouchPreviewPane is now GalleryPreviewPane (shared component) — see GalleryPreviewPane.tsx.

// ---------------------------------------------------------------------------
// SuggestionActions — Accept/Deny button pair shared by the three suggestion-
// card variants (longpress/replace/already) rendered in TouchGallery's
// leftContent below. The three variants differ only in message text, the
// accept handler, and the aria-labels — style is byte-identical across all
// three, so it is hoisted to module scope here rather than repeated per card.
// ---------------------------------------------------------------------------

const suggestionAcceptBtnStyle: CSSProperties = {
  padding: "5px 14px",
  background: "var(--app-success)",
  border: "none",
  borderRadius: 5,
  // NOT --app-text-on-accent: that pairs with --app-accent, not
  // --app-success -- light theme's --app-success only reaches 3.35:1 with
  // white (1.4.3, #1477). --app-text-on-success covers both themes; see
  // colors.css.
  color: "var(--app-text-on-success)",
  fontSize: 12,
  fontWeight: 600,
  cursor: "pointer",
  fontFamily: FONT,
};

const suggestionDenyBtnStyle: CSSProperties = {
  padding: "5px 14px",
  background: "transparent",
  border: `1px solid ${BORDER}`,
  borderRadius: 5,
  color: TEXT_DIM,
  fontSize: 12,
  cursor: "pointer",
  fontFamily: FONT,
};

interface SuggestionActionsProps {
  onAccept: () => void;
  onDeny: () => void;
  acceptAriaLabel: string;
  denyAriaLabel: string;
}

function SuggestionActions({
  onAccept,
  onDeny,
  acceptAriaLabel,
  denyAriaLabel,
}: SuggestionActionsProps) {
  return (
    <div style={{ display: "flex", gap: 8 }}>
      <button
        type="button"
        onClick={onAccept}
        aria-label={acceptAriaLabel}
        style={suggestionAcceptBtnStyle}
      >
        <Trans id="editor.assignLoop.suggestion.acceptButton">Accept</Trans>
      </button>
      <button
        type="button"
        onClick={onDeny}
        aria-label={denyAriaLabel}
        style={suggestionDenyBtnStyle}
      >
        <Trans id="editor.assignLoop.suggestion.denyButton">Deny</Trans>
      </button>
    </div>
  );
}

// ---------------------------------------------------------------------------
// TouchGallery — main component
// ---------------------------------------------------------------------------

export interface TouchGalleryProps {
  onComplete: (assignments: TouchAssignment[]) => void;
  /**
   * Called when the user clicks Back on the very first character (or from the
   * empty-inventory guard). Spec 035 R12 (re-entry path): the host wires this
   * to the "touch_seed_source" chooser step — NOT directly to "mechanisms" —
   * so a returning author can reconsider Import vs Reseed even when the fork
   * was skipped this pass (a recorded, non-stale choice routes straight from
   * mechanisms to touch). The chooser's own Back is what reaches "mechanisms"
   * (locked/read-only; no unlock is performed).
   */
  onBack: () => void;
  /**
   * Optional corpus placement map (same object MechanismGallery consumes via
   * `usePlacementPriors` — see `addPhysicalAdapter.tsx`). TouchGallery only
   * reads its `touch` field (placement-priors v2's corpus-mined longpress
   * hosts) — the physical-key `entries` are irrelevant here. When supplied,
   * the suggestion memo below falls back to a corpus-attested longpress host
   * ONLY when the NFD-decomposition path finds nothing (see
   * `touchCorpusFallbackBaseKey`); NFD stays authoritative. Absent (or
   * carrying no `touch` data) => the existing NFD-only behavior, unchanged.
   */
  placementMap?: PlacementMap;
}

export function TouchGallery({ onComplete, onBack, placementMap }: TouchGalleryProps) {
  const { t, i18n } = useLingui();
  // Narrow viewports: the KB editor goes edge-to-edge (no left-right page
  // margins) — 2026-11-02.
  const isNarrow = useIsNarrow();
  // Key-mode header description lives behind a collapsed ⓘ bubble to save
  // vertical space — 2026-11-02.
  const [keyModeInfoOpen, setKeyModeInfoOpen] = useState(false);
  // Placement-tray state: the bar lives in the locked header (stays visible
  // while the board scrolls), the pane consumes the selection/demotions.
  const [trayLetter, setTrayLetter] = useState<string | null>(null);
  const [trayReturns, setTrayReturns] = useState<string[]>([]);
  // The pane owns the placement modal + op planning, so it registers its drag
  // API here for the header's drags (which start outside the pane).
  const dragApiRef = useRef<BuilderPaneDragApi | null>(null);

  // Key highlighted under the finger during a header touch drag.
  const [dropHoverAddress, setDropHoverAddress] = useState<string | null>(null);
  // Panel drop zone highlighted under the finger (serialized spec).
  const [panelDropHover, setPanelDropHover] = useState<string | null>(null);

  const handleTouchDragTarget = (target: TrayDropTarget | null): void => {
    if (target === null) {
      setDropHoverAddress(null);
      setPanelDropHover(null);
    } else if (target.kind === "key") {
      setDropHoverAddress(target.address);
      setPanelDropHover(null);
    } else {
      setDropHoverAddress(null);
      setPanelDropHover(serializePanelDropSpec(target.spec));
    }
  };

  // Touch drag end: the bar hit-tested the drop point already.
  const handleTouchDrop = (letter: string, target: TrayDropTarget | null): void => {
    setDropHoverAddress(null);
    setPanelDropHover(null);
    if (target === null) {
      // Dropped on empty space — stand down the tap selection.
      setTrayLetter(null);
    } else if (target.kind === "key") {
      dragApiRef.current?.openPlacement(letter, target.address);
    } else {
      dragApiRef.current?.dropTrayOnPanel(letter, target.spec);
    }
  };
  const startVfs = useWorkingCopyStore((s) => s.startVfs);
  const startIr = useWorkingCopyStore((s) => s.startIr);
  const identity = useWorkingCopyStore((s) => s.identity);
  // Spec 104: the key-identity decision spine slice (repair proposals,
  // identity decisions, transplant records) — the inspector's identity
  // provenance line reads it here.
  const touchKeyIdentity = useWorkingCopyStore((s) => s.touchKeyIdentity);
  const startKeyboard = useWorkingCopyStore((s) => s.startKeyboard);
  // The MUTABLE working IR (spec 063 T085-T089 composition) — AssignPanel's
  // rule synthesis (ensureTouchKeyRule/applyGuardSynthesis) reads/returns this
  // one, via the overlay-preserving setWorkingIR seam (see
  // handleAssignPanelCommit below), never `startIr` (locked, and the scope
  // `touchRuleIndex` below deliberately stays pinned to for character-mode
  // coverage detection — see that memo's own doc comment).
  const ir = useWorkingCopyStore((s): KeyboardIR | null => s.ir);
  // The committed key-level touch layout edit overlay (spec 063) — read here
  // so it can be threaded into useWorkingCopyTransform's liveLayoutOverride
  // below (T054), folded into the key-mode grid's effective layout (T072),
  // and read for the undo affordance's description (T076).
  const keyEditOverlay = useWorkingCopyStore((s) => s.keyEditOverlay);

  // Touch step mode selector (T072, FR-035/FR-036a) — a view toggle over the
  // SAME step, never a branch: switching modes never clears touchDraft or
  // keyEditOverlay (FR-036b — enforced by NOT wiring either to this switch).
  const touchEditorMode = useWorkingCopyStore((s) => s.touchEditorMode);
  const setTouchEditorMode = useWorkingCopyStore((s) => s.setTouchEditorMode);

  // Spec 104 identity records (FR-025 provenance + FR-029 re-link offers) —
  // read here because the property panel is store-free: the view model is
  // built in this component and passed down as a prop.
  const keyIdentityDecisions = useWorkingCopyStore((s) => s.keyIdentityDecisions);
  const keyTransplants = useWorkingCopyStore((s) => s.keyTransplants);
  // The per-mark "start of line" box is read via useBareMarkAllowedByMark
  // below (#2374: the survey layer's reconciled attachment checked-map is
  // the one source; an unticked/absent box mints guarded T_).

  // Undo affordance (T076, FR-036g) — ONE chronological stack across both
  // modes. `undoDelete` already dispatches correctly per entry kind
  // (including the 'k' key-edit kind this feature added) — reused as-is, not
  // re-implemented here.
  const undoStack = useWorkingCopyStore((s) => s.undoStack);
  const undoDelete = useWorkingCopyStore((s) => s.undoDelete);
  const liveOpen = useWorkingCopyStore((s) => isLiveOpen(s));

  // Shared id linking the mode tablist's tabs (`aria-controls`) to whichever
  // pane content is currently mounted — only one of characterModeContent/
  // keyModeContent is ever in the DOM at a time, so reusing one id is safe.
  const leftPaneId = useId();
  const modeTabRefs = useRef<Map<TouchEditorMode, HTMLButtonElement>>(
    new Map(),
  );

  // Id for the completion-gate hint (`completionGateNotice`), referenced by
  // the published forward action's `ariaDescribedBy` only while the
  // uncovered-chars half of that notice is actually mounted (spec 081).
  const unaccountedTouchHintId = useId();

  // Abugida-safe gate input (km-domain ruling) — mirrors MechanismGallery's
  // own `axes` selector (see that file, near its `startIr` selector).
  const axes = useWorkingCopyStore(
    useShallow((s) => s.session.axes as Partial<DiscoveryAxisVector>),
  );

  // spec 035 R3/R11 — the carve overlay + Phase C assignments feed
  // deriveDesktopModifications (mods memo below); touchSeedSource feeds the
  // R11 emission matrix. Read here (not inline in the memo) so the mods/
  // emission memos below can depend on stable primitives.
  const deletedNodeIds = useWorkingCopyStore((s) => s.deletedNodeIds);
  const deletedItemIds = useWorkingCopyStore((s) => s.deletedItemIds);
  const carveChars = useWorkingCopyStore((s) => s.carveChars);
  const phaseResults = useWorkingCopyStore((s) => s.phaseResults);
  // Spec 088 FR-005: the recorded seed choice is a decision-store record.
  const touchSeedSourceStored = useDecisionStore((s) => selectTouchSeedSource(s.decisions));

  // #2374: the per-mark "start of line" box (mark -> ticked), read from
  // the survey layer's reconciled attachment checked-map. Unticked —
  // including marks with no survey row at all — mints guarded T_.
  const bareMarkAllowedByMark = useBareMarkAllowedByMark();

  // "Mark for later review" — authoring metadata only (surveySessionStore),
  // never the working copy. Touch-gallery counterpart of MechanismGallery's
  // markedForLaterDesktop — see that store field's docstring for why
  // desktop/touch are tracked separately.
  const markedForLaterTouch = useSurveySessionStore((s) => s.markedForLaterTouch);
  const toggleMarkedForLaterTouch = useSurveySessionStore(
    (s) => s.toggleMarkedForLaterTouch,
  );
  const markedTouchSet = useMemo(() => new Set(markedForLaterTouch), [markedForLaterTouch]);

  // "Existing methods" section — pre-existing touch methods (from the base
  // keyboard's own touch layout) that already produce currentChar, mirroring
  // MechanismGallery's desktop "Existing methods" section. deletedTouchKeyIds
  // is read directly (not just via isTouchKeyDeleted) so the existingTouchMethods
  // memo below re-runs when the set changes — same pattern as
  // MechanismGallery's isItemDeleted/deletedItemIds pairing.
  const deletedTouchKeyIds = useWorkingCopyStore((s) => s.deletedTouchKeyIds);
  const isTouchKeyDeleted = useWorkingCopyStore((s) => s.isTouchKeyDeleted);
  const deleteTouchKey = useWorkingCopyStore((s) => s.deleteTouchKey);
  const restoreTouchKey = useWorkingCopyStore((s) => s.restoreTouchKey);

  // Character inventory — same source MechanismGallery uses.
  const rawInventory = useWorkingCopyStore((s) => s.session.confirmedInventory);
  // Loanword-tier letters the author added: needed, but placed after the
  // alphabet's own letters (survey/collation.ts loanwordsLast).
  const loanwordSet = useLoanwordSet();

  // Collated display/walk order (spec 047 FR-007's default-ICU comparator,
  // reused — not reinvented; see survey/collation.ts and MechanismGallery's
  // matching `inventory` derivation): puts a lowercase letter immediately
  // before its uppercase counterpart and keeps accented forms adjacent to
  // their base. Feeds BOTH the CharScrollStrip (`chars=`) and
  // usePositionalCharNav (`list:`) below, plus this gallery's other
  // order-independent `inventory` reads (membership/length/coverage checks)
  // — none of those depend on order, so sorting the single shared variable
  // is safe. The canonical `confirmedInventory` (rawInventory) is left
  // untouched; only this display-local derivation is sorted.
  //
  // `collateInventory` (not bare `collate`) — a bare combining mark in the
  // inventory otherwise collates to ICU position 0 under `collate()`'s root
  // comparator, inserting a phantom "first" walk entry and shifting every
  // other character's index. `collateInventory` partitions letters/stacks
  // (ICU order) from bare marks (raw code-point order, trailing) — see
  // survey/collation.ts.
  //
  // `nfcDedup([], rawInventory)` — a walk entry can appear in
  // confirmedInventory as BOTH its precomposed form (e.g. "ӝ" U+04DD) and its
  // canonically-equivalent decomposed form (e.g. "ж"+combining-diaeresis),
  // which are distinct JS strings the raw list would otherwise carry as two
  // separate walk stops for what is visually one character. `detectedChars`/
  // `baseTouchCoveredSet` below already NFC-normalize internally (matching
  // the useInventoryDiff.ts:~108 pattern); `inventory` itself did not, so a
  // decomposed duplicate stayed a phantom, never-covered walk stop even after
  // its precomposed sibling was implemented. Deduping (and displaying the NFC
  // form) here — not in confirmedInventory itself, which stays untouched —
  // keeps both sides of every membership check consistent. NFD stacks with no
  // precomposed codepoint (Africanist multi-mark sequences) round-trip
  // through NFC unchanged (NFC(x) is not always length 1), so this never
  // folds two GENUINELY different characters together.
  const inventory = useMemo(
    () => collateInventory(nfcDedup([], rawInventory), loanwordSet),
    [rawInventory, loanwordSet],
  );
  // Stable primitive proxy for `inventory` — declared up here (rather than
  // beside the currentChar-sync effect) so detectedChars/touchLettersToAdd
  // below, which also need it, can be declared before that effect.
  const inventoryKey = inventory.join("\0");
  // The repertoire a freshly-minted guard store is drawn from (AssignPanel's
  // `repertoire`): the confirmed inventory PLUS every character the working
  // copy itself produces. The survey inventory alone holds letters, marks,
  // punctuation and invisibles but never the space or the digits, so a guard
  // minted from it alone could not swallow a mark after a space — the
  // start-of-word case. The keyboard's own outputs
  // are still "the keyboard's own repertoire" (no hardcoded ASCII set);
  // planGuardSynthesis drops the letters.
  const _guardRepertoire = useMemo(
    () => (ir === null ? inventory : nfcDedup(inventory, summarizeInventory(ir).chars)),
    [ir, inventory],
  );

  // The placement walk set (issue #2293): the marks series' answers,
  // derived ONCE upstream (hooks/usePlacementInventory.ts) and shared with
  // MechanismGallery. `inventory` above stays the full flat list — the
  // SHOW-ALL strip, the coverage calls (detectedChars, the FR-008 gate,
  // keyGridProgress) and the badge signals all keep denominating over it,
  // so composed forms remain must-produce (credited by base+mark
  // production via the coverage wrapper's composability augmentation).
  // Only the WALK (touchLettersToAdd below) reads this filtered set: a
  // composed form whose mark is a productive mark key, or a lone mark
  // whose treatment is `composed`, is not a placement unit and is never a
  // walk stop. Identity (the flat inventory) when there is no worklist to
  // filter by. Collated with the same helper as `inventory` so the walk
  // order matches the strip's display order.
  const placementInventoryRaw = usePlacementInventory();
  const placementInventory = useMemo(
    () => collateInventory(nfcDedup([], placementInventoryRaw), loanwordSet),
    [placementInventoryRaw, loanwordSet],
  );
  const placementInventoryKey = placementInventory.join("\0");

  // The touch key <-> rule join (spec 063 FR-005/FR-007). Threaded into ALL
  // THREE coverage call sites in this component — `detectedChars`, the FR-008
  // `handleContinue` gate, and `baseTouchCoveredSet` — because leaving any one on
  // the unjoined path is exactly the split-brain the join exists to end: the
  // badge would say a mark key is covered while the gate refused to let the
  // author continue, or vice versa.
  //
  // Memoized on `startIr` alone: the store never mutates it in place (it replaces
  // the slot), so reference equality is a correct dependency, and the index is a
  // pure function of the IR's rules and stores.
  const touchRuleIndex = useMemo(
    () => (startIr !== null ? buildTouchKeyRuleIndex(startIr) : undefined),
    [startIr],
  );
  // One options object, shared by all three call sites, so they cannot drift on
  // which options they pass.
  const coverageOptions = useMemo(
    () =>
      touchRuleIndex !== undefined && startIr !== null
        ? { ruleIndex: touchRuleIndex, ir: startIr }
        : {},
    [touchRuleIndex, startIr],
  );

  // Key-mode's OWN rule index (spec 063 T085-T089 composition), built from the
  // MUTABLE `ir` rather than `startIr` above — deliberately a second index, not
  // a redundant recompute of the same one. `ir` and `startIr` agree on every
  // desktop rule (locked identically at instantiation), so this diverges from
  // `touchRuleIndex` ONLY once AssignPanel mints a touch-key rule
  // (ensureTouchKeyRule/applyGuardSynthesis) — exactly the case that needs to
  // be visible to the very next proposal's shared-candidate scan and
  // opaque-fragment gate, and to the grid/inspector's own "Produces" read.
  // `touchRuleIndex` stays startIr-scoped for character-mode coverage
  // detection, per that memo's own doc comment — not touched here.
  const keyModeRuleIndex = useMemo<TouchKeyRuleIndex | undefined>(
    () => (ir !== null ? buildTouchKeyRuleIndex(ir) : undefined),
    [ir],
  );

  // Coverage options for everything on the KEY-MODE side of this step: the
  // shared progress figures, the FR-008 completion gate, and (via
  // `useKeyEditGuards`) T119's `blocksContinue` prediction of that gate.
  //
  // These three MUST use one index, and it has to be the mutable-`ir` one.
  // `coverageOptions` above is `startIr`-scoped, which is right for seed-time
  // detection but wrong here, for two compounding reasons:
  //
  //   1. It UNDER-CREDITS. Once AssignPanel mints a touch-key rule
  //      (`ensureTouchKeyRule`/`applyGuardSynthesis`), the character that rule
  //      produces exists only in `ir` — so a `startIr`-scoped gate refuses
  //      Continue for a character the author has just placed, by the very path
  //      US2 exists to provide.
  //   2. It made `blocksContinue` a LIE. That flag is documented as a
  //      prediction of this gate's own verdict derived from the same coverage
  //      truth (see useKeyEditGuards.ts's T119 section), and the guard hook is
  //      passed `keyModeRuleIndex`. With the gate on a different index the two
  //      could disagree about a character — the inline warning silent, then
  //      Continue refused at the gate. That is exactly the deferral US5 AS3
  //      removes, reintroduced through the back door.
  //
  // Falls back to `coverageOptions` only when there is no working `ir` yet, in
  // which case the two indexes are identical anyway.
  const keyModeCoverageOptions = useMemo(
    () =>
      keyModeRuleIndex !== undefined && ir !== null
        ? { ruleIndex: keyModeRuleIndex, ir }
        : coverageOptions,
    [keyModeRuleIndex, ir, coverageOptions],
  );

  // This session's desktop produced set, un-augmented (useInventoryDiff.ts;
  // packages/engine/src/pattern-apply/sessionProducedSet.ts). It never credits
  // TOUCH coverage, not even as a composition seed: a mark the desktop types
  // through a deadkey is not typeable on a phone unless a touch key reaches
  // it, and a touch key bound to a .kmn rule is already credited through
  // `keyModeCoverageOptions`' rule index. Read only for `desktopDirectProducedSet`.
  const { rawProducedSet: desktopRawProducedSet } = useInventoryDiff();

  // Draft persistence — read on mount; write on every charTouch change.
  const touchDraft = useWorkingCopyStore((s) => s.touchDraft);
  const setTouchDraft = useWorkingCopyStore((s) => s.setTouchDraft);

  // One-time intro splash — read the seen flag on mount; mark it on "Get started".
  const touchIntroSeen = useWorkingCopyStore((s) => s.galleryIntrosSeen.touch);
  const markGalleryIntroSeen = useWorkingCopyStore(
    (s) => s.markGalleryIntroSeen,
  );

  // ---------------------------------------------------------------------------
  // Live OSK preview — right pane wiring
  // ---------------------------------------------------------------------------

  const scaffoldSpec = useMemo<ScaffoldSpec | null>(
    () =>
      identity?.keyboardId != null
        ? {
            keyboardId: identity.keyboardId,
            displayName: identity.displayName ?? "",
          }
        : null,
    [identity?.keyboardId, identity?.displayName],
  );

  // ---------------------------------------------------------------------------
  // Per-character touch assignment state (declared early — memos below depend on it)
  // ---------------------------------------------------------------------------

  // Local map of explicitly-configured characters: char -> TouchAssignment.
  // Rehydrated from the store draft on mount so back-navigation from Phase C
  // preserves work already done in Phase E.
  const [charTouch, setCharTouch] = useState<Map<string, TouchAssignment>>(
    () =>
      touchDraft !== null ? new Map(touchDraft.charTouchEntries) : new Map(),
  );

  // Open: characters whose placement was written into the touch file this session.
  // Once written a character is "detected" (the file holds it), which would drop it
  // from the walk list mid-walk; keeping it there mirrors Copy, where a placed
  // character stays a walk stop until the author moves on. Memory only.
  const [sessionPlacedChars, setSessionPlacedChars] = useState<ReadonlySet<string>>(() => new Set());

  // Sibling-accent bulk groups (longpress accelerator): each batch the author
  // confirms via the "Add them" banner is recorded here so the gallery renders
  // ONE removable summary box per batch instead of a chip per sibling.
  // Rehydrated from the draft (absent -> []) so the box survives an
  // unmount/remount, exactly like the charTouch chips do.
  const [bulkAccentGroups, setBulkAccentGroups] = useState<BulkAccentGroup[]>(
    () => touchDraft?.bulkAccentGroups ?? [],
  );

  // Stable primitive key serializing the current charTouch map so useMemo fires
  // exactly when the author's edits change (mirrors assignmentsKey in
  // useWorkingCopyTransform.ts lines ~100-111 — same pattern, different source).
  const touchKey = useMemo(
    () =>
      [...charTouch.values()]
        .map(
          (a) =>
            `${a.target}:${a.mechanisms
              .map(
                (m) => `${m.patternId}/${JSON.stringify(m.slotValues ?? {})}`,
              )
              .join(",")}`,
        )
        .join("|"),
    [charTouch],
  );

  // Stable array of charTouch's values, memoized on the Map reference itself
  // (charTouch is only ever replaced immutably on a real edit — see
  // setCharTouch call sites — so this recomputes exactly when touchKey would,
  // not on every unrelated render). Fed to CharScrollStrip's `assignments`
  // prop: passing `[...charTouch.values()]` inline there would build a new
  // array identity every render and thrash that component's own
  // useMemo([chars, assignments, modality]).
  const charTouchAssignments = useMemo(
    () => [...charTouch.values()],
    [charTouch],
  );

  // Stable primitive key so the mods memo only recomputes when the carve
  // overlay or Phase C assignments actually change (the Set/array identities
  // are replaced immutably on every mutation, so a size/length-based key is a
  // cheap, correct proxy — same precedent as touchKey above).
  const modsDepsKey = `${deletedNodeIds.size}:${deletedItemIds.size}:${carveChars.size}:${phaseResults.length}`;

  // Desktop modifications to replay onto the touch seed (spec 035 R3) — carve
  // removals (Phase D) + Phase C individual letter placements. Fed to
  // buildTouchLayoutJson on BOTH derivation paths and to the R11 emission
  // matrix below (mods.length > 0 can trigger emission even with zero Phase E
  // edits).
  const mods = useMemo<DesktopModifications>(() => {
    if (startIr === null) return EMPTY_MODS;
    return deriveDesktopModifications(
      startIr,
      deletedNodeIds,
      deletedItemIds,
      phaseResults,
      carveChars,
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [startIr, modsDepsKey]);

  // Resolved seed-source choice (spec 035 R4/R11) — the raw store value may be
  // null (defensive: author somehow reached touch without the fork); the
  // Entity-5 default is applied here via resolveTouchSeedSource so preview,
  // lint, and this component's own emission decision agree.
  const resolvedSeedSource = useMemo(
    () =>
      resolveTouchSeedSource(
        touchSeedSourceStored,
        resolveStartTouchJson(startVfs) !== undefined,
      ),
    [touchSeedSourceStored, startVfs],
  );

  // Build the derived touch layout JSON per the spec 035 R11 emission matrix:
  //   - "reseed-from-desktop" -> ALWAYS derive + emit (even with zero Phase E
  //     edits and empty mods — SC-002 requires the file to exist).
  //   - "import-adapt" AND (mods non-empty OR >=1 real Phase E edit) -> derive
  //     + emit.
  //   - "import-adapt" with empty mods and no real edit -> emit NOTHING (the
  //     shipped file, if any, is used verbatim — a byte-preserving no-op).
  //   - buildTouchLayoutJson returning null (engine failure) -> emit nothing.
  //
  // "Real edit" = an assignment with at least one mechanism whose patternId
  // !== "touch_inherited" (an assignment may carry several mechanisms — issue
  // 3, multiple methods per character). This filter matches handleContinue
  // exactly (the single source of truth).
  // Open (spec 111 FR-041/FR-044): the touch FILE is the layout the key grid, the
  // builder and the Code tab show. Edits are written into it (touchOpenCommit), so
  // nothing is replayed over it; the overlay is a record only. A keyboard opened
  // without a touch file has no layout here: the step offers to create one
  // (FR-017, one agreed and undoable change) and edits nothing until it exists.
  const fileTouch = useMemo<{ layout: TouchLayoutIR | null; unreadable: boolean }>(() => {
    if (!liveOpen || startVfs === null) return { layout: null, unreadable: false };
    const path = findTouchLayoutPath(startVfs);
    const text = path === undefined ? undefined : readVfsText(startVfs, path);
    if (text === undefined) return { layout: null, unreadable: false };
    try {
      return { layout: parseTouchLayout(text), unreadable: false };
    } catch (err) {
      // A touch file that exists but cannot be read is never replaced by a derived
      // layout: the grid and the builder are read-only until the Code tab fixes it.
      devLog.error("[TouchGallery] the touch layout file cannot be read:", err);
      return { layout: null, unreadable: true };
    }
  }, [liveOpen, startVfs]);
  const fileTouchLayout = fileTouch.layout;
  const openTouch = fileTouchLayout !== null;
  const openTouchUnreadable = fileTouch.unreadable;
  // Open with no touch file at all (FR-017): nothing to edit until the author agrees
  // to create one. An unreadable file is not "missing": it is never replaced here.
  const openNoTouch = liveOpen && startVfs !== null && !openTouch && !openTouchUnreadable;
  const applyOnOpen = useApplyOnOpen();

  const touchLayoutResult = useMemo(() => {
    const appliedEdits = [...charTouch.values()].filter((a) =>
      a.mechanisms.some((m) => m.patternId !== "touch_inherited"),
    );
    if (startIr === null) return { json: null, warnings: [] };
    // Open without a readable touch file: nothing is derived (the file is created
    // only by the agreed reseed/create change, never emitted at output).
    if (liveOpen && !openTouch) return { json: null, warnings: [] };
    if (openTouch) {
      // Open: the preview starts from the touch FILE (which already holds every
      // key-grid edit) and lays only the in-progress character assignments over it.
      // Nothing in progress: nothing to inject, the file is read as it is.
      if (appliedEdits.length === 0 || startVfs === null) return { json: null, warnings: [] };
      const path = findTouchLayoutPath(startVfs);
      const text = path === undefined ? undefined : readVfsText(startVfs, path);
      if (text === undefined) return { json: null, warnings: [] };
      try {
        const overlaid = applyTouchAssignmentsToRawJson(text.replace(/^\uFEFF/, ""), appliedEdits);
        return {
          json: applyTouchKeycapRemovalsToRawJson(overlaid.json, deletedTouchKeyIds).json,
          warnings: overlaid.warnings,
        };
      } catch (err) {
        devLog.error("[TouchGallery] the in-progress assignments could not be laid over the touch file:", err);
        return { json: null, warnings: [] };
      }
    }
    if (
      !shouldEmitTouchLayout(resolvedSeedSource, mods, appliedEdits.length > 0)
    )
      return { json: null, warnings: [] };
    // Case B: base ships a touch layout AND the author chose import-adapt →
    // apply faithfully onto raw JSON copy. Case A (including reseed, which
    // must NOT receive the shipped layout — R10 discards it): IR-based path.
    const baseTouchJson =
      resolvedSeedSource === "reseed-from-desktop"
        ? undefined
        : resolveStartTouchJson(startVfs);
    // `.warnings` (e.g. a genuine "host key not found in any platform's
    // layer" skip from applyTouchAssignments(ToRawJson)/
    // applyDesktopModifications) is threaded through — see
    // `touchApplyWarnings` below, rendered so an "Apply method" click that
    // the engine could not honour is never a silent no-op. We capture
    // `built` (not a direct return) because touch method deletions are
    // applied on top of `.json` before returning; `.warnings` passes through
    // unchanged.
    const built = buildTouchLayoutJson(startIr, appliedEdits, {
      ...(baseTouchJson !== undefined ? { baseTouchJson } : {}),
      mods,
      seedSource: resolvedSeedSource,
    });
    if (built.json === null) return { json: null, warnings: built.warnings };
    // Touch method deletions (workingCopyStore.deletedTouchKeyIds) apply on
    // top of desktop mods + Phase E edits, mirroring projectWorkingCopyVfs's
    // step order (1.5 carve keycaps, then 1.6 touch deletions) — so the live
    // vfsTransform/OSK preview never shows a method the author deleted here
    // in the gallery, not just the final serialized output.
    return {
      json: applyTouchKeycapRemovalsToRawJson(built.json, deletedTouchKeyIds)
        .json,
      warnings: built.warnings,
    };
    // touchKey drives re-evaluation when charTouch changes (Map identity is
    // not stable; the key is). baseIr is a stable snapshot post-lockDesktop.
    // baseVfs is stable after instantiation but included for correctness.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [startIr, touchKey, startVfs, mods, resolvedSeedSource, deletedTouchKeyIds, openTouch, liveOpen]);

  const touchLayoutJson = touchLayoutResult.json;
  // Diagnostic messages for touch assignments the engine could not apply
  // (e.g. an unmatched host key/layer) — already name the char + host key +
  // layer (see applyTouchAssignmentsToRawJson's warning strings). Rendered
  // below, next to Apply/Mark, using the same visual + aria-live convention
  // as the existing "Apply warnings:" banner (GalleryPreviewPane) rather than
  // a new toast system. Recomputes on the same touchKey-driven memo as
  // touchLayoutJson — no second debounce timer (D3).
  const touchApplyWarnings = touchLayoutResult.warnings;

  // Raw (undeleted) seed — desktop mods (spec 035 R3) replayed, but NO Phase
  // E edits — via `deriveSeedLayout` (buildTouchLayoutJson.ts), the shared
  // seed-derivation implementation also used by buildTouchLayoutJson's own
  // Case A branch; do not duplicate the Case A/B branching inline here.
  // Depends only on startIr/startVfs/mods/resolvedSeedSource (NOT
  // touchKey/charTouch — the author's own edits are deliberately excluded,
  // per spec 035 simplification.md: "already in layout" means already in the
  // SEED), and — deliberately — NOT deletedTouchKeyIds either (see below).
  // null only when startIr has not loaded yet.
  //
  // The author's touch-method DELETION overlay (`deletedTouchKeyIds`) is NOT
  // applied here. Kept as its own memo purely so the restore affordance below
  // (`deletedExistingTouchMethods`) can still enumerate a method the author
  // has since deleted — once removed from `detectionSeedLayout` (below), that
  // method no longer produces the character at all, so there'd be nothing
  // left to name/restore if this were the only seed layout kept around.
  const rawDetectionSeedLayout = useMemo<TouchLayoutIR | null>(() => {
    // Open: the touch FILE is the layout, as the key grid shows it. No desktop mods are
    // replayed onto it (a letter placed on the desktop reaches touch only as a
    // suggestion, never as a key) and no seed source re-derives it.
    if (fileTouchLayout !== null) return fileTouchLayout;
    if (liveOpen || startIr === null) return null;
    try {
      const baseTouchJson =
        resolvedSeedSource === "reseed-from-desktop"
          ? undefined
          : resolveStartTouchJson(startVfs);
      return deriveSeedLayout(startIr, {
        ...(baseTouchJson !== undefined ? { baseTouchJson } : {}),
        mods,
        seedSource: resolvedSeedSource,
      }).layout;
    } catch (err) {
      devLog.error(
        "[TouchGallery] rawDetectionSeedLayout derivation failed:",
        err,
      );
      return null;
    }
  }, [startIr, startVfs, mods, resolvedSeedSource, fileTouchLayout, liveOpen]);

  // Open: the methods the session log holds as deleted (restorable), and the file's
  // layout with them put back (for naming them only; never written).
  const openRecords = useOpenUndoStore((st) => st.records);
  const pendingDeletions = useMemo(
    () => (openTouch ? pendingTouchDeletions(openRecords) : new Map<string, TouchKeyRestoreEntry[]>()),
    [openTouch, openRecords],
  );
  const layoutWithDeletionsBack = useMemo<TouchLayoutIR | null>(() => {
    if (!openTouch || pendingDeletions.size === 0 || startVfs === null) return null;
    const path = findTouchLayoutPath(startVfs);
    const text = path === undefined ? undefined : readVfsText(startVfs, path);
    if (text === undefined) return null;
    try {
      const raw: unknown = JSON.parse(text.replace(/^\uFEFF/, ""));
      for (const entries of new Set(pendingDeletions.values())) putKeysBack(raw, entries, true);
      return parseTouchLayout(JSON.stringify(raw));
    } catch (err) {
      devLog.error("[TouchGallery] the deleted methods could not be laid back over the touch file:", err);
      return null;
    }
  }, [openTouch, pendingDeletions, startVfs]);

  // The seed layout for the chosen seed source, with desktop mods (spec 035
  // R3) AND the author's touch-method deletions both replayed — mirroring
  // projectWorkingCopyVfs's step order (carve keycaps first via `mods`
  // baked into rawDetectionSeedLayout, then touch deletions on top). This is
  // the layout `detectedChars` (the CharScrollStrip badge source) and
  // `existingTouchMethods` (via enumerateTouchMethodsForChar) both see, so
  // deleting the sole producer of a character actually uncounts it here in
  // the gallery, not just at final VirtualFS projection.
  const detectionSeedLayout = useMemo<TouchLayoutIR | null>(() => {
    if (rawDetectionSeedLayout === null) return null;
    return applyTouchKeycapRemovalsToLayout(
      rawDetectionSeedLayout,
      deletedTouchKeyIds,
    ).layout;
  }, [rawDetectionSeedLayout, deletedTouchKeyIds]);

  // The layout the lint (18.6 touch-coverage guard) and the stage-completion
  // gate (FR-008) both audit: the derived layout INCLUDING current Phase E
  // edits when touchLayoutJson is non-null (the R11 matrix decided to emit),
  // else the effective seed (detectionSeedLayout) — a truly-untouched
  // import-adapt with a shipped layout still has a real layout to check
  // coverage against even though nothing is emitted yet. Both source memos
  // already have `deletedTouchKeyIds` baked in (touchLayoutJson via
  // applyTouchKeycapRemovalsToRawJson, detectionSeedLayout via
  // applyTouchKeycapRemovalsToLayout), so this memo inherits the deletion
  // overlay transitively — deleting the sole producer of an inventory char
  // makes touchCoverage/handleContinue see it as uncovered, not just the
  // final serialized VFS.
  const layoutForLintAndGate = useMemo<TouchLayoutIR | null>(() => {
    if (touchLayoutJson !== null) {
      try {
        return parseTouchLayout(touchLayoutJson);
      } catch (err) {
        devLog.error(
          "[TouchGallery] layoutForLintAndGate derivation failed:",
          err,
        );
        return detectionSeedLayout;
      }
    }
    return detectionSeedLayout;
  }, [touchLayoutJson, detectionSeedLayout]);

  // ---------------------------------------------------------------------------
  // Key mode (spec 063 T072/T073/T075) — the effective layout the schematic
  // grid renders from, and the ONE shared set of progress figures both touch-
  // step modes report (FR-036d).
  // ---------------------------------------------------------------------------

  // Fold the committed key-edit overlay onto the SAME effective layout the
  // FR-008 completion gate audits (layoutForLintAndGate) — never a second,
  // independently-folded copy. This is what lets the key-mode grid, the
  // shared progress figures below, and the completion gate all agree on one
  // truth about the layout's current state.
  //
  // T120 (FR-036e): the replay's `orphaned` outcome is kept, not thrown away.
  // Replay reports an unresolvable address as a FIRST-CLASS OUTCOME rather
  // than an exception (FR-033a), and an orphaned op is an author edit that
  // will not be applied — so Continue has to be able to say so instead of
  // completing the step over the top of it ("neither silently discarded").
  const openTouchLabel = t({
    id: "editor.assignLoop.touch.open.undoLabel",
    message: "touch layout edit",
  });
  // "Reseed touch from desktop" on Open (owner ruling 2026-11-14): the layout Copy
  // builds, written as ONE agreed change that replaces the touch file (or creates
  // it when there is none). The host asks first, with what will change; a decline
  // leaves everything as it was. The label names the undo step.
  const reseedUndoLabel = openNoTouch
    ? t({ id: "editor.assignLoop.touch.open.createUndoLabel", message: "created the touch layout" })
    : t({ id: "editor.assignLoop.touch.open.reseedUndoLabel", message: "reseeded the touch layout from the desktop keys" });
  const [reseedFailed, setReseedFailed] = useState(false);
  const handleReseedOnOpen = useCallback(() => {
    setReseedFailed(false);
    const built = buildTouchReseedChange(reseedUndoLabel);
    if (!built.ok) {
      devLog.error("[TouchGallery] the touch layout could not be built from the desktop keys:", built.reason);
      setReseedFailed(true);
      return;
    }
    void applyOnOpen(built.change);
  }, [applyOnOpen, reseedUndoLabel]);
  const groupOnOpen = useCallback(
    (run: () => void): void => {
      if (openTouch) groupTouchCommitsOnOpen(run, openTouchLabel);
      else run();
    },
    [openTouch, openTouchLabel],
  );

  const keyModeOverlayReplay = useMemo<{
    layout: TouchLayoutIR | null;
    orphaned: readonly KeyEditOperation[];
  }>(() => {
    if (fileTouchLayout !== null) return { layout: fileTouchLayout, orphaned: [] };
    if (layoutForLintAndGate === null) return { layout: null, orphaned: [] };
    if (keyEditOverlay.ops.length === 0) {
      return { layout: layoutForLintAndGate, orphaned: [] };
    }
    try {
      const { layout, orphaned } = replayKeyEditOverlay(
        layoutForLintAndGate,
        keyEditOverlay,
      );
      return { layout, orphaned };
    } catch (err) {
      devLog.error(
        "[TouchGallery] effectiveKeyModeLayout overlay replay failed:",
        err,
      );
      return { layout: layoutForLintAndGate, orphaned: [] };
    }
  }, [layoutForLintAndGate, keyEditOverlay, fileTouchLayout]);
  const effectiveKeyModeLayout = keyModeOverlayReplay.layout;

  // ONE derived source (FR-036d): "characters still unplaced" and "keys with
  // no letter" are two projections of the SAME effectiveKeyModeLayout +
  // inventory — never two independently maintained counters. The keys-with-
  // no-output scan reuses buildKeyGridViewModel (the exact function the grid
  // itself renders cells from), so this count can never disagree with what
  // the grid displays.
  //
  // Both halves read `keyModeRuleIndex` (via `keyModeCoverageOptions`), the
  // same index the completion gate and the edit-time guard use — see that
  // memo's own doc comment. A synthesized touch-key rule must move these
  // figures, the gate, and the inline warning together or not at all.
  //
  // Unplaced is per platform (touchPlatformCoverage.ts): a letter on the
  // tablet layout but not the phone one is still unplaced, on the phone.
  const keyGridProgress = useMemo<{
    unplacedChars: readonly string[];
    unplacedByPlatform: ReadonlyMap<string, readonly string[]>;
    keysWithNoOutput: readonly string[];
  }>(() => {
    if (effectiveKeyModeLayout === null || keyModeRuleIndex === undefined) {
      return { unplacedChars: inventory, unplacedByPlatform: new Map(), keysWithNoOutput: [] };
    }
    const { uncovered, byPlatform } = touchCoverageByPlatform(
      effectiveKeyModeLayout,
      inventory,
      keyModeCoverageOptions,
    );
    const keysWithNoOutput: string[] = [];
    for (const platform of effectiveKeyModeLayout.platforms) {
      for (const layer of platform.layers) {
        const vm = buildKeyGridViewModel({
          layout: effectiveKeyModeLayout,
          ruleIndex: keyModeRuleIndex,
          platform: platform.id,
          layerId: layer.id,
        });
        if (vm === undefined) continue;
        for (const row of vm.rows) {
          for (const cell of row.keys) {
            if (isNoOutputLetterCell(cell)) keysWithNoOutput.push(cell.address);
          }
        }
      }
    }
    return { unplacedChars: uncovered, unplacedByPlatform: byPlatform, keysWithNoOutput };
  }, [effectiveKeyModeLayout, keyModeRuleIndex, inventory, keyModeCoverageOptions]);

  // Platform catalog for the key-mode grid's platform tabs (T077 already
  // renders the tablist; this just supplies the catalog from the effective
  // layout for the currently-mounted mode's grid).
  const keyModePlatforms = useMemo<KeyGridPlatformTab[]>(() => {
    if (effectiveKeyModeLayout === null) return [];
    return effectiveKeyModeLayout.platforms.map((p) => ({
      id: p.id,
      label: touchModePlatformLabel(p.id, i18n),
    }));
  }, [effectiveKeyModeLayout, i18n]);

  const [activeKeyPlatformId, setActiveKeyPlatformId] = useState<
    string | null
  >(null);
  const [activeKeyLayerId, setActiveKeyLayerId] = useState<string>("default");
  const [selectedKeyAddress, setSelectedKeyAddress] = useState<string | null>(
    null,
  );

  // Multi-selection set (#2596 item 2), next to the anchor: every single-key
  // write below goes through `selectKeyAddress`, which collapses the set to
  // that one key — only the builder pane's explicit Ctrl/Shift gestures
  // build a multi-selection (see TouchBuilderPane). The raw setter stays
  // for the two funnel callbacks only.
  const [selectedKeyAddresses, setSelectedKeyAddresses] = useState<string[]>([]);
  const selectKeyAddress = useCallback((address: string | null) => {
    setSelectedKeyAddress(address);
    setSelectedKeyAddresses(address === null ? [] : [address]);
  }, []);
  const selectKeyAddresses = useCallback(
    (addresses: readonly string[], anchor: string | null) => {
      setSelectedKeyAddresses([...addresses]);
      setSelectedKeyAddress(anchor);
    },
    [],
  );

  // Repair the active platform whenever the catalog changes (layout just
  // loaded, or the previously-active platform id no longer exists) — falls
  // back to the first platform rather than stranding the grid unselected.
  useEffect(() => {
    if (keyModePlatforms.length === 0) return;
    setActiveKeyPlatformId((prev) =>
      prev !== null && keyModePlatforms.some((p) => p.id === prev)
        ? prev
        : (keyModePlatforms[0]?.id ?? null),
    );
  }, [keyModePlatforms]);

  // What the tray offers is what the platform on screen lacks: a letter placed
  // on the tablet still sits in the phone's tray. A platform with no figure of
  // its own (not tracked, or not chosen yet) falls back to the overall list.
  const activePlatformUnplaced = useMemo(
    () =>
      (activeKeyPlatformId !== null
        ? keyGridProgress.unplacedByPlatform.get(activeKeyPlatformId)
        : undefined) ?? keyGridProgress.unplacedChars,
    [activeKeyPlatformId, keyGridProgress],
  );

  // Placement tray for the header bar: unplaced inventory chars + anything
  // demoted back to it, deduped, in order. Lives in the locked header so it
  // stays visible while the board scrolls beneath it.
  const trayLetters = useMemo(() => {
    const seen = new Set<string>();
    const out: string[] = [];
    for (const c of [...activePlatformUnplaced, ...trayReturns]) {
      if (!seen.has(c)) {
        seen.add(c);
        out.push(c);
      }
    }
    return out;
  }, [activePlatformUnplaced, trayReturns]);

  // Already-placed letters (inventory minus unplaced), for the "show placed"
  // checkbox — dotted in the tray so they can be placed in more than one
  // location.
  const placedLetters = useMemo(() => {
    const unplaced = new Set(activePlatformUnplaced);
    return inventory.filter((c) => !unplaced.has(c));
  }, [inventory, activePlatformUnplaced]);

  const activeKeyPlatformEntry = useMemo(
    () =>
      effectiveKeyModeLayout?.platforms.find(
        (p) => p.id === activeKeyPlatformId,
      ),
    [effectiveKeyModeLayout, activeKeyPlatformId],
  );

  // Repair the active layer the same way, scoped to the active platform's
  // own layer catalog — prefers "default" (present on every real layout),
  // else the platform's first layer.
  useEffect(() => {
    if (activeKeyPlatformEntry === undefined) return;
    setActiveKeyLayerId((prev) =>
      activeKeyPlatformEntry.layers.some((l) => l.id === prev)
        ? prev
        : (activeKeyPlatformEntry.layers.find((l) => l.id === "default")
            ?.id ??
            activeKeyPlatformEntry.layers[0]?.id ??
            "default"),
    );
  }, [activeKeyPlatformEntry]);

  // The edit-time diagnostics (spec 063 T114; FR-040/FR-042). Derived from the
  // SAME `ir` / `effectiveKeyModeLayout` / `keyModeRuleIndex` / `keyEditOverlay`
  // this component already has — no new store field, and no new timer: the hook
  // is a `useMemo` over a pure join, so the findings resolve inside whichever
  // render the existing 300 ms validation cycle already schedules (Decision D3).
  //
  // `keyModeRuleIndex` (built from the MUTABLE `ir`), not `touchRuleIndex`
  // (built from `startIr`): a rule the author just minted through AssignPanel
  // must stop the dead-key finding for that key immediately, not on the next
  // instantiation.
  const keyModeDiagnostics = useTouchKeyDiagnostics({
    ir,
    layout: effectiveKeyModeLayout,
    ruleIndex: keyModeRuleIndex,
    overlay: keyEditOverlay,
  });

  // T014 (FR-005) — the layer selector's rolled-up finding counts, read off
  // the ALREADY-COMPUTED `keyModeDiagnostics` above (a `useMemo` grouping its
  // flat `findings` list by the layer segment of each finding's own
  // `address`) — no second validation pass, no new timer (FR-039, decision
  // D3). Scoped to the active platform: a finding on a different platform's
  // same-named layer must not bleed into this platform's tablist. A finding
  // whose address does not parse (the `"rule"`-scope orphan check, which
  // names no platform/layer at all — see `TouchKeyFindingScope`'s own doc)
  // is silently excluded from the rollup rather than crashing it.
  const _keyLayerFindingCounts = useMemo<ReadonlyMap<string, number>>(() => {
    const counts = new Map<string, number>();
    for (const finding of keyModeDiagnostics.findings) {
      const parts = parseTouchKeyAddress(finding.address);
      if (parts === undefined) continue;
      if (activeKeyPlatformId !== null && parts.platform !== activeKeyPlatformId) {
        continue;
      }
      counts.set(parts.layerId, (counts.get(parts.layerId) ?? 0) + 1);
    }
    return counts;
  }, [keyModeDiagnostics, activeKeyPlatformId]);

  const keyModeViewModel = useMemo<KeyGridViewModel | undefined>(() => {
    if (
      effectiveKeyModeLayout === null ||
      keyModeRuleIndex === undefined ||
      activeKeyPlatformId === null
    ) {
      return undefined;
    }
    return buildKeyGridViewModel({
      layout: effectiveKeyModeLayout,
      ruleIndex: keyModeRuleIndex,
      platform: activeKeyPlatformId,
      layerId: activeKeyLayerId,
      findingsByAddress: keyModeDiagnostics.byAddress,
    });
  }, [
    effectiveKeyModeLayout,
    keyModeRuleIndex,
    activeKeyPlatformId,
    activeKeyLayerId,
    keyModeDiagnostics,
  ]);

  // Stable empty view model so useGridNav (a hook — cannot be called
  // conditionally) always has a valid argument even before a real one exists.
  const emptyKeyGridViewModel = useMemo<KeyGridViewModel>(
    () => ({ platform: "", layerId: "", direction: "ltr", rows: [] }),
    [],
  );

  const handleSelectKeyCell = useCallback(
    (cell: KeyGridCellViewModel) => {
      selectKeyAddress(cell.address);
    },
    [selectKeyAddress],
  );

  const keyModeGridNav = useGridNav({
    viewModel: keyModeViewModel ?? emptyKeyGridViewModel,
    onSelectCell: handleSelectKeyCell,
  });

  // The selected cell's OWN view model (spec 063 T085-T089 composition) —
  // KeyInspector/AssignPanel both take `selectedCell: KeyGridCellViewModel |
  // null`, matching KeyGrid's own `selectedAddress` contract. Re-derived from
  // `keyModeViewModel` rather than tracked as separate state, so it can never
  // disagree with what the grid itself is currently showing for that address.
  const selectedKeyCell = useMemo<KeyGridCellViewModel | null>(() => {
    if (keyModeViewModel === undefined || selectedKeyAddress === null) {
      return null;
    }
    for (const row of keyModeViewModel.rows) {
      const found = row.keys.find((k) => k.address === selectedKeyAddress);
      if (found !== undefined) return found;
    }
    return null;
  }, [keyModeViewModel, selectedKeyAddress]);

  // T015 — the row `selectedKeyCell` belongs to, for `RemoveKeyDialog`'s
  // `rowKeys`/`isLastKeyInRow` inputs (that component has no row-membership
  // data of its own; see its module doc, "T099"). Re-derived from
  // `keyModeViewModel` for the same reason `selectedKeyCell` is above.
  const selectedKeyRow = useMemo(() => {
    if (keyModeViewModel === undefined || selectedKeyAddress === null) {
      return undefined;
    }
    return keyModeViewModel.rows.find((row) =>
      row.keys.some((k) => k.address === selectedKeyAddress),
    );
  }, [keyModeViewModel, selectedKeyAddress]);

  // Spec 065 T042 — the selected key's own IR node, for `GesturePanel`.
  // `KeyGridCellViewModel` summarizes sub-keys as COUNTS (keyGridViewModel.ts),
  // so the gesture panel needs the node itself. Resolved against the EFFECTIVE
  // (overlay-folded) layout, so a gesture the author added a moment ago is
  // present here on the next render — the same layout the grid renders from,
  // never a second source.
  const selectedKeyNode = useMemo(() => {
    if (effectiveKeyModeLayout === null || selectedKeyAddress === null) return null;
    const parts = parseTouchKeyAddress(selectedKeyAddress);
    if (parts === undefined) return null;
    const resolved = resolveKeyAddress(effectiveKeyModeLayout, parts);
    return resolved?.key ?? null;
  }, [effectiveKeyModeLayout, selectedKeyAddress]);

  // Spec 065 T036 — where the selected key sits, so `KeyPropertyPanel` can
  // decide which move buttons can act (FR-020: absent, never disabled). Derived
  // here rather than in the panel because the panel sees one cell and the
  // answer depends on the whole layer.
  const _selectedKeyPosition = useMemo(() => {
    if (keyModeViewModel === undefined || selectedKeyAddress === null) return undefined;
    for (let rowIndex = 0; rowIndex < keyModeViewModel.rows.length; rowIndex++) {
      const row = keyModeViewModel.rows[rowIndex]!;
      const keyIndex = row.keys.findIndex((k) => k.address === selectedKeyAddress);
      if (keyIndex === -1) continue;
      return {
        rowIndex,
        keyIndex,
        rowCount: keyModeViewModel.rows.length,
        rowLength: row.keys.length,
      };
    }
    return undefined;
  }, [keyModeViewModel, selectedKeyAddress]);

  // Spec 104 FR-025 (T020) — the selected key's identity view model for the
  // property panel: its FR-005 criterion, its production table and its
  // decision provenance, plus the FR-029 re-link offer when arm 0 holds
  // again. Built from the SAME effective layout and rule index the grid
  // renders from, and the spine records in the store — never a second
  // source, and no production logic outside the contracts resolver.
  const _selectedKeyIdentity = useMemo<KeyIdentityViewModel | undefined>(() => {
    if (
      ir === null ||
      effectiveKeyModeLayout === null ||
      keyModeRuleIndex === undefined ||
      selectedKeyAddress === null ||
      selectedKeyNode === null
    ) {
      return undefined;
    }
    const parts = parseTouchKeyAddress(selectedKeyAddress);
    if (parts === undefined) return undefined;
    return buildKeyIdentityViewModel({
      ir,
      ruleIndex: keyModeRuleIndex,
      layout: effectiveKeyModeLayout,
      platformId: parts.platform,
      layerId: parts.layerId,
      key: selectedKeyNode,
      decisions: keyIdentityDecisions,
      transplants: keyTransplants,
      bareMarkAllowedByMark,
    });
  }, [
    ir,
    effectiveKeyModeLayout,
    keyModeRuleIndex,
    selectedKeyAddress,
    selectedKeyNode,
    keyIdentityDecisions,
    keyTransplants,
    bareMarkAllowedByMark,
  ]);

  // FR-034's honest provenance statement — the same resolvedSeedSource this
  // gallery already threads through buildTouchLayoutJson/deriveSeedLayout
  // above, not a second detection.
  const keyModeProvenance: KeyGridProvenance =
    resolvedSeedSource === "reseed-from-desktop"
      ? "derived-from-base"
      : "imported-existing";

  // AssignPanel's T059 provenance-promotion fold (spec 063 T085-T089
  // composition) — see AssignPanel.tsx's own module doc, "Two write paths
  // bundled into one commit": Case A (reseed/derived-from-base) backs the
  // layout with `ir.touchLayout`; Case B (imported-existing) backs it with
  // the raw `touchLayoutJson` store field. `keyModeProvenance` above is
  // already the single source for which case applies — reused here rather
  // than a second Case A/B branch.
  //
  // T119 (US5 AS3): `inventoryChars` is the SAME collated confirmed inventory
  // `handleContinue`'s FR-008 gate audits, and `keyModeRuleIndex` is the SAME
  // index that gate resolves coverage through (`keyModeCoverageOptions`). Both
  // halves have to match for `blocksContinue` to predict the gate rather than
  // guess at it — the index half was wrong at first and is what let the inline
  // warning stay silent about a character the gate then refused (FR-036d).
  const keyEditGuardsOptions = useMemo(
    () => ({
      layout: effectiveKeyModeLayout ?? EMPTY_TOUCH_LAYOUT,
      ...(keyModeRuleIndex !== undefined ? { ruleIndex: keyModeRuleIndex } : {}),
      ...(ir !== null ? { ir } : {}),
      inventoryChars: inventory,
      i18n,
    }),
    [effectiveKeyModeLayout, keyModeRuleIndex, ir, inventory, i18n],
  );
  const {
    checkOperation: checkKeyEditOperation,
    checkRejections: checkKeyEditRejectionNotices,
  } = useKeyEditGuards(keyEditGuardsOptions);

  // T118 (FR-045): the REFUSAL surface, deliberately separate state from the
  // invalidation warnings below. The two are different verdicts with opposite
  // consequences — an invalidation warning describes an edit that DID happen
  // and is allowed to (FR-036f: "an editor must permit invalid intermediate
  // states"), while a rejection describes one that did NOT. Sharing one banner
  // would make "we saved this, look out" and "we did not save this" read alike.
  const [keyEditRejections, setKeyEditRejections] = useState<
    readonly KeyEditRejectionNotice[]
  >([]);
  // A confirmable rejection the author has acknowledged (`address:reason`), so
  // the second attempt at the SAME edit goes through. Keyed per edit rather than
  // as a single boolean so acknowledging one soft block never silently waives an
  // unrelated one on the next key.
  const [acknowledgedRejections, setAcknowledgedRejections] = useState<
    ReadonlySet<string>
  >(() => new Set());
  useEffect(() => {
    setKeyEditRejections([]);
  }, [selectedKeyAddress]);

  // FR-036f: the invalidation warning surfaces AT THE MOMENT of the edit
  // (checked synchronously in handleAssignPanelCommit below, before the
  // commit lands) — never deferred to the Continue gate. Cleared on a new
  // selection so a stale warning from a previous key never lingers.
  //
  // A commit can move the selection itself (Delete selects a neighbour; add,
  // rename and move follow the key), and that move must not wipe the warning
  // the same commit just raised. `warningsJustSetRef` marks warnings set since
  // the last render; the selection effect skips one clear for them, and the
  // effect after it retires the mark either way, so the author's next
  // selection change clears as before.
  const [keyEditInvalidationWarnings, setKeyEditInvalidationWarnings] =
    useState<readonly KeyEditInvalidationWarning[]>([]);
  const warningsJustSetRef = useRef(false);
  useEffect(() => {
    if (warningsJustSetRef.current) return;
    setKeyEditInvalidationWarnings([]);
  }, [selectedKeyAddress]);
  useEffect(() => {
    warningsJustSetRef.current = false;
  }, [keyEditInvalidationWarnings]);

  // T106 (FR-062): the characters a KEY EDIT has actually sent back to the
  // unplaced worklist — accumulated across commits, deliberately NOT re-derived
  // from the layout. This exists because "is this character currently
  // unplaced" and "did an edit of mine take its last mechanism away" are
  // different questions, and only the second one may re-open the by-character
  // walk. `keyGridProgress.unplacedChars` answers the first, and it legitimately
  // includes characters that were NEVER in the walk to begin with — a character
  // the shipped layout carries on a `T_` key with no rule behind it is
  // *detected* (it is in the file) yet *uncovered* (striking it produces
  // nothing), and the entry-parity rule (see `touchLettersToAdd` below) keeps
  // such a character out of the walk on purpose, reachable by its
  // CharScrollStrip chip instead. Folding the raw uncovered set into the walk
  // would drag every one of those in and silently move the walk's entry point,
  // so membership here is what bounds re-entry to characters an edit really
  // invalidated (`returnsToWorklist`, classified by `useKeyEditGuards`, itself
  // already scoped to characters the by-character walk had assigned).
  // `unplacedChars` remains the AUTHORITY on whether such a character is
  // *still* unplaced — the two are intersected, never summed (FR-036d: one
  // derived source, never two counters that can disagree), so re-placing a
  // returned character drops it back out of the walk on its own.
  const [returnedToWorklistChars, setReturnedToWorklistChars] = useState<
    readonly string[]
  >([]);

  // ---------------------------------------------------------------------------
  // Spec 104 T016 — editor-triggered key-identity severance (FR-016/FR-018).
  //
  // An AssignPanel commit that renames a `K_`-family key to a new id is an
  // identity change: the touch key stops being the typing keyboard's key.
  // On the Copy track (Track 1) the criteria apply directly — the severance
  // transplant runs at commit and the severance line shows in the details
  // column's live region. On the Adapt track (Track 2) the commit is HELD
  // in `pendingIdentityChoice` and decided inline in the key property
  // panel (FR-018's batch unit is the one key in front of the author):
  // sever (transplant runs), keep the link (the edit stands as authored,
  // no transplant), or — when the transplant refuses (FR-016's collapse) —
  // flag for manual definition instead of sever. Every outcome is recorded
  // on the decision spine (`touchKeyIdentity`); abandoning the panel
  // discards the held commit unrecorded, because nothing was decided.
  // ---------------------------------------------------------------------------

  /** A held Track 2 AssignPanel commit awaiting its identity choice. */
  interface PendingIdentityChoice {
    readonly result: AssignPanelCommitResult;
    readonly sourceId: string;
    readonly targetId: string;
    /** The source key's keycap label, for the severance line's value. */
    readonly physicalKeyLabel: string | undefined;
    /** The presentation-time plan — its outcome shapes the offered choice. */
    readonly plan: InlineSeverancePlan;
  }

  const [pendingIdentityChoice, setPendingIdentityChoice] =
    useState<PendingIdentityChoice | null>(null);
  const [identityChoiceSelection, setIdentityChoiceSelection] = useState<
    "sever" | "keep" | "flag"
  >("sever");
  /** The transient severance notice (live region); the durable record is on the spine. */
  const [severanceNotice, setSeveranceNotice] = useState<SeveranceNotice | null>(null);
  /** Set when a Track 1 severance refused — the key is flagged for manual definition. */
  const [severanceRefusedNotice, setSeveranceRefusedNotice] = useState(false);

  // ---------------------------------------------------------------------------
  // T013 — the single-writer commit chain (key-edit-overlay.md's own
  // language: "do not create a second write path"). `commitKeyEditCore` is
  // the ONE place every key-mode surface's guard-check / store-commit /
  // Case-A-Case-B promotion sequence lives — `handleAssignPanelCommit` below
  // delegates to it (keeping only its own AssignPanel-specific extras:
  // `result.nextIr`, the ALREADY-derived `result.promotedLayout`, and the
  // `charTouch` worklist pruning), and `commitKeyEditOp` (further below) is
  // the bare-op entry point every OTHER surface (`useKeyCommands`,
  // `RemoveKeyDialog`, `RenameDialog`'s own rename op, `FamilyApplyDialog`'s
  // fan-out) calls, deriving its own promoted layout via
  // `replayKeyEditOverlay` — the SAME primitive `keyModeOverlayReplay` above
  // already uses, never a second folding rule.
  // ---------------------------------------------------------------------------

  /**
   * Guard-check, commit, and Case A/B promote ONE key-edit op. `promotedLayout`
   * is supplied by the caller (either AssignPanel's own already-derived one,
   * or `commitKeyEditOp`'s replay-derived one) rather than computed here, so
   * this function stays the single place the PROMOTION SPLIT itself is
   * written, without also being the only place a promoted layout can come
   * from. `onGuardsPassed` runs after the rejection gate (FR-045: "the
   * invalid state never exists" — nothing here runs before it) and before the
   * store commit, so a caller needing to apply something else first (only
   * AssignPanel's `result.nextIr` today) can do so at the right moment.
   *
   * `options.rejectionRuleIndex` is the rule index the FR-045 rejection gate
   * judges against when the commit bundles its own IR (AssignPanel's guard
   * synthesis in `result.nextIr`, or the severance-merged IR): the op and
   * its rules land in one commit, so the gate must see the post-commit
   * index — against the pre-commit index a guarded `T_` mint reads as a
   * dead key and the commit is hard-refused before it can ever land
   * (spec 104 FR-013; see `useKeyEditGuards.checkRejections`).
   */
  const commitKeyEditCore = useCallback(
    (
      op: PendingKeyEditOperation,
      promotedLayout: TouchLayoutIR,
      onGuardsPassed?: () => void,
      options?: {
        readonly rejectionRuleIndex?: TouchKeyRuleIndex | undefined;
        /**
         * The IR the commit bundles (AssignPanel's synthesis, the severance
         * merge). On Open it rides in the touch change as its rules half and
         * `onGuardsPassed` is NOT run: the apply seam is the only writer of the
         * working IR, so a declined, pending or failed change leaves it alone.
         */
        readonly bundledIr?: KeyboardIR | undefined;
        /**
         * Runs once the commit has landed: at once on Copy; on Open when the
         * change is in the file (now, after the author agreed, or when its group
         * is written). Never for a decline or a failure.
         */
        readonly afterApplied?: (() => void) | undefined;
      },
    ): { committed: boolean; warnings: readonly KeyEditInvalidationWarning[] } => {
      // T118 (FR-045) FIRST: there is no point warning about a lost character
      // for an edit that is about to be refused. A hard rejection returns
      // without touching the store at all — that is what "the invalid state
      // never exists" means, and why no finding is emitted for it.
      // Open with a touch file that cannot be read: read-only (the notice says so).
      if (openTouchUnreadable) return { committed: false, warnings: [] };
      const rejections = checkKeyEditRejectionNotices(op, options?.rejectionRuleIndex);
      const unwaived = rejections.filter(
        (r) => r.blocking || !acknowledgedRejections.has(`${op.address}:${r.reason}`),
      );
      if (unwaived.length > 0) {
        setKeyEditRejections(unwaived);
        // A confirmable rejection is recorded as acknowledged NOW, so repeating
        // the same edit proceeds. Propose-then-confirm (spec v1.3.1 §3c): the
        // first attempt states the risk, the second carries it out.
        const waivable = unwaived.filter((r) => !r.blocking);
        if (waivable.length > 0) {
          setAcknowledgedRejections((prev) => {
            const next = new Set(prev);
            for (const r of waivable) next.add(`${op.address}:${r.reason}`);
            return next;
          });
        }
        return { committed: false, warnings: [] };
      }
      setKeyEditRejections([]);

      const warnings = checkKeyEditOperation(op);
      setKeyEditInvalidationWarnings(warnings);
      if (warnings.length > 0) warningsJustSetRef.current = true;

      if (!openTouch) onGuardsPassed?.();

      const store = useWorkingCopyStore.getState();

      // A character this edit invalidated AND that has lost its LAST mechanism
      // anywhere returns to the unplaced worklist (T106, FR-062). Shared by the
      // overlay path and the Open path (which runs it once the edit is written).
      const returnLostToWorklist = (): void => {
        const lostForGood = warnings.filter((w) => w.returnsToWorklist).map((w) => w.char);
        if (lostForGood.length === 0) return;
        setCharTouch((prev) => {
          let next: Map<string, TouchAssignment> | null = null;
          for (const ch of lostForGood) {
            if (prev.has(ch)) {
              if (next === null) next = new Map(prev);
              next.delete(ch);
            }
          }
          return next ?? prev;
        });
        setReturnedToWorklistChars((prev) => {
          const merged = new Set(prev);
          const before = merged.size;
          for (const ch of lostForGood) merged.add(ch);
          return merged.size === before ? prev : [...merged];
        });
      };

      if (openTouch) {
        // Open: the edit goes into the touch file (one change, one undo record);
        // the overlay gets the op only as a record once it is there.
        const outcome = commitTouchOpOnOpen(
          {
            op,
            // AssignPanel's synthesized rules ride in the same change.
            rulesIr: options?.bundledIr,
            onApplied: () => {
              returnLostToWorklist();
              options?.afterApplied?.();
            },
          },
          openTouchLabel,
        );
        return { committed: outcome !== "failed", warnings };
      }

      store.commitKeyEdit(op);

      if (keyModeProvenance === "derived-from-base") {
        // `store.ir` is read AFTER `onGuardsPassed` — the moment AssignPanel's
        // own `result.nextIr` (a freshly minted rule) would already have
        // landed via `setWorkingIR` — so the promoted layout is stitched onto
        // the FRESH ir, never a stale one.
        const base = store.ir;
        if (base !== null) {
          store.setWorkingIR({ ...base, touchLayout: promotedLayout });
        }
      } else {
        // Case B (imported / import-adapt) — splice the committed op onto the
        // RAW JSON via the Case B applier, never through the IR.
        //
        // This used to be `setTouchLayoutJson(emitTouchLayout(promotedLayout))`,
        // and that was a spec 035 R9 violation with teeth (found by spec 065
        // T016, when the SC-006 walk was un-skipped and measured): because
        // `projectWorkingCopyVfs` step 0 injects `touchLayoutJson` straight into
        // `.keyman-touch-layout`, an IR re-emit here WAS the emitted artifact.
        // One key edit therefore rewrote all 112 keys of bambara's shipped
        // layout — every key gaining `p: "hand-set"` (provenance is materialised
        // on deserialize by design, FR-009, then written back out by `emitKey`)
        // and `sp`/`width`/`pad` normalising to the IR's numbers. The provenance
        // stamp is the damaging half: `hand-set` is the never-auto-clobber tag,
        // so a single touch edit made the whole layout immune to re-propagation.
        // The IR also drops what it does not model — per-key `layer`/`default`,
        // platform `displayUnderlying`/`fontsize` — which is the loss
        // `applyKeyEditsToRawJson` was written to prevent in the first place.
        //
        // The op is read back from the overlay AFTER `commitKeyEdit` so it
        // carries its assigned `seq` (the applier reports warnings by it).
        // Applying only THIS op reproduces the same content as replaying the
        // whole overlay, because every earlier op is already spliced into
        // `touchLayoutJson`; and `layoutForLintAndGate` re-parses this string,
        // so the live grid stays current either way.
        //
        // `touchLayoutJson` is null until the first edit decides to emit (the
        // R11 matrix), so the seed is the BASE's shipped raw JSON — which is
        // the whole point: that string is the fidelity this branch exists to
        // preserve. `touchLayoutJson` must carry the edit, because
        // `serializeWorkingCopy` does not pass `keyEditOps` to the projection,
        // leaving step 1.7 inert on the output path — this string is the only
        // route a key edit reaches the artifact. (That gap is why splicing here
        // cannot double-apply against 1.7, and it is recorded as its own
        // finding rather than widened into here.)
        //
        // A reseed-from-desktop layout has no shipped source to be faithful to,
        // so the IR emit remains right for it — that is the one case where
        // there is nothing to lose, and it is also what SC-006 itself says.
        const committedState = useWorkingCopyStore.getState();
        const rawJson = committedState.touchLayoutJson ?? resolveStartTouchJson(startVfs) ?? null;
        const committedOp = committedState.keyEditOverlay.ops.at(-1);
        let spliced = false;
        if (rawJson !== null && committedOp !== undefined) {
          try {
            const result = applyKeyEditsToRawJson(rawJson, [committedOp]);
            for (const w of result.warnings) devLog.warn("[TouchGallery]", w);
            store.setTouchLayoutJson(result.json);
            spliced = true;
          } catch (err) {
            devLog.error("[TouchGallery] Case B key-edit raw-JSON splice failed:", err);
          }
        }
        if (!spliced) store.setTouchLayoutJson(emitTouchLayout(promotedLayout));
      }

      returnLostToWorklist();
      options?.afterApplied?.();

      return { committed: true, warnings };
    },
    [checkKeyEditOperation, checkKeyEditRejectionNotices, acknowledgedRejections, keyModeProvenance, openTouch, openTouchLabel, openTouchUnreadable, startVfs],
  );

  // T013 (FR-065) — offer the layer-family fan-out after an edit that can
  // actually leave the family out of step, per `FamilyApplyDialog.tsx`'s own
  // module doc ("the seam it was designed for"). Scoped to the ACTIVE
  // platform's declared layer family the edited layer belongs to; a family of
  // one (no siblings) offers nothing — there is nothing to fan out to.
  //
  // TWO predicates gate this, and they are not the same question:
  //
  //   - `isFamilyApplicableOp` (the dialog's own) — CAN this op be fanned out
  //     at all. A capability.
  //   - `keyEditAffectsFamilyParallelism` (engine, `layerFamilies.ts`) — SHOULD
  //     the question be asked, i.e. can this edit make the family non-parallel
  //     in the terms `findFamilyParallelismBreaks` itself checks. A policy.
  //
  // The trigger used to be the capability alone, which asked about every `set`
  // — including a keycap edit, and including a key-type change between the
  // ordinary classes. Both are properties FR-068 exempts precisely BECAUSE a
  // family may legitimately differ on them (`default` carries `a` where `shift`
  // carries `A`), so the dialog was firing on edits its own detector would
  // never flag. That is not merely noisy: the dialog starts with every sibling
  // CHECKED (FR-065's "the default must be the proposal"), so an author
  // dismissing it by reflex fans a blank/spacer across the whole family and
  // finds an inert key waiting on every layer — the defect of record here.
  //
  // The policy lives in the engine beside the check it mirrors, never restated
  // here: a second opinion about which properties a family may differ on is
  // exactly how the two would drift apart.
  const maybeOfferFamilyApply = useCallback(
    (op: PendingKeyEditOperation, beforeSp: number | undefined) => {
      if (activeKeyPlatformEntry === undefined) return;
      if (!keyEditAffectsFamilyParallelism(op, beforeSp)) return;
      const parts = parseTouchKeyAddress(op.address);
      if (parts === undefined) return;
      const grouping = groupLayerFamilies(activeKeyPlatformEntry.layers.map((l) => l.id));
      const family = grouping.families.find((f) => f.layerIds.includes(parts.layerId));
      if (family === undefined || family.layerIds.length <= 1) return;

      // A family with siblings is still not a family with ANSWERABLE siblings.
      // The dialog correlates by key id, so a member that spells this key
      // differently resolves as unavailable — and a key whose id is unique per
      // layer BY CONSTRUCTION makes every member unavailable at once. The
      // desktop carve's `T_removed_<n>` placeholders are exactly that: the
      // counter runs across the whole layout, so the carved key on `rightalt`
      // is `T_removed_3` where its `rightalt-shift` counterpart is
      // `T_removed_9`, and no sibling ever resolves.
      //
      // The dialog disables Apply when nothing is selectable (`canConfirm`),
      // which for that case means a modal offering a choice it can never
      // accept — the author can only Cancel, and reported it as a dialog that
      // "can't be successfully confirmed". Asking a question with no available
      // answer is worse than not asking: there is nothing to fan out to, so the
      // anchor-only edit already committed IS the whole outcome.
      //
      // Reuses the dialog's own exported enumeration rather than restating what
      // "applicable" means — a second opinion here is how the gate and the
      // dialog would come to disagree about which members count.
      const applicable = enumerateFamilyApplyTargets(
        effectiveKeyModeLayout ?? EMPTY_TOUCH_LAYOUT,
        op.address,
        family.layerIds,
      ).filter((target) => !target.isAnchor && target.resolved);
      if (applicable.length === 0) return;

      setFamilyApplyState({ op: op as FamilyApplyOp, familyLayerIds: family.layerIds });
    },
    [activeKeyPlatformEntry, effectiveKeyModeLayout],
  );

  /**
   * The `sp` the key at `address` carries in the CURRENT effective layout, for
   * `maybeOfferFamilyApply`'s frame-boundary test. `undefined` both for a key
   * with no declared `sp` (the wire default is character/0, which is correctly
   * not a frame class) and for an address that does not resolve — the two are
   * not worth distinguishing here, since neither is a frame key.
   */
  const resolveKeyEditSubjectSp = useCallback(
    (address: string): number | undefined => {
      if (effectiveKeyModeLayout === null) return undefined;
      const parts = parseTouchKeyAddress(address);
      if (parts === undefined) return undefined;
      return resolveKeyAddress(effectiveKeyModeLayout, parts)?.key.sp;
    },
    [effectiveKeyModeLayout],
  );

  // T013 — the bare-op entry point every key-mode surface OTHER than
  // AssignPanel commits through (`useKeyCommands`'s add, `RemoveKeyDialog`'s
  // suppress/remove, `RenameDialog`'s rename op, `FamilyApplyDialog`'s
  // fan-out ops, and every `onApplyFix` fix that maps to a single op). Derives
  // its own promoted layout by replaying the CURRENT overlay plus `op` onto
  // `layoutForLintAndGate` — the same primitive `keyModeOverlayReplay` already
  // uses — so this is never a second folding rule. Returns whether the op
  // actually committed, so a caller can decide whether to close its own
  // transient UI state (a dialog, a picker) only on success.
  const commitKeyEditOp = useCallback(
    (
      op: PendingKeyEditOperation,
      options?: {
        readonly offerFamilyApply?: boolean;
        /** Runs once the edit has landed (on Open: when the file holds it). */
        readonly afterApplied?: () => void;
      },
    ): boolean => {
      if (openTouchUnreadable || (layoutForLintAndGate === null && !openTouch)) return false;

      // Read BEFORE the commit: `keyEditAffectsFamilyParallelism` asks whether
      // an `sp` change crosses the frame boundary, which is a claim about the
      // transition. Resolved after the commit it would compare the new value
      // with itself and never see a crossing at all.
      const beforeSp = resolveKeyEditSubjectSp(op.address);

      const currentOps = useWorkingCopyStore.getState().keyEditOverlay.ops;
      const asIfCommitted = { ...op, seq: currentOps.length } as KeyEditOperation;
      let promotedLayout: TouchLayoutIR;
      try {
        // Open: the file is written, not promoted from a replay.
        promotedLayout = openTouch
          ? (fileTouchLayout ?? EMPTY_TOUCH_LAYOUT)
          : replayKeyEditOverlay(layoutForLintAndGate ?? EMPTY_TOUCH_LAYOUT, {
              ops: [...currentOps, asIfCommitted],
            }).layout;
      } catch (err) {
        devLog.error("[TouchGallery] commitKeyEditOp promotion derivation failed:", err);
        return false;
      }

      // Selection-follow and the family offer run once the edit has landed
      // (`afterApplied`): at once on Copy; on Open only when the file holds it,
      // never for a decline, a failure, or an op still waiting in its group.
      const afterApplied = (): void => {
        // The SAME "a successful commit must not silently strand the selection"
        // rule `handleAssignPanelCommit` applies for a renaming `set`, extended
        // to `add` (the new key's own address) and to a moved/copied key (which
        // keeps its id on the target layer).
        const parts = parseTouchKeyAddress(op.address);
        if (parts !== undefined) {
          if (op.kind === "set" && op.fields.id !== undefined) {
            selectKeyAddress(touchKeyAddress(parts.platform, parts.layerId, op.fields.id));
          } else if (op.kind === "add") {
            selectKeyAddress(touchKeyAddress(parts.platform, parts.layerId, op.key.id));
          } else if (op.kind === "moveToLayer" || op.kind === "copyToLayer") {
            selectKeyAddress(touchKeyAddress(parts.platform, op.toLayer, parts.keyId));
          }
        }
        if ((options?.offerFamilyApply ?? true) && isFamilyApplicableOp(op)) {
          maybeOfferFamilyApply(op, beforeSp);
        }
        options?.afterApplied?.();
      };

      const { committed } = commitKeyEditCore(op, promotedLayout, undefined, { afterApplied });
      if (!committed) return false;

      return committed;
    },
    [
      layoutForLintAndGate,
      openTouch,
      openTouchUnreadable,
      fileTouchLayout,
      commitKeyEditCore,
      maybeOfferFamilyApply,
      resolveKeyEditSubjectSp,
      selectKeyAddress,
    ],
  );

  // -- Spec 104 T016 helpers (see the state block above) ----------------------

  /** The commit exactly as AssignPanel authored it (the pre-104 behaviour). */
  const commitAssignmentAsAuthored = (
    result: AssignPanelCommitResult,
    /** Runs once the commit has landed (on Open: when the file holds it). */
    onDone?: () => void,
  ): boolean => {
    const followRename = (): void => {
      // touchKeyAddress.ts builds the address from the key's OWN id, so a
      // "set" op that renames the key (the U_/T_ minting path — virtually
      // always) changes the address that SAME key now resolves under. Follow
      // it — a successful commit must not silently strand the selection (and
      // with it, the inspector/panel, which both read `selectedKeyCell`
      // derived from this address) on an address nothing answers to anymore.
      if (result.op.kind === "set" && result.op.fields.id !== undefined) {
        const parts = parseTouchKeyAddress(result.op.address);
        if (parts !== undefined) {
          selectKeyAddress(touchKeyAddress(parts.platform, parts.layerId, result.op.fields.id));
        }
      }
      onDone?.();
    };
    const { committed } = commitKeyEditCore(
      result.op,
      result.promotedLayout,
      () => {
        if (result.nextIr !== undefined) {
          useWorkingCopyStore.getState().setWorkingIR(result.nextIr);
        }
      },
      // A guard-station commit carries its rules in `nextIr`; the rejection
      // gate judges the commit as a whole (op + synthesized rules), never
      // the bare op against the pre-commit IR.
      {
        rejectionRuleIndex:
          result.nextIr !== undefined ? buildTouchKeyRuleIndex(result.nextIr) : undefined,
        bundledIr: result.nextIr,
        afterApplied: followRename,
      },
    );
    return committed;
  };

  /** Append a plan's transplant record + decision to the decision spine. */
  const appendSeveranceRecords = (plan: InlineSeverancePlan): void => {
    const store = useWorkingCopyStore.getState();
    let next = appendTransplantRecord(store.touchKeyIdentity, plan.speculative.record);
    next = appendIdentityDecision(next, plan.speculative.decision);
    store.setTouchKeyIdentity(next);
  };

  /**
   * Commit an assignment WITH its severance transplant: the panel op goes
   * through the single-writer chain with the merged IR (transplant composed
   * with the panel's synthesis — see `mergeSeveranceWithSynthesis`), then
   * the layer-family sibling occurrences the transplant re-keyed follow as
   * ordinary rename ops (the anchor itself is renamed by the panel op).
   */
  const commitAssignmentWithSeverance = (
    result: AssignPanelCommitResult,
    plan: InlineSeverancePlan,
    anchorLayerId: string,
    /** Runs once the commit has landed (on Open: when the file holds it). */
    onDone?: () => void,
  ): boolean => {
    if (ir === null || effectiveKeyModeLayout === null) return false;
    const mergedIr = mergeSeveranceWithSynthesis({
      plan: plan.speculative,
      baseIr: ir,
      nextIr: result.nextIr,
      anchorLayerId,
    });
    let committed = false;
    // True once the commit has landed (on Open: the file holds it). The result is
    // this, not "not refused": a pending, declined or failed change is not committed.
    let landed = false;
    // On Open the anchor op (with its merged rules) and the sibling renames are one
    // change; on Copy `groupOnOpen` just runs the body.
    groupOnOpen(() => {
      committed = commitKeyEditCore(
        result.op,
        result.promotedLayout,
        () => {
          useWorkingCopyStore.getState().setWorkingIR(mergedIr);
        },
        // Same bundled-IR rule as the as-authored path: judge the rejection
        // gate against the merged (transplant + synthesis) IR this commit
        // installs, not the pre-commit IR.
        {
          rejectionRuleIndex: buildTouchKeyRuleIndex(mergedIr),
          bundledIr: mergedIr,
          afterApplied: () => {
            if (result.op.kind === "set" && result.op.fields.id !== undefined) {
              const parts = parseTouchKeyAddress(result.op.address);
              if (parts !== undefined) {
                selectKeyAddress(touchKeyAddress(parts.platform, parts.layerId, result.op.fields.id));
              }
            }
            landed = true;
            appendSeveranceRecords(plan);
            onDone?.();
          },
        },
      ).committed;
      if (!committed) return;
      const affected = new Set(plan.speculative.layersAffected);
      for (const platform of effectiveKeyModeLayout.platforms) {
        if (platform.id !== plan.platformId) continue;
        for (const layer of platform.layers) {
          if (!affected.has(layer.id)) continue;
          const nextOccurrence = createKeyOccurrenceCounter();
          for (const row of layer.rows) {
            for (const key of row.keys) {
              const occurrence = nextOccurrence(key.id);
              if (key.id !== plan.sourceId) continue;
              const address = touchKeyAddress(platform.id, layer.id, key.id, occurrence);
              if (address === result.op.address) continue;
              commitKeyEditOp(
                { kind: "rename", address, toId: plan.targetId },
                { offerFamilyApply: false },
              );
            }
          }
        }
      }
    });
    return landed;
  };

  /** The severance notice for a completed severance (contracts §6, FR-026). */
  const showSeveranceNotice = (physicalKeyLabel: string | undefined): void => {
    setSeveranceRefusedNotice(false);
    setSeveranceNotice(
      physicalKeyLabel !== undefined
        ? {
            descriptorId: SEVERANCE_LINE_DESCRIPTOR_ID,
            values: { physicalKeyLabel },
          }
        : { descriptorId: SEVERANCE_LINE_NO_PHYSICAL_DESCRIPTOR_ID, values: {} },
    );
  };

  // ONE commit call site for AssignPanel's `onCommit` (spec 063 T085-T089
  // composition) — reuses the EXISTING key-edit overlay / undo-stack action
  // (`commitKeyEdit`, landed in Phase 5b) and the EXISTING overlay-preserving
  // IR setter (`setWorkingIR`, spec-014's mutate seam) rather than adding a
  // second write path. AssignPanel itself never calls either — see that
  // file's own module doc, "Store-free, like every other file in this
  // directory". Delegates the guard/commit/promotion core to
  // `commitKeyEditCore` (T013) — see that function's own doc for why the
  // Case A/B split lives there now rather than being re-derived here.
  //
  // Spec 104 T016: a commit that renames a `K_`-family key is an identity
  // change (see the state block above). Creation (no base keyboard) keeps
  // the plain path — there is no inherited link to sever.
  const _handleAssignPanelCommit = (result: AssignPanelCommitResult): void => {
      setSeveranceNotice(null);
      setSeveranceRefusedNotice(false);
      const parts =
        result.op.kind === "set" ? parseTouchKeyAddress(result.op.address) : undefined;
      const targetId = result.op.kind === "set" ? result.op.fields.id : undefined;
      const sourceId = parts?.keyId;
      const isIdentityChange =
        parts !== undefined &&
        parts.sub === undefined &&
        targetId !== undefined &&
        sourceId !== undefined &&
        sourceId !== targetId &&
        sourceId.startsWith("K_");
      const storeNow = useWorkingCopyStore.getState();
      const track = identityTrackFor(storeNow.instantiationMode);
      if (
        !isIdentityChange ||
        track === "creation" ||
        ir === null ||
        effectiveKeyModeLayout === null ||
        parts === undefined ||
        sourceId === undefined ||
        targetId === undefined
      ) {
        commitAssignmentAsAuthored(result);
        return;
      }

      const resolved = resolveKeyAddress(effectiveKeyModeLayout, parts);
      const physicalKeyLabel =
        resolved !== undefined && resolved.key.text !== undefined && resolved.key.text.length > 0
          ? resolved.key.text
          : undefined;
      const plan = planInlineSeverance({
        ir,
        layout: effectiveKeyModeLayout,
        platformId: parts.platform,
        anchorLayerId: parts.layerId,
        sourceId,
        targetId,
        track,
        proposer: track === "adapt" ? "author" : "criteria",
      });

      if (track === "adapt") {
        // FR-017: an identical choice the author already answered
        // (keep-the-link / flag-for-manual) against the same bound-rules
        // state is NOT re-presented — the standing answer commits the
        // edit as authored. A changed fingerprint or a newer decision
        // for the key re-opens the question below.
        const standing = standingIdentityChoice(storeNow.touchKeyIdentity, {
          keyRef: result.op.address,
          sourceId,
          targetId,
          ir,
        });
        if (standing !== undefined) {
          commitAssignmentAsAuthored(result);
          return;
        }
        // FR-018: hold the commit; the choice is decided inline in the
        // key property panel (rendered in the details column below).
        setPendingIdentityChoice({ result, sourceId, targetId, physicalKeyLabel, plan });
        setIdentityChoiceSelection(
          plan.speculative.record.outcome === "refused" ? "keep" : "sever",
        );
        return;
      }

      // Track 1 (Copy): the criteria apply directly (FR-016's other half).
      if (plan.speculative.record.outcome === "completed") {
        commitAssignmentWithSeverance(result, plan, parts.layerId, () => showSeveranceNotice(physicalKeyLabel));
      } else {
        // Refusal: the author's edit stands as authored; the key is
        // flagged for manual definition with the refusal recorded.
        commitAssignmentAsAuthored(result, () => {
          appendSeveranceRecords(plan);
          setSeveranceRefusedNotice(true);
        });
      }
  };

  /**
   * Spec 104 T016 — resolve a held Track 2 identity choice. Sever runs the
   * transplant (re-planned against the current state; a state change that
   * turned it into a refusal lands on the flag path instead). Keep and
   * flag both let the edit stand as authored — keep records the author's
   * kept-by-choice decision, flag records the refusal + flagged-manual
   * decision as outstanding manual work.
   */
  const handleIdentityChoiceConfirm = (): void => {
    const pending = pendingIdentityChoice;
    if (pending === null) return;
    setPendingIdentityChoice(null);
    const answer = identityChoiceSelection;
    const { result } = pending;
    const parts = parseTouchKeyAddress(result.op.address);
    if (parts === undefined) {
      commitAssignmentAsAuthored(result);
      return;
    }

    if (answer === "sever" && ir !== null && effectiveKeyModeLayout !== null) {
      const plan = planInlineSeverance({
        ir,
        layout: effectiveKeyModeLayout,
        platformId: parts.platform,
        anchorLayerId: parts.layerId,
        sourceId: pending.sourceId,
        targetId: pending.targetId,
        track: "adapt",
        proposer: "author",
        authorAnswer: "sever-the-link",
      });
      if (plan.speculative.record.outcome === "completed") {
        commitAssignmentWithSeverance(result, plan, parts.layerId, () => showSeveranceNotice(pending.physicalKeyLabel));
        return;
      }
      // State changed under the held choice and severance now refuses:
      // fall through to the flag path with the fresh refusal.
      commitAssignmentAsAuthored(result, () => {
        appendSeveranceRecords(plan);
        setSeveranceRefusedNotice(true);
      });
      return;
    }

    // The keep / flag record follows the edit once it has landed (on Open: once the file holds it).
    const recordAnswer = (): void => {
    const store = useWorkingCopyStore.getState();
    if (answer === "keep") {
      const decisionRecordId = mintRecordId(store.touchKeyIdentity, "decision", result.op.address);
      let next = appendIdentityDecision(store.touchKeyIdentity, {
        recordId: decisionRecordId,
        keyRef: result.op.address,
        action: "kept-by-choice",
        criterion: "FR-011",
        track: "adapt",
        proposer: "author",
        authorAnswer: "keep-the-link",
        hostSet: ["US"],
        recordedAt: Date.now(),
      });
      // FR-017: pin the answer to the bound-rules state it was made
      // against, so an identical later edit is not re-presented while
      // that state stands (see standingIdentityChoice).
      if (ir !== null) {
        next = appendIdentityChoiceState(next, {
          keyRef: result.op.address,
          sourceId: pending.sourceId,
          targetId: pending.targetId,
          fingerprint: identityChoiceFingerprint(ir, pending.sourceId),
          decisionRecordId,
          recordedAt: Date.now(),
        });
      }
      store.setTouchKeyIdentity(next);
    } else {
      // flag: the presentation plan's refusal stands as the record.
      appendSeveranceRecords({
        ...pending.plan,
        speculative: {
          ...pending.plan.speculative,
          decision: {
            ...pending.plan.speculative.decision,
            proposer: "author",
            authorAnswer: "flag-for-manual-definition",
          },
        },
      });
      // FR-017: the flag answer is pinned the same way as keep.
      if (ir !== null) {
        const after = useWorkingCopyStore.getState();
        after.setTouchKeyIdentity(
          appendIdentityChoiceState(after.touchKeyIdentity, {
            keyRef: result.op.address,
            sourceId: pending.sourceId,
            targetId: pending.targetId,
            fingerprint: identityChoiceFingerprint(ir, pending.sourceId),
            decisionRecordId: pending.plan.speculative.decision.recordId,
            recordedAt: Date.now(),
          }),
        );
      }
      setSeveranceRefusedNotice(true);
    }
    };
    commitAssignmentAsAuthored(result, recordAnswer);
  };

  // Abandoning the held choice (selecting another key) discards the held
  // commit unrecorded — nothing was decided or applied (FR-017's decline
  // is an explicit answer, not a navigation side effect).
  useEffect(() => {
    if (
      pendingIdentityChoice !== null &&
      selectedKeyAddress !== null &&
      selectedKeyAddress !== pendingIdentityChoice.result.op.address
    ) {
      setPendingIdentityChoice(null);
    }
  }, [pendingIdentityChoice, selectedKeyAddress]);

  /** The transient severance notices (details column live region). */
  const _renderSeveranceNotices = (): React.ReactNode => {
    const physicalKeyLabel = severanceNotice?.values.physicalKeyLabel ?? "";
    return (
      <>
        {severanceNotice !== null && (
          <p
            role="status"
            aria-live="polite"
            data-testid="touch-key-severance-notice"
            style={{ margin: 0, fontSize: 12, fontFamily: FONT }}
          >
            {severanceNotice.descriptorId === SEVERANCE_LINE_NO_PHYSICAL_DESCRIPTOR_ID ? (
              <Trans id="touchKeyIdentity.severanceLineNoPhysicalKey">
                This touch key is on its own: it types only what you set here, and no
                typing-keyboard key controls it.
              </Trans>
            ) : (
              <Trans id="touchKeyIdentity.severanceLine">
                This touch key is now on its own: it types only what you set here, and changing the{" "}
                {physicalKeyLabel} key on the typing keyboard won't change it.
              </Trans>
            )}
          </p>
        )}
        {severanceRefusedNotice && (
          <p
            role="status"
            aria-live="polite"
            data-testid="touch-key-severance-refused-notice"
            style={{ margin: 0, fontSize: 12, fontFamily: FONT }}
          >
            <Trans id="touch.keyIdentity.choice.flaggedNotice">
              This key is flagged for manual definition — its rules couldn't be copied over
              automatically, so its other layers need rules written by hand.
            </Trans>
          </p>
        )}
      </>
    );
  };

  /**
   * Spec 104 T016 (FR-018) — a held Track 2 commit's identity choice,
   * decided inline in the key property panel at commit. The transplant
   * refusal collapses the choice to keep vs flag (FR-016), with the
   * refusing binding shown.
   */
  const _renderIdentityChoice = (): React.ReactNode => {
    const pending = pendingIdentityChoice;
    if (pending === null) return null;
    const physicalKeyLabel = pending.physicalKeyLabel ?? "";
    const refusalBinding = pending.plan.refusalBinding ?? "";
    const refused = pending.plan.speculative.record.outcome === "refused";
    return (
      <div
        data-testid="touch-key-identity-choice"
        style={{
          border: "1px solid var(--app-border)",
          borderRadius: 4,
          padding: "10px 12px",
          display: "flex",
          flexDirection: "column",
          gap: 6,
        }}
      >
        <strong style={{ fontSize: 13 }}>
          <Trans id="touch.keyIdentity.choice.heading">
            This edit gives the key its own behaviour
          </Trans>
        </strong>
        <span style={{ fontSize: 12 }}>
          <Trans id="touch.keyIdentity.choice.detail">
            You're changing what {pending.sourceId} types on the touch keyboard. Should this touch
            key keep following the typing keyboard, or stand on its own?
          </Trans>
        </span>
        {refused && (
          <span style={{ fontSize: 12 }}>
            <Trans id="touch.keyIdentity.choice.refusal">
              This key's rules can't be copied over: {refusalBinding} You can keep the link, or flag
              the key and define it by hand.
            </Trans>
          </span>
        )}
        {!refused && (
          <label style={{ fontSize: 12 }}>
            <input
              type="radio"
              name="touch-key-identity-choice"
              checked={identityChoiceSelection === "sever"}
              onChange={() => setIdentityChoiceSelection("sever")}
            />{" "}
            <Trans id="touch.keyIdentity.choice.severOption">
              Put this key on its own (recommended)
            </Trans>
            {" — "}
            {pending.physicalKeyLabel !== undefined ? (
              <Trans id="touchKeyIdentity.severanceLine">
                This touch key is now on its own: it types only what you set here, and changing the{" "}
                {physicalKeyLabel} key on the typing keyboard won't change it.
              </Trans>
            ) : (
              <Trans id="touchKeyIdentity.severanceLineNoPhysicalKey">
                This touch key is on its own: it types only what you set here, and no typing-keyboard
                key controls it.
              </Trans>
            )}
          </label>
        )}
        <label style={{ fontSize: 12 }}>
          <input
            type="radio"
            name="touch-key-identity-choice"
            checked={identityChoiceSelection === "keep"}
            onChange={() => setIdentityChoiceSelection("keep")}
          />{" "}
          <Trans id="touch.keyIdentity.choice.keepOption">Keep the link</Trans>
          {" — "}
          <Trans id="touch.keyIdentity.choice.keepConsequence">
            The typing keyboard's rules for this key will keep applying to this touch key, including
            any changes made to them later.
          </Trans>
        </label>
        {refused && (
          <label style={{ fontSize: 12 }}>
            <input
              type="radio"
              name="touch-key-identity-choice"
              checked={identityChoiceSelection === "flag"}
              onChange={() => setIdentityChoiceSelection("flag")}
            />{" "}
            <Trans id="touch.keyIdentity.choice.flagOption">
              Flag it — I'll define this key by hand
            </Trans>
          </label>
        )}
        <div style={{ display: "flex", gap: 8 }}>
          <button type="button" onClick={handleIdentityChoiceConfirm}>
            <Trans id="touch.keyIdentity.choice.confirm">Use this choice</Trans>
          </button>
        </div>
      </div>
    );
  };

  // ---------------------------------------------------------------------------
  // T013 — the seven previously-orphaned surfaces (FR-002): `useKeyCommands`
  // (this section), `KeyGridCommandMenu`/`RemoveKeyDialog`/`RenameDialog`/
  // `FamilyApplyDialog`/`FindPanel` (mounted in the JSX below), and
  // `useModeContextCarry` (wired into `handleSwitchTouchEditorMode` further
  // down, after `currentChar`/`setCurrentChar` exist).
  // ---------------------------------------------------------------------------

  /** T118-style rejection surface for `useKeyCommands`' own `KeyIdRejectionReason` union — a DIFFERENT union from `KeyEditRejection["reason"]` (RenameDialog.tsx's `useRejectionReasonText` is the existing composer for exactly this union; this mirrors it rather than reimplementing it, and maps the reason onto the closest `KeyEditRejectionNotice.reason` literal so the SAME rendered surface, `key-edit-rejections`, carries it). */
  const composeKeyIdRejectionMessage = useCallback(
    (reason: KeyIdRejectionReason): string => {
      switch (reason) {
        case "malformed":
          return t({
            id: "editor.assignLoop.keyGrid.addKeyAfter.reject.malformed",
            message: "That key could not be added — its position is not addressable.",
          });
        case "duplicate-in-layer":
          return t({
            id: "editor.assignLoop.keyGrid.addKeyAfter.reject.duplicateInLayer",
            message: "Another key on this layer already uses the id the new key would get. Rename or remove it first.",
          });
        case "case-only-collision":
          return t({
            id: "editor.assignLoop.keyGrid.addKeyAfter.reject.caseOnlyCollision",
            message: "The new key's id differs only by letter case from an existing one — Keyman treats the two as the same key.",
          });
        case "unicode-out-of-range":
        case "unicode-unpadded":
        case "reserved-prefix":
        case "reserved-sentinel":
        case "reserved-private-use":
        default:
          return t({
            id: "editor.assignLoop.keyGrid.addKeyAfter.reject.generic",
            message: "That key could not be added.",
          });
      }
    },
    [t],
  );

  /** Maps `useKeyCommands`' `KeyIdRejectionReason` onto the closest `KeyEditRejection["reason"]` literal — see `composeKeyIdRejectionMessage`'s own comment for why the reason UNIONS differ while the RENDER SURFACE is shared. */
  function mapAddKeyRejectionReason(reason: KeyIdRejectionReason): KeyEditRejectionNotice["reason"] {
    return reason === "duplicate-in-layer" || reason === "case-only-collision"
      ? "in-layer-id-collision"
      : "invalid-identifier";
  }

  /**
   * The ONE implementation both "add key after" invocation routes call
   * (`useKeyCommands.ts`'s own module doc, "The one requirement this file
   * exists to satisfy") — Insert, the command-menu's "Add key after" entry
   * (both via `useKeyCommands`'s own `onAddKeyAfter`) and the `(+)` hover
   * wedge (via `handleAddKeyAfterCell` below) all resolve to this ONE
   * function. There is deliberately no pane-level "Add key" button: every
   * add route starts from a key, so a toolbar copy would be a second way to
   * say the same thing (see the toolbar's own comment below).
   */
  const handleAddKeyOutcome = useCallback(
    (outcome: AddKeyAfterOutcome) => {
      if (!outcome.ok) {
        setKeyEditRejections([
          {
            reason: mapAddKeyRejectionReason(outcome.reason),
            blocking: true,
            keyId: "",
            message: composeKeyIdRejectionMessage(outcome.reason),
          },
        ]);
        return;
      }
      setKeyEditRejections([]);
      commitKeyEditOp(outcome.result.op);
    },
    [commitKeyEditOp, composeKeyIdRejectionMessage],
  );

  /** The `(+)` hover wedge's pointer route (`KeyGrid`'s required `onAddKeyAfter` prop) — computes the SAME outcome Insert does (`buildAddKeyAfterOutcome`) and routes it through the SAME `handleAddKeyOutcome`, never a second path. */
  const _handleAddKeyAfterCell = useCallback(
    (cell: KeyGridCellViewModel) => {
      if (effectiveKeyModeLayout === null) return;
      handleAddKeyOutcome(buildAddKeyAfterOutcome(cell, effectiveKeyModeLayout));
    },
    [effectiveKeyModeLayout, handleAddKeyOutcome],
  );

  // T111's `⋯` wedge / right-click / `ContextMenu`-`Shift+F10` and
  // `useKeyCommands`'s own keyboard route both open the SAME menu, anchored
  // where the pointer route supplies (see `KeyGridCommandMenu.tsx`'s own
  // "Positioning" section for why a keyboard invocation supplies none).
  const [_commandMenuState, setCommandMenuState] = useState<{
    readonly cell: KeyGridCellViewModel;
    readonly anchor?: KeyGridCommandMenuAnchor;
  } | null>(null);
  const dialogInvokerRef = useRef<HTMLElement | null>(null);
  // Attaches the grid+inspector+panel detail region — see this ref's own
  // mount site (further below, alongside `handleKeyModeGridKeyDown`) for the
  // Escape/Enter behavior it backs. Declared here (earlier than that mount
  // site) because `focusAssignPanelCharacterField` below needs it, and every
  // `useRef` object is stable across a component's whole lifetime regardless
  // of where in the body it is declared.
  const keyModeDetailContainerRef = useRef<HTMLDivElement | null>(null);
  const [_renameDialogTarget, setRenameDialogTarget] = useState<KeyGridCellViewModel | null>(null);
  const [_removeDialogOpen, setRemoveDialogOpen] = useState(false);
  const [_familyApplyState, setFamilyApplyState] = useState<{
    readonly op: FamilyApplyOp;
    readonly familyLayerIds: readonly string[];
  } | null>(null);
  const [findPanelOpen, setFindPanelOpen] = useState(false);
  const [_repointNextlayerPrompt, setRepointNextlayerPrompt] = useState<{
    readonly address: string;
    readonly candidates: readonly string[];
  } | null>(null);

  const handleOpenCommandMenu = useCallback(
    (cell: KeyGridCellViewModel, anchor?: KeyGridCommandMenuAnchor) => {
      dialogInvokerRef.current =
        document.activeElement instanceof HTMLElement ? document.activeElement : null;
      setCommandMenuState(anchor !== undefined ? { cell, anchor } : { cell });
    },
    [],
  );

  // T014 (FR-006) — following a key's "Goes to" layer switches the layer
  // selector to that layer, and reasonably selects the SAME key id there
  // (falling back to no selection if it does not resolve on the target
  // layer, which `selectedKeyCell`'s own lookup already handles safely).
  // Both the double-click route (`KeyGridCell`) and `Ctrl+Enter`
  // (`useKeyCommands`) funnel into this ONE callback.
  const handleFollowNextLayer = useCallback(
    (cell: KeyGridCellViewModel, nextlayer: string) => {
      setActiveKeyLayerId(nextlayer);
      const parts = parseTouchKeyAddress(cell.address);
      if (parts !== undefined) {
        selectKeyAddress(touchKeyAddress(parts.platform, nextlayer, parts.keyId));
      }
    },
    [selectKeyAddress],
  );

  // T013 — the command layer (spec 063 T094; FR-029, US4 AS1). `onAddKeyAfter`/
  // `onOpenCommandMenu`/`onFollowNextLayer` are the SAME functions the `(+)`/
  // `⋯` hover wedges and double-click gesture call — see each callback's own
  // comment for why this is "one implementation, several invocation routes".
  const keyCommands = useKeyCommands({
    selectedCell: selectedKeyCell,
    layout: effectiveKeyModeLayout ?? EMPTY_TOUCH_LAYOUT,
    onAddKeyAfter: handleAddKeyOutcome,
    onOpenCommandMenu: handleOpenCommandMenu,
    onFollowNextLayer: handleFollowNextLayer,
    i18n,
  });

  // T014/T013 (FR-036c) — character<->key mode-switch context carry. Holds no
  // state of its own (see its own module doc); wired into the ONE mode-switch
  // seam, `handleSwitchTouchEditorMode` (declared further below, after
  // `currentChar`/`setCurrentChar` exist) — per that function's own comment,
  // "do not scatter setTouchEditorMode calls".
  const modeContextCarry = useModeContextCarry({
    layout: effectiveKeyModeLayout ?? EMPTY_TOUCH_LAYOUT,
    ruleIndex: keyModeRuleIndex ?? EMPTY_TOUCH_RULE_INDEX,
    activePlatform: activeKeyPlatformId ?? "",
  });

  // Rename ("Rename key") and Remove ("Remove key") are not part of
  // `useKeyCommands`' own descriptor list (that hook's module doc: T095/
  // T097-T099 "wire their own onXxx callback prop... and append one more
  // descriptor" — future tasks that would extend the HOOK itself, which is
  // off-limits to this change). This composes them alongside it instead, so
  // the command menu offers a complete set without a second hook.
  const openRenameDialog = useCallback((cell: KeyGridCellViewModel) => {
    dialogInvokerRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setRenameDialogTarget(cell);
  }, []);

  const handleOpenRemoveDialog = useCallback(() => {
    if (selectedKeyCell === null) return;
    dialogInvokerRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setRemoveDialogOpen(true);
  }, [selectedKeyCell]);

  const extraCommandMenuCommands = useMemo(() => {
    const renameLabel = t({
      id: "editor.assignLoop.keyGrid.commands.renameKey",
      message: "Rename key",
    });
    const removeLabel = t({
      id: "editor.assignLoop.keyGrid.commands.removeKey",
      message: "Remove key",
    });
    return [
      {
        id: "rename-key",
        label: renameLabel,
        enabled: selectedKeyCell !== null,
        run: () => {
          if (selectedKeyCell !== null) openRenameDialog(selectedKeyCell);
        },
      },
      {
        id: "remove-key",
        label: removeLabel,
        enabled: selectedKeyCell !== null,
        run: handleOpenRemoveDialog,
      },
    ];
  }, [selectedKeyCell, openRenameDialog, handleOpenRemoveDialog, t]);

  const _commandMenuCommands = useMemo(
    () => [...keyCommands.commands, ...extraCommandMenuCommands],
    [keyCommands.commands, extraCommandMenuCommands],
  );

  /** Focus the character field AssignPanel already renders for the selected key — the surface `TouchKeyFix`'s `addRule` kind routes to (see `handleApplyFix` below), matching `handleKeyModeGridKeyDown`'s existing Enter-jump query. */
  /**
   * The grid's Enter -> character-field bridge (spec 063 SC-004: assign a
   * character in 12 keyboard actions, no pointer, no modal).
   *
   * Spec 065 T028-T039 moved the assign surface behind a disclosure on the key
   * property panel, which took the input OUT of the DOM until the disclosure is
   * open — so the original one-line querySelector silently focused nothing and
   * the whole keyboard-only path died. Opening the disclosure first restores it.
   *
   * `HTMLElement.click()` dispatches only a `click`, never
   * pointerdown/pointerup/mousedown/mouseup, so SC-004's pointer-event counter
   * is unaffected: this stays a keyboard-only path, and the author still spends
   * exactly one action (Enter) to reach the field.
   *
   * The `requestAnimationFrame` is required, not defensive — the disclosure is
   * React state, so the input does not exist until after the re-render.
   */
  const focusAssignPanelCharacterField = useCallback(() => {
    const container = keyModeDetailContainerRef.current;
    if (container === null) return;
    const findInput = (): HTMLInputElement | null =>
      container.querySelector<HTMLInputElement>('[data-testid="assign-panel"] input');

    const existing = findInput();
    if (existing !== null) {
      existing.focus();
      return;
    }
    const disclosure = container.querySelector<HTMLButtonElement>(
      '[data-testid="key-property-panel-assign-disclosure"]',
    );
    if (disclosure === null) return;
    disclosure.click();
    requestAnimationFrame(() => {
      findInput()?.focus();
    });
  }, []);

  // T013 (defect of record) — `onSpChange`: the author picks a key type and
  // it must HOLD and reach the emitted artifact (issue #1530 complaint #2,
  // spec 065 AS1). Commits a `set` op carrying the chosen `sp` through the
  // shared chain.
  const _handleSpChange = useCallback(
    (sp: TouchKeySpValue) => {
      if (selectedKeyCell === null) return;
      commitKeyEditOp({ address: selectedKeyCell.address, kind: "set", fields: { sp } });
    },
    [selectedKeyCell, commitKeyEditOp],
  );

  // Spec 065 T036 — `onFieldChange`: any of the seven text/number fields the
  // property panel edits, committed through the SAME `commitKeyEditOp` chain
  // every other key edit uses, so each one is a single undo entry and rides
  // the existing validation cycle (FR-039, FR-040).
  //
  // An id change routes through `rename` rather than `set`: `applyFieldSemantics`
  // couples id and output (changing the id clears a stale `output` unless the
  // patch supplies a new one), and `rename` is the kind that states that intent.
  // Every other field is a plain `set`.
  const _handleKeyFieldChange = useCallback(
    (change: KeyPropertyFieldChange) => {
      if (selectedKeyCell === null) return;
      const { address } = selectedKeyCell;
      if (change.field === "id") {
        const toId = String(change.value).trim();
        if (toId.length === 0) return;
        commitKeyEditOp({ address, kind: "rename", toId });
        return;
      }
      commitKeyEditOp({
        address,
        kind: "set",
        fields: { [change.field]: change.value },
      });
    },
    [selectedKeyCell, commitKeyEditOp],
  );

  // Spec 065 T036 — `onMove`. The panel only renders a direction whose move can
  // act, so this never emits a boundary no-op (FR-020).
  const _handleKeyMove = useCallback(
    (direction: "left" | "right" | "up" | "down") => {
      if (selectedKeyCell === null) return;
      commitKeyEditOp({ address: selectedKeyCell.address, kind: "move", direction });
    },
    [selectedKeyCell, commitKeyEditOp],
  );

  // ---------------------------------------------------------------------
  // Spec 065 T042 — gestures (FR-026, FR-028)
  //
  // Every one of the three handlers below commits through the SAME
  // `commitKeyEditOp` chain and the SAME `setSubKey`/`removeSubKey` operations
  // the character walk's own sub-key edits use. That is what makes the
  // character/key mode toggle lossless: there is one overlay, so there is no
  // second write path for the two modes to drift apart on.
  // ---------------------------------------------------------------------

  const [_selectedGesture, setSelectedGesture] = useState<GestureSelection | null>(null);

  const gestureSubRef = useCallback(
    (selection: GestureSelection) => ({
      // `SubKeyRef["kind"]` is the WIRE collection name (`sk`), while the panel
      // speaks the author's word (`longpress`). Translated in exactly one
      // place, here, rather than having the panel know the wire vocabulary.
      kind: selection.kind === "longpress" ? ("sk" as const) : selection.kind,
      id: selection.id,
    }),
    [],
  );

  const _handleAddGesture = useCallback(
    (kind: GestureKind, id: string) => {
      if (selectedKeyCell === null) return;
      commitKeyEditOp({
        address: selectedKeyCell.address,
        kind: "setSubKey",
        sub: gestureSubRef({ kind, id }),
        // A brand-new entry carries its id and nothing else; the author fills
        // in the keycap and output through the sub-key panel that opens next.
        // `setSubKey` upserts as of T042, so this CREATES rather than warning.
        fields: { id },
      });
      setSelectedGesture({ kind, id });
    },
    [selectedKeyCell, commitKeyEditOp, gestureSubRef],
  );

  const _handleEditGesture = useCallback(
    (selection: GestureSelection, fields: { text?: string; output?: string }) => {
      if (selectedKeyCell === null) return;
      commitKeyEditOp({
        address: selectedKeyCell.address,
        kind: "setSubKey",
        sub: gestureSubRef(selection),
        fields,
      });
    },
    [selectedKeyCell, commitKeyEditOp, gestureSubRef],
  );

  const _handleRemoveGesture = useCallback(
    (selection: GestureSelection) => {
      if (selectedKeyCell === null) return;
      commitKeyEditOp({
        address: selectedKeyCell.address,
        kind: "removeSubKey",
        sub: gestureSubRef(selection),
      });
      setSelectedGesture(null);
    },
    [selectedKeyCell, commitKeyEditOp, gestureSubRef],
  );

  // T013 — `onApplyFix`: an exhaustive switch over every `TouchKeyFix` member
  // (a `never` check below fails the build if a future fix kind is added and
  // left unhandled — contracts/touch-key-diagnostics.ts's own module doc
  // calls this out as "a real commitment"). Every kind that maps to exactly
  // one op commits it through `commitKeyEditOp`; a kind that needs the author
  // to pick something (a character, an id) routes to the surface that can
  // (AssignPanel / RenameDialog), per this task's own briefing.
  const _handleApplyFix = useCallback(
    (fix: TouchKeyFix, _finding: TouchKeyFinding) => {
      switch (fix.kind) {
        case "addRule": {
          // No single op expresses "write a rule for this character" — the
          // selected key's own AssignPanel already renders the character
          // field this needs.
          focusAssignPanelCharacterField();
          return;
        }
        case "convertToUnicodeId":
        case "renameKey": {
          // Both need the author to confirm an id — RenameDialog already
          // proposes the SAME unicode-default id `computeProposedRenameId`
          // would compute for `convertToUnicodeId`'s own `toId` (when
          // present), so opening it is the one place that decision is made,
          // rather than re-deriving `toId` here.
          if (selectedKeyCell !== null) openRenameDialog(selectedKeyCell);
          return;
        }
        case "repointNextlayer": {
          const only = fix.candidates.length === 1 ? fix.candidates[0] : undefined;
          if (only !== undefined) {
            commitKeyEditOp({ address: fix.address, kind: "set", fields: { nextlayer: only } });
            return;
          }
          setRepointNextlayerPrompt({ address: fix.address, candidates: fix.candidates });
          return;
        }
        case "removeNextlayer": {
          // No operation in today's `KeyEditOperation` union can CLEAR an
          // optional field — `applyFieldSemantics`' own docstring
          // (keyEditOps.ts): "this function does not otherwise support
          // clearing an optional field... a set-authoring limitation the
          // studio must express some other way (e.g. a full replace)," which
          // does not exist yet. Selecting the key keeps the finding visible
          // in context; an honest "not yet" rather than inventing a
          // mutation the engine cannot express (see this task's own report
          // for the follow-up this leaves).
          selectKeyAddress(fix.address);
          return;
        }
        case "addRequiredKeys": {
          groupOnOpen(() => {
            for (const keyId of fix.keyIds) {
              commitKeyEditOp(
                { address: fix.address, kind: "add", position: "after", key: { id: keyId, text: "", sp: 0 } },
                { offerFamilyApply: false },
              );
            }
          });
          return;
        }
        case "clearSpecialLabel": {
          commitKeyEditOp({ address: fix.address, kind: "set", fields: { text: fix.text } });
          return;
        }
        case "markAsFrameKey": {
          commitKeyEditOp({ address: fix.address, kind: "set", fields: { sp: 1 } });
          return;
        }
        case "completeSuppression": {
          commitKeyEditOp({
            address: fix.address,
            kind: "suppress",
            spClass: fix.spClass,
            sentinelId: fix.sentinelId,
          });
          return;
        }
        case "setSp": {
          commitKeyEditOp({ address: fix.address, kind: "set", fields: { sp: fix.sp } });
          return;
        }
        case "trimRow": {
          // Same shape as `reviewKey`, and for the same reason (spec 065
          // FR-014): WHICH of a crowded row's keys should go is a judgement
          // only the author can make, and the crowding is explicitly
          // non-blocking — so the fix takes them to the row and stops. Anchored
          // on the row's first key, which is the address the detector carries.
          selectKeyAddress(fix.address);
          return;
        }
        case "setKeycap": {
          // Spec 065 FR-036: a real mutation, unlike `trimRow`/`reviewKey` —
          // `proposeKeycap` already computed the one right label, so there is
          // nothing for the author to decide. Deliberately does NOT set
          // `keycapAuthored`: accepting a proposal is not authoring one, and
          // flagging it would silence the hint for every later change too.
          commitKeyEditOp({
            address: fix.address,
            kind: "set",
            fields: { text: fix.proposed },
          });
          return;
        }
        case "reviewKey": {
          // "Look at this key" — ReviewKeyFix's own doc: "FR-041 asks only
          // that a fix be concrete, not that it be a data mutation."
          // Selecting the key IS the whole fix.
          selectKeyAddress(fix.address);
          return;
        }
        default: {
          const exhaustive: never = fix;
          devLog.error("[TouchGallery] onApplyFix: unhandled TouchKeyFix kind", exhaustive);
        }
      }
    },
    [
      selectedKeyCell,
      commitKeyEditOp,
      groupOnOpen,
      focusAssignPanelCharacterField,
      openRenameDialog,
      selectKeyAddress,
    ],
  );

  // T013 — RemoveKeyDialog's proposal (FR-029g), from the row `selectedKeyCell`
  // belongs to (`selectedKeyRow`, T015) — recomputed per selection/layer, not
  // hand-forged.
  const _removeKeyProposal = useMemo(() => {
    if (selectedKeyRow === undefined || activeKeyPlatformId === null) return undefined;
    return computeProposedRemoveOutcome({
      platform: activeKeyPlatformId,
      layerId: activeKeyLayerId,
      rowKeys: selectedKeyRow.keys,
      i18n,
    });
  }, [selectedKeyRow, activeKeyPlatformId, activeKeyLayerId, i18n]);

  const _handleRemoveKeyConfirm = useCallback(
    (result: RemoveKeyDialogConfirmResult) => {
      setRemoveDialogOpen(false);
      commitKeyEditOp(result.op);
      dialogInvokerRef.current?.focus();
    },
    [commitKeyEditOp],
  );

  const _handleRemoveKeyCancel = useCallback(() => {
    setRemoveDialogOpen(false);
    dialogInvokerRef.current?.focus();
  }, []);

  // T013 — RenameDialog's confirm. Unlike every other surface here, a rename
  // does not go through `commitKeyEditOp`'s generic replay-derived promotion:
  // `store.commitTouchKeyRename` (workingCopyStore.ts) is the COMPLETE
  // reference fix-up (every `.kmn` binding, every layer/platform occurrence,
  // address-matched provenance promotion) that a bare `RenameKeyOp` replay
  // cannot perform on its own — see that action's own doc comment. It
  // mutates `ir.touchLayout` directly via `setWorkingIR`, so Case B
  // (imported-existing) needs its OWN promotion afterward: `touchLayoutJson`
  // is re-emitted from the SAME `ir.touchLayout` `commitTouchKeyRename` just
  // wrote, never re-derived independently. The one case that store path
  // cannot see — a key whose current id was minted by an earlier overlay
  // edit and so exists only in the replayed layout — falls back to
  // `commitKeyEditOp` below; before that fallback, confirming such a rename
  // closed the dialog having renamed nothing at all.
  const _handleRenameConfirm = useCallback(
    (result: RenameDialogConfirmResult) => {
      if (openTouchUnreadable) {
        setRenameDialogTarget(null);
        return;
      }
      if (openTouch) {
        // Open: the rename is written into the touch file (and the `.kmn` key
        // bindings) as one change, through the same chain as every other edit.
        const parts = parseTouchKeyAddress(result.op.address);
        if (commitKeyEditOp(result.op, { offerFamilyApply: false }) && parts !== undefined) {
          selectKeyAddress(touchKeyAddress(parts.platform, parts.layerId, result.newId));
        }
        setRenameDialogTarget(null);
        dialogInvokerRef.current?.focus();
        return;
      }
      const rejections = checkKeyEditRejectionNotices(result.op);
      const unwaived = rejections.filter(
        (r) => r.blocking || !acknowledgedRejections.has(`${result.op.address}:${r.reason}`),
      );
      if (unwaived.length > 0) {
        setKeyEditRejections(unwaived);
        const waivable = unwaived.filter((r) => !r.blocking);
        if (waivable.length > 0) {
          setAcknowledgedRejections((prev) => {
            const next = new Set(prev);
            for (const r of waivable) next.add(`${result.op.address}:${r.reason}`);
            return next;
          });
        }
        setRenameDialogTarget(null);
        dialogInvokerRef.current?.focus();
        return;
      }
      setKeyEditRejections([]);
      const warnings = checkKeyEditOperation(result.op);
      setKeyEditInvalidationWarnings(warnings);
      if (warnings.length > 0) warningsJustSetRef.current = true;

      const store = useWorkingCopyStore.getState();
      const outcome = store.commitTouchKeyRename(result.oldId, result.newId);
      if (outcome.changed) {
        // The overlay entry is recorded too — for the shared chronological
        // undo stack (FR-040) and so `keyModeOverlayReplay`'s bookkeeping
        // stays honest that a 'k' edit happened here — but the LAYOUT
        // mutation itself already landed via `commitTouchKeyRename` above;
        // this does not re-derive or re-apply it.
        store.commitKeyEdit(result.op);

        const updatedIr = useWorkingCopyStore.getState().ir;
        if (keyModeProvenance !== "derived-from-base" && updatedIr?.touchLayout !== undefined) {
          store.setTouchLayoutJson(emitTouchLayout(updatedIr.touchLayout));
        }

        // T092 — best-effort orphan-rule cleanup, reusing
        // `planKeyDeletionRuleRemoval`/`applyKeyDeletionRuleRemoval`
        // verbatim. `commitTouchKeyRename` already retargets every `.kmn`
        // binding it finds for `oldId` to `newId`, so this most often finds
        // nothing left to remove — it is kept for the case its own reference
        // walk does not reach (a binding matched by a different scope than
        // this rename's own), never a re-implementation of that walk.
        if (result.orphanCleanup?.removeGenerated === true && updatedIr !== null) {
          const ruleIndex2 = buildTouchKeyRuleIndex(updatedIr);
          const plan = planKeyDeletionRuleRemoval(updatedIr, ruleIndex2, result.oldId);
          const removal = applyKeyDeletionRuleRemoval(updatedIr, ruleIndex2, plan, result.oldId);
          if (removal.changed) store.setWorkingIR(removal.ir);
        }

        const parts = parseTouchKeyAddress(result.op.address);
        if (parts !== undefined) {
          selectKeyAddress(touchKeyAddress(parts.platform, parts.layerId, result.newId));
        }
      } else {
        // The store rename found nothing to rename in `ir.touchLayout` —
        // but the key may still be LIVE under an id an earlier overlay
        // edit minted this session (an AssignPanel assignment renames via
        // the overlay, and on the imported/Case B track the IR layout is
        // deliberately never rewritten, so the minted id exists only in
        // the replayed layout). Without this fallback the dialog closes
        // having silently renamed nothing. Commit the rename as an
        // ordinary overlay op through the single-writer chain instead —
        // replay + Case A/B promotion included. (Rule retargeting is not
        // owed here: an overlay-minted id with rules would have installed
        // them via `nextIr`, and that case stays with the store path
        // above whenever the id is present in the IR layout.)
        const parts = parseTouchKeyAddress(result.op.address);
        if (
          parts !== undefined &&
          effectiveKeyModeLayout !== null &&
          resolveKeyAddress(effectiveKeyModeLayout, parts) !== undefined
        ) {
          if (commitKeyEditOp(result.op, { offerFamilyApply: false })) {
            selectKeyAddress(
              touchKeyAddress(parts.platform, parts.layerId, result.newId),
            );
          }
        }
      }
      setRenameDialogTarget(null);
      dialogInvokerRef.current?.focus();
    },
    [
      checkKeyEditOperation,
      checkKeyEditRejectionNotices,
      acknowledgedRejections,
      keyModeProvenance,
      effectiveKeyModeLayout,
      commitKeyEditOp,
      selectKeyAddress,
      openTouch,
      openTouchUnreadable,
    ],
  );

  // Spec 104 FR-029 (T020b) — the property panel's re-link action, offered
  // only where the identity view model judged arm 0 to hold again for a
  // completed transplant. The engine's `relinkTouchKey` re-checks
  // eligibility against the CURRENT records and refuses a stale one; a
  // refusal commits nothing and records nothing (the offer simply
  // disappears on the next render). On success the commit follows the
  // rename handler's shape: Case A stitches the re-linked layout onto the
  // IR, Case B re-emits `touchLayoutJson` from the same layout the engine
  // returned — never re-derived independently. The decision the engine
  // minted is appended to the spine records (FR-016: recorded, never
  // automatic — this handler runs only from the author's confirm).
  const _handleRelinkKey = useCallback(
    (record: TransplantRecord) => {
      const store = useWorkingCopyStore.getState();
      const base = store.ir;
      if (base === null || effectiveKeyModeLayout === null || openTouchUnreadable) return;
      // The decision is recorded against the re-linked key's own address —
      // the selected key's platform, the transplant's anchor layer, and the
      // key's current (severed) id, matching the severance record's keyRef
      // convention. No selected address → no address to record against.
      const anchorLayerId = record.layersAffected[0];
      const selectedParts =
        selectedKeyAddress !== null ? parseTouchKeyAddress(selectedKeyAddress) : undefined;
      if (anchorLayerId === undefined || selectedParts === undefined) return;
      const keyRef = `${selectedParts.platform}:${anchorLayerId}:${record.targetId}`;
      const result = relinkTouchKey(base, effectiveKeyModeLayout, record, {
        keyRef,
        recordedAt: Date.now(),
      });
      if (!result.ok) return;
      const followRelink = (): void => {
        store.recordKeyIdentityDecision(result.decision);
        // Selection follows the key to its re-linked (source) id.
        const parts = parseTouchKeyAddress(selectedKeyAddress ?? "");
        if (parts !== undefined) {
          selectKeyAddress(touchKeyAddress(parts.platform, parts.layerId, record.sourceId));
        }
      };
      if (openTouch) {
        // Open: the clone rules are taken out of the `.kmn` and the source id is put
        // back in the touch file as ONE change (renames of every affected occurrence);
        // the seam writes the working IR, and the decision is recorded once it landed.
        const affectedLayers = new Set(record.layersAffected);
        const subs: PendingKeyEditOperation[] = [];
        for (const platform of effectiveKeyModeLayout.platforms) {
          for (const layer of platform.layers) {
            if (!affectedLayers.has(layer.id)) continue;
            const nextOccurrence = createKeyOccurrenceCounter();
            for (const row of layer.rows) {
              for (const key of row.keys) {
                const occurrence = nextOccurrence(key.id);
                if (key.id.toUpperCase() !== record.targetId.toUpperCase()) continue;
                subs.push({
                  kind: "rename",
                  address: touchKeyAddress(platform.id, layer.id, key.id, occurrence),
                  toId: record.sourceId,
                });
              }
            }
          }
        }
        if (subs.length === 0) return;
        groupTouchCommitsOnOpen(() => {
          subs.forEach((op, i) =>
            commitTouchOpOnOpen(
              { op, ...(i === 0 ? { rulesIr: result.ir, onApplied: followRelink } : {}) },
              openTouchLabel,
            ),
          );
        }, openTouchLabel);
        return;
      }
      if (keyModeProvenance === "derived-from-base") {
        store.setWorkingIR({ ...result.ir, touchLayout: result.layout });
      } else {
        store.setWorkingIR(result.ir);
        store.setTouchLayoutJson(emitTouchLayout(result.layout));
      }
      store.recordKeyIdentityDecision(result.decision);
      // Selection follows the key to its re-linked (source) id.
      if (selectedKeyAddress !== null) {
        const parts = parseTouchKeyAddress(selectedKeyAddress);
        if (parts !== undefined) {
          selectKeyAddress(
            touchKeyAddress(parts.platform, parts.layerId, record.sourceId),
          );
        }
      }
    },
    [
      effectiveKeyModeLayout,
      keyModeProvenance,
      selectedKeyAddress,
      selectKeyAddress,
      openTouch,
      openTouchLabel,
      openTouchUnreadable,
    ],
  );

  const _handleRenameCancel = useCallback(() => {
    setRenameDialogTarget(null);
    dialogInvokerRef.current?.focus();
  }, []);

  const _handleFamilyApplyConfirm = useCallback(
    (ops: readonly FamilyApplyOp[]) => {
      setFamilyApplyState(null);
      // `FamilyApplyOp` is `Omit<KeyEditOperation, "seq">` (FamilyApplyDialog.tsx)
      // — a non-distributive Omit, which TS collapses to each member's COMMON
      // fields only. `commitKeyEditOp` wants the real per-kind shape
      // (`PendingKeyEditOperation`, `workingCopyStore.ts`'s own distributive
      // Omit) — `buildFamilyApplyOps` (that dialog's own pure function)
      // constructs every op by spreading the author's ORIGINAL, already
      // correctly-shaped op (`{ ...op, address }`), so this narrows a type
      // TS cannot itself distribute, not the actual runtime value.
      groupOnOpen(() => {
        for (const op of ops) commitKeyEditOp(op as PendingKeyEditOperation, { offerFamilyApply: false });
      });
      dialogInvokerRef.current?.focus();
    },
    [commitKeyEditOp, groupOnOpen],
  );

  const _handleFamilyApplyCancel = useCallback(() => {
    setFamilyApplyState(null);
    dialogInvokerRef.current?.focus();
  }, []);

  // T013 — FindPanel's jump: switches the active platform AND layer before
  // selecting the address, per that component's own module doc ("Seams left
  // for later tasks" — "a future composing task can switch the grid's active
  // platform/layer... and then select address there").
  const handleFindJump = useCallback(
    (result: FindPanelResult) => {
      setActiveKeyPlatformId(result.platform);
      setActiveKeyLayerId(result.layerId);
      selectKeyAddress(result.address);
      setFindPanelOpen(false);
    },
    [selectKeyAddress],
  );

  // Grid Enter -> AssignPanel's character field (SC-004's keyboard-only
  // path): a native gridcell <button> already answers Enter/Space with its
  // own click (== onSelectCell, already redundant with arrow-key selection),
  // so this ADDS the "move focus into the editing surface" half. Queries by
  // the SAME stable `data-testid` AssignPanel already renders (rather than a
  // new ref prop) — the same by-attribute convention
  // `useKeyInspectorFocusBridge.handleEscape` (KeyInspector.tsx) uses for its
  // own cell lookup. Composed ALONGSIDE `useGridNav`'s own handler (which
  // never touches Enter — RECOGNIZED_KEYS there is arrows/Home/End only), not
  // instead of it. `keyModeDetailContainerRef` itself is declared earlier
  // (alongside `dialogInvokerRef`) because `focusAssignPanelCharacterField`
  // needs it too.
  const _handleKeyModeGridKeyDown = useCallback(
    (e: ReactKeyboardEvent<HTMLDivElement>) => {
      // useGridNav owns navigation (arrows/Home/End); composed ALONGSIDE
      // (never in place of) useKeyCommands' own command keys (Insert /
      // ContextMenu-Shift+F10 / Ctrl+Enter) — the two hooks' recognized-key
      // sets are disjoint (T013, useKeyCommands.ts's own module doc), and
      // each preserves the existing `defaultPrevented` short-circuit
      // ordering below it.
      keyModeGridNav.handleKeyDown(e);
      if (e.defaultPrevented) return;
      keyCommands.handleKeyDown(e);
      if (e.defaultPrevented) return;
      if (e.key !== "Enter" && e.key !== "F2") return;
      const target = e.target;
      if (!(target instanceof Element) || target.closest('[role="gridcell"]') === null) {
        return;
      }
      e.preventDefault();
      // Spec 065: Enter and F2 diverge, because the property panel absorbed the
      // assign surface and put it behind a disclosure (T028-T039).
      //
      //   Enter -> the panel REGION. FR-020b's "selection versus editing"
      //            contract, unchanged, and what the a11y suite pins.
      //   F2    -> the character field itself, opening the disclosure on the
      //            way. The grid convention (F2 edits the value) and what keeps
      //            spec 063 SC-004's keyboard-only assign inside its action
      //            budget: assigning stays ONE keypress from the cell.
      //
      // Before this, Enter ran a querySelector for an input the closed
      // disclosure keeps out of the DOM, so it focused nothing at all.
      if (e.key === "F2") {
        focusAssignPanelCharacterField();
        return;
      }
      keyModeDetailContainerRef.current
        ?.querySelector<HTMLElement>('[data-testid="key-property-panel"]')
        ?.focus();
    },
    [keyModeGridNav, keyCommands, focusAssignPanelCharacterField],
  );

  // Escape anywhere in the grid/inspector/panel detail region returns focus
  // to the selected cell — one handler at the container level (rather than
  // one per child) so it covers AssignPanel too, which (being store-free, see
  // its own module doc) exposes no `onEscape` prop of its own.
  const _handleKeyModeDetailEscape = useCallback(
    (e: ReactKeyboardEvent<HTMLDivElement>) => {
      if (e.key !== "Escape" || selectedKeyAddress === null) return;
      const container = keyModeDetailContainerRef.current;
      const cellEl = container?.querySelector<HTMLElement>(
        '[role="gridcell"][aria-selected="true"]',
      );
      cellEl?.focus();
    },
    [selectedKeyAddress],
  );

  // T076 (FR-036g): the undo affordance's description, derived from the top
  // of the SAME shared undoStack `undoDelete` pops from.
  const undoTargetDescription = useMemo(
    () =>
      describeUndoTarget(undoStack[undoStack.length - 1], keyEditOverlay.ops),
    [undoStack, keyEditOverlay],
  );

  // T076 (FR-036g): the undo affordance names what it is about to undo —
  // never a bare "Undo" once the stack is non-empty — since after a mode
  // switch the next undo may target the OTHER mode's work (a 't' touch-
  // method deletion made in character mode vs. a 'k' key edit made in key
  // mode). Each branch is its own literal `t({id, message})` call (not a
  // dynamically-assembled template) so Lingui's static extractor sees every
  // variant.
  const undoAffordanceLabel = useMemo((): string => {
    if (undoTargetDescription === null) {
      return t({
        id: "editor.assignLoop.touch.undo.nothingToUndo",
        message: "Nothing to undo",
      });
    }
    switch (undoTargetDescription.kind) {
      case "node":
        return t({
          id: "editor.assignLoop.touch.undo.node",
          message: `Undo removing ${{ id: undoTargetDescription.id }}`,
        });
      case "item":
        return t({
          id: "editor.assignLoop.touch.undo.item",
          message: `Undo removing ${{ id: undoTargetDescription.id }}`,
        });
      case "batch":
        return t({
          id: "editor.assignLoop.touch.undo.batch",
          message: plural(undoTargetDescription.count, {
            one: "Undo removing # item",
            other: "Undo removing # items",
          }),
        });
      case "touchKey":
        return t({
          id: "editor.assignLoop.touch.undo.touchKey",
          message: `Undo deleting the touch method on ${{ id: undoTargetDescription.keyId }}`,
        });
      case "keyEdit":
        return t({
          id: "editor.assignLoop.touch.undo.keyEdit",
          message: `Undo the ${{ opKind: undoTargetDescription.opKind }} edit on ${{ id: undoTargetDescription.keyId }}`,
        });
      case "keyEditBatch":
        return t({
          id: "editor.assignLoop.touch.undo.keyEditBatch",
          message: plural(undoTargetDescription.count, {
            one: "Undo # touch-layout code edit",
            other: "Undo # touch-layout code edits",
          }),
        });
    }
  }, [undoTargetDescription, t]);

  // On an opened keyboard the footer's one Undo (OpenUndoButton) undoes the last
  // APPLIED change; this one stays only while touch edits (still an overlay, not
  // applied to the file yet) hold undo entries, and says so by name and by a
  // description mounted below.
  const touchUndoHintId = useId();
  // With the touch file open, placements, deletions and key edits are all applied
  // changes the footer's Undo covers, so this button is not shown at all.
  const touchUndoSlot: Pick<StepNavSpec, "secondary"> =
    liveOpen && (openTouch || undoStack.length === 0)
      ? {}
      : {
          secondary: {
            label: liveOpen
              ? t({ id: "editor.assignLoop.touch.undoTouchEdit.label", message: "Undo touch edit" })
              : t({ id: "editor.assignLoop.touch.undo.label", message: "Undo" }),
            onClick: undoDelete,
            testId: "touch-undo-button",
            ariaLabel: liveOpen
              ? t({
                  id: "editor.assignLoop.touch.undoTouchEdit.ariaLabel",
                  message: `Undo touch edit: ${{ what: undoAffordanceLabel }}`,
                })
              : undoAffordanceLabel,
            ...(liveOpen ? { ariaDescribedBy: touchUndoHintId } : {}),
            disabled: undoStack.length === 0,
          },
        };
  const touchUndoHint = liveOpen && !openTouch ? (
    <span id={touchUndoHintId} style={visuallyHidden}>
      {t({
        id: "editor.assignLoop.touch.undoTouchEdit.hint",
        message:
          "Undoes touch edits that are not yet applied. The Undo button in the footer undoes the last applied change.",
      })}
    </span>
  ) : null;

  // T013/T014 — `handleSwitchTouchEditorMode` (the ONE mode-switch call site,
  // T074) is declared further below, after `currentChar`/`setCurrentChar`
  // exist — `useModeContextCarry` (FR-036c) needs both halves of the
  // character<->key carry, and reordering the six-line function itself is
  // simpler and less error-prone than threading `currentChar` through refs
  // to keep it here. Every mode switch in this file (tab click, tab
  // Left/Right/Home/End, the T073 propose-banner's "Switch to key view")
  // still routes through that one function — see its own comment there.

  // VFS transform: the shared working-copy projection factory (T054), NOT a
  // hand-rolled local transform. The previous local `vfsTransform` here
  // injected only `touchLayoutJson` directly into the VFS and never called
  // projectWorkingCopyVfs — so the touch preview showed no carve, no
  // identity, and no keycap-label projection (a preview-identity gap, R10.2:
  // the preview and the emitted artifact disagreed). useWorkingCopyTransform
  // runs the full projection order (carve -> key-edit overlay -> assignments
  // -> layer propagation -> identity), with the touch layout half supplied
  // via `liveLayoutOverride` — this gallery's own in-progress
  // `touchLayoutJson` (derived above from `charTouch`, ahead of the Phase E
  // commit that would otherwise write it to the store) plus the committed
  // key-edit overlay ops. previewedStartId is intentionally omitted: this is
  // a post-commit gallery with no candidate-base picker of its own (see the
  // hook's own previewedStartId doc comment).
  // On Open the key-edit overlay is a record (its ops are already in the file),
  // so the preview never replays it. The key grid, builder and Code tab read the
  // file alone (no override at all); the character view keeps its in-progress
  // assignments (`touchLayoutJson`) until it is moved onto the file.
  const vfsTransform = useWorkingCopyTransform(
    openTouch && touchEditorMode !== "character"
      ? {}
      : {
          liveLayoutOverride: {
            touchLayoutJson,
            keyEditOps: openTouch ? [] : keyEditOverlay.ops,
          },
        },
  );

  const { stage, retry } = useKeyboardArtifact(
    startKeyboard,
    scaffoldSpec,
    vfsTransform,
  );

  // Tray chips match the keycaps: per-platform configured font, then the
  // loaded keyboard font, then the system stack. Declared here (after the
  // artifact stage) for the header's placement bar.
  const headerKeycapFont = keycapFontFamily(
    effectiveKeyModeLayout?.platforms.find((p) => p.id === activeKeyPlatformId)?.font,
    stage.kind === "ready" ? stage.fontFaceFamily : undefined,
  );

  // ---------------------------------------------------------------------------
  // Phase C desktop assignments — moved up from its old position (further
  // down, alongside the "existing methods" section) because
  // desktopSuggestionTargets/touchLettersToAdd below need it before either of
  // those can be declared. Only depends on phaseResults (read near the top of
  // the component alongside the other spec 035 R3 mods inputs), so the reorder
  // carries no behavior change.
  // ---------------------------------------------------------------------------
  const desktopAssignments = useMemo(
    () =>
      (phaseResults.find((p) => p.phase === "C")?.assignments ?? []).filter(
        (a) => a.modality === "physical" && a.scope === "individual",
      ),
    [phaseResults],
  );

  // ---------------------------------------------------------------------------
  // detectedChars + touchLettersToAdd — entry-parity fix (mirrors
  // MechanismGallery's lettersToAdd/alreadyProduced split via useInventoryDiff)
  // ---------------------------------------------------------------------------
  //
  // detectedChars ("already in touch layout" — powers the read-only
  // existing-implementation display; nothing is recorded for a detected
  // character) is derived from detectionSeedLayout (the chosen seed source +
  // replayed desktop mods, see the `detectionSeedLayout` memo above) via the
  // shared engine touchCoverage traversal, rather than an inline
  // scaffoldTouchLayout(startIr) walk — see spec 035
  // contracts/simplification.md. touchCoverage's `uncovered` set is inverted
  // against `inventory` (touchCoverage only ever answers "is this inventory
  // char reachable", so a covered-set derived this way is a faithful
  // replacement for the old any-char scaffold-walk set: the suggestion logic
  // below only ever queries inventory chars).
  //
  // Declared here (moved up from its old position further down) — earlier
  // than currentChar/usePositionalCharNav below — because touchLettersToAdd
  // (the walk list) needs it before either of those can be declared.
  //
  // Deliberately NOT session-aware: this memo drives touchLettersToAdd (the
  // interactive walk denominator below), which must stay static across a
  // session — see useInventoryDiff.ts's module doc for why. The live
  // completion check lives in touchGateCoverage below instead.
  const detectedChars = useMemo<Set<string>>(() => {
    if (detectionSeedLayout === null) return new Set<string>();
    try {
      const { uncovered } = touchCoverage(detectionSeedLayout, inventory, coverageOptions);
      const uncoveredSet = new Set(uncovered);
      return new Set(inventory.filter((c) => !uncoveredSet.has(c)));
    } catch (err) {
      devLog.error("[TouchGallery] detectedChars coverage failed", err);
      return new Set<string>();
    }
    // inventoryKey is the stable primitive proxy for `inventory` (declared
    // above, before this memo) — same precedent as touchKey/modsDepsKey.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [detectionSeedLayout, inventoryKey, coverageOptions]);

  // Characters with an ACTIONABLE Phase C desktop suggestion — a Phase C
  // physical assignment whose mechanism extractMechanismBaseKey can turn into
  // a concrete longpress/replace suggestion (mirrors the `suggestion` memo's
  // own first branch below, which checks desktopAssignments BEFORE
  // detectedChars and always raises a card for these regardless of detection
  // status). Needed so touchLettersToAdd (below) does not exclude a character
  // that is only trivially "detected" via its own Phase C mod being replayed
  // onto the seed layout (a naive default key mapping) but still has a real
  // suggestion the author hasn't reviewed yet — excluding those would hide
  // the longpress/replace suggestion card entirely, not just skip an inert
  // walk stop.
  const desktopSuggestionTargets = useMemo(() => {
    const targets = new Set<string>();
    for (const a of desktopAssignments) {
      const m = a.mechanisms[0];
      if (m !== undefined && extractMechanismBaseKey(m) !== undefined) {
        targets.add(a.target);
      }
    }
    return targets;
  }, [desktopAssignments]);

  // The walk list — the PLACEMENT inventory (issue #2293: the upstream
  // set derived from the marks series' answers — see `placementInventory`
  // above; a composed form under a productive mark key, or a lone mark
  // under `composed` treatment, is not in it and is never a walk stop)
  // MINUS the characters that are BOTH detected
  // (reachable on the seed touch layout) AND have no actionable suggestion
  // left to review, mirroring MechanismGallery's lettersToAdd (which excludes
  // alreadyProduced from the walk entirely rather than stepping through it
  // read-only). This is the entry-parity fix: a character with nothing left
  // to configure is never a Back/Next/Skip stop, so the author lands on the
  // first actionable suggestion on entry instead of paging past inherited
  // content — while a character that IS detected but still carries an
  // unreviewed Phase C suggestion (desktopSuggestionTargets) stays a walk
  // stop, since that suggestion card is exactly how the author reviews/
  // upgrades the naive default mapping. `inventory` itself (the full SHOW-ALL
  // list) still feeds CharScrollStrip for display/inspection — only the walk
  // narrows.
  //
  // T106 (FR-062): a character that has lost its LAST mechanism to a key-mode
  // edit (T072+) — typically a suppress/remove of its only producing key —
  // MUST re-enter this walk, even though `detectedChars` and
  // `desktopSuggestionTargets` (both seed/Phase-C snapshots, oblivious to any
  // later key-mode edit) still remember the placement that edit erased. That
  // is what turns "return to the unplaced worklist... and are offered for
  // re-placement" from a mere count into an actual Back/Next/Skip/chip stop
  // again. The test is the INTERSECTION of two things, and needs both halves:
  // `returnedToWorklistChars` (an edit really took this character's last
  // mechanism — see its declaration above for why the raw uncovered set is
  // the wrong input here, and what entry-parity regression that caused) and
  // `keyGridProgress.unplacedChars` (it is STILL unplaced — the same
  // `touchCoverage`-derived truth the shared progress figures report, so this
  // is never a second, independently-derived "is this placed" check, and a
  // re-placement silently retires the re-entry).
  //
  // lowercaseFirst (lib/caseOrder.ts) — same stable lowercase-before-uppercase
  // walk-order helper MechanismGallery's lettersToAdd uses (via
  // useInventoryDiff.ts), so the case-pair companion's precondition (the
  // lowercase implemented before its uppercase counterpart is even reached)
  // holds in both galleries, not just the desktop one.
  const unplacedCharsKey = keyGridProgress.unplacedChars.join("\0");
  const returnedToWorklistKey = returnedToWorklistChars.join("\0");
  const touchLettersToAdd = useMemo(() => {
    const unplacedSet = new Set(keyGridProgress.unplacedChars);
    const returnedSet = new Set(returnedToWorklistChars);
    // lowercaseFirst is a stable sort across the WHOLE list, which would
    // interleave loanword letters back among the alphabet's uppercase half;
    // partition them to the end afterwards so they stay last.
    return loanwordsLast(
      lowercaseFirst(
        placementInventory.filter(
          (c) =>
            !detectedChars.has(c) ||
            desktopSuggestionTargets.has(c) ||
            (returnedSet.has(c) && unplacedSet.has(c)) ||
            sessionPlacedChars.has(c),
        ),
      ),
      loanwordSet,
    );
    // placementInventoryKey/unplacedCharsKey/returnedToWorklistKey are the
    // stable primitive proxies for `placementInventory`/
    // `keyGridProgress.unplacedChars`/`returnedToWorklistChars` — same
    // precedent as detectedChars above.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    detectedChars,
    desktopSuggestionTargets,
    placementInventoryKey,
    unplacedCharsKey,
    returnedToWorklistKey,
    loanwordSet,
    sessionPlacedChars,
  ]);
  const touchLettersToAddKey = touchLettersToAdd.join("\0");

  // Current character index — synced with touchLettersToAdd (the walk list,
  // NOT the full inventory — see above). Declared here (moved up from its
  // later position) so both handleContinue and usePositionalCharNav below
  // can reference it; this state is otherwise independent of the intervening
  // code, so the reorder carries no behavior change.
  const [currentChar, setCurrentChar] = useState<string | null>(null);
  // Previous run's touchLettersToAdd — feeds nearestSurvivingChar's "where was
  // this character before the reflow" lookup below (same pattern
  // MechanismGallery uses for its own lettersToAdd resync).
  const prevTouchLettersToAddRef = useRef<readonly string[]>(touchLettersToAdd);

  // Sync currentChar when the walk list loads or changes.
  useEffect(() => {
    setCurrentChar((prev) => {
      if (touchLettersToAdd.length === 0) return null;
      // Keep current char if it's still in the walk list — by NFC identity
      // (indexOfChar), not raw equality, so a representation change (e.g.
      // collateInventory's NFC-dedup) doesn't spuriously look like a removal.
      if (prev !== null && indexOfChar(touchLettersToAdd, prev) !== -1) return prev;
      if (prev === null) {
        // ARRIVAL POSITION — a stored cursor outranks the heuristic below; it is
        // either where the author was before a tab switch unmounted this gallery
        // or the character a footer dot asked for. Same rule MechanismGallery
        // applies to its own walk; see lib/stepWalk.ts.
        const requested = cursorCharIn(peekStepCursor(TOUCH_STEP_ID), touchLettersToAdd);
        if (requested !== null) return requested;
        // First-ever pick — prefer the first unconfigured char.
        return (
          touchLettersToAdd.find((c) => !charTouch.has(c)) ??
          touchLettersToAdd[0] ??
          null
        );
      }
      // `prev` was removed by this reflow — fall back to the NEAREST
      // surviving neighbor (shaped-bug fix, walk-order/indexing) rather than
      // jumping to "first unconfigured"/list[0]. See
      // usePositionalCharNav.ts's `nearestSurvivingChar` doc comment.
      return nearestSurvivingChar(prevTouchLettersToAddRef.current, prev, touchLettersToAdd);
    });
    prevTouchLettersToAddRef.current = touchLettersToAdd;
    // Only re-run when the walk list itself changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [touchLettersToAddKey]);

  // ---------------------------------------------------------------------------
  // ONE call site for a mode switch (T074 seam — do not scatter
  // setTouchEditorMode calls across the tab click handler, the tablist's
  // keyboard handler, and the propose-banner's accept button).
  //
  // T013/T014 (FR-036c) — `useModeContextCarry` needs to select/reveal the
  // producing (or candidate) key(s) when switching character->key, and land
  // on a produced character when switching key->character. Every mode switch
  // in this file — tab click, tab Left/Right/Home/End, and the T073
  // propose-banner's "Switch to key view" — already routes through this one
  // function, so the carry logic lives here exactly once rather than at
  // three independent call sites that could drift. Declared here (moved down
  // from its original position, further up) because it needs `currentChar`/
  // `setCurrentChar`, declared just above — the reorder carries no other
  // behavior change: nothing between the two positions ever called this
  // function (confirmed by search before moving it).
  // ---------------------------------------------------------------------------
  const switchTouchEditorModeNow = useCallback(
    (mode: TouchEditorMode) => {
      if (
        (mode === "key" || mode === "code") &&
        touchEditorMode === "character"
      ) {
        // character -> by-key/code: select and reveal the producing (or
        // candidate) key(s) for the character the walk is currently on.
        // The code pane reveals the selected key's JSON region on mount,
        // so routing through the key carry gives it a target.
        if (currentChar !== null && effectiveKeyModeLayout !== null && keyModeRuleIndex !== undefined) {
          const carry = modeContextCarry.carryFromCharacter(currentChar);
          if (carry.primary !== undefined) {
            const parts = parseTouchKeyAddress(carry.primary);
            if (parts !== undefined) {
              setActiveKeyPlatformId(parts.platform);
              setActiveKeyLayerId(parts.layerId);
            }
            selectKeyAddress(carry.primary);
          }
        }
      } else if (mode === "character" && touchEditorMode === "key") {
        // by-key -> character: land the walk on a character the selected key
        // produces, when it produces one.
        if (
          selectedKeyAddress !== null &&
          effectiveKeyModeLayout !== null &&
          keyModeRuleIndex !== undefined
        ) {
          const char = modeContextCarry.carryFromKey(selectedKeyAddress);
          if (char !== undefined) setCurrentChar(char);
        }
      }
      setTouchEditorMode(mode);
    },
    [
      touchEditorMode,
      currentChar,
      selectedKeyAddress,
      effectiveKeyModeLayout,
      keyModeRuleIndex,
      modeContextCarry,
      setTouchEditorMode,
      selectKeyAddress,
    ],
  );
  // Leaving the Code tab with text that is not applied asks first on a keyboard opened for update
  // (spec 111 FR-046); the switch runs at once when nothing is unapplied.
  const handleSwitchTouchEditorMode = useCallback(
    (mode: TouchEditorMode) => {
      if (touchEditorMode === "code" && mode !== "code") guardLeave(() => switchTouchEditorModeNow(mode));
      else switchTouchEditorModeNow(mode);
    },
    [touchEditorMode, switchTouchEditorModeNow],
  );

  // FR-008 completion gate (mechanism-gallery-progression): names of chars
  // with no reachable touch mechanism on the final layout — computed LIVE
  // (not only on a click attempt) so the completion control can be disabled
  // PROACTIVELY, matching MechanismGallery's Continue gating. Mirrors
  // handleContinue's own `touchCoverage` call exactly (same inputs — see the
  // T120/key-mode reconciliation note there): `effectiveKeyModeLayout` (which
  // IS `layoutForLintAndGate` whenever the key-edit overlay is empty) +
  // `keyModeCoverageOptions` (the mutable-`ir` rule index both the key-mode
  // grid and the gate resolve coverage through). Kept
  // as one shared memo — read by BOTH `handleContinue` and the proactive
  // button-disable below — so the two can never disagree about what counts
  // as uncovered.
  const sessionAlphabet = useWorkingCopyStore((s) => s.session.alphabet);
  const sessionMarksWorklist = useWorkingCopyStore((s) => s.session.marksWorklist);
  //
  // Judged per platform (touchPlatformCoverage.ts), like the progress figures:
  // a character the phone layout cannot type keeps the gate closed even when
  // the tablet types it.
  const touchGateCoverage = useMemo<TouchPlatformCoverage>(() => {
    if (effectiveKeyModeLayout === null) return { uncovered: [], byPlatform: new Map() };
    // Composed-treatment mark credit (lib/placementInventory.ts's
    // treatmentCreditedMarks — the same rule the shared coverage gate
    // applies): a lone mark whose treatment is `composed` is not a
    // placement unit, so this walk can never give it a touch mechanism;
    // once every attested combination of it is reachable on the layout
    // (the inventory-minus-uncovered covered set),
    // the mark's touch obligation is discharged through those
    // combinations and it must not keep the FR-008 gate closed. Applied to
    // each platform's own list, since the combinations must be reachable there.
    const creditMarks = (uncovered: readonly string[]): readonly string[] => {
      if (sessionAlphabet === undefined || sessionMarksWorklist === undefined) return uncovered;
      const uncoveredSet = new Set(uncovered.map((c) => c.normalize("NFC")));
      const covered = new Set<string>(
        inventory.filter((c) => !uncoveredSet.has(c.normalize("NFC"))),
      );
      const credited = treatmentCreditedMarks(sessionAlphabet, sessionMarksWorklist, covered);
      if (credited.size === 0) return uncovered;
      return uncovered.filter((c) => !credited.has(c.normalize("NFC")));
    };
    return touchCoverageByPlatform(
      effectiveKeyModeLayout,
      inventory,
      keyModeCoverageOptions,
      creditMarks,
    );
  }, [
    effectiveKeyModeLayout,
    inventory,
    keyModeCoverageOptions,
    sessionAlphabet,
    sessionMarksWorklist,
  ]);
  const uncoveredTouchChars = useMemo(() => [...touchGateCoverage.uncovered], [touchGateCoverage]);

  // Bind this walk to the shared within-step position model — one footer dot per
  // character, and a jump into the middle of the walk lands. Declared AFTER the
  // sync effect above, which owns the arrival position (see the hook's header).
  const isCharConfigured = useCallback((char: string) => charTouch.has(char), [charTouch]);
  useCharWalkPosition({
    stepId: TOUCH_STEP_ID,
    list: touchLettersToAdd,
    currentChar,
    setCurrentChar,
    isDone: isCharConfigured,
  });

  // Mark-aware "still needs an assignment or a mark before Continue is offered"
  // list — a SEPARATE derivation layered on top of `uncoveredTouchChars`
  // (implemented-only, UNCHANGED above), never threaded back into it. See
  // lib/accountedForGate.ts's module doc: the Phase F hard gate / export gate
  // read a DIFFERENT hook (hooks/useInventoryCoverageGate.ts) and never this
  // local list, so marks recorded here cannot relax those. This is also the
  // exact set `handleContinue` gates on for the key-mode pane's Continue
  // control (T120) — a marked character unblocks Continue in EITHER
  // touch-editing mode, not just the by-character walk.
  const unaccountedTouchChars = useMemo(
    () => subtractMarked(uncoveredTouchChars, markedTouchSet),
    [uncoveredTouchChars, markedTouchSet],
  );

  // The platform tabs' warning badges count exactly what keeps Continue shut
  // on each platform (the gate's per-platform lists, less letters marked for
  // later), so a badge shows if and only if that platform blocks the step.
  const unplacedCountByPlatform = useMemo(
    () =>
      new Map(
        [...touchGateCoverage.byPlatform].map(
          ([id, chars]) => [id, subtractMarked(chars, markedTouchSet).length] as const,
        ),
      ),
    [touchGateCoverage, markedTouchSet],
  );

  // T120 (FR-036e): the key-edit overlay's half of "committed or explicitly
  // resolved". `true` once the author has been shown the orphaned-edit notice
  // at Continue, so the second Continue completes. Component-local, and NOT a
  // store field: it records that a message has been READ, not anything about
  // the working copy — the overlay itself is untouched either way, which is
  // what "neither silently discarded" requires. Reset whenever the overlay
  // changes (below), so a NEW orphan is never waived by an earlier
  // acknowledgement.
  const [orphanedEditsAcknowledged, setOrphanedEditsAcknowledged] =
    useState(false);

  // Named string local for the FR-008 inline hint rendered near the
  // completion control below — null hides the hint entirely.
  // A character missing on only some platforms names them, so "has no touch
  // mechanism" is never claimed for a letter the tablet already types.
  const unaccountedTouchMessage = useMemo(() => {
    if (unaccountedTouchChars.length === 0) return null;
    const tracked = [...touchGateCoverage.byPlatform.keys()];
    return unaccountedTouchChars
      .map((c) => {
        const missingOn = tracked.filter((id) => touchGateCoverage.byPlatform.get(id)?.includes(c));
        if (missingOn.length === 0 || missingOn.length === tracked.length) return formatUncoveredTouchMessage(c);
        return t({
          id: "editor.assignLoop.touch.uncoveredOnPlatforms",
          message: `${{ notation: toUPlusNotation(c) }} ${{ char: c }} has no key on ${{ platforms: missingOn.map((id) => touchModePlatformLabel(id, i18n)).join(", ") }}`,
        });
      })
      .join("; ");
  }, [unaccountedTouchChars, touchGateCoverage, t, i18n]);

  // T120: a NEW orphan is never waived by an earlier acknowledgement. Keyed on
  // the overlay itself rather than on `touchKey` above, because the overlay is
  // the thing whose orphan set can change (a fresh commit, an undo, or a live
  // re-derivation of the Case A seed) — and it changes independently of the
  // by-character draft that `touchKey` tracks.
  useEffect(() => {
    setOrphanedEditsAcknowledged(false);
  }, [keyEditOverlay]);

  // Emit only chars where a real (non-inherited) or inherited assignment was
  // explicitly accepted — everything in charTouch was put there by the user.
  // `.some()` rather than `mechanisms[0]` (regression 3, multi-method): a
  // character can carry several mechanisms, so any real (non-inherited) one
  // qualifies it, not just whichever happens to be first in the array.
  const finalizeCompletion = useCallback(() => {
    const assignments: TouchAssignment[] = [...charTouch.values()].filter((a) =>
      a.mechanisms.some((m) => m.patternId !== "touch_inherited"),
    );
    onComplete(assignments);
  }, [charTouch, onComplete]);

  // Completion — declared before usePositionalCharNav below because the hook
  // calls it directly when forward navigation reaches the last character (the
  // last character's forward button IS the phase completion, not a further
  // navigation step).
  //
  // Defense-in-depth no-op guard (mechanism-gallery-progression; reconciled
  // with T120 below): no modal, ever — see the "no modal, ever" describe
  // block in TouchGallery.completion.test.tsx and MechanismGallery's matching
  // "Continue-blocked inline hint (no modal)" suite. The by-character pane's
  // forward button (`touchForwardButton` below) AND the key-mode pane's
  // Continue button (`touch-key-mode-continue`) are BOTH disabled proactively
  // while `unaccountedTouchChars` (mark-aware; see that memo above — it
  // re-runs touchCoverage on the effective layout, `effectiveKeyModeLayout`,
  // using `keyModeCoverageOptions`, so it can never disagree with either button's own disabled computation)
  // is non-empty — so this callback should be unreachable via either control
  // in the ordinary walk. Kept as a guard rather than removed, in case a
  // future button branch omits the same check.
  //
  // T120 (FR-036e) — "either mode MUST be able to complete the step":
  //
  //   * The gate is ONE function, shared by both modes' Continue controls
  //     (`touch-key-mode-continue` in the key pane, the Continue/Skip control in
  //     the character pane), and it tests coverage (mark-aware) ONLY. It
  //     reads no mode state whatsoever — deliberately, because an author
  //     "MUST never have to switch modes in order to move on".
  //   * It audits the OVERLAY-FOLDED layout, not the unfolded one. That is
  //     what makes by-key work actually count toward completion: several key
  //     commands (`useKeyCommands`' add/remove/suppress) write only the
  //     overlay, so a gate reading `layoutForLintAndGate` would refuse to
  //     credit a coverage gap the author had just fixed in the key view — the
  //     precise "you must go do it in the other mode" failure FR-036e forbids.
  //     It is also the SAME layout `keyGridProgress` derives its shared
  //     figures from, so the gate's verdict and the progress figures cannot
  //     disagree (FR-036d), and the same one T119's `blocksContinue` predicts.
  //   * Both in-progress surfaces are accounted for, neither silently
  //     discarded: the by-character draft is emitted by `finalizeCompletion`
  //     below, and the key-edit overlay is durable store state that has
  //     already been folded into the audited layout. The one case where an
  //     overlay op does NOT reach the layout is an ORPHANED op (its address no
  //     longer resolves — FR-033a's first-class outcome), and that is reported
  //     here rather than stepped over — via the inline `completionGateNotice`
  //     paragraph, never a modal: completion pauses once to say which edits
  //     could not be applied, and only a second, explicit Continue proceeds.
  //     The ops themselves are never dropped by this gate.
  const handleContinue = useCallback(() => {
    if (unaccountedTouchChars.length > 0) return;
    // Coverage passes. Before completing, resolve the other in-progress
    // surface explicitly (see the T120 note above): an orphaned overlay op is
    // author work that will not be applied, so it is stated once and
    // acknowledged rather than silently carried past the end of the step.
    if (keyModeOverlayReplay.orphaned.length > 0 && !orphanedEditsAcknowledged) {
      setOrphanedEditsAcknowledged(true);
      return;
    }
    finalizeCompletion();
  }, [
    unaccountedTouchChars,
    keyModeOverlayReplay,
    orphanedEditsAcknowledged,
    finalizeCompletion,
  ]);

  // Positional Back/Next/Skip/Previous navigation + suggestion-dismissal
  // tracking — shared with MechanismGallery via usePositionalCharNav so the
  // two galleries cannot drift (see that hook for the Back/Next/Previous
  // rationale, including the idx === -1 defense-in-depth guard). `list` is
  // touchLettersToAdd (NOT the full inventory) — mirrors MechanismGallery's
  // `list: lettersToAdd`, the entry-parity fix: a detected/already-covered
  // character is never a walk stop. initialSuggestionResolved rehydrates the
  // resolved set from the store draft on mount (mirrors charTouch) so a
  // resolved suggestion never reappears after back-navigation + unmount/
  // remount.
  const {
    currentIdx,
    hasAnotherCharAfterCurrent,
    handleNext,
    handleBack,
    suggestionResolved,
    markSuggestionResolved,
  } = usePositionalCharNav({
    list: touchLettersToAdd,
    currentChar,
    setCurrentChar,
    onComplete: handleContinue,
    onBack,
    initialSuggestionResolved: touchDraft?.suggestionResolvedChars,
  });

  // Select-by-value for the CharScrollStrip's SHOW-ALL display list —
  // mirrors MechanismGallery's handleSelectDisplayChar. usePositionalCharNav's
  // own handleSelectChar is gated on `list` (touchLettersToAdd), so clicking
  // an already-detected chip through it would be a no-op — deliberately,
  // since Back/Next/Skip must never step onto a char outside the walk order.
  // This sibling handler jumps to a character in the full `inventory` (in
  // or out of touchLettersToAdd) for inspection, without touching the
  // positional walk state. A no-op when `char` isn't in `inventory` at all
  // (defense-in-depth — every chip CharScrollStrip renders is itself drawn
  // from `inventory`).
  //
  // Mirroring MechanismGallery (issue #2293): a character the marks
  // treatment answer filtered out of placement — a composed form whose
  // mark is a productive own-key mark, or a lone mark under `composed`
  // treatment (`useTreatmentFilteredChars`) — stays visible on the
  // strip for coverage but is NOT selectable into the placement pane:
  // placement follows the treatment answer, not the tapped chip.
  // Arrow-key cycling shares this handler, so it is gated identically.
  const treatmentFilteredChars = useTreatmentFilteredChars();
  const handleSelectDisplayChar = useCallback(
    (char: string) => {
      if (!inventory.includes(char)) return;
      if (treatmentFilteredChars.has(char.normalize("NFC"))) return;
      setCurrentChar(char);
    },
    [inventory, treatmentFilteredChars, setCurrentChar],
  );

  // ArrowLeft/ArrowRight character cycling, attached at the PANE level (the
  // leftContent wrapping div below) rather than on CharScrollStrip itself —
  // this is the actual fix for the touch gallery: selecting a character here
  // resets a large chooser subtree (method/baseKey/flick/layer state, right
  // below) that can pull DOM focus off the strip's chip, which silently
  // killed a chip-scoped keydown handler. See useCharCycleKeys.ts. Reuses
  // `handleSelectDisplayChar` — the SAME handler CharScrollStrip's chip
  // onClick calls (below) — so arrow-keys and clicks share exactly one
  // selection call site and both jump to any character in the full inventory.
  const handlePaneKeyDown = useCharCycleKeys({
    chars: inventory,
    currentChar,
    onSelectChar: handleSelectDisplayChar,
  });

  // Intro splash — shown once when the author first enters the touch gallery so
  // the move from the desktop (physical) gallery to touch is explicit. The
  // store flag persists "seen" across unmount/remount, so the intro shows once
  // and not again on back-and-forth navigation to Phase C.
  const [showIntro, setShowIntro] = useState(() => !touchIntroSeen);

  // Write charTouch + suggestionResolved back to the store draft whenever
  // they change so that back-navigation (unmount) preserves in-progress
  // work, including which suggestion cards are already decided. Marks
  // (markedForLaterTouch) persist separately, in surveySessionStore — see
  // that field's own docstring — not here; navigation is purely positional
  // so there is no history stack to persist either.
  useEffect(() => {
    setTouchDraft({
      charTouchEntries: [...charTouch.entries()],
      suggestionResolvedChars: [...suggestionResolved],
      bulkAccentGroups,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [charTouch, suggestionResolved, bulkAccentGroups]);

  // desktopAssignments/detectedChars/touchLettersToAdd now live earlier in
  // the component (before the currentChar-sync effect) — see those sections'
  // doc comments.

  // The BASE (pre-augmentWithComposable) touch-covered set — the direct-
  // reachability half of touchCoverage's own two-step traversal
  // (computeTouchCoverage, then augmentWithComposable — see engine's
  // touchCoverage.ts), computed directly against the SAME detectionSeedLayout
  // `detectedChars` above already uses. Feeds collectCompositionMethod below:
  // composition must stay strictly ONE level, so it needs the un-augmented
  // set, never `detectedChars` itself (which IS already augmented).
  const baseTouchCoveredSet = useMemo<Set<string>>(() => {
    if (detectionSeedLayout === null) return new Set<string>();
    try {
      const { uncovered } = computeTouchCoverage(
        detectionSeedLayout,
        inventory,
        coverageOptions,
      );
      const uncoveredSet = new Set(uncovered);
      return new Set(
        inventory
          .filter((c) => !uncoveredSet.has(c))
          .map((c) => c.normalize("NFC")),
      );
    } catch (err) {
      devLog.error("[TouchGallery] baseTouchCoveredSet coverage failed", err);
      return new Set<string>();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [detectionSeedLayout, inventoryKey]);

  // Pre-augment, desktop-session-only produced set — mirrors
  // MechanismGallery's `baseProducedSet`: `buildSessionProducedSet` does NOT
  // call `augmentWithComposable` (unlike useInventoryDiff's AUGMENTED
  // `producedSet`). `selectDesktopAssignments(phaseResults)` — the SAME
  // unfiltered (by scope) selector `useInventoryDiff` itself uses internally
  // to build its `producedSet` — not the narrower `desktopAssignments` above (which
  // filters to `scope: "individual"` only), so this can't disagree with the
  // gate's own desktop-side produced set over a sequence/character-class-
  // scope assignment. Feeds `directTouchProducedSet` below.
  // Perf dedup (km-synthesis): `useInventoryDiff()`'s own internal
  // `sessionAssignments` is `selectDesktopAssignments(phaseResults)` — the
  // identical selector/input used here — so `rawProducedSet` from that hook
  // (above, `desktopRawProducedSet`) IS `desktopDirectProducedSet`; no need
  // to re-run `buildSessionProducedSet` a second time per render.
  const desktopDirectProducedSet = desktopRawProducedSet;

  // Pre-augment, SESSION-AWARE direct touch-produced set — signal (c)'s
  // (COMPOSITION) input for charMechanisms.ts's getProducerBadge (replaces
  // the former `sessionDetectedChars` directTargets-exclusion workaround,
  // same bug class as MechanismGallery's old `alreadyProducedSet`). Folds
  // THIS session's touch edits (`layoutForLintAndGate`, direct reachability
  // only — never itself run through `augmentWithComposable`) together with
  // `desktopDirectProducedSet` (this session's desktop physical assignments,
  // also pre-augment) so a touch inventory char composable only because its
  // combining-mark component was assigned a method THIS session (touch OR
  // desktop) is visible to `composableComponentsFor` immediately. Feeds ONLY
  // the CharScrollStrip badge below and the "Existing methods" floor-row
  // check further down — NEVER `touchLettersToAdd` (the walk denominator)
  // and never currentChar's advance logic, so walk membership and the
  // documented no-auto-advance/no-skip invariants are untouched. No
  // directTargets exclusion needed here — getProducerBadge sums its three
  // signals directly, so a char both directly touch-assigned AND composable
  // now correctly badges 2, not double-counting-or-1.
  const directTouchProducedSet = useMemo<ReadonlySet<string>>(() => {
    if (layoutForLintAndGate === null) return desktopDirectProducedSet;
    try {
      const { uncovered } = computeTouchCoverage(layoutForLintAndGate, inventory);
      const uncoveredSet = new Set(uncovered);
      const out = new Set<string>(
        inventory.filter((c) => !uncoveredSet.has(c)).map((c) => c.normalize("NFC")),
      );
      for (const ch of desktopDirectProducedSet) out.add(ch);
      return out;
    } catch (err) {
      devLog.error(
        "[TouchGallery] directTouchProducedSet coverage failed",
        err,
      );
      return desktopDirectProducedSet;
    }
    // inventoryKey is the stable primitive proxy for `inventory` — same
    // precedent as detectedChars/baseTouchCoveredSet above.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [layoutForLintAndGate, inventoryKey, desktopDirectProducedSet]);

  // LIVE touch-layout-only covered set — signal (a)'s source once a real
  // touch edit exists (#2536). Same `computeTouchCoverage(layoutForLintAndGate,
  // inventory)` traversal `directTouchProducedSet` runs, but WITHOUT its
  // `desktopDirectProducedSet` union: the desktop set contains every
  // character the BASE desktop keyboard already produces (e.g. Cameroon
  // QWERTY's en-dash and ellipsis via RALT rules), so unioning it into
  // signal (a) exposed every desktop-produced-but-touch-unplaced character
  // as touch-covered the moment the first touch edit switched signal (a)
  // from the frozen `baseTouchCoveredSet` to the live set — accepting the
  // em-dash's suggested touch location turned the en-dash and ellipsis
  // chips green although neither was approved nor placed. Desktop-mirrored
  // characters lose nothing here: a Phase C desktop assignment is replayed
  // into `layoutForLintAndGate` itself (mods via buildTouchLayoutJson), so
  // it stays covered through the layout alone. Feeds ONLY
  // `touchBaseDirectSet` below — `directTouchProducedSet` is untouched and
  // stays signal (c)'s composition input, whose desktop union is
  // documented intent there.
  const liveTouchCoveredSet = useMemo<ReadonlySet<string>>(() => {
    if (layoutForLintAndGate === null) return baseTouchCoveredSet;
    try {
      const { uncovered } = computeTouchCoverage(layoutForLintAndGate, inventory);
      const uncoveredSet = new Set(uncovered);
      return new Set<string>(
        inventory.filter((c) => !uncoveredSet.has(c)).map((c) => c.normalize("NFC")),
      );
    } catch (err) {
      devLog.error("[TouchGallery] liveTouchCoveredSet coverage failed", err);
      return baseTouchCoveredSet;
    }
    // inventoryKey is the stable primitive proxy for `inventory` — same
    // precedent as detectedChars/baseTouchCoveredSet above.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [layoutForLintAndGate, inventoryKey, baseTouchCoveredSet]);

  // Own-session TOUCH-modality direct targets — characters `charTouchAssignments`
  // (THIS session's own charTouch map) already targets with at least one REAL
  // (non-`touch_inherited`) mechanism, individual scope. Subtracted out of
  // `directTouchProducedSet` below (`touchBaseDirectSet`) so signal (a)
  // BASE-DIRECT and signal (b) SESSION-DIRECT (`directProducesCount` over
  // `charTouchAssignments`, `touchBaseDirectSet`'s own doc comment explains
  // why) stay DISJOINT once signal (a) is made session-aware. Same
  // `scope`/`modality`/`touch_inherited` predicate `directProducesCount`
  // itself applies — kept in sync deliberately, not re-derived loosely.
  const touchOwnDirectTargets = useMemo<Set<string>>(() => {
    const out = new Set<string>();
    for (const a of charTouchAssignments) {
      if (
        a.modality === "touch" &&
        a.scope === "individual" &&
        a.mechanisms.some((m) => m.patternId !== "touch_inherited")
      ) {
        out.add(a.target);
      }
    }
    return out;
  }, [charTouchAssignments]);

  // LIVE BASE-DIRECT signal (a) source for touch (bug fix — replaces the
  // FROZEN `baseTouchCoveredSet` at every getProducerBadge/allCharsCovered
  // call site below and at the CharScrollStrip badge prop). `baseTouchCoveredSet`
  // is computed once from `detectionSeedLayout`, which deliberately EXCLUDES
  // this session's own `charTouch` edits (see its own doc comment) — so a
  // character reachable only via a seed touch key that the author's
  // "replace" action later overwrote with a DIFFERENT character stayed
  // reported covered by that set FOREVER, disagreeing with `handleContinue`'s
  // live gate (`touchCoverage(layoutForLintAndGate, ...)`, which correctly
  // sees the overwrite) — badge green + Continue force-shown, but a click still
  // got nagged by the "still unimplemented" warning.
  //
  // `touchOwnDirectTargets.size === 0` (no real touch edit recorded THIS
  // session yet) short-circuits to the frozen `baseTouchCoveredSet`
  // deliberately, not just as an optimization: with zero `charTouch` edits,
  // NOTHING has happened yet that could make `baseTouchCoveredSet` stale, so
  // it is still exactly correct — and staying on it here avoids leaning on
  // `liveTouchCoveredSet`/`layoutForLintAndGate` for a case they were
  // never contracted to carry alone (a base whose only in-scope signal is a
  // desktop-mods replay with zero Phase E edits — see `layoutForLintAndGate`'s
  // own R11-matrix-driven null/non-null split above).
  //
  // Once a real edit exists, `liveTouchCoveredSet` (derived from
  // `layoutForLintAndGate`, which DOES bake in every `charTouch` edit —
  // replace, delete, and brand-new key assignments alike, via
  // `buildTouchLayoutJson`'s `appliedEdits`) is genuinely live, so a
  // replaced-away character is correctly absent from it and a desktop-mirrored
  // character stays present (the mods replay bakes it into the layout
  // itself). It deliberately does NOT union `desktopDirectProducedSet`:
  // that set contains every character the base desktop keyboard already
  // produces, so the union exposed desktop-produced-but-touch-unplaced
  // characters as touch-covered the moment the first edit switched signal
  // (a) to the live set (#2536 — accepting the em-dash's suggested location
  // turned the en-dash and ellipsis chips green although neither was
  // approved). Subtracting `touchOwnDirectTargets` keeps this DISJOINT from
  // signal (b) SESSION-DIRECT: without the subtraction, a character
  // assigned a BRAND-NEW touch key this session would double-count (once
  // via this now-live signal (a), once via signal (b)), regressing the
  // "0 -> 1" (not "0 -> 2") badge contract the "Producer-count badge"
  // integration suite pins. A character covered only via the seed, a
  // desktop-mirror replay, or a since-restored/undeleted method (none of
  // which are `touchOwnDirectTargets` members) is unaffected by the
  // subtraction and stays correctly counted here.
  const touchBaseDirectSet = useMemo<Set<string>>(() => {
    if (touchOwnDirectTargets.size === 0) return baseTouchCoveredSet;
    const out = new Set<string>();
    for (const ch of liveTouchCoveredSet) {
      if (!touchOwnDirectTargets.has(ch)) out.add(ch);
    }
    return out;
  }, [baseTouchCoveredSet, liveTouchCoveredSet, touchOwnDirectTargets]);

  // The current character's 3-signal producer badge (charMechanisms.ts's
  // getProducerBadge) — the SAME computation CharScrollStrip's own badge and
  // the SHOW-ALL floor-row check (existingMethodRows below) use, with the
  // SAME 4 trailing args this gallery already passes to CharScrollStrip
  // (touchBaseDirectSet, directTouchProducedSet). Hoisted here so the
  // floor-row check (currentCharBadge?.count ?? 0) below and the isComposable
  // suggestion gate share one computation rather than each re-deriving it.
  const currentCharBadge = useMemo(
    () =>
      currentChar !== null
        ? getProducerBadge(
            currentChar,
            charTouchAssignments,
            "touch",
            touchBaseDirectSet,
            directTouchProducedSet,
          )
        : null,
    [currentChar, charTouchAssignments, touchBaseDirectSet, directTouchProducedSet],
  );

  // Whole-inventory "every character is implemented" check (bug fix) — built
  // on the SAME 3-signal getProducerBadge computation the CharScrollStrip
  // badge uses, over the FULL SHOW-ALL `inventory` list (not just
  // touchLettersToAdd — a detected/already-covered char must count as
  // covered too). Feeds the forward-button JSX below: when true, the Continue
  // button is always rendered regardless of currentChar/walk membership.
  const allCovered = useMemo(
    () =>
      allCharsCovered(
        inventory,
        charTouchAssignments,
        "touch",
        touchBaseDirectSet,
        directTouchProducedSet,
      ),
    [inventory, charTouchAssignments, touchBaseDirectSet, directTouchProducedSet],
  );

  // "Existing methods" for currentChar — every pre-existing touch method
  // (main key / longpress / multitap / flick) in the BASE touch layout that
  // STILL produces currentChar, mirroring MechanismGallery's desktop
  // "Existing methods" section. Sourced from detectionSeedLayout (the same
  // seed-source-aware, mods-replayed, author-edits-EXCLUDED layout that
  // powers detectedChars above) rather than the author's own Phase E edits —
  // deleting a pre-existing method is a base-keyboard edit, not a new
  // assignment. detectionSeedLayout now has the deletion overlay baked in
  // (applyTouchKeycapRemovalsToLayout, see that memo above), so a method
  // deleted this session no longer appears in enumerateTouchMethodsForChar's
  // output at all — the `isTouchKeyDeleted` filter below is therefore
  // belt-and-suspenders, not load-bearing, but kept rather than stripped so a
  // future change to detectionSeedLayout's derivation doesn't silently
  // resurrect a deleted method here.
  const existingTouchMethods = useMemo<TouchMethodDescriptor[]>(() => {
    if (detectionSeedLayout === null || currentChar === null) return [];
    return enumerateTouchMethodsForChar(detectionSeedLayout, currentChar).filter(
      (m) => !isTouchKeyDeleted(m.id),
    );
    // deletedTouchKeyIds is an intentional dep even though only
    // isTouchKeyDeleted is called in the body — same store-selector
    // precedent as MechanismGallery's existingMethods memo.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [detectionSeedLayout, currentChar, isTouchKeyDeleted, deletedTouchKeyIds]);

  // Deleted pre-existing touch methods for currentChar — the restore
  // affordance's data source (FIX: deletions were previously one-way in the
  // UI). Sourced from rawDetectionSeedLayout (the UNDELETED seed) rather than
  // detectionSeedLayout: once a method is stripped out of the latter, it no
  // longer produces currentChar at all, so there would be nothing left to
  // name here. Scoped to `deletable` methods only — a non-deletable
  // (desktop-backed) row is never in deletedTouchKeyIds in the first place.
  const deletedExistingTouchMethods = useMemo<TouchMethodDescriptor[]>(() => {
    if (openTouch) {
      // Open: the restore list is the session log's deletions (a restore step or an
      // undo takes one off it), named from the file with those keys put back.
      if (layoutWithDeletionsBack === null || currentChar === null) return [];
      return enumerateTouchMethodsForChar(layoutWithDeletionsBack, currentChar).filter(
        (m) => m.deletable && pendingDeletions.has(m.id),
      );
    }
    if (rawDetectionSeedLayout === null || currentChar === null) return [];
    return enumerateTouchMethodsForChar(
      rawDetectionSeedLayout,
      currentChar,
    ).filter((m) => m.deletable && isTouchKeyDeleted(m.id));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rawDetectionSeedLayout, currentChar, isTouchKeyDeleted, deletedTouchKeyIds, openTouch, layoutWithDeletionsBack, pendingDeletions]);

  // The FULL, unfiltered enumeration of touch methods for currentChar —
  // sourced from rawDetectionSeedLayout (the UNDELETED seed, same source as
  // deletedExistingTouchMethods above) so it is a superset of both
  // existingTouchMethods and deletedExistingTouchMethods. Fed to
  // composeTouchMethodLabel's `allMethodsForChar` argument so the "(platform,
  // layer)" disambiguation-suffix decision (existingMethodLabels.ts) is
  // identical whether a given method is currently shown in "Existing
  // methods" or in the "Deleted methods" restore list — neither of those two
  // already-filtered arrays alone is a safe stand-in for "every method this
  // char has".
  const allTouchMethodsForChar = useMemo<TouchMethodDescriptor[]>(() => {
    const layout = layoutWithDeletionsBack ?? rawDetectionSeedLayout;
    if (layout === null || currentChar === null) return [];
    return enumerateTouchMethodsForChar(layout, currentChar);
  }, [rawDetectionSeedLayout, layoutWithDeletionsBack, currentChar]);

  // Unified "Existing methods" row list (SHOW-ALL, spec follow-up — mirrors
  // MechanismGallery's desktop `existingMethods`): every real touch method
  // above ("touch" kind), PLUS a synthesized composition row when currentChar
  // isn't directly reachable but IS composable from characters the base
  // layout directly reaches, PLUS a floor row when currentChar is green
  // (detectedChars — the augmented set the badge uses) yet still has zero
  // rows after all of the above. One array so the section's visibility guard
  // and rendering both key off ONE list rather than three independent
  // conditions.
  interface ExistingTouchMethodRow {
    id: string;
    label: string;
    deletable: boolean;
    kind: "touch" | "composition" | "unattributed";
    reason?: string;
  }

  const existingMethodRows = useMemo<ExistingTouchMethodRow[]>(() => {
    const rows: ExistingTouchMethodRow[] = existingTouchMethods.map(
      (method) => {
        const nonDeletableReason = touchMethodNonDeletableReason(method, i18n);
        const touchBaseLabel = composeTouchMethodLabel(
          method,
          allTouchMethodsForChar,
          i18n,
        );
        return {
          id: method.id,
          label: method.deletable
            ? touchBaseLabel
            : appendNotDeletableSuffix(touchBaseLabel, i18n),
          deletable: method.deletable,
          kind: "touch",
          ...(nonDeletableReason !== undefined
            ? { reason: nonDeletableReason }
            : {}),
        };
      },
    );

    // SHOW-ALL composition row — baseTouchCoveredSet is the PRE-augmentation
    // set (see its own doc comment above): composition stays strictly one
    // level, never chained off an already-composable char.
    if (currentChar !== null) {
      const compositionDescriptor = collectCompositionMethod(
        baseTouchCoveredSet,
        currentChar,
      );
      if (compositionDescriptor !== undefined) {
        rows.push({
          id: `composition:${currentChar}`,
          label: appendNotDeletableSuffix(
            composeContributorLabel(compositionDescriptor, i18n),
            i18n,
          ),
          deletable: false,
          kind: "composition",
          reason: compositionTooltip(compositionDescriptor, i18n),
        });
      }
    }

    // SHOW-ALL floor — currentChar is GREEN (getProducerBadge's count >= 1 —
    // the SAME 3-signal computation CharScrollStrip's badge uses, see
    // charMechanisms.ts) but still has zero rows after everything above.
    // Reuses the hoisted `currentCharBadge` (declared above, near the
    // suggestion gate) rather than a second getProducerBadge call for the
    // same character — one computation, two readers.
    if (currentChar !== null && rows.length === 0 && (currentCharBadge?.count ?? 0) > 0) {
      rows.push({
        id: `unattributed:${currentChar}`,
        label: appendNotDeletableSuffix(
          composeContributorLabel(
            { kind: "unattributed", producedChar: currentChar, producedRole: "produced" },
            i18n,
          ),
          i18n,
        ),
        deletable: false,
        kind: "unattributed",
      });
    }

    return rows;
  }, [
    existingTouchMethods,
    allTouchMethodsForChar,
    i18n,
    currentChar,
    baseTouchCoveredSet,
    currentCharBadge,
  ]);

  // Restore affordance (FIX: deleteTouchKey was previously one-way in the UI
  // — the store's restoreTouchKey/isTouchKeyDeleted pair existed but nothing
  // called restoreTouchKey). Reverses a single deletion from
  // deletedExistingTouchMethods above.
  const handleRestoreExistingTouchMethod = useCallback(
    (method: TouchMethodDescriptor) => {
      if (openTouch) {
        // Open: the saved key goes back through the seam, and is refused (with a
        // notice) when the key there has changed since the deletion.
        const entries = pendingDeletions.get(method.id);
        if (entries === undefined) return;
        commitTouchEditOnOpen({ restoreKeys: entries, ids: [method.id] }, openTouchLabel);
        return;
      }
      restoreTouchKey(method.id);
    },
    [restoreTouchKey, openTouch, pendingDeletions, openTouchLabel],
  );

  // Delete an existing method: on Open a `removeIds` change to the file, else the overlay.
  const handleDeleteExistingTouchMethod = useCallback(
    (id: string) => {
      if (openTouch) {
        commitTouchEditOnOpen({ removeIds: [id] }, openTouchLabel);
        return;
      }
      if (openTouchUnreadable) return;
      deleteTouchKey(id);
    },
    [deleteTouchKey, openTouch, openTouchUnreadable, openTouchLabel],
  );

  // ---------------------------------------------------------------------------
  // Per-character suggestion computation
  // ---------------------------------------------------------------------------

  // Bug fix: every method (tap/longpress/multitap/flick) that ALREADY
  // produces currentChar on the CURRENT effective touch layout —
  // layoutForLintAndGate, not detectionSeedLayout. detectionSeedLayout is
  // deliberately the pre-Phase-E seed (see its own doc comment above); the
  // suggestion gate needs the layout that reflects everything the reseed
  // itself already placed via applyDesktopModifications's mods-replay (a
  // Phase C letter whose host key is occupied lands as a longpress sk[]
  // alternate — see engine/src/pattern-apply/applyDesktopModifications.ts)
  // PLUS any Phase E edit the author has already recorded in charTouch —
  // layoutForLintAndGate is exactly that union (touchLayoutJson, parsed, when
  // the R11 emission matrix says emit — which "reseed-from-desktop" always
  // does — else falling back to detectionSeedLayout). Without this, a
  // reseed's own auto-placed longpress was invisible to the suggestion memo,
  // which offered a redundant longpress/replace suggestion for a character
  // that already had a working method — see enumerateTouchMethodsForChar's
  // doc comment for the descriptor shape this reuses (READ side of the same
  // touch-method address scheme `existingTouchMethods` above already uses).
  const currentCharTouchMethods = useMemo<TouchMethodDescriptor[]>(() => {
    if (layoutForLintAndGate === null || currentChar === null) return [];
    return enumerateTouchMethodsForChar(layoutForLintAndGate, currentChar);
  }, [layoutForLintAndGate, currentChar]);

  type Suggestion =
    | { kind: "longpress"; baseKey: string }
    | { kind: "replace"; baseKey: string }
    | { kind: "none" };

  const suggestion = useMemo<Suggestion>(() => {
    if (currentChar === null) return { kind: "none" };

    // A character already producible by SOME existing touch method needs no
    // suggestion card at all — gates BOTH branches below (the Phase C
    // desktop-assignment longpress/replace branch, and the decomposable-
    // accented fallback), per the literal product rule: "a suggestion only
    // happens when the key has no other method to produce that character."
    // This deliberately also suppresses a "replace" suggestion (a desktop
    // simple_swap onto a main key) when the char is already reachable via an
    // existing longpress — see the module's suggestion-gating note; flagged
    // for reviewer confirmation of that specific nuance.
    if (currentCharTouchMethods.length > 0) {
      return { kind: "none" };
    }

    // Find Phase C desktop assignment for this character.
    const da = desktopAssignments.find((a) => a.target === currentChar);
    if (da) {
      const m = da.mechanisms[0];
      if (!m) return { kind: "none" };
      // Shared host-key extraction (packages/studio/src/lib/extractMechanismBaseKey.ts) —
      // an unrecognized pattern/strategy returns undefined.
      const result = extractMechanismBaseKey(m);
      if (!result) return { kind: "none" };
      return result;
    }

    // No desktop assignment. A character already reachable on the seed
    // (detectedChars — see the module doc's "already covered" note) needs no
    // suggestion card at all: it is shown read-only in the "Existing methods"
    // section below — the author never has to click Accept to "keep"
    // something that was never at risk of being removed. Kept alongside the
    // currentCharTouchMethods gate above because detectedChars also folds in
    // NFD-composability (augmentWithComposable, via touchCoverage) — a char
    // reachable by composing two directly-reachable parts, which
    // enumerateTouchMethodsForChar (direct producers only) does not capture.
    if (detectedChars.has(currentChar)) {
      return { kind: "none" };
    }

    // Abugida-safe gate — shared predicate; see siblingAccents.ts for the
    // reasoning (also used by MechanismGallery's deadkey auto-default).
    // NFD stays AUTHORITATIVE: a decomposable char with a resolvable Latin
    // base always wins here; the corpus tie-breaker below is only consulted
    // when this branch either doesn't apply or resolves to nothing.
    if (isGatedAccentCompositionCandidate(currentChar, axes.scriptClass)) {
      const nfd = currentChar.normalize("NFD");
      const baseLetter = [...nfd][0] ?? "";
      let hk = "";
      if (baseLetter && /^[a-zA-Z]$/.test(baseLetter)) {
        hk = `K_${baseLetter.toUpperCase()}`;
      }
      // Empty-hostkey guard (km-triage finding #3): a non-Latin base letter
      // (e.g. the base of a Cyrillic/Hebrew/Arabic accented char whose base
      // isn't a-z) leaves `hk` as "" — fall through to the corpus tie-breaker
      // below rather than surfacing an empty target key.
      if (hk !== "") {
        return { kind: "longpress", baseKey: hk };
      }
    }

    // Corpus longpress-host tie-breaker (placement-priors v2's
    // `PlacementMap.touch` — see touchCorpusFallbackBaseKey). Fires ONLY when
    // NFD gave nothing above (either the char isn't a gated accent-
    // composition candidate at all, or its base letter didn't resolve to a
    // Latin key) — this is a NEW path that can now surface a suggestion even
    // when the old desktop-assignment (`da`) branch above found nothing, as
    // long as the corpus attests a longpress host for this exact codepoint.
    const corpusBaseKey = touchCorpusFallbackBaseKey(currentChar, placementMap);
    if (corpusBaseKey !== null) {
      return { kind: "longpress", baseKey: corpusBaseKey };
    }

    return { kind: "none" };
  }, [
    currentChar,
    desktopAssignments,
    detectedChars,
    currentCharTouchMethods,
    axes.scriptClass,
    placementMap,
  ]);

  // ---------------------------------------------------------------------------
  // Per-character method state — reset when currentChar changes
  // ---------------------------------------------------------------------------

  const [method, setMethod] = useState<TouchMethod>("longpress_alternates");
  const [baseKey, setBaseKey] = useState("");
  const [baseKeyCustomChar, setBaseKeyCustomChar] = useState("");
  const [flickDirection, setFlickDirection] = useState("");
  // The (shared, all-four-method) layer COMBO BUILDER state (spec: "a layer
  // option just like the desktop does", generalized per the "add" button feature —
  // see the module-level TouchLayerBuilder doc). One slot per chosen
  // ModifierToken; `[]` is the base/default layer. Seeded from
  // `touchLayerForChar(currentChar)` on every char change (see the reset
  // effect below) via `seedLayerTokensForChar` — the SAME layer
  // `buildTouchMechanismRef` has always derived automatically — so leaving
  // the builder untouched reproduces exactly the pre-picker behavior
  // (defaults-first, spec §3c: "no default is a defect").
  const [layerTokens, setLayerTokens] = useState<(ModifierToken | "")[]>(() =>
    seedLayerTokensForChar(null),
  );

  // Resolved host key — shared by canApply, buildMechanismRef, and the
  // manual-edit promotion below. One resolution helper (charInput.ts),
  // consulted here and by KeyPickerField's own feedback rendering, so there
  // is exactly one place the "__custom__" -> real vkey mapping lives.
  const resolvedBaseKey = useMemo(
    () => resolvedVkeyOf(resolveKeyPickerSelection(baseKey, baseKeyCustomChar)),
    [baseKey, baseKeyCustomChar],
  );

  // The working desktop IR the layer builder's constraint pool is derived
  // from — same `s.ir ?? s.startIr` fallback MechanismGallery's merged
  // "Assign to a key" card uses for its own IR-derived option pool
  // (`workingIr` there).
  const workingIrForLayers = useWorkingCopyStore((s) => s.ir ?? s.startIr);

  // The desktop keyboard's own combos ("D" in the constraint spec) — the
  // builder's hard pool. NOT a free/constructible pool like MechanismGallery's
  // S-08 (computeModifierPool); the author may only assemble a combination
  // this keyboard already defines.
  const validLayerCombos = useMemo<ModifierToken[][]>(
    () =>
      workingIrForLayers !== null
        ? // No raw Ctrl plane (unsided CTRL without Alt) is offered as new
          // touch content; sided Ctrl and Ctrl+Alt (AltGr) stay.
          collectLayerCombosInUse(workingIrForLayers).filter(
            (combo) =>
              !(
                combo.includes("CTRL") &&
                !combo.some((t) => t === "ALT" || t === "RALT" || t === "LALT")
              ),
          )
        : [],
    [workingIrForLayers],
  );

  // "+"-joined canonical-order key set for O(1) "is this combo one the
  // desktop actually uses" membership checks — every element of
  // validLayerCombos is already canonicalizeCombo's output
  // (collectLayerCombosInUse's own contract), so a plain join is a safe,
  // order-stable key (mirrors modifierCombos.ts's own internal
  // comboJoinKey, not exported).
  const validLayerComboKeys = useMemo(
    () => new Set(validLayerCombos.map((c) => c.join("+"))),
    [validLayerCombos],
  );

  // Whether this keyboard uses CAPS lock (key-id-policy.md §2) — gates
  // AssignPanel's case-triple checkbox (spec 063 T085-T089 composition).
  // Derived from the SAME `validLayerCombos` catalog the touch-layer builder
  // above is hard-constrained by, rather than a second "does this keyboard
  // have a caps layer" scan.
  const capsHandled = useMemo(
    () => validLayerCombos.some((combo) => combo.includes("CAPS")),
    [validLayerCombos],
  );

  // The tokens actually chosen across all slots so far (order-independent,
  // deduped) — the builder's assembled combo. Canonicalized so it compares
  // directly against `validLayerComboKeys`/`comboToTouchLayerId`; the
  // exclusion logic the SelectMenu options are constrained by
  // (optionsForTouchLayerSlot) already prevents an internally
  // exclusion-inconsistent selection from being constructible through the
  // UI, so the catch branch is defensive only.
  //
  // Memoized because this array is a DEPENDENCY of `handleApply` and the
  // case-pair path, where it replaced the previously-stable string
  // `editingLayer`. A freshly-built array every render would re-create those
  // callbacks on every unrelated re-render; `layerTokens` is state, so a new
  // reference here means the author actually changed a slot.
  const assembledLayerCombo = useMemo<ModifierToken[]>(() => {
    const filled = layerTokens.filter(
      (tok): tok is ModifierToken => tok !== "",
    );
    try {
      return canonicalizeCombo(filled);
    } catch {
      return filled;
    }
  }, [layerTokens]);

  // Applicability (requirement 4): the empty combo (no slots filled) is
  // always valid — it's the base/default layer, which every desktop
  // keyboard has. A non-empty combo is valid only once it fully matches a
  // combo the desktop actually uses; a combo under construction (e.g. one
  // slot chosen toward a longer valid combo, but not yet the full thing) is
  // NOT valid — this is what blocks Apply on a partial combo.
  const layerComboValid =
    assembledLayerCombo.length === 0 ||
    validLayerComboKeys.has(assembledLayerCombo.join("+"));

  // comboToTouchLayerId is total over any combo built from ModifierToken
  // members: TOUCH_ID_FRAGMENT (engine/src/pattern-apply/modifierCombos.ts)
  // has an entry for every ModifierToken, and canonicalizeCombo's output
  // only ever contains ModifierToken members — so there is no combo this can
  // produce that TOUCH_ID_FRAGMENT doesn't cover. Asserted non-null rather
  // than guarded (same rationale the removed buildTouchLayerOptions used).
  const layerTouchId = comboToTouchLayerId(assembledLayerCombo)!;

  // Human-friendly label for the currently assembled combo (e.g. "Base",
  // "Shift", "Shift+RAlt") — the builder's preview line.
  const layerPreviewLabel = touchLayerComboLabel(assembledLayerCombo, i18n);

  const handleAddLayerSlot = useCallback(() => {
    setLayerTokens((prev) =>
      prev.length >= MAX_TOUCH_LAYER_SLOTS ? prev : [...prev, ""],
    );
  }, []);

  const handleRemoveLayerSlot = useCallback((index: number) => {
    // Unlike MechanismGallery's S-08 raltTokens (which must always keep at
    // least one slot — an empty combo is not a valid S-08 method), removing
    // the last touch-layer slot is fine: zero slots is the base/default
    // layer, itself always valid.
    setLayerTokens((prev) => prev.filter((_, i) => i !== index));
  }, []);

  const handleLayerTokenChange = useCallback(
    (index: number, value: string) => {
      const token = (value || "") as ModifierToken | "";
      setLayerTokens((prev) => {
        const next = [...prev];
        next[index] = token;
        // Forward invalidation, mirroring MechanismGallery's
        // handleRaltTokenChange: an earlier slot's new value may exclude a
        // later slot's existing selection (or make it unreachable toward any
        // combo in D) — drop those now-invalid picks.
        for (let i = index + 1; i < next.length; i++) {
          const stillValid = optionsForTouchLayerSlot(
            validLayerCombos,
            next,
            i,
          ).includes(next[i] as ModifierToken);
          if (next[i] !== "" && !stillValid) next[i] = "";
        }
        return next;
      });
    },
    [validLayerCombos],
  );

  // Whether the suggestion card must stay hidden for the current character —
  // true once explicitly resolved (Accept/Deny — persisted in
  // suggestionResolved, see above), or once the character is already
  // configured (a configured char never re-prompts). Marking a character for
  // later review does not resolve its suggestion — the mark is a SEPARATE
  // toggle (markedTouchSet) unrelated to suggestionResolved/charTouch, so a
  // marked-but-not-yet-decided character still shows its suggestion card if
  // revisited. Derived rather than reset-on-navigate, so returning to an
  // already-decided character never re-shows its suggestion card.
  const suggestionDismissed =
    currentChar !== null &&
    (suggestionResolved.has(currentChar) || charTouch.has(currentChar));

  // Forward gate (enables "Next character ->"/"Continue"): an untouched
  // character needs EITHER an explicit Apply OR an explicit "Mark for later
  // review" first — but revisiting an already-configured/marked character
  // always re-enables it, so Back-then-Next over a finished (or deferred)
  // character never traps the author. Named to match MechanismGallery's
  // canGoNext (cross-gallery naming parity — this gallery has no separate
  // applied-method count, so the gate itself carries the name).
  //
  // A character already reachable on the seed layout (`detectedChars`, the
  // set the "Existing methods" section reads) is also a valid reason to
  // advance — the author needn't do anything to keep an already-present
  // implementation. Without this, every already-implemented character
  // disabled the primary Next/Continue button. Detected chars are never
  // double-counted with `charTouch` — the two sets come from independent
  // sources (the seed layout vs. the author's own edits) — so this only ever
  // widens, never narrows, the gate.
  //
  // markedTouchSet (mechanism-gallery-progression) replaces the old
  // "Skip this character" escape: marking is the honest version of the same
  // "move on without implementing" action — it is a pure TOGGLE (see the
  // "Mark for later review" button below), and a marked character satisfies
  // this gate exactly like an applied one.
  const canGoNext = useMemo(
    () =>
      currentChar !== null &&
      (charTouch.has(currentChar) ||
        detectedChars.has(currentChar) ||
        markedTouchSet.has(currentChar)),
    [currentChar, charTouch, detectedChars, markedTouchSet],
  );

  // Reset method inputs (not suggestionResolved — that persists per char)
  // when currentChar changes.
  //
  // P1 fix (regression: a char revisited after it already has a real
  // non-inherited mechanism must NOT re-show the suggestion card): handled
  // without extra state here — `suggestionDismissed` above is DERIVED from
  // `suggestionResolved.has(currentChar) || charTouch.has(currentChar)`, so a
  // revisited configured character is dismissed automatically on every
  // render; there is nothing to reset on navigation.
  // ---------------------------------------------------------------------------
  // Case-pair proposal — the SAME hook and banner the other two mechanisms use
  // ---------------------------------------------------------------------------

  /**
   * Is `combo` one this keyboard actually defines? Same membership test
   * `layerComboValid` uses, in the shape `casePairTouchTarget` consumes — it
   * gates the compound case-pair candidates (e.g. SHIFT+RAlt) so the proposal
   * never targets a touch layer the keyboard has no combo for.
   */
  const isLayerComboInUse = useCallback(
    (combo: readonly ModifierToken[]) => validLayerComboKeys.has(combo.join("+")),
    [validLayerComboKeys],
  );

  const {
    proposal: casePairProposal,
    propose: proposeCompanion,
    dismiss: dismissCompanion,
    clear: clearCompanion,
  } = useCasePairCompanion();

  // Normalize "" -> undefined, same as useCasePairCompanion's own identity
  // read — needed here (not just inside that hook) for the touch-only
  // precedence check below (does the bulk sibling-accent proposal already
  // include currentChar's uppercase counterpart?), which must use the SAME
  // locale the simple companion itself would use.
  const identityBcp47 =
    identity?.bcp47 !== undefined && identity.bcp47 !== ""
      ? identity.bcp47
      : undefined;

  /**
   * The id proposal for the selected key (spec 065 T053, FR-029…FR-032).
   *
   * Built here rather than in the panel because only the gallery holds the
   * three facts the request needs — and note which fact it does NOT hold:
   * `TouchKeyIdProposalRequest` carries no row, index or coordinate, so
   * "never by geometric proximity" (FR-030) cannot be violated from this call
   * site even by accident.
   *
   * `expectedOutputs` covers the DEFAULT and MODIFIER outputs together
   * (FR-029): inheriting an id is only safe if the physical key still produces
   * everything it used to, so a key whose shift output moved elsewhere
   * correctly falls through to minting.
   *
   * Rides the existing render cycle as a `useMemo` — no timer, no store read
   * beyond what is already subscribed (D3, FR-039).
   */
  const _selectedKeyIdProposal = useMemo<TouchKeyIdProposal | undefined>(() => {
    if (selectedKeyCell === null || keyModeRuleIndex === undefined) return undefined;
    const chars = selectedKeyCell.producedChars[0] ?? "";
    if (chars.length === 0) return undefined;
    // The id the physical key at this position already carries. Taken from the
    // cell itself — the only positional fact that reaches the proposer, and one
    // the caller has already resolved.
    const inheritedId = selectedKeyCell.id.length > 0 ? selectedKeyCell.id : undefined;
    const expectedOutputs = [
      ...new Set(selectedKeyCell.producedChars.filter((c) => c.length > 0)),
    ];
    return proposeTouchKeyId({
      chars,
      ...(inheritedId !== undefined ? { inheritedId } : {}),
      ruleIndex: keyModeRuleIndex,
      expectedOutputs,
      capsHandled,
      ...(identityBcp47 !== undefined ? { bcp47: identityBcp47 } : {}),
      // Per-mark #2374: the selected char's "start of line" box; unticked
      // (or no box) mints guarded T_.
      bareMarkAllowed: bareMarkAllowedByMark[chars] === true,
    });
  }, [selectedKeyCell, keyModeRuleIndex, capsHandled, identityBcp47, bareMarkAllowedByMark]);


  // ---------------------------------------------------------------------------
  // Sibling-accent proposal — the longpress accelerator (spec: "accept ù on u
  // -> offer the rest of u's diacritic family in one click"). Independent of
  // `casePairProposal` above: this one is multi-character and both-case.
  // Kept as its own state/banner rather than folded into `useCasePairCompanion`
  // so neither proposal has to disambiguate a shared "one proposal at a time"
  // slot.
  //
  // Touch-only precedence (both raised from the SAME accepted suggestion, in
  // `handleUseSuggestion` below): when the bulk proposal's placements already
  // include currentChar's uppercase counterpart, the bulk proposal takes
  // priority and the simple companion is DEFERRED (held in
  // `deferredCompanionInput`, not raised) rather than shown alongside it —
  // showing both would prompt the author to place the same uppercase
  // character twice. If the author DENIES the bulk proposal
  // (`handleSiblingAccentDismiss`), the deferred simple companion is raised
  // then, as the fallback. If the author CONFIRMS it
  // (`handleSiblingAccentConfirm`), the uppercase is already placed via the
  // bulk action, so the deferred input is discarded, never raised. When the
  // bulk proposal does NOT include the uppercase (or there is no bulk
  // proposal at all — e.g. a "replace" suggestion, or a longpress suggestion
  // with no siblings to offer), the simple companion is raised immediately,
  // exactly as `handleApply`'s own (unconditional) companion call already
  // does for the manual chooser. This precedence is TOUCH ONLY —
  // MechanismGallery has no sibling-accent bulk path.
  // ---------------------------------------------------------------------------

  const [siblingAccentProposal, setSiblingAccentProposal] =
    useState<SiblingAccentProposal | null>(null);
  const [deferredCompanionInput, setDeferredCompanionInput] =
    useState<Extract<CasePairProposalInput, { mechanism: "touch" }> | null>(
      null,
    );

  useEffect(() => {
    setMethod("longpress_alternates");
    setBaseKey("");
    setBaseKeyCustomChar("");
    setFlickDirection("");
    // Defaults-first: reproduce the exact pre-picker auto-derived layer for
    // the new character (base/default for almost every char; shift only for
    // an uppercase current char — see `touchLayerForChar`/`seedLayerTokensForChar`)
    // so an author who never touches the builder sees byte-identical behavior.
    setLayerTokens(seedLayerTokensForChar(currentChar));
    clearCompanion();
    // Navigating away (currentChar changing) from a char with an OPEN,
    // UNDECIDED bulk sibling-accent banner intentionally abandons BOTH the
    // bulk proposal AND its deferred simple-uppercase companion fallback
    // (see the "Touch-only precedence" note above `siblingAccentProposal`'s
    // declaration) — the author confirmed neither the bulk proposal nor,
    // therefore, the fallback it would otherwise unlock via
    // `handleSiblingAccentDismiss`. This is deliberate, not a dropped-state
    // bug: no nav-gating is added to keep the bulk banner open, so an
    // undecided banner simply does not survive a character change.
    setSiblingAccentProposal(null);
    setDeferredCompanionInput(null);
  }, [currentChar, clearCompanion]);

  // ---------------------------------------------------------------------------
  // canApply
  // ---------------------------------------------------------------------------

  const canApply = useMemo(() => {
    if (currentChar === null) return false;
    if (method === "flick_gestures")
      return (
        resolvedBaseKey !== null && flickDirection !== "" && layerComboValid
      );
    // longpress_alternates, multitap, and touch_key_replace all carry the
    // same layer builder now — Apply is gated on a complete/valid combo for
    // all three, same as flick above.
    return resolvedBaseKey !== null && layerComboValid;
  }, [currentChar, method, resolvedBaseKey, flickDirection, layerComboValid]);

  // ---------------------------------------------------------------------------
  // Build a mechanism from current method state
  // ---------------------------------------------------------------------------

  /**
   * Build just the `{ patternId, slotValues }` mechanism for the current
   * method/baseKey/flickDirection state. Callers append this to a char's
   * existing `mechanisms[]` via {@link appendMechanismToChar} (regression 3,
   * multi-method — multiple methods per character) rather than overwriting the assignment.
   *
   * Thin wrapper over {@link buildTouchMechanismRef} (module scope, exported
   * for direct unit testing) using current component state — see that
   * function for the resolved-vkey invariant this delegates to.
   */
  function buildMechanismRef(char: string): MechanismRef | null {
    // The layer builder now applies to all four methods — canApply already
    // requires layerComboValid, so `Apply` is unreachable with a
    // partial/invalid combo; this always sends the FULL, valid assembled
    // combo's touch layer id.
    return buildTouchMechanismRef(
      method,
      resolvedBaseKey,
      flickDirection,
      char,
      layerTouchId,
    );
  }

  /**
   * Structural equality for a MechanismRef: same `patternId` and the same
   * `slotValues` (compared by key set + per-key value, order-independent).
   * Deliberately not `JSON.stringify` — key order in `slotValues` is not
   * semantically meaningful, and two refs built from differently-ordered
   * object literals must still dedupe to one chip.
   */
  function mechanismRefEquals(a: MechanismRef, b: MechanismRef): boolean {
    if (a.patternId !== b.patternId) return false;
    const aSlots = normalizeTouchSlots(a.slotValues);
    const bSlots = normalizeTouchSlots(b.slotValues);
    const aKeys = Object.keys(aSlots);
    const bKeys = Object.keys(bSlots);
    if (aKeys.length !== bKeys.length) return false;
    return aKeys.every((key) => aSlots[key] === bSlots[key]);
  }

  /**
   * Append `ref` to `char`'s mechanisms[] in `prev`, returning a new Map
   * (immutable update — regression 3, multi-method, multiple methods per character).
   *
   * Total invariants (hold regardless of call site — prior-QC P1 finding):
   * - No existing entry for `char` → create a new single-mechanism assignment.
   * - `touch_inherited` is mutually exclusive with a real configured method —
   *   appending it when the char already has a real (non-inherited)
   *   mechanism is a no-op.
   * - A `ref` that deep-equals a mechanism the char already has is a no-op
   *   (never append/duplicate an identical MechanismRef — covers re-accepting
   *   a suggestion or re-applying the same method+baseKey via the chooser).
   * - A real method REPLACES an existing inherited-only placeholder (`[{
   *   patternId: "touch_inherited" }]`) rather than sitting alongside it.
   * - Otherwise → append `ref` to the existing mechanisms[] array.
   */
  function appendMechanismToChar(
    prev: Map<string, TouchAssignment>,
    char: string,
    ref: MechanismRef,
  ): Map<string, TouchAssignment> {
    const next = new Map(prev);
    const existing = next.get(char);
    if (existing === undefined) {
      next.set(char, {
        scope: "individual",
        target: char,
        modality: "touch",
        mechanisms: [ref],
        source: "user",
      });
      return next;
    }
    const hasRealMechanism = existing.mechanisms.some(
      (m) => m.patternId !== "touch_inherited",
    );
    if (ref.patternId === "touch_inherited" && hasRealMechanism) {
      return next;
    }
    if (existing.mechanisms.some((m) => mechanismRefEquals(m, ref))) {
      return next;
    }
    if (
      ref.patternId !== "touch_inherited" &&
      existing.mechanisms.length === 1 &&
      existing.mechanisms[0]?.patternId === "touch_inherited"
    ) {
      next.set(char, { ...existing, mechanisms: [ref] });
      return next;
    }
    next.set(char, { ...existing, mechanisms: [...existing.mechanisms, ref] });
    return next;
  }

  /**
   * Open: write character placements into the touch file now, as one `touch`
   * change (one undo record, recorded only once applied). Nothing goes into the
   * in-progress `charTouch` set: the file is the truth, so a placement is never
   * shown twice (file and overlay) and a declined or refused one leaves the file,
   * the grid and `charTouch` as they were. `afterApplied` runs once the file holds
   * the placements (at once when placed precisely, after the author agreed when
   * asked first), never otherwise.
   */
  function placeOnOpen(
    placements: readonly { char: string; ref: MechanismRef }[],
    afterApplied?: () => void,
  ): void {
    let map = new Map<string, TouchAssignment>();
    for (const p of placements) map = appendMechanismToChar(map, p.char, p.ref);
    const assignments = [...map.values()].filter((a) =>
      a.mechanisms.some((m) => m.patternId !== "touch_inherited"),
    );
    if (assignments.length === 0) {
      afterApplied?.();
      return;
    }
    commitTouchEditOnOpen({ assignments }, openTouchLabel, () => {
      setSessionPlacedChars((prev) => new Set([...prev, ...assignments.map((a) => a.target)]));
      afterApplied?.();
    });
  }

  const handleCasePairConfirm = useCallback(() => {
    if (casePairProposal === null || casePairProposal.mechanism !== "touch") {
      return;
    }
    const { originalChar, counterpart, baseKey: hk, targetLayer, baseRef } =
      casePairProposal;

    if (openTouch) {
      // Open: the base placement is already in the file, so there is no in-progress
      // entry to guard against; the capital is written as its own change.
      placeOnOpen(
        [
          {
            char: counterpart,
            ref: {
              patternId: baseRef.patternId,
              slotValues: {
                ...(baseRef.slotValues ?? {}),
                char: counterpart,
                hostKey: hk,
                layer: targetLayer,
              },
            },
          },
        ],
        clearCompanion,
      );
      return;
    }

    setCharTouch((prev) => {
      // Stale-base guard (FR-008): the placement this was raised for must
      // still be present, by object reference — not by target or index.
      const existing = prev.get(originalChar);
      if (existing === undefined || !existing.mechanisms.includes(baseRef)) {
        return prev;
      }
      // The counterpart is a DIFFERENT character, so this lands in its own
      // charTouch entry and cannot interact with the source character's
      // touch_inherited exclusivity rules.
      const ref: MechanismRef = {
        patternId: baseRef.patternId,
        slotValues: {
          ...(baseRef.slotValues ?? {}),
          char: counterpart,
          hostKey: hk,
          layer: targetLayer,
        },
      };
      return appendMechanismToChar(prev, counterpart, ref);
    });

    clearCompanion();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [casePairProposal, clearCompanion, openTouch, openTouchLabel]);

  // Confirm the sibling-accent proposal: place every sibling in ONE update
  // (single Accept places all — spec: "one click to accept all"). Each
  // uppercase sibling is a DIFFERENT character, so it lands in its own
  // `charTouch` entry keyed by that character (same idiom
  // `handleCasePairConfirm` above uses for its own counterpart). A sibling
  // already produced on its target baseKey+layer is skipped (dedupe, mirrors
  // the case-pair companion's own `alreadyProduced` predicate) rather than
  // duplicating a chip.
  const handleSiblingAccentConfirm = useCallback(() => {
    if (siblingAccentProposal === null) return;
    const { acceptedChar, baseKey: acceptedBaseKey, placements } =
      siblingAccentProposal;

    // Stale-base guard (mirrors handleCasePairConfirm's identity guard above):
    // the accepted char's own longpress placement — on the SAME host key the
    // siblings would share — must still be present. Without this, removing the
    // just-placed base chip while this banner is open and then clicking "Add
    // them" would place orphaned siblings with no base longpress underneath.
    // Open: the accepted placement is in the file, not in `charTouch`.
    const acceptedStillPlaced = openTouch || (
      charTouch.get(acceptedChar)?.mechanisms ?? []
    ).some((m) => normalizeTouchSlots(m.slotValues)["hostKey"] === acceptedBaseKey);
    if (!acceptedStillPlaced) {
      setSiblingAccentProposal(null);
      return;
    }

    // Only placements this confirm NEWLY adds count as "changed by" this bulk
    // action — a sibling already produced on its target baseKey+layer is
    // skipped (dedupe, mirrors the case-pair companion's `alreadyProduced`
    // predicate) and is not recorded as a member of the group.
    const toPlace = placements.filter((placement) => {
      const alreadyProduced = (
        charTouch.get(placement.char)?.mechanisms ?? []
      ).some((m) => {
        const slots = normalizeTouchSlots(m.slotValues);
        return (
          slots["hostKey"] === placement.baseKey &&
          slots["layer"] === placement.layer
        );
      });
      return !alreadyProduced;
    });

    if (openTouch) {
      // Open: the siblings are written into the file as one change. They are
      // not recorded as a bulk group: that box's "Remove all" acts on `charTouch`,
      // and a written placement is removed from the file (delete on its own chip).
      const refs: { char: string; ref: MechanismRef }[] = [];
      for (const placement of toPlace) {
        const ref = buildTouchMechanismRef(
          "longpress_alternates",
          placement.baseKey,
          "",
          placement.char,
          placement.layer,
        );
        if (ref !== null) refs.push({ char: placement.char, ref });
      }
      placeOnOpen(refs, () => {
        setDeferredCompanionInput(null);
        setSiblingAccentProposal(null);
      });
      return;
    }

    if (toPlace.length > 0) {
      setCharTouch((prev) => {
        let next = prev;
        for (const placement of toPlace) {
          const ref = buildTouchMechanismRef(
            "longpress_alternates",
            placement.baseKey,
            "",
            placement.char,
            placement.layer,
          );
          if (ref === null) continue;
          next = appendMechanismToChar(next, placement.char, ref);
        }
        return next;
      });

      // Record (or extend) the bulk group so the batch is summarized in one
      // removable box rather than a chip per sibling.
      const id = `${acceptedChar}:${acceptedBaseKey}`;
      const members = toPlace.map((p) => p.char);
      setBulkAccentGroups((prev) => {
        const existing = prev.find((g) => g.id === id);
        if (existing) {
          const mergedMembers = [
            ...new Set([...existing.members, ...members]),
          ];
          return prev.map((g) =>
            g.id === id ? { ...g, members: mergedMembers } : g,
          );
        }
        return [
          ...prev,
          { id, baseKey: acceptedBaseKey, baseChar: acceptedChar, members },
        ];
      });
    }

    // CHANGE 4 precedence: the bulk proposal just placed (or already had)
    // every sibling it offered — if a simple companion was deferred behind
    // it (because those siblings included currentChar's uppercase
    // counterpart), that uppercase is now placed, so the deferred companion
    // is discarded rather than raised.
    setDeferredCompanionInput(null);
    setSiblingAccentProposal(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [siblingAccentProposal, charTouch, openTouch, openTouchLabel]);

  const handleSiblingAccentDismiss = useCallback(() => {
    // CHANGE 4 precedence fallback: the bulk proposal is denied, so if a
    // simple companion was deferred behind it, raise it now — the author
    // still gets offered the uppercase counterpart, just via the simple
    // (single-character) path instead of the bulk one.
    if (deferredCompanionInput !== null) {
      proposeCompanion(deferredCompanionInput);
      setDeferredCompanionInput(null);
    }
    setSiblingAccentProposal(null);
  }, [deferredCompanionInput, proposeCompanion]);

  // ---------------------------------------------------------------------------
  // Suggestion card handlers
  // ---------------------------------------------------------------------------

  // Accept the suggestion: append the suggested mechanism immediately
  // (regression 3, multi-method — via appendMechanismToChar rather than
  // overwriting the assignment, regression: replace), then mark the
  // suggestion resolved and stay on currentChar (regression 4, stay-on-char)
  // so the user can keep editing — advancing happens only via the explicit
  // Next button. If no host key could be derived, fall back to opening the
  // chooser pre-filled at the suggested method so the user can pick a key.
  //
  // Longpress accelerator (spec: accept ù on u -> offer the rest of u's
  // diacritic family in one click): fires ONLY on the "longpress" kind (not
  // "replace" — a replace suggestion is a desktop simple_swap, not an
  // accent-family placement) and only once a real host key was derivable, so
  // there is always a concrete key the siblings can share. Gated on the SAME
  // isDecomposableAccented check the suggestion memo above already used to
  // offer the longpress card in the first place; `siblingAccentPlacements`
  // applies its own Latin-only base gate on top (see that module).
  const handleUseSuggestion = useCallback(() => {
    if (currentChar === null) return;
    if (suggestion.kind !== "longpress" && suggestion.kind !== "replace") {
      markSuggestionResolved(currentChar);
      return;
    }
    const nextMethod: TouchMethod =
      suggestion.kind === "longpress"
        ? "longpress_alternates"
        : "touch_key_replace";
    const hk = suggestion.baseKey;
    if (hk === "") {
      setMethod(nextMethod);
      setBaseKey("");
      setFlickDirection("");
      markSuggestionResolved(currentChar);
      return;
    }
    // Route through buildTouchMechanismRef (FR-012) rather than a bare
    // literal, so `layer` is always derived via touchLayerForChar — the same
    // "one casing source" invariant every other placement path already
    // upholds. `hk` is a non-empty string here (the `hk === ""` guard above
    // already returned), so the builder's `resolvedBaseKey === null` guard
    // never actually fires on this path — it's a defensive mirror of
    // handleApply's own `if (ref === null) return;`, not a second real path.
    const ref = buildTouchMechanismRef(nextMethod, hk, "", currentChar);
    if (ref === null) return;
    const placed = (): void => {

    // Case-pair companion (CHANGE 3: the companion must fire whenever a
    // lowercase letter is implemented, not only via the manual chooser's
    // Apply — handleApply below raises the same shape). Built here
    // regardless of the bulk sibling-accent path below, since a "replace"
    // suggestion (desktop simple_swap) or a longpress with no siblings to
    // offer still deserves the simple companion.
    //
    // Passed the assembled COMBO, not the flattened layer id — same reason
    // handleApply below is: the flattened id cannot express "this combo plus
    // SHIFT", which is what the case-pair relation actually is (see
    // casePairTouchTarget).
    const target = casePairTouchTarget(assembledLayerCombo, isLayerComboInUse);
    const targetLayer = target?.layer;
    const companionInput:
      | Extract<CasePairProposalInput, { mechanism: "touch" }>
      | null =
      target !== null
        ? {
            mechanism: "touch",
            originalChar: currentChar,
            baseKey: hk,
            targetLayer: target.layer,
            targetLayerLabel: touchLayerComboLabel(target.combo, i18n),
            baseRef: ref,
            alreadyProduced: (counterpart) =>
              (charTouch.get(counterpart)?.mechanisms ?? []).some((m) => {
                const slots = normalizeTouchSlots(m.slotValues);
                return slots["hostKey"] === hk && slots["layer"] === targetLayer;
              }),
          }
        : null;

    let bulkPlacements: SiblingAccentPlacement[] = [];
    if (suggestion.kind === "longpress" && isDecomposableAccented(currentChar)) {
      // Inventory-driven: only siblings the author's language actually uses
      // (never a Unicode-derived family) are offered — see siblingAccents.ts.
      bulkPlacements = siblingAccentPlacements(currentChar, hk, inventory);
    }

    if (bulkPlacements.length > 0) {
      // CHANGE 4 (touch only): does the bulk proposal already include
      // currentChar's uppercase counterpart? Uses the SAME engine primitive
      // casePairCompanion.ts's propose() uses (FR-002) — a read-only
      // comparison here, not a second casing-derivation path.
      const pair = caseCounterpart(currentChar, identityBcp47);
      const bulkIncludesUppercase =
        pair !== null &&
        pair.direction === "toUpper" &&
        bulkPlacements.some((p) => p.char === pair.counterpart);

      setSiblingAccentProposal({
        acceptedChar: currentChar,
        baseKey: hk,
        placements: bulkPlacements,
      });

      if (bulkIncludesUppercase) {
        // Defer the simple companion — the bulk proposal takes precedence;
        // raised only if the author denies it (handleSiblingAccentDismiss).
        setDeferredCompanionInput(companionInput);
      } else if (companionInput !== null) {
        proposeCompanion(companionInput);
      }
    } else if (companionInput !== null) {
      proposeCompanion(companionInput);
    }
    };
    if (openTouch) {
      // Open: written into the touch file now; the resolution and the offers
      // that follow run once the file holds the placement.
      placeOnOpen([{ char: currentChar, ref }], () => {
        markSuggestionResolved(currentChar);
        placed();
      });
      return;
    }
    setCharTouch((prev) => appendMechanismToChar(prev, currentChar, ref));
    markSuggestionResolved(currentChar);
    placed();
    // inventoryKey is the stable primitive proxy for `inventory` (same
    // precedent as detectedChars/touchKey above).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    openTouch,
    openTouchLabel,
    suggestion,
    currentChar,
    markSuggestionResolved,
    inventoryKey,
    assembledLayerCombo,
    isLayerComboInUse,
    charTouch,
    identityBcp47,
    proposeCompanion,
    i18n,
  ]);

  const handleSuggestionChange = useCallback(() => {
    if (currentChar !== null) markSuggestionResolved(currentChar);
  }, [currentChar, markSuggestionResolved]);

  // ---------------------------------------------------------------------------
  // Apply / Next handlers
  // ---------------------------------------------------------------------------

  const handleApply = useCallback(() => {
    if (currentChar === null || !canApply) return;
    // appendMechanismToChar (regression 3, multi-method) rather than
    // overwriting the assignment (regression: replace) — a second Apply for
    // the same character adds another chip instead of clobbering the first.
    // buildMechanismRef enforces the resolved-vkey invariant locally (returns
    // null when resolvedBaseKey is null) — canApply already implies this on
    // the happy path, but this early-return is the defense-in-depth mirror of
    // that invariant, matching MechanismGallery's `if (resolvedSwapVkey ===
    // null) return;` style.
    const ref = buildMechanismRef(currentChar);
    if (ref === null) return;
    if (openTouch) {
      // Open: written into the touch file now. The offers and the reset of the
      // chooser follow once the file holds it; a decline leaves the chooser as it is.
      placeOnOpen([{ char: currentChar, ref }], () => afterPlacement(ref));
      return;
    }
    setCharTouch((prev) => appendMechanismToChar(prev, currentChar, ref));
    afterPlacement(ref);
    // `charTouch` is listed because the case-pair "already placed" predicate in
    // `afterPlacement` closes over it — a stale map would re-propose a pairing the
    // author has already made.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    currentChar,
    canApply,
    method,
    baseKey,
    resolvedBaseKey,
    flickDirection,
    layerTokens,
    charTouch,
    assembledLayerCombo,
    isLayerComboInUse,
    proposeCompanion,
    i18n,
    openTouch,
    openTouchLabel,
  ]);

  // What follows an applied placement (on Copy at once; on Open once the file holds it).
  function afterPlacement(ref: MechanismRef): void {
    if (currentChar === null) return;

    // Case-pair proposal (FR-005): offer the capital on the casing-parallel
    // layer of the layer being edited. Suppressed when that layer has no
    // parallel (already a shift/caps layer) or when the parallel is a combo
    // this keyboard does not define, and by the hook itself when the character
    // has no confident capital. Deliberately independent of
    // `suggestionResolved`, which governs the placement-suggestion card — a
    // different object entirely.
    //
    // Passed the assembled COMBO, not `layerTouchId` — the flattened id cannot
    // express "this combo plus SHIFT", which is what the case-pair relation
    // actually is (see casePairTouchTarget).
    const target = casePairTouchTarget(assembledLayerCombo, isLayerComboInUse);
    if (target !== null && resolvedBaseKey !== null) {
      const hk = resolvedBaseKey;
      const targetLayer = target.layer;
      proposeCompanion({
        mechanism: "touch",
        originalChar: currentChar,
        baseKey: hk,
        targetLayer,
        // Labelled from the target's own combo through the same helper the
        // builder's "Resulting layer:" preview uses, so the banner names
        // exactly the layer the confirm will write to.
        targetLayerLabel: touchLayerComboLabel(target.combo, i18n),
        // Object identity, not target/index (FR-008).
        baseRef: ref,
        // "Counterpart already placed" (spec §Edge Cases): the capital is
        // already on this host key's parallel layer, so there is nothing to
        // propose. Asked with the counterpart the hook derived — this gallery
        // never cases a letter itself (FR-002).
        alreadyProduced: (counterpart) =>
          (charTouch.get(counterpart)?.mechanisms ?? []).some((m) => {
            const slots = normalizeTouchSlots(m.slotValues);
            return slots["hostKey"] === hk && slots["layer"] === targetLayer;
          }),
      });
    }
    // spec-014 FR-014/R4: a manual edit to the host touch key PROMOTES it to
    // `hand-set` in the working IR so subsequent re-propagation never clobbers
    // the author's edit. Spec 089 T021 (OI-1 ruled global): the mutate flag
    // that used to gate this is deleted — promotion is unconditional.
    // Logic lives in touchBehavior.ts; this call site stays thin.
    // Not on Open: the promotion is IR-only provenance, and on Open the working IR is
    // written by the apply seam alone (it would drift ahead of the files).
    if (resolvedBaseKey !== null && !liveOpen) {
      const store = useWorkingCopyStore.getState();
      const ir = store.ir;
      // INCREMENTAL patch (promote host key to hand-set) — use the
      // overlay-preserving setter so carve deletions are not wiped. setIR would
      // clear deletedNodeIds/deletedItemIds/undoStack. See workingCopyStore.
      if (ir !== null)
        store.setWorkingIR(promoteOnManualEdit(ir, resolvedBaseKey));
    }
    // Reset method inputs but stay on currentChar — user must click Next to advance.
    setMethod("longpress_alternates");
    setBaseKey("");
    setBaseKeyCustomChar("");
    setFlickDirection("");
    setLayerTokens(seedLayerTokensForChar(currentChar));
  }

  // Strip every bulk-added longpress mechanism for `members` on `baseKey` from
  // a charTouch map (dropping any member left with no mechanisms). Touches ONLY
  // the longpress_alternates mechanism on that host key — never another method
  // a member char might also carry. Shared by the bulk box's delete-all and the
  // base-removal orphan cleanup below.
  const stripBulkMembers = useCallback(
    (
      map: Map<string, TouchAssignment>,
      members: readonly string[],
      baseKey: string,
    ): Map<string, TouchAssignment> => {
      const next = new Map(map);
      for (const member of members) {
        const existing = next.get(member);
        if (existing === undefined) continue;
        const kept = existing.mechanisms.filter((m) => {
          const slots = normalizeTouchSlots(m.slotValues);
          return !(
            m.patternId === "longpress_alternates" &&
            slots["hostKey"] === baseKey
          );
        });
        if (kept.length === existing.mechanisms.length) continue;
        if (kept.length === 0) next.delete(member);
        else next.set(member, { ...existing, mechanisms: kept });
      }
      return next;
    },
    [],
  );

  // Bulk box "Remove all": delete every sibling the group added, in one click.
  const handleRemoveBulkGroup = useCallback(
    (group: BulkAccentGroup) => {
      // On Open `charTouch` holds nothing written (placements go to the file, and no bulk
      // group is recorded), so this leaves it untouched: only a restored draft can have entries.
      setCharTouch((prev) =>
        prev.size === 0 ? prev : stripBulkMembers(prev, group.members, group.baseKey),
      );
      setBulkAccentGroups((prev) => prev.filter((g) => g.id !== group.id));
    },
    [stripBulkMembers],
  );

  // `${member} ${baseKey}` keys for every bulk-group member, so the
  // Configured chip row can skip mechanisms that the bulk summary box already
  // represents (a bulk-added sibling shows in its box, not as its own chip).
  const bulkMemberKeys = useMemo(() => {
    const keys = new Set<string>();
    for (const group of bulkAccentGroups) {
      for (const member of group.members) {
        keys.add(bulkMemberKey(member, group.baseKey));
      }
    }
    return keys;
  }, [bulkAccentGroups]);

  // Keys for each group's accepted BASE char (which shows as its own Configured
  // chip, unlike the siblings). Used to scope that chip to the group's family
  // so it does not linger on unrelated letters (e.g. the "a" base must not show
  // while editing "B") — mirrors how the bulk box itself is scoped below.
  const bulkBaseKeys = useMemo(() => {
    const keys = new Set<string>();
    for (const group of bulkAccentGroups) {
      keys.add(bulkMemberKey(group.baseChar, group.baseKey));
    }
    return keys;
  }, [bulkAccentGroups]);

  // The host key the CURRENT character's accent family lives on — used to scope
  // which bulk summary boxes are shown so the author sees only the family they
  // are looking at (e.g. viewing an e-accent shows the e box, not the a box),
  // not every group in the draft at once. Null for a non-Latin/absent char.
  const currentCharBaseKey = useMemo<string | null>(() => {
    if (currentChar === null) return null;
    const base = [...currentChar.normalize("NFD")][0] ?? "";
    return /^[a-zA-Z]$/.test(base) ? `K_${base.toUpperCase()}` : null;
  }, [currentChar]);

  // Remove a single mechanism (by index within that char's mechanisms[]) from
  // the configured chip row (regression 3, multi-method — multiple methods per character). If the
  // removed mechanism was the char's only one, the whole char entry is deleted
  // from the map — folding what was previously a separate
  // "remove the whole configured character" handler into this one, since a
  // char with exactly one mechanism behaves identically either way.
  //
  // It removes EXACTLY the one mechanism, never a bulk batch — deleting the
  // accepted base char does not cascade into its sibling-accent group (those
  // are independent long-press alternates). Only the bulk box's "Remove all"
  // clears a batch. An OPEN (pre-confirm) sibling proposal for `char` is
  // cleared, since its pending placements would target a removed base.
  const handleRemoveMechanism = useCallback(
    (char: string, idx: number) => {
      // On Open this is a no-op unless a restored draft left an entry: a written
      // placement is not in `charTouch` (it is removed with its own chip, from the file).
      setCharTouch((prev) => {
        const existing = prev.get(char);
        if (existing === undefined) return prev;
        const nextMechanisms = existing.mechanisms.filter((_, i) => i !== idx);
        const next = new Map(prev);
        if (nextMechanisms.length === 0) {
          next.delete(char);
        } else {
          next.set(char, { ...existing, mechanisms: nextMechanisms });
        }
        return next;
      });
      // Clear an OPEN (not-yet-confirmed) sibling-accent proposal if its base
      // char was just removed — its pending placements would target a base
      // that no longer exists. A CONFIRMED group is deliberately NOT touched:
      // each accented sibling is an independent long-press alternate of the
      // same key, so removing the accepted base does NOT orphan them. Deleting
      // one rule removes only that rule; the bulk box's "Remove all" is the
      // only control that clears the whole batch.
      setSiblingAccentProposal((prev) =>
        prev !== null && prev.acceptedChar === char ? null : prev,
      );
    },
    [],
  );

  // ---------------------------------------------------------------------------
  // Shared styles — defined before guards so they can be referenced in guard renders
  // ---------------------------------------------------------------------------

  // Denominates over touchLettersToAdd (the walk list), NOT the full
  // inventory — mirrors MechanismGallery's lettersToAdd.length coverage
  // denominator (excludes already-detected chars from the count, same as
  // they're excluded from the walk). currentIdx (usePositionalCharNav) also
  // indexes into touchLettersToAdd, so the "Character N of total" counter
  // below stays consistent with N.
  const totalChars = touchLettersToAdd.length;

  // When there is no suggestion to offer for the current character, skip the
  // suggestion card entirely and show the method chooser directly. Otherwise the
  // chooser appears once the suggestion is accepted or dismissed.
  // `currentCharBadge?.isComposable` — an ADDITIONAL gate (bug fix): a
  // character already GREEN purely via COMPOSITION (signal (c) — its NFD
  // components are all separately reachable) must never surface a
  // "suggested" proposal — the badge already reports it covered, and there
  // is no single key/method left for a suggestion to propose.
  // `suggestionDismissed` alone did not catch this, since it only tracks
  // explicit accept/deny or `charTouch` (this gallery's own direct-assignment
  // set), not composability.
  //
  // Deliberately NOT gated on the badge's full `count` (which also folds in
  // signal (a) BASE-DIRECT, `touchBaseDirectSet`): that set is LIVE and
  // session-aware — it already includes a character reachable only because
  // THIS session's own desktop assignment was replayed onto the touch seed
  // (spec 035 R3), or because the live rendered touch layout reaches it some
  // other way. That is exactly the "replace"/"longpress" suggestion's own
  // target scenario (a character reachable via desktop-mirror inheritance
  // but not yet an EXPLICIT touch mechanism) — gating on the full count would
  // suppress that legitimate, already-tested suggestion. Signal (b)
  // SESSION-DIRECT is not tested separately either: for touch it can only
  // come from `charTouchAssignments` (built from `charTouch` itself), so it
  // never disagrees with `suggestionDismissed`'s own `charTouch.has(...)`
  // check above.
  const showChooser =
    suggestionDismissed || suggestion.kind === "none" || (currentCharBadge?.isComposable ?? false);

  // ---------------------------------------------------------------------------
  // Forward-button spec — mirrors MechanismGallery's ForwardButtonSpec.
  // ---------------------------------------------------------------------------

  interface TouchForwardButtonSpec {
    label: string;
    ariaLabel: string;
    onClick: () => void;
    disabled: boolean;
  }

  const touchContinueLabel = t({ id: "editor.assignLoop.doneButton", message: "Continue" });
  const touchForwardButton: TouchForwardButtonSpec | null =
    // Per-character navigation FIRST when the walk is on one of its own
    // characters: the TOP PRIORITY branch below must never swallow the
    // walk's "Next" mid-walk. `allCovered` pools platforms (a letter counts
    // as covered when ANY platform — or the desktop — types it) while the
    // completion gate is per-platform, so the two can disagree: every
    // inventory character badge-covered, yet letters still unplaced on one
    // platform. In that shape the old order rendered a single "Continue"
    // disabled until ALL per-platform gaps closed — but the only way to
    // close them in character mode is to step through the walk with
    // "Next", which no longer existed. The Bafut walk deadlocked on its
    // first unplaced character exactly this way (U+2013 – placed via
    // long-press, Continue still disabled by the four remaining tablet
    // gaps; main CI run 44232583534, e2e desktop). The out-of-walk case
    // the TOP PRIORITY branch exists for is untouched: when currentChar is
    // outside touchLettersToAdd, the per-character branch is null and the
    // branch below applies exactly as before.
    currentChar !== null && touchLettersToAdd.includes(currentChar)
      ? {
          label: hasAnotherCharAfterCurrent
            ? t({
                id: "editor.assignLoop.nextCharacterButton",
                message: "Next character →",
              })
            : touchContinueLabel,
          ariaLabel: hasAnotherCharAfterCurrent
            ? t({
                id: "editor.assignLoop.nextCharacterAriaLabel",
                message: "Next character",
              })
            : touchContinueLabel,
          onClick: handleNext,
          disabled:
            !canGoNext ||
            (!hasAnotherCharAfterCurrent && unaccountedTouchChars.length > 0),
        }
      : (allCovered || unaccountedTouchChars.length === 0)
        ? {
            // TOP PRIORITY for an out-of-walk currentChar (bug fix): once
            // every inventory character has count >= 1 (allCovered, the SAME
            // badge computation CharScrollStrip/currentCharBadge use) OR
            // every character is implemented-or-marked (unaccountedTouchChars
            // — mark-aware, see below), the "Continue" button is ALWAYS
            // rendered — regardless of currentChar or its walk
            // (touchLettersToAdd) membership. Previously this button was
            // hidden entirely for a currentChar outside touchLettersToAdd
            // (e.g. an already-detected character reached via the SHOW-ALL
            // CharScrollStrip), which could strand an author who had, in
            // fact, finished every character — there was no visible way to
            // advance. `onComplete` is a required TouchGalleryProps field
            // (always defined), unlike MechanismGallery's optional one, so
            // there is no separate undefined check here.
            //
            // RECONCILIATION (mechanism-gallery-progression follow-up): a
            // marked character is NEVER excluded from touchLettersToAdd
            // (marking never changes detection/suggestion status, only the
            // mark set), so it can never itself be "the out-of-walk char
            // currentChar jumped to" — but a DIFFERENT, already-covered
            // character elsewhere in the inventory CAN be reached via the
            // SHOW-ALL strip while the marked character sits untouched
            // further down the walk. In that shape, `allCovered` reads false
            // forever (the marked character's producer-badge count is, and
            // stays, 0 — marks are authoring metadata, never a
            // `MechanismAssignment`, so they never move the badge), and the
            // per-char branch above is unreachable (currentChar is outside
            // touchLettersToAdd) — so, before this fix, NO Continue button
            // rendered at all, even though every character was genuinely
            // implemented-or-marked. Hence the `||
            // unaccountedTouchChars.length === 0` below:
            // `unaccountedTouchChars` is mark-aware AND is the exact signal
            // `handleContinue` itself checks before calling
            // `finalizeCompletion` (see that callback above) — so "Continue
            // becomes visible" and "Continue, if clicked, actually
            // completes" are the SAME condition on this path; OR-ing it in
            // adds no case where a visible enabled Continue could still
            // no-op.
            //
            // `allCovered` is kept as an alternate (not replaced) rather
            // than the sole source of truth: it is derived from LIVE,
            // non-mocked signals in production (touchBaseDirectSet
            // ultimately reads the real seed layout/session edits), whereas
            // `unaccountedTouchChars` reads `layoutForLintAndGate`, which
            // in THIS TEST SUITE's harness is rebuilt by a simplified
            // mocked `buildTouchLayoutJson` that does not replay
            // `baseTouchJson`/`mods` the way the real engine does (see the
            // "Done button forced visible" test suite's own doc comments) —
            // a harness gap, not a production one, but keeping `allCovered`
            // alongside means neither the pre-existing shipped/mirrored-
            // content test scenario nor this fix's new marked-character
            // scenario needs the other's signal to be correct.
            label: touchContinueLabel,
            ariaLabel: touchContinueLabel,
            onClick: handleContinue,
            // allCovered pools platforms; a letter can count as covered there
            // while one platform still lacks a key, and handleContinue would
            // then do nothing. Gate exactly as handleContinue does.
            disabled: unaccountedTouchChars.length > 0,
          }
        : null;

  // ---------------------------------------------------------------------------
  // Guard: no inventory
  // ---------------------------------------------------------------------------

  if (inventory.length === 0) {
    return (
      <GalleryEmptyState
        wrapperMaxWidth={560}
        onBack={onBack}
        backAriaLabel={t({
          id: "editor.assignLoop.touch.backToMechanismsAriaLabel",
          message: "Back to mechanisms",
        })}
        message={
          <Trans id="editor.assignLoop.touch.noInventory">
            No characters in inventory yet. Complete the Survey (Phase B) to
            confirm which characters your keyboard must produce.
          </Trans>
        }
      />
    );
  }

  // ---------------------------------------------------------------------------
  // Intro splash — first entry to the touch gallery only
  // ---------------------------------------------------------------------------

  if (showIntro) {
    return (
      <GalleryIntroSplash
        eyebrow={t({
          id: "editor.assignLoop.touch.intro.eyebrow",
          message: "Next step · Touch",
        })}
        title={t({
          id: "editor.assignLoop.touch.intro.title",
          message: "Welcome to the Touch Gallery",
        })}
        body={
          <Trans id="editor.assignLoop.touch.intro.body">
            Your desktop layout is locked in. Now you&rsquo;ll set how each
            character is reached on phones and tablets, where there is no
            physical keyboard.
          </Trans>
        }
        bullets={[
          <Trans id="editor.assignLoop.touch.intro.bullet1" key="bullet1">
            You&rsquo;ll go character by character, just like the desktop
            gallery.
          </Trans>,
          <Trans
            id="editor.assignLoop.touch.intro.markForLaterBullet"
            key="bullet2"
          >
            Pick a touch method &mdash; long-press, flick, multitap, or replace
            &mdash; or mark a character for later review if you&rsquo;d rather
            come back to it.
          </Trans>,
          <Trans id="editor.assignLoop.touch.intro.bullet3" key="bullet3">
            These choices apply to touch only and never change your desktop
            layout.
          </Trans>,
        ]}
        startAriaLabel={t({
          id: "editor.assignLoop.touch.intro.startAriaLabel",
          message: "Start the touch gallery",
        })}
        onStart={() => {
          markGalleryIntroSeen("touch");
          setShowIntro(false);
        }}
        onBack={onBack}
        backAriaLabel={t({
          id: "editor.assignLoop.touch.backToMechanismsPhaseCAriaLabel",
          message: "Back to mechanisms",
        })}
      />
    );
  }

  // ---------------------------------------------------------------------------
  // Left pane content
  // ---------------------------------------------------------------------------

  // Named local for the dotted-circle-wrapped current char, used inside the
  // <Trans> suggestion-card macros below. A simple identifier extracts as a
  // NAMED lingui placeholder; calling displayChar() inline in the macro
  // collapses it to a POSITIONAL {0}/{1} (the cause of the fr catalog
  // mismatch this fix addresses). Null only when currentChar is null, in
  // which case none of the guarded blocks below render it.
  const currentCharDisplay =
    currentChar !== null ? displayChar(currentChar) : null;

  // T120 (FR-036e): the completion gate's own feedback, rendered by BOTH mode
  // panes from this one element. The gate is shared (see `handleContinue`), so
  // its refusal must be legible wherever the author pressed Continue — a gate
  // that explains itself in only one view is, in practice, a gate that tells
  // the author to switch modes. The two panes are mutually exclusive
  // (`leftContent` picks one), so rendering the same element in each shows it
  // exactly once.
  //
  // The uncovered banner keeps `ErrorText tone="warning"` (role="alert" + the
  // canonical WARNING colour), matching the other gate-message sites. The
  // orphaned-edit notice is a separate paragraph because it reports a
  // different thing: not "a character has no key" but "an edit of yours could
  // not be applied".
  //
  // `unaccountedTouchMessage` (mechanism-gallery-progression) — not a
  // separately-tracked `uncoveredMessage` state — drives the banner: it is
  // derived LIVE from `unaccountedTouchChars` (mark-aware; see that memo's own
  // doc comment), so it recomputes on every edit or mark toggle without a
  // separate "clear on edit" effect, and it can never disagree with the
  // by-character pane's proactive forward-button disable, since both read the
  // same memo. `unaccountedTouchMessage` is a named string local, not an
  // inline `.join()` inside the <Trans> children — see this file's own
  // established convention (currentCharDisplay et al.) for why embedding one
  // directly broke the fr catalog before.
  const completionGateNotice = (
    <>
      {unaccountedTouchMessage !== null && (
        <div id={unaccountedTouchHintId}>
          <ErrorText tone="warning">
            <Trans id="editor.assignLoop.touch.cannotFinishYet">
              Cannot finish yet — {unaccountedTouchMessage}.
            </Trans>
          </ErrorText>
        </div>
      )}
      {orphanedEditsAcknowledged && keyModeOverlayReplay.orphaned.length > 0 && (
        <div role="alert" data-testid="touch-orphaned-key-edits-notice">
          <ErrorText tone="warning">
            {t({
              id: "editor.assignLoop.touch.orphanedKeyEdits",
              message: plural(keyModeOverlayReplay.orphaned.length, {
                one: "# key edit no longer matches any key on this layout, so it will not be applied. Your other edits are unaffected. Press Continue again to move on.",
                other:
                  "# key edits no longer match any key on this layout, so they will not be applied. Your other edits are unaffected. Press Continue again to move on.",
              }),
            })}
          </ErrorText>
          <ul style={{ margin: "4px 0 0", paddingLeft: 18, fontSize: 11, color: TEXT_DIM }}>
            {keyModeOverlayReplay.orphaned.map((op) => (
              <li key={op.seq}>{op.address}</li>
            ))}
          </ul>
        </div>
      )}
    </>
  );

  // Spec 104 T016 — the selected key's recorded identity provenance line
  // for the key inspector (durable record; the live-region notice is the
  // transient half). Only the Track 2 identity actions surface here.
  const selectedIdentityDecision =
    selectedKeyAddress !== null
      ? identityDecisionForAddress(touchKeyIdentity, selectedKeyAddress)
      : undefined;
  const _selectedIdentityNote =
    selectedIdentityDecision === undefined
      ? undefined
      : selectedIdentityDecision.action === "severed"
        ? t({
            id: "editor.assignLoop.keyGrid.inspector.identitySevered",
            message:
              "This key stands on its own: its rules were copied from the typing keyboard when it was put on its own.",
          })
        : selectedIdentityDecision.action === "kept-by-choice"
          ? t({
              id: "editor.assignLoop.keyGrid.inspector.identityKept",
              message: "This key still follows the typing keyboard: you chose to keep the link.",
            })
          : selectedIdentityDecision.action === "flagged-manual"
            ? t({
                id: "editor.assignLoop.keyGrid.inspector.identityFlagged",
                message:
                  "This key is flagged for manual definition: its rules couldn't be copied over automatically.",
              })
            : selectedIdentityDecision.action === "relinked"
              ? t({
                  id: "editor.assignLoop.keyGrid.inspector.identityRelinked",
                  message: "This key follows the typing keyboard again.",
                })
              : undefined;

  // Spec 104 T015 — the dead-key repair / identity-decision list element,
  // shared by both touch-step modes (declared once here so neither mode's
  // content forks it). Repair ops ride the gallery's single-writer chain;
  // a mint-and-rule install is the overlay-preserving IR setter.
  const touchKeyIdentityList = (
    <TouchKeyIdentityList
      ir={ir}
      layout={effectiveKeyModeLayout}
      onCommitOps={(ops, record) => {
        // The repair record is made once, when the change has landed.
        let recorded = false;
        const once = (): void => {
          if (!recorded) {
            recorded = true;
            record();
          }
        };
        groupOnOpen(() => {
          for (const op of ops) commitKeyEditOp(op, { offerFamilyApply: false, afterApplied: once });
        });
      }}
      onInstallIr={(nextIr, record) => {
        // Open: the rule is written into the `.kmn` by the seam (it is the only
        // writer of the working IR there); Copy: the overlay-preserving setter.
        if (liveOpen) {
          // A touch file that cannot be read makes the grid read-only (no install either).
          if (openTouchUnreadable) return;
          installRulesOnOpen(nextIr, openTouchLabel, record);
        }
        else {
          record();
          useWorkingCopyStore.getState().setWorkingIR(nextIr);
        }
      }}
    />
  );

  // onKeyDown lives on this OUTER pane div (not on CharScrollStrip below) so
  // ArrowLeft/ArrowRight cycles the character no matter which control inside
  // the pane currently has focus — a plain native keydown bubbles up to here
  // regardless of the focused descendant. See useCharCycleKeys.ts.
  //
  // Renamed from the original `leftContent` (T072): this is now specifically
  // the by-character mode's pane content. `leftContent` itself (declared
  // further down) picks between this and `keyModeContent` per
  // `touchEditorMode` — a view swap, not a fork (FR-036a/b): neither this
  // component's state nor the store's touchDraft/keyEditOverlay is cleared by
  // the swap.
  const characterModeContent = (
    /* eslint-disable-next-line jsx-a11y/no-static-element-interactions --
       the bubbled keydown only ADDS a keyboard capability (ArrowLeft/Right
       character cycling regardless of focused descendant, per the comment
       above); the pane is not made pointer-interactive. */
    <div
      id={leftPaneId}
      onKeyDown={handlePaneKeyDown}
      style={{
        display: "flex",
        flexDirection: "column",
        gap: 16,
        padding: "24px 20px",
        overflowY: "auto",
        boxSizing: "border-box",
        height: "100%",
      }}
    >
      {/* Coverage line — hidden once totalChars (touchLettersToAdd.length) is
          zero, mirroring MechanismGallery's `{lettersToAdd.length > 0 && ...}`
          guard, rather than showing a meaningless "0 of 0". */}
      {totalChars > 0 && (
        <p
          role="status"
          aria-live="polite"
          aria-label={t({
            id: "editor.assignLoop.touch.coverageAriaLabel",
            message: `${{ configured: charTouch.size }} of ${{ total: totalChars }} characters configured`,
          })}
          style={{ margin: 0, fontSize: 12, color: TEXT_DIM, fontFamily: FONT }}
        >
          <Trans id="editor.assignLoop.touch.coverageLine">
            {charTouch.size} of {totalChars} configured
          </Trans>
        </p>
      )}

      {/* Character scroll strip — horizontal, SHOW-ALL of inventory. Rendered
          here, near the top of the pane (right after the coverage line,
          before both the all-caught-up panel and the per-char block below),
          matching MechanismGallery's real placement — that gallery renders
          its CharScrollStrip above its per-char/empty-diff content too,
          right after its own coverage line + shared top toolbar row. It is
          still a sibling of the per-char block, NOT nested inside it, so it
          stays visible even when currentChar is null — e.g. the all-caught-up
          state below, where every inventory character is walk-excluded but
          the author can still select one for inspection. Not just
          touchLettersToAdd, so the author can still see and inspect every
          character, including ones already reachable on the seed layout, not
          only the ones still needing a method. Click any chip to jump
          straight to that character (replaces the old "Previous character"
          button, which only ever stepped back one position) via
          handleSelectDisplayChar (NOT the walk's own handleSelectChar, which
          is gated on touchLettersToAdd) — an already-detected chip is still
          selectable for inspection, it is just never a walk stop. Each
          chip's badge is the 3-signal producer count for that character in
          THIS gallery's modality (touch) — see charMechanisms.ts's
          getProducerBadge. `touchBaseDirectSet` (signal (a), the LIVE
          direct-reachability set — see that memo's own doc comment for why
          it is live rather than the frozen `baseTouchCoveredSet`, and how it
          stays disjoint from signal (b)) and `directTouchProducedSet`
          (signal (c)'s composition input, pre-augment + session-aware) feed
          that count so a character already reachable on the seed touch
          layout, OR composable from this session's own touch/desktop edits
          (e.g. a precomposed char whose base + combining mark were each
          assigned a method this session), badges as produced (>=1) rather
          than red 0 — both before and after its suggestion is accepted (the
          accepted touch_inherited placeholder is still not counted, so
          accepting cannot double-count it). A character reachable BOTH by
          its own key AND by composition now badges 2, not 1
          (deletion-safety signal, per product decision) — see
          getProducerBadge's own doc comment. */}
      {inventory.length > 0 && (
        <CharScrollStrip
          chars={inventory}
          currentChar={currentChar}
          onSelectChar={handleSelectDisplayChar}
          assignments={charTouchAssignments}
          modality="touch"
          baseDirectSet={touchBaseDirectSet}
          preAugmentSessionAwareSet={directTouchProducedSet}
          markedSet={markedTouchSet}
          loanwordSet={loanwordSet}
        />
      )}

      {/* All-caught-up state — every inventory character is already reachable
          on the seed touch layout (touchLettersToAdd is empty), so the walk
          has nothing to step through and currentChar stays null. Mirrors
          MechanismGallery's "No new characters to add" empty-diff panel, but
          (unlike that gallery) still needs its OWN Back/Continue nav here: the
          per-char block's forward spec below never renders while currentChar
          is null, and handleBack/handleNext are gated on `list.includes`
          (empty touchLettersToAdd), so this panel's published nav calls
          onBack/handleContinue directly rather than going through those.
          Its Back and Continue buttons live in the footer (spec 081).
          `&& currentChar === null` (pre-existing gap, fixed here): totalChars
          (touchLettersToAdd.length) being 0 does not mean currentChar stays
          null forever — the SHOW-ALL CharScrollStrip can still set it via
          handleSelectDisplayChar (e.g. inspecting a detected-but-walk-excluded
          character), independently of the walk. Without this guard, that
          selection left THIS panel mounted (publishing its own
          `data-testid="touch-continue"` Continue button unconditionally)
          alongside the per-char block below's OWN `touchForwardButton`
          (same testid), which can ALSO publish once `currentChar !== null` —
          two publishers for the same step. The per-char block's
          `touchForwardButton` already reproduces this panel's Continue affordance
          whenever `allCovered` is true (see its own doc comment), so gating
          this panel to `currentChar === null` loses no coverage: once a
          selection sets `currentChar`, the per-char block becomes the single
          source for the forward action. */}
      {totalChars === 0 && currentChar === null && (
        <>
          <PublishStepNav
            spec={{
              back: {
                label: t({ id: "editor.assignLoop.backButton", message: "Back" }),
                onClick: onBack,
                testId: "touch-back",
                ariaLabel: t({
                  id: "editor.assignLoop.touch.backToMechanismsPhaseCAriaLabel",
                  message: "Back to mechanisms",
                }),
              },
              forward: {
                label: t({ id: "editor.assignLoop.doneButton", message: "Continue" }),
                onClick: handleContinue,
                testId: "touch-continue",
                // The walk can be empty while a letter still lacks a key on one
                // platform (detection pools platforms; the gate does not), so
                // this Continue gates exactly as handleContinue does.
                disabled: unaccountedTouchChars.length > 0,
                ...(unaccountedTouchMessage !== null
                  ? { ariaDescribedBy: unaccountedTouchHintId }
                  : {}),
              },
            }}
          />
          <p style={{ margin: 0, fontSize: 14, color: TEXT_DIM }}>
            <Trans id="editor.assignLoop.noNewCharacters">
              No new characters to add.
            </Trans>
          </p>
          {completionGateNotice}
        </>
      )}

      {/* Per-char UI */}
      {currentChar !== null && (
        <>
          {/* "Touch mapping" section header — the character-heading card that
              used to live here (glyph + U+ notation) is gone; the
              CharScrollStrip below now shows both on the selected chip
              directly (see CharScrollStrip.tsx). This label is kept so the
              "you're now configuring this character's touch access" cue
              doesn't disappear along with the card. */}
          <p
            style={{
              margin: 0,
              fontSize: 12,
              color: TEXT_DIM,
              textTransform: "uppercase",
              letterSpacing: "0.06em",
            }}
          >
            <Trans id="editor.assignLoop.touch.mappingEyebrow">
              Touch mapping
            </Trans>
          </p>

          {/* Back and the primary forward action live in the footer (spec
              081). usePositionalCharNav's handleBack is a no-op when
              currentIdx === -1, which is exactly the state a
              detected/already-covered character selected via the SHOW-ALL
              CharScrollStrip (handleSelectDisplayChar) produces, so Back is
              published only when currentChar is in touchLettersToAdd — a
              live-but-dead Back would look active but do nothing. The
              forward slot mirrors MechanismGallery's forwardButton gating:
              currentChar can now be a detected/already-covered character
              selected the same way, and the walk's own Next/Continue isn't a
              "global Next" for that inspection, so `touchForwardButton` (see
              its own doc comment above) is null in exactly that case;
              otherwise (including the TOP-PRIORITY allCovered case) it
              carries the label/handler/disabled state to publish. */}
          <PublishStepNav
            spec={{
              ...(currentChar !== null && touchLettersToAdd.includes(currentChar)
                ? {
                    back: {
                      label: t({ id: "editor.assignLoop.backButton", message: "Back" }),
                      onClick: handleBack,
                      testId: "touch-back",
                      ariaLabel:
                        currentIdx <= 0
                          ? t({
                              id: "editor.assignLoop.touch.backToMechanismsPhaseCAriaLabel",
                              message: "Back to mechanisms",
                            })
                          : t({
                              id: "editor.assignLoop.touch.backToPreviousCharacterAriaLabel",
                              message: "Back to previous character",
                            }),
                    },
                  }
                : {}),
              ...(touchForwardButton !== null
                ? {
                    forward: {
                      label: touchForwardButton.label,
                      onClick: touchForwardButton.onClick,
                      testId: "touch-continue",
                      disabled: touchForwardButton.disabled,
                      ariaLabel: touchForwardButton.ariaLabel,
                      ...(unaccountedTouchMessage !== null
                        ? { ariaDescribedBy: unaccountedTouchHintId }
                        : {}),
                    },
                  }
                : {}),
            }}
          />

          {/* FR-008 completion gate message — shared with the key-mode pane
              (T120) via `completionGateNotice`, which also carries the
              orphaned-key-edit notice. The uncovered-chars half is now
              (mechanism-gallery-progression) derived LIVE from the mark-aware
              `unaccountedTouchMessage` rather than set imperatively on a click
              attempt — so the reason Continue is disabled is visible
              proactively in the character pane, matching MechanismGallery's
              inline hint, and recomputes automatically on every edit or mark
              toggle; see `completionGateNotice`'s own doc comment. */}
          {completionGateNotice}

          {/* Sibling-accent bulk summary boxes — one green box per accelerator
              batch, at the TOP alongside the single-character suggestion card.
              Scoped to the current character's family (matched by host key) so
              the author sees only the box for the letter they are looking at,
              not every group in the draft. Each box summarizes the batch and
              removes it all in one click. */}
          {bulkAccentGroups
            .filter((group) => group.baseKey === currentCharBaseKey)
            .map((group) => {
              // Named `hostLabel` deliberately: it is the Lingui placeholder
              // name in the catalog strings below ({hostLabel}); renaming the
              // local would break the interpolation binding (#1810 keeps it).
              const hostLabel = baseKeyShortLabel(group.baseKey, "default");
              const memberList = group.members
                .map((c) => displayChar(c))
                .join(" ");
              return (
                <ProposalCard
                  key={group.id}
                  ariaLabel={t({
                    id: "editor.assignLoop.touch.bulkAccents.ariaLabel",
                    message: "Bulk-added accent family",
                  })}
                  message={
                    <Trans id="editor.assignLoop.touch.bulkAccents.summary">
                      Added {memberList} to {hostLabel} as long-press.
                    </Trans>
                  }
                >
                  <button
                    type="button"
                    onClick={() => handleRemoveBulkGroup(group)}
                    aria-label={t({
                      id: "editor.assignLoop.touch.bulkAccents.removeAllAriaLabel",
                      message: `Remove all letters added to ${{ hostLabel }}`,
                    })}
                    style={{
                      alignSelf: "flex-start",
                      padding: "4px 12px",
                      background: "transparent",
                      border: `1px solid ${GREEN_CHIP_BORDER}`,
                      borderRadius: 6,
                      color: GREEN_CHIP_TEXT,
                      fontSize: 12,
                      cursor: "pointer",
                      fontFamily: FONT,
                    }}
                  >
                    <Trans id="editor.assignLoop.touch.bulkAccents.removeAll">
                      Remove all
                    </Trans>
                  </button>
                </ProposalCard>
              );
            })}

          {/* Sibling-accent PROPOSAL — the longpress accelerator
              (propose-then-confirm, spec v1.3.1 §3c). CHANGE 5: rendered here,
              at the TOP alongside the bulk summary boxes above (not lower down
              near the Configured chip row), so the proposal occupies the SAME
              location its accepted, removable green summary box will occupy
              once confirmed — one consistent spot for "this bulk batch" across
              propose -> confirm. Independent of the case-pair proposal above —
              see SiblingAccentProposalBanner.tsx's module doc for why the two
              never collide for the SAME accept action on the SAME character
              (CHANGE 4's precedence is unaffected by this relocation: which
              proposal is raised, and in what order, is still decided entirely
              by handleUseSuggestion/handleSiblingAccentConfirm/
              handleSiblingAccentDismiss above — this only moves WHERE the
              banner renders). That non-collision is scoped to one accept
              action on one character; it says nothing about navigating away
              mid-decision — see the `currentChar`-keyed reset effect above,
              which abandons both proposals together on nav. */}
          {siblingAccentProposal !== null && (
            <SiblingAccentProposalBanner
              proposal={siblingAccentProposal}
              onConfirm={handleSiblingAccentConfirm}
              onDismiss={handleSiblingAccentDismiss}
            />
          )}

          {/* Suggestion card (shown until accepted/dismissed; skipped entirely
              when there is no suggestion to offer) — consolidated onto the
              shared `ProposalCard` shell (also used by the bulk-accent
              summary box above) rather than re-declaring the same green
              #0d2218/#238636 note chrome a third time. */}
          {!showChooser &&
            (suggestion.kind === "longpress" || suggestion.kind === "replace") && (
              <ProposalCard
                ariaLabel={t({
                  id: "editor.assignLoop.touch.suggestion.ariaLabel",
                  message: "Touch access method suggestion",
                })}
                message={
                  suggestion.kind === "longpress" ? (
                    <Trans id="editor.assignLoop.touch.suggestion.longpressText">
                      Suggested: long-press{" "}
                      {suggestion.baseKey
                        ? baseKeyShortLabel(
                            suggestion.baseKey,
                            touchLayerForChar(currentChar),
                          )
                        : t({
                            id: "editor.assignLoop.touch.aKeyPlaceholder",
                            message: "a key",
                          })}{" "}
                      to reach {currentCharDisplay}
                    </Trans>
                  ) : (
                    <Trans id="editor.assignLoop.touch.suggestion.replaceText">
                      Suggested: replace{" "}
                      {suggestion.baseKey
                        ? baseKeyShortLabel(
                            suggestion.baseKey,
                            touchLayerForChar(currentChar),
                          )
                        : t({
                            id: "editor.assignLoop.touch.aKeyPlaceholder",
                            message: "a key",
                          })}{" "}
                      with {currentCharDisplay}
                    </Trans>
                  )
                }
              >
                <SuggestionActions
                  onAccept={handleUseSuggestion}
                  onDeny={handleSuggestionChange}
                  acceptAriaLabel={
                    suggestion.kind === "longpress"
                      ? t({
                          id: "editor.assignLoop.touch.suggestion.useLongpressAriaLabel",
                          message: `Use suggested long-press method for ${{ notation: toUPlusNotation(currentChar) }} ${{ char: currentChar }}`,
                        })
                      : t({
                          id: "editor.assignLoop.touch.suggestion.useReplaceAriaLabel",
                          message: `Use suggested replace method for ${{ notation: toUPlusNotation(currentChar) }} ${{ char: currentChar }}`,
                        })
                  }
                  denyAriaLabel={t({
                    id: "editor.assignLoop.touch.chooseDifferentMethodAriaLabel",
                    message: "Choose a different touch method",
                  })}
                />
              </ProposalCard>
            )}

          {/* Method chooser (shown after the suggestion is accepted/dismissed,
              or immediately when there is no suggestion) */}
          {showChooser && (
            <TouchMethodChooser
              currentChar={currentChar}
              method={method}
              onMethodChange={setMethod}
              baseKey={baseKey}
              onBaseKeyChange={setBaseKey}
              baseKeyCustomChar={baseKeyCustomChar}
              onBaseKeyCustomCharChange={setBaseKeyCustomChar}
              flickDirection={flickDirection}
              onFlickDirectionChange={setFlickDirection}
              layerTokens={layerTokens}
              onLayerTokenChange={handleLayerTokenChange}
              onAddLayerSlot={handleAddLayerSlot}
              onRemoveLayerSlot={handleRemoveLayerSlot}
              validLayerCombos={validLayerCombos}
              layerComboValid={layerComboValid}
              layerPreviewLabel={layerPreviewLabel}
              canApply={canApply}
              onApply={handleApply}
            />
          )}

          {/* Sequences using this character (Part 3) — every recorded
              multi_char_sequence where currentChar appears in ANY slot
              (content, indicator, or output). Sequences are a desktop-only
              (physical) concept — sourced from desktopAssignments — but
              still worth surfacing here: an author configuring touch access
              may need to know this character is already "in play" as a
              sequence's content/indicator/output on the desktop layout.
              Read-only — mirrors the inline SequenceBuilderPanel's "Recorded
              sequences" card style; editing a sequence stays owned by the
              sequence builder. Shared with MechanismGallery's own bottom list — see
              UsesSequencesCard.tsx. */}
          <UsesSequencesCard
            currentChar={currentChar}
            assignments={desktopAssignments}
            modality="touch"
          />

          {/* Mark for later review. Back and Next/Continue live in the shared
              top toolbar row above so the forward-advance control is
              spatially separated from these editing actions.
              Apply no longer lives here: it moved into the header of
              whichever method card is open (TouchCardApplyRow, top-right,
              same line as the card's title), so the commit sits with the
              card it commits instead of in a row shared by all four methods.
              "Mark for later review" replaces the old "Skip this character"
              control (mechanism-gallery-progression) — see canGoNext's own
              doc comment above for why. */}
          <div
            style={{
              display: "flex",
              gap: 10,
              flexWrap: "wrap",
              alignItems: "center",
            }}
          >
            <button
              type="button"
              onClick={() => toggleMarkedForLaterTouch(currentChar)}
              aria-pressed={markedTouchSet.has(currentChar)}
              aria-label={
                markedTouchSet.has(currentChar)
                  ? t({
                      id: "editor.assignLoop.unmarkForLaterAriaLabel",
                      message: `Unmark ${{ notation: toUPlusNotation(currentChar) }} ${{ char: currentChar }} — currently marked for later review`,
                    })
                  : t({
                      id: "editor.assignLoop.markForLaterAriaLabel",
                      message: `Mark ${{ notation: toUPlusNotation(currentChar) }} ${{ char: currentChar }} for later review`,
                    })
              }
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 6,
                // MARKED: filled amber chip (background + solid border), same
                // amber hue used for the "marked" badge treatment elsewhere in
                // this file. UNMARKED: an outlined chip in ACCENT — visible as
                // an available action against the dark page background
                // (previously transparent/no-border underlined dim text, which
                // read as inert). The two states differ by more than hue: the
                // fill/outline treatment flips, the flag glyph below flips
                // outline->filled, and the label text itself changes. Kept in
                // sync with MechanismGallery's desktop equivalent.
                background: markedTouchSet.has(currentChar)
                  ? "var(--app-warning-bg)"
                  : "transparent",
                border: markedTouchSet.has(currentChar)
                  ? "1px solid var(--app-warning-border)"
                  : `1px solid ${ACCENT}`,
                color: markedTouchSet.has(currentChar) ? "var(--app-warning-text)" : ACCENT,
                fontSize: 12,
                fontWeight: markedTouchSet.has(currentChar) ? 600 : 500,
                cursor: "pointer",
                fontFamily: FONT,
                padding: "6px 12px",
                borderRadius: 6,
                textDecoration: "none",
              }}
            >
              <span aria-hidden="true" style={{ fontSize: 12 }}>
                {markedTouchSet.has(currentChar) ? "⚑" : "⚐"}
              </span>
              {markedTouchSet.has(currentChar) ? (
                <Trans id="editor.assignLoop.markedForLaterButton">
                  Marked for later review
                </Trans>
              ) : (
                <Trans id="editor.assignLoop.markForLaterButton">
                  Mark for later review
                </Trans>
              )}
            </button>
          </div>

          {/* Touch-apply warnings — assignments the engine could not honour
              (e.g. an unmatched host key/layer), so an "Apply method" click
              is never a silent no-op. Same visual + aria-live convention as
              the compiler-diagnostics area in GalleryPreviewPane
              (PreviewPane.tsx) — role="status", aria-live="polite", calm
              BG_CARD/BORDER treatment, monospace — rather than a new toast
              system. Each message already names the char + host key + layer
              (see applyTouchAssignmentsToRawJson's warning strings). */}
          {touchApplyWarnings.length > 0 && (
            <div
              role="status"
              aria-live="polite"
              aria-label={t({
                id: "editor.assignLoop.touch.applyWarningsAriaLabel",
                message: plural(touchApplyWarnings.length, {
                  one: "# touch assignment warning",
                  other: "# touch assignment warnings",
                }),
              })}
              style={{
                marginTop: 4,
                background: BG_CARD,
                border: `1px solid ${BORDER}`,
                borderRadius: 6,
                padding: "8px 12px",
                fontSize: 11,
                color: TEXT_DIM,
                fontFamily: "ui-monospace, 'Cascadia Code', Consolas, monospace",
              }}
            >
              <div style={{ color: "var(--app-warning-text)", marginBottom: 4 }}>
                {t({
                  id: "editor.assignLoop.touch.applyWarningsHeading",
                  message: plural(touchApplyWarnings.length, {
                    one: "# touch assignment could not be applied:",
                    other: "# touch assignments could not be applied:",
                  }),
                })}
              </div>
              <ul style={{ margin: 0, paddingLeft: 18 }}>
                {touchApplyWarnings.map((w, i) => (
                  // Content-derived key (warning text + position, since two
                  // identical warning strings are legitimately possible and
                  // must still each render) rather than a bare index — this
                  // list regenerates fresh per apply attempt, so index alone
                  // isn't wrong today, but keying off content is strictly
                  // more correct and costs nothing.
                  <li key={`${i}:${w}`}>{w}</li>
                ))}
              </ul>
            </div>
          )}
        </>
      )}

      {/* Case-pair proposal — propose-then-confirm, never apply silently
          (spec v1.3.1 §3c). Offers the capital on the shift layer of the
          layer being edited. */}
      {casePairProposal !== null && (
        <CasePairProposalBanner
          proposal={casePairProposal}
          onConfirm={handleCasePairConfirm}
          onDismiss={dismissCompanion}
        />
      )}

      {/* Configured chip row */}
      {charTouch.size > 0 && (
        <RemovableChipRow
          heading={
            <Trans id="editor.assignLoop.touch.configuredHeading">
              Configured
            </Trans>
          }
          groupAriaLabel={t({
            id: "editor.assignLoop.touch.configuredGroupAriaLabel",
            message: "Configured characters — click to remove",
          })}
          chipBackground={GREEN_CHIP_BG}
          chipBorder={GREEN_CHIP_BORDER}
          chipColor={GREEN_CHIP_TEXT}
          chipPadding="4px 10px"
          chipFontSize={12}
          chipWhiteSpaceNowrap
          hoverDanger
          items={[...charTouch.entries()].flatMap(([c, assignment]) =>
            // flatMap (not map) so bulk-group members can be dropped while the
            // remaining mechanisms keep their TRUE index — handleRemoveMechanism
            // removes by index, so filtering must not renumber.
            assignment.mechanisms.flatMap((m, i) => {
              const slots = normalizeTouchSlots(m.slotValues);
              const baseKey = slots["hostKey"] ?? "";
              if (m.patternId === "longpress_alternates") {
                const key = bulkMemberKey(c, baseKey);
                // Siblings live in the bulk box, never as their own chip.
                if (bulkMemberKeys.has(key)) return [];
                // The accepted base char's chip is scoped to its family, like
                // the box: shown while editing that family, hidden elsewhere.
                if (bulkBaseKeys.has(key) && baseKey !== currentCharBaseKey) {
                  return [];
                }
              }
              return [
                {
                  key: `${c}-${i}`,
                  // Visible chip label only — routes the target through
                  // displayChar() so a standalone combining mark shows the
                  // dotted circle; the aria-label below keeps the raw target
                  // (via touchMechanismLabel(c, ...)) untouched.
                  label: touchMechanismLabel(displayChar(c), m, i18n),
                  onClick: () => handleRemoveMechanism(c, i),
                  ariaLabel: t({
                    id: "editor.assignLoop.touch.removeMechanismAriaLabel",
                    message: `Remove ${{ notation: toUPlusNotation(c) }} ${{ label: touchMechanismLabel(c, m, i18n) }}`,
                  }),
                  title: t({
                    id: "editor.assignLoop.removeCharacterTitle",
                    message: `${{ notation: toUPlusNotation(c) }} — click to remove`,
                  }),
                },
              ];
            }),
          )}
        />
      )}

      {/* Existing methods — the BASE keyboard's own touch-layout producers
            for currentChar (mirrors MechanismGallery's desktop "Existing
            methods" section), PLUS the SHOW-ALL composition/floor rows (spec
            follow-up). COLOR tracks PRODUCED vs. USED; deletability is a
            SEPARATE signal (which branch below a row takes), not color:
              - row.deletable       -> green HoverDangerChip: "×" +
                red-on-hover + click-to-delete, calling deleteTouchKey(row.id)
                directly (only "touch"-kind rows are ever deletable — an
                explicit `output`, a `U_<HEX>` id, or any longpress/multitap/
                flick sub-entry).
              - !deletable          -> GREEN NonDeletableMethodChip, static:
                a layer-switch main key (still PRODUCES the char — it just
                also switches layers, so it can't be removed here), AND the
                composition/unattributed SHOW-ALL rows. Touch method
                descriptors carry no "used" concept at all (unlike desktop's
                storeSlot rows) — every non-deletable touch row produces the
                char, so every one is green, never blue. See
                existingMethodRows above for how rows are built. */}
      {currentChar !== null && existingMethodRows.length > 0 && (
        <div>
          <p
            style={{
              margin: "0 0 6px",
              fontSize: 11,
              color: TEXT_DIM,
              textTransform: "uppercase",
              letterSpacing: "0.05em",
            }}
          >
            <Trans id="editor.assignLoop.touch.existingMethodsHeading">
              Existing methods
            </Trans>
          </p>
          <div
            role="group"
            aria-label={t({
              id: "editor.assignLoop.touch.startingMethodsGroupAriaLabel",
              message: "Existing touch methods from the starting keyboard",
            })}
            style={{ display: "flex", flexWrap: "wrap", gap: 6 }}
          >
            {existingMethodRows.map((row) =>
              row.deletable ? (
                <HoverDangerChip
                  key={row.id}
                  onClick={() => handleDeleteExistingTouchMethod(row.id)}
                  ariaLabel={t({
                    id: "editor.assignLoop.touch.removeExistingMethodAriaLabel",
                    message: `Remove existing touch method ${{ label: row.label }} for ${{ notation: toUPlusNotation(currentChar) }}`,
                  })}
                  title={t({
                    id: "editor.assignLoop.clickToRemove",
                    message: "click to remove",
                  })}
                  baseStyle={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 4,
                    padding: "3px 8px",
                    background: GREEN_CHIP_BG,
                    border: `1px solid ${GREEN_CHIP_BORDER}`,
                    borderRadius: 12,
                    color: GREEN_CHIP_TEXT,
                    fontSize: 11,
                    fontFamily:
                      "ui-monospace, 'Cascadia Code', Consolas, monospace",
                    cursor: "pointer",
                  }}
                >
                  {row.label}
                  <span
                    aria-hidden="true"
                    style={{ fontSize: 10, color: "inherit", opacity: 0.7 }}
                  >
                    {" ×"}
                  </span>
                </HoverDangerChip>
              ) : (
                // GREEN, static — every non-deletable touch row (layer-switch
                // main keys AND composition/unattributed) PRODUCES the
                // character; there is simply no single key/sub-entry to
                // surgically remove. See NonDeletableMethodChip's doc comment
                // (parts/RemovableChipRow.tsx) for the shared palette.
                <NonDeletableMethodChip
                  key={row.id}
                  variant="green"
                  {...(row.reason !== undefined ? { reason: row.reason } : {})}
                >
                  {row.label}
                </NonDeletableMethodChip>
              ),
            )}
          </div>
        </div>
      )}

      {/* Restore affordance for deleted pre-existing touch methods (FIX:
            deleteTouchKey was previously one-way in this gallery — the
            store's restoreTouchKey/isTouchKeyDeleted pair existed but nothing
            in the UI called restoreTouchKey). Rendered as greyed, struck-
            through "click to restore" chips — a minimal inline second surface
            rather than a whole new panel, consistent with the "Existing
            methods" section's styling above. See deletedExistingTouchMethods/
            handleRestoreExistingTouchMethod above. */}
      {currentChar !== null && deletedExistingTouchMethods.length > 0 && (
        <div>
          <p
            style={{
              margin: "0 0 6px",
              fontSize: 11,
              color: TEXT_DIM,
              textTransform: "uppercase",
              letterSpacing: "0.05em",
            }}
          >
            <Trans id="editor.assignLoop.touch.existingMethods.deletedHeading">
              Deleted methods
            </Trans>
          </p>
          <div
            role="group"
            aria-label={t({
              id: "editor.assignLoop.touch.existingMethods.deletedGroupAriaLabel",
              message: "Deleted touch methods — click to restore",
            })}
            style={{ display: "flex", flexWrap: "wrap", gap: 6 }}
          >
            {deletedExistingTouchMethods.map((method) => {
              const label = composeTouchMethodLabel(
                method,
                allTouchMethodsForChar,
                i18n,
              );
              return (
                <HoverDangerChip
                  key={method.id}
                  onClick={() => handleRestoreExistingTouchMethod(method)}
                  hoverDanger={false}
                  ariaLabel={t({
                    id: "editor.assignLoop.touch.existingMethods.restoreAriaLabel",
                    message: `Restore deleted touch method ${{ label }} for ${{ notation: toUPlusNotation(currentChar) }}`,
                  })}
                  title={t({
                    id: "editor.assignLoop.touch.existingMethods.clickToRestore",
                    message: "deleted — click to restore",
                  })}
                  baseStyle={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 4,
                    padding: "3px 8px",
                    background: "var(--app-surface)",
                    border: `1px solid ${BORDER}`,
                    borderRadius: 12,
                    color: TEXT_DIM,
                    fontSize: 11,
                    fontFamily:
                      "ui-monospace, 'Cascadia Code', Consolas, monospace",
                    cursor: "pointer",
                    textDecoration: "line-through",
                  }}
                >
                  {label}
                </HoverDangerChip>
              );
            })}
          </div>
        </div>
      )}

      {/* Spec 104 T015 — the dead-key repair list lives at its owning
          step (this one), in both modes of the touch step. */}
      {touchKeyIdentityList}
    </div>
  );

  // ---------------------------------------------------------------------------
  // Key mode (T072) — the editable schematic grid surface. Wrapped in the
  // SAME onKeyDown/style shell characterModeContent uses, so the pane-level
  // ArrowLeft/Right char-cycle handler (useCharCycleKeys) still correctly
  // skips past the grid — its SKIP_SELECTOR already excludes `[role="grid"]`.
  const keyModeContent = (
    /* eslint-disable-next-line jsx-a11y/no-static-element-interactions --
       same bubbled-keydown rationale as characterModeContent above; this
       pane is not made pointer-interactive. */
    <div
      id={leftPaneId}
      onKeyDown={handlePaneKeyDown}
      style={{
        display: "flex",
        flexDirection: "column",
        gap: 12,
        padding: isNarrow ? "24px 0" : "24px 20px",
        overflowY: "auto",
        boxSizing: "border-box",
        height: "100%",
      }}
    >
      {/* Back and Continue live in the footer (spec 081). */}
      {touchUndoHint}
      <PublishStepNav
        spec={{
          back: {
            label: t({ id: "editor.assignLoop.touch.keyMode.backButton", message: "Back" }),
            onClick: onBack,
            testId: "touch-key-mode-back",
            ariaLabel: t({
              id: "editor.assignLoop.touch.keyMode.backAriaLabel",
              message: "Back to mechanisms",
            }),
          },
          ...touchUndoSlot,
          forward: {
            label: t({
              id: "editor.assignLoop.touch.keyMode.continueButton",
              message: "Continue",
            }),
            onClick: handleContinue,
            testId: "touch-key-mode-continue",
            disabled: unaccountedTouchChars.length > 0,
            ...(unaccountedTouchMessage !== null
              ? { ariaDescribedBy: unaccountedTouchHintId }
              : {}),
          },
        }}
      />

      {/* T120 (FR-036e): the SAME gate feedback the character pane shows —
          coverage refusal and the orphaned-key-edit notice. Either mode
          completes the step, so either mode has to be able to say why it
          didn't. */}
      {completionGateNotice}

      {/* TIKE touch-builder port (slice-spec §3.2): the visual builder pane
          replaces the old "By key" editor surface (layer selector, grid,
          gesture panel, property panel, key dialogs). Step chrome — nav,
          gate notices, find, invalidation warnings, rejections, the
          dead-key repair list — stays: it belongs to the step, not the
          editor surface. */}
      {openTouchUnreadable && (
        <p role="alert" data-testid="touch-open-unreadable">
          {t({
            id: "editor.assignLoop.touch.open.unreadable",
            message:
              "This keyboard's touch layout file cannot be read, so the key grid is read-only. Fix the file in the Code tab, then come back.",
          })}
        </p>
      )}

      <TouchBuilderPane
        layout={effectiveKeyModeLayout}
        activePlatformId={activeKeyPlatformId}
        onSelectPlatform={setActiveKeyPlatformId}
        unplacedCountByPlatform={unplacedCountByPlatform}
        activeLayerId={activeKeyLayerId}
        onSelectLayer={setActiveKeyLayerId}
        selectedKeyAddress={selectedKeyAddress}
        onSelectKey={selectKeyAddress}
        selectedKeyAddresses={selectedKeyAddresses}
        onSelectKeys={selectKeyAddresses}
        commitOp={commitKeyEditOp}
        groupCommits={groupOnOpen}
        fontFaceUrl={stage.kind === "ready" ? stage.fontFaceUrl : undefined}
        fontFaceFamily={stage.kind === "ready" ? stage.fontFaceFamily : undefined}
        trayLetter={trayLetter}
        onSelectTrayLetter={setTrayLetter}
        onTrayReturnsChange={setTrayReturns}
        onRegisterDragApi={(api) => {
          dragApiRef.current = api;
        }}
        panelDropHover={panelDropHover}
        dropHoverAddress={dropHoverAddress}
        // The one key-mode control that genuinely has no key to hang off:
        // finding a key you cannot yet see. It rides the builder's platform
        // row; `handleFindJump` sets the platform/layer/selection the pane reads.
        toolbarActions={
          <button
            type="button"
            onClick={() => setFindPanelOpen((prev) => !prev)}
            data-testid="touch-key-mode-find-toggle"
            style={ghostBtn}
          >
            {t({ id: "editor.assignLoop.touch.keyMode.findButton", message: "Find a key" })}
          </button>
        }
        toolbarPanel={
          findPanelOpen && effectiveKeyModeLayout !== null && keyModeRuleIndex !== undefined ? (
            <FindPanel
              layout={effectiveKeyModeLayout}
              ruleIndex={keyModeRuleIndex}
              onJumpToResult={handleFindJump}
            />
          ) : null
        }
      />

        {/* FR-036f: warn AT THE MOMENT of the edit when a key-level edit
            invalidates a by-character assignment — never deferred to the
            Continue gate. Same visual + aria-live convention as
            touchApplyWarnings above (role="status", aria-live="polite",
            calm BG_CARD/BORDER treatment). */}
        {keyEditInvalidationWarnings.length > 0 && (
          <div
            role="status"
            aria-live="polite"
            data-testid="key-edit-invalidation-warnings"
            aria-label={t({
              id: "editor.assignLoop.touch.keyMode.invalidationWarningsAriaLabel",
              message: plural(keyEditInvalidationWarnings.length, {
                one: "# assignment invalidated by this edit",
                other: "# assignments invalidated by this edit",
              }),
            })}
            style={{
              background: BG_CARD,
              border: `1px solid ${BORDER}`,
              borderRadius: 6,
              padding: "8px 12px",
              fontSize: 11,
              color: TEXT_DIM,
              fontFamily: "ui-monospace, 'Cascadia Code', Consolas, monospace",
            }}
          >
            <ul style={{ margin: 0, paddingLeft: 18 }}>
              {keyEditInvalidationWarnings.map((w) => (
                <li key={w.char}>{w.message}</li>
              ))}
            </ul>
            {/* T119 (US5 AS3): the warning is inline and the edit STANDS — an
                editor must permit invalid intermediate states — so the two
                remedies are offered right here rather than left implicit.
                "Undo this edit" pops the committed operation off the shared
                chronological stack (`undoKeyEdit`, Phase 5c); "restore" is the
                FR-062 path, and needs no button because a character that lost
                its last mechanism has already been returned to the walk by the
                commit handler above (`returnedToWorklistChars`) — the note says
                so instead of offering an action that already happened. Whatever
                the author does here, the FR-008 coverage gate still BLOCKS at
                Continue; this changes nothing about that. */}
            <div style={{ display: "flex", alignItems: "center", gap: 10, marginTop: 6 }}>
              <button
                type="button"
                data-testid="key-edit-invalidation-undo"
                onClick={() => {
                  useWorkingCopyStore.getState().undoKeyEdit();
                  setKeyEditInvalidationWarnings([]);
                }}
                style={{
                  fontFamily: FONT,
                  fontSize: 11,
                  padding: "3px 8px",
                  borderRadius: 4,
                  border: `1px solid ${BORDER}`,
                  background: "transparent",
                  color: TEXT_MAIN,
                  cursor: "pointer",
                }}
              >
                {t({
                  id: "editor.assignLoop.touch.keyMode.invalidationUndo",
                  message: "Undo this edit",
                })}
              </button>
              {keyEditInvalidationWarnings.some((w) => w.lostOnPlatform) && (
                <span data-testid="key-edit-invalidation-restore-note" style={{ fontFamily: FONT }}>
                  {t({
                    id: "editor.assignLoop.touch.keyMode.invalidationRestoreNoteTray",
                    message:
                      "Or keep the edit — the affected characters are back in Letters to place, ready to put on another key.",
                  })}
                </span>
              )}
            </div>
            {/* T119 (US5 AS3): when one of the affected characters is in the
                confirmed inventory, say so HERE — the FR-008 gate will refuse
                Continue until it types again, and telling the author at the
                gate instead of at the edit is exactly the deferral US5 exists
                to remove. Stated, never enforced: the edit above already
                stands. */}
            {keyEditInvalidationWarnings.some((w) => w.blocksContinue) && (
              <div
                data-testid="key-edit-invalidation-blocks-continue"
                style={{ marginTop: 6, fontFamily: FONT, color: TEXT_MAIN }}
              >
                {t({
                  id: "editor.assignLoop.touch.keyMode.invalidationBlocksContinue",
                  message:
                    "This step cannot be finished while a character from your list has no key. Place it somewhere else, or undo the edit.",
                })}
              </div>
            )}
          </div>
        )}

        {/* T118 (FR-045): the REFUSAL surface. `role="alert"`, not
            `role="status"`: unlike the invalidation warning above — which
            reports something that already happened and can be read at leisure —
            a rejection means the author's edit did NOT land, and they will
            otherwise carry on believing it did. A non-blocking (confirmable)
            rejection is recorded as acknowledged on this first showing, so
            repeating the same edit proceeds (propose-then-confirm, §3c). */}
        {keyEditRejections.length > 0 && (
          <div
            role="alert"
            data-testid="key-edit-rejections"
            style={{
              background: BG_CARD,
              border: `1px solid ${ERROR_RED}`,
              borderRadius: 6,
              padding: "8px 12px",
              fontSize: 11,
              color: TEXT_MAIN,
              fontFamily: FONT,
            }}
          >
            <ul style={{ margin: 0, paddingLeft: 18 }}>
              {keyEditRejections.map((r) => (
                <li key={`${r.reason}-${r.keyId}`} data-rejection-reason={r.reason}>
                  {r.message}
                  {!r.blocking && (
                    <span style={{ color: TEXT_DIM }}>
                      {" "}
                      {t({
                        id: "editor.assignLoop.touch.keyMode.rejectionConfirmHint",
                        message: "Make the same change again to go ahead anyway.",
                      })}
                    </span>
                  )}
                </li>
              ))}
            </ul>
          </div>
        )}

        {/* Spec 104 T015 — the dead-key repair list at its owning step. */}
        {touchKeyIdentityList}
    </div>
  );

  // T072: a view swap, not a fork — touchEditorMode selects which mode's
  // pane content renders; neither mode's in-progress state is touched by
  // the swap itself (FR-036a/b). The "code" tab (TIKE touch-builder port)
  // joins the swap in Phase 0 as a stub pane; Phase 2 implements it.
  const leftContent =
    touchEditorMode === "key" ? (
      keyModeContent
    ) : touchEditorMode === "code" ? (
      <Suspense fallback={null}>
        {/* Back/Undo/Continue live in the footer (spec 081) — the code tab
            publishes the same nav as the key tab. */}
        {touchUndoHint}
        <PublishStepNav
          spec={{
            back: {
              label: t({ id: "editor.assignLoop.touch.keyMode.backButton", message: "Back" }),
              onClick: onBack,
              testId: "touch-code-back",
              ariaLabel: t({
                id: "editor.assignLoop.touch.keyMode.backAriaLabel",
                message: "Back to mechanisms",
              }),
            },
            ...touchUndoSlot,
            forward: {
              label: t({
                id: "editor.assignLoop.touch.keyMode.continueButton",
                message: "Continue",
              }),
              onClick: handleContinue,
              testId: "touch-code-continue",
              disabled: unaccountedTouchChars.length > 0,
              ...(unaccountedTouchMessage !== null
                ? { ariaDescribedBy: unaccountedTouchHintId }
                : {}),
            },
          }}
        />
        <TouchCodePane layout={effectiveKeyModeLayout ?? (openTouchUnreadable ? EMPTY_TOUCH_LAYOUT : null)} />
      </Suspense>
    ) : (
      characterModeContent
    );

  // ---------------------------------------------------------------------------
  // Two-pane layout (via the shared AssignLoopShell)
  // ---------------------------------------------------------------------------

  // T072 (FR-035): the mode selector as an APG tabs pattern — three tabs,
  // one surface (the "Code" tab joined in the TIKE touch-builder port).
  // Automatic activation (Left/Right/Home/End move AND select, wrapping)
  // mirrors KeyGrid.tsx's own platform-tablist pattern (T077) — the one
  // existing tabs precedent in this codebase.
  // Manage Layout leads and is the default view; Place Letters stays
  // available as the secondary one.
  const touchModeTabs: ReadonlyArray<{ id: TouchEditorMode; label: string }> =
    [
      {
        id: "key",
        label: t({
          id: "editor.assignLoop.touch.mode.keyTab",
          message: "Manage Layout",
        }),
      },
      {
        id: "character",
        label: t({
          id: "editor.assignLoop.touch.mode.characterTab",
          message: "Place Letters",
        }),
      },
      {
        id: "code",
        label: t({
          id: "editor.assignLoop.touch.mode.codeTab",
          message: "Code",
        }),
      },
    ];

  const handleModeTabsKeyDown = (
    e: ReactKeyboardEvent<HTMLDivElement>,
  ): void => {
    const activeIndex = touchModeTabs.findIndex(
      (tab) => tab.id === touchEditorMode,
    );
    let nextIndex: number;
    switch (e.key) {
      case "ArrowRight":
        nextIndex =
          activeIndex === -1 ? 0 : (activeIndex + 1) % touchModeTabs.length;
        break;
      case "ArrowLeft":
        nextIndex =
          activeIndex === -1
            ? 0
            : (activeIndex - 1 + touchModeTabs.length) % touchModeTabs.length;
        break;
      case "Home":
        nextIndex = 0;
        break;
      case "End":
        nextIndex = touchModeTabs.length - 1;
        break;
      default:
        return;
    }
    e.preventDefault();
    const next = touchModeTabs[nextIndex];
    if (!next) return;
    handleSwitchTouchEditorMode(next.id);
    modeTabRefs.current.get(next.id)?.focus();
  };

  // T075 (FR-036d): ONE shared set of progress figures, both derived from
  // keyGridProgress above — never two independently maintained counters.
  // Visible regardless of touchEditorMode (headerExtras renders once, above
  // whichever pane content is currently mounted).
  const unplacedCharsLabel = t({
    id: "editor.assignLoop.touch.progress.unplacedChars",
    message: plural(keyGridProgress.unplacedChars.length, {
      one: "# character still unplaced",
      other: "# characters still unplaced",
    }),
  });
  const keysWithNoOutputLabel = t({
    id: "editor.assignLoop.touch.progress.keysWithNoOutput",
    message: plural(keyGridProgress.keysWithNoOutput.length, {
      one: "# key with no letter",
      other: "# keys with no letter",
    }),
  });

  const headerExtras = (
    <>
      {/* eslint-disable-next-line jsx-a11y/interactive-supports-focus -- same
          roving-tabindex model as KeyGrid.tsx's own platform tablist (T077):
          DOM focus lives on the individual role="tab" buttons (each with its
          own managed tabIndex below), never on this tablist container, which
          intentionally carries no tabIndex of its own. */}
      <div
        role="tablist"
        aria-label={t({
          id: "editor.assignLoop.touch.modeTabsAriaLabel",
          message: "Touch editing view",
        })}
        data-testid="touch-mode-tabs"
        onKeyDown={handleModeTabsKeyDown}
        style={{ display: "flex", gap: 4, flexShrink: 0 }}
      >
        {touchModeTabs.map((tab) => {
          const isActive = tab.id === touchEditorMode;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              ref={(el) => {
                if (el) modeTabRefs.current.set(tab.id, el);
                else modeTabRefs.current.delete(tab.id);
              }}
              aria-selected={isActive}
              aria-controls={leftPaneId}
              tabIndex={isActive ? 0 : -1}
              data-testid={`touch-mode-tab-${tab.id}`}
              onClick={() => handleSwitchTouchEditorMode(tab.id)}
              style={{
                padding: "4px 10px",
                background: isActive ? "var(--app-accent-subtle)" : "transparent",
                border: `1px solid ${isActive ? ACCENT : BORDER}`,
                borderRadius: 6,
                color: isActive ? TEXT_MAIN : TEXT_DIM,
                fontSize: 12,
                fontWeight: isActive ? 600 : 400,
                cursor: "pointer",
                fontFamily: FONT,
              }}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* T075 (FR-036d) — ONE shared, derived set of progress figures, live in
          both modes. aria-live (not role="status", which the coverage line
          above already claims uniquely per-pane) so a screen reader hears an
          update without a second competing status region. */}
      <div
        aria-live="polite"
        data-testid="touch-shared-progress"
        style={{
          display: "flex",
          gap: 12,
          fontSize: 12,
          color: TEXT_DIM,
          fontFamily: FONT,
          flexShrink: 0,
        }}
      >
        <span data-testid="touch-progress-unplaced">{unplacedCharsLabel}</span>
        <span data-testid="touch-progress-no-output-keys">
          {keysWithNoOutputLabel}
        </span>
      </div>

      {/* Open (owner ruling 2026-11-14): reseeding the touch layout from the desktop
          keys stays available but is not the step's lead. It sits behind a native
          disclosure (keyboard-reachable, labelled by its summary), and using it asks
          the author first and can be undone from the footer. */}
      {openTouch && (
        <details
          data-testid="touch-open-more"
          style={{ flex: "0 0 auto", fontSize: 12, color: TEXT_DIM, fontFamily: FONT }}
        >
          <summary className="ks-focus-ring" style={{ cursor: "pointer" }}>
            {t({ id: "editor.assignLoop.touch.open.moreOptions", message: "More touch options" })}
          </summary>
          <p style={{ margin: "6px 0" }}>
            {t({
              id: "editor.assignLoop.touch.open.reseedHint",
              message:
                "Make a new touch layout from your desktop keys, replacing this one. You are shown what will change and asked first, and you can undo it.",
            })}
          </p>
          <button
            type="button"
            className="ks-focus-ring"
            data-testid="touch-open-reseed"
            onClick={handleReseedOnOpen}
            style={ghostBtn}
          >
            {t({ id: "editor.assignLoop.touch.open.reseedButton", message: "Reseed touch from desktop" })}
          </button>
          {reseedFailed && (
            <p role="alert" data-testid="touch-open-reseed-failed" style={{ margin: "6px 0" }}>
              {t({
                id: "editor.assignLoop.touch.open.reseedFailed",
                message: "The touch layout could not be made from the desktop keys. Your files are unchanged.",
              })}
            </p>
          )}
        </details>
      )}

      {touchEditorMode === "character" ? (
        <>
          {totalChars > 0 && (
            <span
              aria-label={t({
                id: "editor.assignLoop.touch.characterCounterAriaLabel",
                message: `Character ${{ n: currentIdx + 1 }} of ${{ total: totalChars }}`,
              })}
              style={{
                fontSize: 12,
                color: TEXT_DIM,
                fontFamily: FONT,
                whiteSpace: "nowrap",
                flexShrink: 0,
              }}
            >
              <Trans id="editor.assignLoop.touch.characterCounter">
                Character {Math.max(currentIdx + 1, 1)} of {totalChars}
              </Trans>
            </span>
          )}
          <span
            style={{
              fontSize: 13,
              color: TEXT_DIM,
              fontFamily: FONT,
              // A real basis so the description wraps onto its own row when the
              // header is too narrow, instead of squeezing to a one-word column.
              flex: "1 1 320px",
              minWidth: 0,
            }}
          >
            <Trans id="editor.assignLoop.touch.headerDescription">
              For each character, choose how it appears on the touch keyboard.
              Your desktop layout is locked — these apply to phone and tablet
              only.
            </Trans>
          </span>
        </>
      ) : (
        <>
          <button
            type="button"
            aria-expanded={keyModeInfoOpen}
            aria-label={t({
              id: "editor.assignLoop.touch.keyMode.infoButtonLabel",
              message: "About the key editor",
            })}
            data-testid="touch-key-mode-info"
            onClick={() => setKeyModeInfoOpen((v) => !v)}
            style={{
              width: 22,
              height: 22,
              borderRadius: "50%",
              border: `1px solid ${BORDER}`,
              background: "transparent",
              color: TEXT_DIM,
              fontSize: 13,
              fontStyle: "italic",
              fontFamily: "Georgia, serif",
              lineHeight: 1,
              cursor: "pointer",
              flexShrink: 0,
              padding: 0,
            }}
          >
            i
          </button>
          {keyModeInfoOpen && (
            <span
              style={{
                fontSize: 13,
                color: TEXT_DIM,
                fontFamily: FONT,
                flex: "1 1 100%",
                minWidth: 0,
              }}
            >
              <Trans id="editor.assignLoop.touch.keyMode.headerDescription">
                Edit keys directly on the schematic layout below — add, remove, or
                change what a key produces. Your desktop layout is locked — these
                apply to phone and tablet only.
              </Trans>
            </span>
          )}
          {/* Placement bar: the tray lives in the locked header — in the
              quoted text's old slot — so it stays visible while the board
              scrolls beneath it. */}
          <div style={{ flex: "1 1 100%", minWidth: 0 }}>
            <PlacementBar
              letters={trayLetters}
              placedLetters={placedLetters}
              keycapFont={headerKeycapFont}
              selectedLetter={trayLetter}
              onSelectLetter={setTrayLetter}
              onTouchDragTarget={handleTouchDragTarget}
              onTouchDrop={handleTouchDrop}
              hideHint={touchEditorMode === "code"}
            />
          </div>
        </>
      )}
    </>
  );

  // FR-020h/FR-035: the live OSK preview's "for testing" verb — this is the
  // surface you TYPE ON, in contrast with the schematic key-mode grid
  // (keyModeContent). The character-mode wording
  // stays exactly as it was (no id/message change) since that mode never
  // renders anything grid-shaped beside the preview to be confused with.
  // Only character mode renders a preview pane at all as of spec 065 T037
  // (FR-024), so the key-mode branch — and its
  // `editor.assignLoop.touch.keyMode.previewHeading` id — became unreachable
  // and is gone (T038). Removing an id whose SURFACE no longer exists is not a
  // rename, so no translation is orphaned in the sense the i18n rules protect
  // against; the surviving `editor.assignLoop.touch.previewHeading` is
  // unchanged.
  const previewHeading = t({
    id: "editor.assignLoop.touch.previewHeading",
    message: "Touch preview",
  });

  // Open, no touch file (FR-017): generation is offered as the way forward, and it
  // is the only thing this step does until the file exists. Continue without it
  // ships the keyboard as it was opened (desktop only); nothing is held for later.
  if (openNoTouch) {
    return (
      <AssignLoopShell
        headingText={t({
          id: "editor.assignLoop.touchGalleryHeading",
          message: "Touch Gallery",
        })}
        modalityLabel={t({
          id: "editor.assignLoop.modality.touch",
          message: "Touch",
        })}
        modalityLabelPlacement="inline"
        leftContent={
          <div
            data-testid="touch-open-no-file"
            style={{ display: "flex", flexDirection: "column", gap: 12, padding: isNarrow ? "24px 0" : "24px 20px" }}
          >
            <PublishStepNav
              spec={{
                back: {
                  label: t({ id: "editor.assignLoop.touch.keyMode.backButton", message: "Back" }),
                  onClick: onBack,
                  testId: "touch-key-mode-back",
                  ariaLabel: t({
                    id: "editor.assignLoop.touch.keyMode.backAriaLabel",
                    message: "Back to mechanisms",
                  }),
                },
                forward: {
                  label: t({
                    id: "editor.assignLoop.touch.keyMode.continueButton",
                    message: "Continue",
                  }),
                  onClick: () => onComplete([]),
                  testId: "touch-key-mode-continue",
                },
              }}
            />
            <p style={{ margin: 0, fontFamily: FONT, color: TEXT_MAIN }}>
              {t({
                id: "editor.assignLoop.touch.open.noFile",
                message:
                  "This keyboard has no touch layout. You can create one from your desktop keys, which adds a phone and tablet layout. You are shown what it will contain and asked first, and you can undo it. Or continue without one, and the keyboard stays desktop only.",
              })}
            </p>
            <div>
              <button
                type="button"
                className="ks-focus-ring"
                data-testid="touch-open-create"
                onClick={handleReseedOnOpen}
                style={ghostBtn}
              >
                {t({ id: "editor.assignLoop.touch.open.createButton", message: "Create a touch layout" })}
              </button>
            </div>
            {reseedFailed && (
              <p role="alert" data-testid="touch-open-reseed-failed" style={{ margin: 0 }}>
                {t({
                  id: "editor.assignLoop.touch.open.reseedFailed",
                  message: "The touch layout could not be made from the desktop keys. Your files are unchanged.",
                })}
              </p>
            )}
          </div>
        }
      />
    );
  }

  return (
    <>
      <AssignLoopShell
        headingText={t({
          id: "editor.assignLoop.touchGalleryHeading",
          message: "Touch Gallery",
        })}
        modalityLabel={t({
          id: "editor.assignLoop.modality.touch",
          message: "Touch",
        })}
        modalityLabelPlacement="inline"
        headerExtras={headerExtras}
        leftContent={leftContent}
        // Spec 065 T037 (FR-024): key mode passes NO right pane, so the grid
        // takes the full width instead of sitting in 45% beside a preview it
        // does not use. The code tab (TIKE touch-builder port) is likewise an
        // editor surface and takes the full width. Character mode is
        // unchanged — the live OSK preview is the whole point of that mode,
        // and its heading id (`editor.assignLoop.touch.previewHeading`) is
        // untouched.
        //
        // Spread rather than a `? … : undefined` value, because
        // `AssignLoopShell` distinguishes an OMITTED `rightContent` (collapse
        // the split) from an explicitly-passed `undefined`/`null` (render an
        // empty right pane) — see its own prop doc.
        {...(touchEditorMode === "key" || touchEditorMode === "code"
          ? {}
          : {
              rightContent: (
                <GalleryPreviewPane
                  startKeyboard={startKeyboard}
                  stage={stage}
                  retry={retry}
                  defaultOskMode="touch"
                  heading={previewHeading}
                  warningLabel={t({
                    id: "editor.assignLoop.touch.previewWarnings",
                    message: "Preview warnings:",
                  })}
                />
              ),
            })}
      />
    </>
  );
}
