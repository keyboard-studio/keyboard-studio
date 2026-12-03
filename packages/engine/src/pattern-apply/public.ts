// Public surface of the pattern-apply area: exactly the names the engine root
// (../index.ts) re-exports from it. Add a new public name here, not in
// ../index.ts. This area's index.ts stays its internal barrel.

// spec 078 — the context-tolerance overlay: accepted generated rules replayed
// by the studio's synchronous VFS projection. Simulator-free; the analysis
// that produces it lives behind the `./context-tolerance` subpath.
export {
  applyContextToleranceOverlay,
  buildContextToleranceOverlay,
  buildNormalizationStepOverlay,
  isNormalizationStepBatch,
  NORMALIZATION_STEP_SITE_ID,
  overlayHasNormalizationStep,
  presentContextToleranceSites,
  removeContextToleranceOverlay,
} from "./context-tolerance-overlay.js";
export type {
  ContextToleranceOverlay,
  ContextToleranceOverlayBatch,
  ContextToleranceRulesBatch,
  NormalizationStepBatch,
  ContextToleranceOverlayResult,
} from "./context-tolerance-overlay.js";

// spec 035 — touch coverage guard (FR-008/SC-003).
export { touchCoverage } from "./touchCoverage.js";
export type { TouchCoverageResult } from "./touchCoverage.js";

// spec 074 — shared "absent touch `layer` slot === default" rule, plus the
// shared case->layer placement rule the studio's touch gallery consumes (it
// used to keep a hand-synced copy — see touchLayer.ts).
export {
  DEFAULT_TOUCH_LAYER,
  SHIFT_TOUCH_LAYER,
  resolveTouchLayerId,
  touchLayerForChar,
} from "./touchLayer.js";
export {
  applyMarkGuards,
  MARKS_GUARD_GROUP,
  MARKS_ALLOWED_STORE_PREFIX,
  MARKS_UNWRAP_FROM_STORE,
  MARKS_UNWRAP_TO_STORE,
  MARKS_WHOLESTACK_RULE_PREFIX,
} from "./mark-guards.js";
export type { MarkGuardsResult } from "./mark-guards.js";

// spec 065 US5 — id and keycap proposals (FR-029…FR-037). The studio's only
// sanctioned door to the inherit-first proposer and the keycap judgement.
export {
  proposeTouchKeyId,
  proposeKeycap,
  isKeycapRelated,
  isCombiningMark,
} from "./index.js";

// spec 104 — severance transplant, its FR-029 re-link mirror, and the
// edit-path wiring (T011/T027/T012).
export {
  severTouchKey,
  relinkTouchKey,
  applyKeyEditsWithSeverance,
  SEVERANCE_LINE_DESCRIPTOR_ID,
  SEVERANCE_LINE_NO_PHYSICAL_DESCRIPTOR_ID,
} from "./index.js";
export type {
  SeverTouchKeyRequest,
  SeverTouchKeyResult,
  RelinkTouchKeyMeta,
  RelinkTouchKeyResult,
  ApplyKeyEditsWithSeveranceOptions,
  ApplyKeyEditsWithSeveranceResult,
  SeveranceApplied,
  SeveranceRefused,
  RelinkApplied,
  SeveranceNotice,
} from "./index.js";
export type {
  TouchKeyIdProposalRequest,
  TouchKeyIdProposal,
  TouchKeyIdProposalReason,
  NoProposalReason,
  KeycapProposal,
  KeycapForm,
  KeycapConsequence,
  KeycapRelatednessOptions,
} from "./index.js";

// spec 063 — key-level touch layout edit overlay: step 1.7 of
// projectWorkingCopyVfs (the layout half, Case B) plus the shared address
// parser its rule-half sibling pass reuses (contracts/key-edit-overlay.md).
// `applyKeyEditsToRawJson` is the Case B applier step 1.7 wraps. It is exported
// here too because the STUDIO needs it directly: `TouchGallery`'s Case B commit
// branch keeps `touchLayoutJson` current for the live grid, and doing that by
// re-emitting the IR is exactly the round-trip spec 035 R9 forbids (spec 065
// T016 — it stamped provenance onto every key of an imported layout).
export {
  applyKeyEditsToVfs,
  applyKeyEditsToRawJson,
  parseTouchKeyAddress,
} from "./index.js";
export type {
  ApplyKeyEditsToVfsResult,
  ApplyKeyEditsToRawJsonResult,
  TouchKeyAddressParts,
  KeyEditOperation,
  RenameKeyOp,
  RowMetricKey,
  RowMetrics,
} from "./index.js";

// spec 063 T059 — the studio-side address-matched provenance promotion path
// (touchBehavior.ts's promoteKeyAtAddressToHandSet) reuses this SAME resolver
// rather than re-deriving platform/layer/row traversal a third time
// (contracts/key-edit-overlay.md §5).
export { resolveKeyAddress } from "./index.js";
export type {
  AddressableLayoutLike,
  ResolvedKeyLocation,
} from "./index.js";

// spec 063 T060 — re-derivation resilience (FR-033b): `resolveSubKeyEntry`
// resolves a setSubKey/removeSubKey's sub-entry against a layout the same
// way `resolveKeyAddress` resolves the main key; `declaredOperationOutput`
// answers the cheap, layout-free half of "what character did this operation
// carry" for the three op kinds that author `output` directly.
export {
  resolveSubKeyEntry,
  declaredOperationOutput,
} from "./index.js";

// spec 063 T095/T097 — the `suppress` compound derivation (FR-029b). The
// studio must never hand-build a `{ sp, id }` suppression: `sp` governs
// rendering and interactivity while the id governs output, and only the two
// halves committed together are impossible to desynchronize. The removal
// dialog (RemoveKeyDialog.tsx) builds its "suppress in place" outcome from
// `proposeSuppressFields`, which is also the single statement of the
// `9`+`T_BLANK` vs `10`+`T_SPACER` pairing (key-id-policy.md §2) — hardcoding
// either literal in the studio is exactly the drift this export prevents.
// `applySuppressSemantics` is exported beside it so a studio-side preview can
// derive the same result the appliers will, including its rejection of any
// id outside RESERVED_SENTINEL_KEY_IDS.
export {
  proposeSuppressFields,
  applySuppressSemantics,
} from "./index.js";
export type {
  SuppressShapeChoice,
  SuppressKeyOp,
  RemoveKeyOp,
  SuppressSemanticsResult,
} from "./index.js";

// spec 063 T048/T063 — overlay replay is how a studio-side surface folds the
// overlay into an *effective* layout to project from (the key grid's view
// model, the preview's live-layout override). Case A's applier is exported
// beside it because replay is a thin wrapper over that loop.
export {
  applyKeyEditsToLayout,
  replayKeyEditOverlay,
} from "./index.js";
export type {
  ApplyKeyEditsToLayoutResult,
  ReplayKeyEditOverlayResult,
} from "./index.js";

// spec 063 T113/T114 — the edit-time touch-key diagnostics (FR-040…FR-045).
// Studio-facing because `useValidatorFindings` computes them inside the existing
// 300 ms cycle (FR-042 / Decision D3) and the key grid renders them per cell.
// Only the aggregators are exported: an individual detector is an internal of
// the aggregate, and a studio surface that reached for one directly would be
// building a second, partial findings surface — exactly what FR-042's "single
// aggregated findings surface" forbids. The contracts-owned finding/fix TYPES
// come through `@keyboard-studio/contracts` directly (the studio already
// imports from it), so they are not re-exported here.
export {
  computeAllTouchKeyDiagnostics,
  groupTouchKeyFindingsByAddress,
  findMixedSuppressRemove,
} from "./index.js";

// spec 063 T118 — edit-time rejection (FR-045). Studio-facing because the guard
// runs at the moment of the edit, in `useKeyEditGuards`, before `commitKeyEdit`.
export { checkKeyEditRejections } from "./index.js";
export type {
  KeyEditRejection,
  KeyEditRejectionReason,
  KeyEditRejectionVerdict,
} from "./index.js";

// spec 063 T061 — layer-family decomposition and grouping (FR-063/FR-067).
// Studio-facing because "family order" is what orders layers in the key grid's
// context-carry (T074) and in the parallelism complaints (T107-T110). Without
// this export those surfaces duplicate the decomposition grammar, which is
// exactly the drift layer-families.md exists to prevent.
export {
  decomposeLayerId,
  groupLayerFamilies,
  // The total order over ModifierToken that family-internal sorting needs.
  // `comboToTouchLayerId` cannot substitute: its id fragments are lossy for
  // the chiral pairs (both LALT and ALT render as "alt"), so per-chirality
  // precedence is unrecoverable from the id-building surface alone.
  TOUCH_LAYER_PRECEDENCE_ORDER,
} from "./index.js";
export type {
  ParsedLayerId,
  FreeformLayerId,
  LayerIdDecomposition,
  LayerFamily,
  LayerFamilyGrouping,
} from "./index.js";

// spec 063 T107-T110 — the family-parallelism check itself (FR-064/FR-066/
// FR-068). Studio-facing because the complaint and its family-wide-apply
// resolution (FamilyApplyDialog.tsx, T108) are UI surfaces: the studio needs
// the findings to render, and `severityForPlane`/`classifyPlane` so its copy
// layer words a symbol-plane hint differently from an alphabetic-family
// warning WITHOUT restating which planes count as independent layouts. The
// check runs engine-side; only its results and its classification cross the
// boundary.
//
// `keyEditAffectsFamilyParallelism` is that check read FORWARDS, for the studio
// to decide whether an edit is even worth asking the fan-out question about. It
// crosses the boundary for the same reason the classification does: the studio
// owns the dialog, but must not own a second opinion about which properties a
// family may legitimately differ on (FR-068).
export {
  findFamilyParallelismBreaks,
  keyEditAffectsFamilyParallelism,
  classifyPlane,
  severityForPlane,
} from "./index.js";
export type {
  FamilyParallelismSeverity,
  FamilyParallelismBreakKind,
  FamilyParallelismFinding,
  ReviewFamilyMemberFix,
  PlaneClass,
} from "./index.js";

// spec 063 T104/T105 — the pre-commit collateral report (FR-060/FR-061). The
// removal dialog must name every linked output a suppress/remove would
// discard — the key's own plus every `sk`/flick/multitap sub-key it hosts —
// and separate the genuinely unreachable from the still-available-elsewhere,
// BEFORE the edit commits. `useKeyEditGuards.ts` documented the absence of
// this export as the reason it reached for `touchCoverage` instead; that
// choice stands on its own merits (it is the FR-036d shared truth), but
// RemoveKeyDialog's own collateral section has no such alternative — the
// per-mechanism enumeration exists nowhere else.
export {
  enumerateKeyLinkedOutputs,
  analyzeKeyEditCollateral,
} from "./index.js";
export type {
  LinkedOutputMechanismKind,
  LinkedOutput,
  LinkedOutputReachability,
  ClassifiedLinkedOutput,
  KeyEditCollateralReport,
} from "./index.js";

// spec 063 T079/T080/T081 — key id minting proposal (FR-024/FR-025) and touch
// rule/guard synthesis (FR-026/FR-027/FR-027a). Studio-facing because
// AssignPanel.tsx (T085-T087) computes and confirms a minting proposal, and
// previews the literal guard-then-producing rule pair, before anything is
// written — the same "reach past the boundary" gap keyGridViewModel.ts's own
// module doc flagged and T053 later fixed for applyKeyEditsToLayout;
// unblocking here rather than leaving a second unresolved DEFECT note.
export {
  proposeKeyId,
  validateCandidateKeyId,
  checkKeyIdSyntax,
  checkReservedKeyId,
  RESERVED_KEY_ID_PREFIXES,
  RESERVED_SENTINEL_KEY_IDS,
  RESERVED_PRIVATE_USE_KEY_IDS,
} from "./index.js";
export type {
  KeyIdMintingPath,
  KeyIdMintingRequest,
  KeyIdMintingProposal,
  KeyIdMintingAlternative,
  KeyIdMintingAlternativeReason,
  CaseTripleRuleLines,
  NoCaseTripleReason,
  KeyIdSyntaxRejectionReason,
  KeyIdSyntaxCheckResult,
  ReservedKeyIdRejectionReason,
  ExistingKeyIdInScope,
  KeyIdCandidateContext,
  KeyIdRejectionReason,
  ValidateKeyIdResult,
} from "./index.js";
export {
  ensureTouchKeyRule,
  insertBlockBeforeTerminalRules,
  planGuardSynthesis,
  applyGuardSynthesis,
  checkOpaqueGate,
  isSingleCombiningMark,
  isGuardShapedStore,
  findReusableGuardStore,
  removeTouchKeyRule,
  planKeyDeletionRuleRemoval,
  applyKeyDeletionRuleRemoval,
  renameTouchKeyRule,
  renameTouchKey,
  TOUCH_SYNTH_NODE_ID_PREFIX,
  TOUCH_SYNTH_STORE_NAME_PREFIX,
  TOUCH_SYNTH_GUARD_STORE_NAME,
  planCaseTripleSynthesis,
  applyCaseTripleSynthesis,
} from "./index.js";
export type {
  OpaqueGateResult,
  TouchRuleSynthesisBlocked,
  EnsureTouchKeyRuleRequest,
  EnsureTouchKeyRuleResult,
  EnsureTouchKeyRuleOutcome,
  GuardRuleDescription,
  GuardSynthesisPlan,
  GuardSynthesisPlanResult,
  ApplyGuardSynthesisResult,
  RemoveTouchKeyRuleResult,
  KeyDeletionRuleRemovalPlan,
  RenameTouchKeyRuleResult,
  RenameTouchKeyResult,
  CaseTripleRuleDescription,
  CaseTriplePlan,
  CaseTriplePlanResult,
  ApplyCaseTripleSynthesisResult,
} from "./index.js";

// Pattern-apply: slot substitution + MechanismAssignment[] to .kmn injection.
export {
  substituteSlots,
  applyAssignments,
  applyAssignmentsToVfs,
  DEADKEY_PATTERNS,
  OUTPUT_FORM_SEAM_PATTERN_IDS,
  applyOutputFormSeam,
  applyCarveToVfs,
  carveFilterIr,
  deriveCarvedIr,
  partitionCarveItemIds,
  applyKeycapLabelsToVfs,
  applyCarveKeycapRemovalsToVfs,
  collectCarvedKeycapTexts,
  scanRemovedTouchKeyIds,
  removedTouchKeyRuleIds,
  resolveRenderableMechanisms,
  applyTouchAssignments,
  applyTouchAssignmentsToRawJson,
  applyDesktopModifications,
  applyDesktopModificationsToRawJson,
  propagateDesktopLayersToTouch,
  applyStoreSlotRemovals,
  classifyStoreSlotEdit,
  describeStorePairing,
  analyzeStores,
  storeRoleOf,
  buildProducerIndex,
  parseSlotId,
  makeSlotId,
  collectCharContributors,
  collectCharContributorsBatched,
  collectTaintedContributors,
  sliceContributorDescriptors,
  collectCompositionMethod,
  isMnemonicLayout,
  keyHasCapsHandling,
  buildShiftRuleLines,
  buildStartRuleLines,
  buildCasePairRuleLines,
  planShiftAssignment,
  MODIFIER_EXCLUSIONS,
  canonicalizeCombo,
  comboToKeySpec,
  parseKeySpec,
  comboToTouchLayerId,
  comboToKvksShiftToken,
  kvksShiftTokenToLayerId,
  kvksShiftTokenToHelpLayerId,
  collectModifierTokensInUse,
  collectLayerCombosInUse,
  buildComboKeyMap,
  addableTouchLayerTokens,
  optionsForTouchLayerSlot,
  isPlusSeparator,
  touchKeyAddress,
  touchSubKeyAddress,
  touchFlickAddress,
  PLATFORM_MAX_KEYS_PER_ROW,
  platformMaxKeysPerRow,
  countInteractiveRowKeys,
  computeRowMetrics,
  DEFAULT_KEY_WIDTH_PCT,
  DEFAULT_KEY_PAD_PCT,
  enumerateTouchMethodsForChar,
  applyTouchKeycapRemovalsToLayout,
  applyTouchKeycapRemovalsToRawJson,
  applyTouchKeycapRemovalsToVfs,
  buildSessionProducedSet,
  findOe2SoleSourceGlyphs,
  findSessionOe2SoleSourceGlyphs,
  isOe2VkeyName,
} from "./index.js";
export type {
  SubstituteResult,
  ApplyAssignmentsResult,
  OutputFormOptions,
  EmitUnit,
  ApplyTouchAssignmentsResult,
  ApplyTouchAssignmentsToRawJsonResult,
  DesktopModifications,
  ApplyDesktopModificationsResult,
  ApplyDesktopModificationsToRawJsonResult,
  PropagateDesktopLayersToTouchResult,
  ApplyCarveToVfsOpts,
  ApplyCarveToVfsResult,
  CarvePipelineOpts,
  CarvePipelineInput,
  CarvePipelineResult,
  CarveKeycapRemovalInput,
  StoreSlotRemovalResult,
  CascadedSlotRemoval,
  StoreSlotEditMode,
  StoreSlotBlockReason,
  StorePairingDescription,
  StoreAnalysis,
  StoreRole,
  ProducerIndex,
  CharContributors,
  ContributorDescriptor,
  SlicedContributorDescriptors,
  ShiftAssignmentPlan,
  ModifierToken,
  TouchMethodDescriptor,
  ApplyTouchKeycapRemovalsResult,
  ApplyTouchKeycapRemovalsToRawJsonResult,
  KeyEditOverlay,
} from "./index.js";

// Spec 111 - position-faithful .kmn text projection.
export { diffIrToKmnEdits, spliceKmn, projectKmnText } from "./spliceKmn.js";
export type { KmnEdit, InsertAnchor, SpliceKmnResult } from "./spliceKmn.js";
