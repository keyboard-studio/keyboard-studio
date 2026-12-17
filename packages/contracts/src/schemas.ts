// Runtime (zod) schemas mirroring the locked contract types in spec §5
// (Pattern) and §11 (Criterion). These make the Day-1 TS contract
// self-enforcing at runtime: the checked-in data files (criteria.json and the
// pattern-library YAML) are parsed through these schemas at their load
// boundaries, so a malformed record fails loudly instead of flowing into the
// engine as a silently-wrong value.
//
// Source-of-truth rule: the hand-written interfaces in pattern.ts / criteria.ts
// stay canonical (their JSDoc carries the spec references). These schemas
// MIRROR those interfaces; the compile-time drift guards at the bottom of this
// file fail the build if a schema and its interface diverge, so the two cannot
// drift apart silently. This is reinforcement of the existing contract, not a
// schema change — no field is renamed, retyped, or removed (spec §17 / §18).
//
// @see packages/contracts/src/pattern.ts — canonical Pattern type (this mirrors it)
// @see specs/005-pattern-schema/spec.md — §5 prose spec (Day-1 reference)
// @see spec.md §11 / §14 Decision 4 (Criterion four-band model)

import { z } from "zod";
import type { Pattern, PatternCategory, PatternQuestion, TestVector, DemoObject } from "./pattern";
import { makePattern } from "./pattern";
import type { Criterion } from "./criteria";
import type { RemovalCapability } from "./removalCapability";
import type {
  CarveDisposition,
  CarveDispositionProvenance,
  CarveDispositionValue,
} from "./carveDisposition";
import type { FallbackPolicy } from "./fallbackPolicy";
import type {
  TouchKeyProvenance,
  TouchKeyIR,
  TouchLayoutIR,
  FacetProvenance,
  FacetValue,
  IRGroup,
  IRRule,
  KeyboardIR,
  ContextElement,
  OutputElement,
  StoreItem,
} from "./keyboard-ir";
import type { AxisFill, AxisFillSource } from "./axisFill";
import type {
  AttachmentState,
  AttestedStack,
  BackspaceBehaviour,
  BlockedCombination,
  ConfirmedAlphabet,
  DeclaredRole,
  MarkUnit,
  OutputForm,
  PlacementWorklist,
} from "./confirmedAlphabet";
import type { MarksContextToleranceDecision } from "./surveyPhaseResult";
import type { DiacriticBehavior, Scale, ScriptClass } from "./axes";
import type { StrategyId } from "./strategy";
import type { KeyBudget, KeyBudgetBand } from "./keyBudget";
import type {
  StartContribution,
  DecisionAgency,
  DecisionEntry,
  DecisionFileChange,
  DecisionImpact,
  DecisionPayload,
  DecisionProposalSource,
  DecisionProvenance,
  DecisionRecord,
  DiffHunk,
  EditorActionSummary,
  EditorActionType,
  JsonValue,
} from "./decisionRecord";
import { DECISION_RECORD_FORMAT, DECISION_SUMMARY_LIMIT } from "./decisionRecord";
import type { HelpDocsAnswers } from "./help-docs";
import type { CodeEdit, ContentAnchor, IRChange, IRNode, KmnEdit, KmnEditsValue, OwnerRef, ReviewKept, StoreValue } from "./kmnEdits";
import type { LayoutOperation, LayoutOutput, ModifierToken } from "./layoutOps";
import type { AssignableTo, Expect } from "./utils/schemaGuards";
import type {
  StartDocumentationProfile,
  ChartPreference,
  DocFixProposals,
  DocLintInput,
  DocMemberState,
  HistoryEntryState,
  LayoutChartFile,
} from "./doc-members";

// ---------------------------------------------------------------------------
// Leaf enums — mirror the string-literal unions in the contract types.
// ---------------------------------------------------------------------------

export const StrategyIdSchema = z.enum([
  "S-01", "S-02", "S-03", "S-04", "S-05", "S-06", "S-07",
  "S-08", "S-09", "S-10", "S-11", "S-12", "S-13",
]);

export const PatternCategorySchema = z.enum([
  "desktop", "touch", "reorder", "substitute", "transliteration", "ime", "validation",
]);

export const AnswerTypeSchema = z.enum([
  "char-list", "char-single", "key-name", "store-content", "boolean", "select", "text",
]);

export const DiscusPrincipleSchema = z.enum([
  "discoverability", "intuition", "simplicity", "consistency", "usability", "standards",
]);

export const RemovalCapabilitySchema = z.enum([
  "removable:simple",
  "removable:slot-fill",
  "not-removable:opaque",
  "not-removable:context-sensitive",
  "not-removable:unknown",
]);

// ---------------------------------------------------------------------------
// CarveDisposition (specs/076-rule-behaviours) — the author's
// per-carved-combination allow/block choice, keyed by comboId.
// ---------------------------------------------------------------------------

export const CarveDispositionValueSchema = z.enum(["block", "allow-host"]);

export const CarveDispositionProvenanceSchema = z.enum([
  "closed-keyboard-card",
  "closed-keyboard-card-declined",
  "bulk-default",
  "author-override",
  "deadkey-requirement",
]);

export const CarveDispositionSchema = z.object({
  comboId: z.string(),
  disposition: CarveDispositionValueSchema,
  provenance: CarveDispositionProvenanceSchema,
});

/** Keyboard-wide fallback policy (specs/076-rule-behaviours/fallback-surface-design.md). */
export const FallbackPolicySchema = z.enum(["swallow", "pass-through"]);

// ---------------------------------------------------------------------------
// AxisFill (spec §7.2 script-class default-fill prior) — provenance primitive
// plus the on-disk prior record it is derived from (axis-priors.json).
// ---------------------------------------------------------------------------

export const ScaleSchema = z.enum(["tiny", "small", "medium", "large", "massive"]);

export const DiacriticBehaviorSchema = z.enum([
  "none",
  "stacking-combining",
  "replacing-cycling",
  "multi-family",
]);

export const ScriptClassSchema = z.enum([
  "alphabetic",
  "abugida",
  "abjad",
  "syllabary",
  "logographic",
]);

export const AxisFillSourceSchema = z.enum(["script-class-prior", "import-derived", "ir-derived"]);

/**
 * Mirror of {@link AxisFill}. `axis`/`value` are loosely typed (`z.string()` /
 * `z.unknown()`) here because the schema's job is validating the on-disk prior
 * data (see {@link AxisPriorCellSchema}) and the `_AxisFillGuard` drift guard
 * below, not re-deriving the full `DiscoveryAxisVector` key/value union.
 */
export const AxisFillSchema = z.object({
  axis: z.string(),
  value: z.unknown(),
  source: AxisFillSourceSchema,
});

/**
 * One scriptClass x scale cell of `axis-priors.json` — the phase-gated axes
 * the script-class default-fill prior can supply. Every field is optional
 * because A3a/A7a are alphabetic-only (§7.1); non-alphabetic cells omit them.
 *
 * LOAD-BEARING: `markInputOrder` must be `"prefix"` when present — the prior
 * must never emit `"postfix"` (spec §7.2 rule 3a intercept invariant). This is
 * enforced structurally by the literal below, not just by convention.
 */
export const AxisPriorCellSchema = z.object({
  markInputOrder: z.literal("prefix").optional(),
  diacriticBehavior: z.literal("none"),
  multiMode: z.literal("single"),
  constraintEnforcement: z.literal("none"),
  remapPosture: z.literal("addition").optional(),
});

/** The full on-disk prior: scriptClass -> scale -> {@link AxisPriorCellSchema}. */
export const AxisPriorTableSchema = z.record(
  ScriptClassSchema,
  z.record(ScaleSchema, AxisPriorCellSchema),
);

/**
 * Mirror of `TouchKeyIR.provenance` (keyboard-ir.ts) — the per-touch-key
 * placement origin (spec-014 FR-008). Optional on the key (use
 * `TouchKeyProvenanceSchema.optional()` where a TouchKeyIR is validated);
 * an absent value deserializes to the conservative `"hand-set"` default.
 *
 * NOTE: distinct from the import-attribution `ProvenanceEntrySchema` in
 * provenance.ts — this is per-touch-key placement provenance, not source
 * attribution.
 */
export const TouchKeyProvenanceSchema = z.enum([
  "base-derived",
  "physical-suggested",
  "hand-set",
]);

export const IRNodeRefSchema = z.object({
  kind: z.enum(["rule", "store", "group", "touchKey", "kvksKey", "comment", "raw"]),
  nodeId: z.string(),
});

// ---------------------------------------------------------------------------
// Touch layout (spec-014 US3 — durable per-key provenance round-trip).
//
// These mirror `TouchKeyIR` / `TouchLayoutIR` (keyboard-ir.ts). The provenance
// field is `.optional()` and, when absent, deserializes to the conservative
// `"hand-set"` default (FR-009/SC-007) via the `defaultProvenance()` convention
// — encoded here as a `.transform()` so a parsed key always carries a tag.
//
// `TouchKeyIRSchema` is self-recursive (`sk`/`flick`/`multitap`), so it is
// declared with an explicit z.ZodType annotation + a `z.lazy()` getter.
// ---------------------------------------------------------------------------

/** The conservative default provenance for an untagged/legacy touch key (FR-009). */
export const DEFAULT_TOUCH_PROVENANCE: TouchKeyProvenance = "hand-set";

/**
 * Add `| undefined` to every optional (`?:`) property of `T`, recursively.
 *
 * `TouchKeyIR` is self-recursive, so `TouchKeyIRSchema` needs an explicit type
 * annotation (a `z.lazy()` self-reference is otherwise inferred as `any`). But
 * under `exactOptionalPropertyTypes`, zod's `.optional()` produces `T | undefined`
 * on the OUTPUT, which the contract's bare `?:` fields reject as an annotation
 * target. This helper bridges that single representational gap: the annotation
 * is `z.ZodType<LooseOptional<TouchKeyIR>>`, which accepts the zod output yet is
 * still structurally pinned to `TouchKeyIR` (a renamed/removed/retyped field
 * fails the annotation → build error = the drift guard). The `_TouchKeyIRGuard`
 * alias below additionally asserts the inferred output stays assignable to the
 * exact contract via `DeepStripUndefined`.
 */
type LooseOptional<T> = T extends (infer U)[]
  ? LooseOptional<U>[]
  : T extends object
    ? {
        // Required keys stay exact; optional keys (detected by comparing the
        // single-key Pick against its Required form — a key is optional iff
        // making it required changes the type) gain `| undefined` to match zod
        // `.optional()` output under exactOptionalPropertyTypes.
        [K in keyof T]: Pick<T, K> extends Required<Pick<T, K>>
          ? LooseOptional<T[K]>
          : LooseOptional<T[K]> | undefined;
      }
    : T;

// `TouchKeyIR` is self-recursive (`sk`/`flick`/`multitap`); `z.lazy()` carries
// the self-reference and the `LooseOptional` annotation breaks the inference
// cycle while staying pinned to the contract shape (see helper doc above).
export const TouchKeyIRSchema: z.ZodType<LooseOptional<TouchKeyIR>> = z.lazy(() =>
  z.object({
    nodeId: z.string(),
    id: z.string(),
    text: z.string().optional(),
    // Optional on the wire; absent ⇒ the conservative `hand-set` default on
    // parse (FR-009). The transform makes the resolved value always present so
    // the no-clobber rule (US2) reads a concrete tag.
    provenance: TouchKeyProvenanceSchema.optional().transform(
      (p) => p ?? DEFAULT_TOUCH_PROVENANCE,
    ),
    hint: z.string().optional(),
    output: z.string().optional(),
    nextlayer: z.string().optional(),
    // Per-key modifier override and longpress preselect (spec 063 FR-030).
    // Both are plain wire fields the parser previously dropped; `layer` is
    // additionally what disambiguates a duplicate key id within one layer.
    layer: z.string().optional(),
    default: z.boolean().optional(),
    // Free-text best-effort surface carrying the same wire `layer` value as
    // `layer` above; read by the engine's layerClass/mining consumers.
    layerAnnotation: z.string().optional(),
    sk: z.array(TouchKeyIRSchema).optional(),
    // Explicit per-direction shape (not Object.fromEntries) so the inferred
    // output keeps the literal direction keys, matching the contract's
    // `Partial<Record<"n"|"s"|..., TouchKeyIR>>` exactly (drift guard).
    flick: z
      .object({
        n: TouchKeyIRSchema.optional(),
        s: TouchKeyIRSchema.optional(),
        e: TouchKeyIRSchema.optional(),
        w: TouchKeyIRSchema.optional(),
        ne: TouchKeyIRSchema.optional(),
        nw: TouchKeyIRSchema.optional(),
        se: TouchKeyIRSchema.optional(),
        sw: TouchKeyIRSchema.optional(),
      })
      .optional(),
    multitap: z.array(TouchKeyIRSchema).optional(),
    sp: z.number().optional(),
    width: z.number().optional(),
    pad: z.number().optional(),
    // Per-key display fields (standard wire members; #2083).
    font: z.string().optional(),
    fontsize: z.string().optional(),
    dk: z.string().optional(),
    // Wire-format encoding preservation for sp/width/pad (#2083): the source
    // form (string vs number) so the emitter writes it back without
    // re-encoding. Absent on synthesized keys.
    spWire: z.union([z.string(), z.number()]).optional(),
    widthWire: z.union([z.string(), z.number()]).optional(),
    padWire: z.union([z.string(), z.number()]).optional(),
  }),
);

export const TouchLayoutIRSchema = z.object({
  platforms: z.array(
    z.object({
      id: z.enum(["phone", "tablet", "desktop"]),
      font: z.string().optional(),
      // Platform-level display fields (standard wire members; #2083).
      // defaultHint is preserved verbatim, never defaulted.
      fontsize: z.string().optional(),
      displayUnderlying: z.boolean().optional(),
      defaultHint: z.string().optional(),
      layers: z.array(
        z.object({
          id: z.string(),
          // Source row id, preserved so the emitter writes it back instead of
          // regenerating `rowIdx + 1` (#2083). Absent on synthesized rows.
          rows: z.array(z.object({ id: z.number().optional(), keys: z.array(TouchKeyIRSchema) })),
        }),
      ),
    }),
  ),
  nodeIds: z.array(z.tuple([z.string(), IRNodeRefSchema])),
});

// ---------------------------------------------------------------------------
// Pattern leaves (spec §5).
// ---------------------------------------------------------------------------

export const DemoObjectSchema = z.object({
  filled_kmn: z.string().nullable().optional(),
  touch_layout_fragment: z.string().nullable().optional(),
  sample_keys: z.array(z.string()).nullable().optional(),
  sample_output: z.array(z.string()).nullable().optional(),
});

export const PatternQuestionSchema = z.object({
  id: z.string(),
  prompt: z.string(),
  answerType: AnswerTypeSchema,
  options: z.array(z.object({ value: z.string(), label: z.string() })).optional(),
  default: z.string().optional(),
  required: z.boolean().optional(),
});

export const TestVectorSchema = z.object({
  input: z.array(z.string()),
  expectedOutput: z.string(),
  description: z.string().optional(),
});

const ProvenanceEntrySchema = z.object({
  keyboard: z.string(),
  rule: z.string().optional(),
  notes: z.string().optional(),
});

// ---------------------------------------------------------------------------
// Pattern — the Day-1 contract (spec §5). Strict: unknown keys are stripped,
// `category` is the closed PatternCategory enum.
// ---------------------------------------------------------------------------

export const PatternSchema = z.object({
  id: z.string(),
  title: z.string(),
  description: z.string(),
  category: PatternCategorySchema,
  appliesTo: z.array(z.string()),
  strategyId: StrategyIdSchema.optional(),
  combinesWith: z.array(StrategyIdSchema).optional(),
  origin: z.enum(["survey", "imported", "recognized"]).optional(),
  ownedNodes: z.array(IRNodeRefSchema).optional(),
  authorModified: z.boolean().optional(),
  questions: z.array(PatternQuestionSchema),
  kmnFragment: z.string(),
  touchLayoutFragment: z.string().optional(),
  reorderRules: z.string().optional(),
  tests: z.array(TestVectorSchema),
  validatedForFamilies: z.array(z.string()),
  sourceKeyboards: z.array(z.string()),
  reviewedBy: z.string(),
  reviewDate: z.string(),
  frequencyInCorpus: z.number().optional(),
  provenance: z.array(ProvenanceEntrySchema).optional(),
  demo: z.union([z.string(), DemoObjectSchema, z.null()]).optional(),
  group_visibility: z.string().optional(),
  priority: z.number().optional(),
});

// ---------------------------------------------------------------------------
// KeyboardIR — top-level runtime schema (spec-014 US3).
//
// The full IR carries many node types (header/stores/groups/comments/raw/
// recognizedPatterns) that do not yet have hand-written zod mirrors; minting a
// strict schema for all of them is out of scope for this cycle (and would risk
// rejecting valid in-memory IRs the rest of the pipeline produces). This schema
// therefore validates the touch surface PRECISELY — the spec-014 durability
// target — via `TouchLayoutIRSchema`, and is permissive (`.passthrough()`) on
// the remaining top-level fields so existing IRs round-trip unchanged. As those
// other node types gain schemas they can be tightened here without a breaking
// change to the touch contract.
//
// `touchLayout` is `.optional()` (additive — an IR with no touch layout is
// valid); when present, every touch key's provenance is materialised to its
// `hand-set` default if absent (FR-009).
// ---------------------------------------------------------------------------

// Facets (spec 048) — machine-derived base-keyboard classification baked into
// the working-copy IR. `value` is optional so an "undetermined" entry can be
// present (provenance recorded) without a fabricated value (spec 048 Edge
// Case / SC-004).
export const FacetProvenanceSchema = z.enum(["derived", "overridden", "undetermined"]);

export const FacetValueSchema = z.object({
  value: z.string().optional(),
  provenance: FacetProvenanceSchema,
});

export const KeyboardIRSchema = z
  .object({
    origin: z.enum(["imported", "synthesized"]),
    touchLayout: TouchLayoutIRSchema.optional(),
    facets: z.record(z.string(), FacetValueSchema).optional(),
    facetOverrides: z.record(z.string(), z.string()).optional(),
  })
  .passthrough();

// ---------------------------------------------------------------------------
// Criterion — the §11 four-band catalog (spec §14 Decision 4). Discriminated
// on `band`; each variant carries only its own automation hook.
// ---------------------------------------------------------------------------

const baseCriterionShape = {
  id: z.string(),
  section: z.string(),
  description: z.string(),
  principle: DiscusPrincipleSchema.optional(),
};

export const CriterionSchema = z.discriminatedUnion("band", [
  z.object({ ...baseCriterionShape, band: z.literal("scaffolder-bake"), scaffolderRule: z.string() }),
  z.object({ ...baseCriterionShape, band: z.literal("layer-c-enforce"), lintRuleId: z.string() }),
  z.object({ ...baseCriterionShape, band: z.literal("yellow-survey"), surveyQuestionId: z.string() }),
  z.object({ ...baseCriterionShape, band: z.literal("red-checklist"), preSubmitChecklistText: z.string() }),
]);

// ---------------------------------------------------------------------------
// Raw (YAML-tolerant) pattern input schema.
//
// Relocated here from engine/src/pattern-library/patternSchema.ts so the
// contract root owns the single definition; the engine re-exports this as
// `PatternSchema` for its `@keyboard-studio/engine/pattern-schema` subpath
// (consumed by the loader and the studio's browser pattern library).
//
// Permissive on purpose: authored YAML uses numeric ids/dates, raw category
// directory names, explicit `null` for absent fragments, and carries extra
// content-only keys. The loader's toPattern() normalises a parsed RawPattern
// into a strict Pattern (validate the result with PatternSchema above).
// ---------------------------------------------------------------------------

const RawPatternQuestionSchema = z.object({
  id: z.string(),
  prompt: z.string(),
  answerType: z.string(),
  options: z
    .array(z.object({ value: z.string(), label: z.string() }).passthrough())
    .optional(),
  default: z.string().optional(),
  required: z.boolean().optional(),
});

const RawTestVectorSchema = z.object({
  input: z.array(z.string()),
  expectedOutput: z.string(),
  description: z.string().optional(),
});

const RawProvenanceEntrySchema = z
  .object({
    keyboard: z.string(),
    rule: z.string().optional(),
    notes: z.string().optional(),
  })
  .passthrough();

const RawDemoSchema = z
  .union([z.string(), z.object({}).passthrough(), z.null()])
  .optional();

export const RawPatternSchema = z
  .object({
    id: z.union([z.string(), z.number()]),
    title: z.string(),
    description: z.string(),
    category: z.string(),
    appliesTo: z.array(z.string()),
    strategyId: z.string().optional(),
    combinesWith: z.array(z.string()).optional(),
    questions: z.array(RawPatternQuestionSchema),
    kmnFragment: z.string(),
    // Authored YAML uses explicit `null` to mark "no touch/reorder fragment";
    // accept null (not just undefined) so those patterns load. toPattern()
    // coerces null -> omitted, since Pattern types these as `?: string`.
    touchLayoutFragment: z.string().nullish(),
    reorderRules: z.string().nullish(),
    tests: z.array(RawTestVectorSchema),
    validatedForFamilies: z.array(z.string()),
    sourceKeyboards: z.array(z.string()),
    reviewedBy: z.union([z.string(), z.number()]),
    reviewDate: z.union([z.string(), z.number()]),
    frequencyInCorpus: z.number().optional(),
    provenance: z.array(RawProvenanceEntrySchema).optional(),
    demo: RawDemoSchema,
    group_visibility: z.string().optional(),
    priority: z.number().optional(),
  })
  .passthrough();

export type RawPattern = z.infer<typeof RawPatternSchema>;

// Convenience alias for the provenance item type used in PatternInit.
type ProvenanceItem = { keyboard: string; rule?: string; notes?: string };

/**
 * Map a validated {@link RawPattern} to the contracts {@link Pattern} shape
 * by delegating to {@link makePattern}, which handles all optional-field
 * spreading internally (satisfying `exactOptionalPropertyTypes`).
 *
 * Each optional field is hoisted into a typed local before being passed so
 * that `exactOptionalPropertyTypes` sees a narrowed non-undefined value
 * rather than `T | undefined`.
 *
 * Single source of truth for RawPattern -> Pattern normalisation, imported
 * by both the engine's node loader (`engine/src/pattern-library/loader.ts`)
 * and the studio's browser loader (`studio/src/lib/browserPatternLibrary.ts`)
 * so the two environments cannot silently diverge on how a YAML pattern
 * becomes a `Pattern`. This function has no `node:fs`/Vite dependency, so
 * importing it into the browser bundle is safe.
 */
export function toPattern(data: RawPattern): Pattern {
  // Required fields — always present after schema validation.
  const base = {
    id: String(data.id),
    title: String(data.title),
    description: String(data.description),
    category: data.category as PatternCategory,
    appliesTo: data.appliesTo,
    questions: data.questions as Parameters<typeof makePattern>[0]["questions"],
    kmnFragment: data.kmnFragment,
    tests: data.tests as Parameters<typeof makePattern>[0]["tests"],
    validatedForFamilies: data.validatedForFamilies,
    sourceKeyboards: data.sourceKeyboards,
    reviewedBy: String(data.reviewedBy),
    reviewDate: String(data.reviewDate),
  };

  // Optional fields — each narrowed to its non-undefined type so the spread
  // satisfies exactOptionalPropertyTypes on PatternInit.
  const strategyId = data.strategyId as StrategyId | undefined;
  const combinesWith = data.combinesWith as StrategyId[] | undefined;
  const provenance = data.provenance as ProvenanceItem[] | undefined;
  const demo = data.demo as string | DemoObject | null | undefined;

  return makePattern({
    ...base,
    ...(strategyId !== undefined ? { strategyId } : {}),
    ...(combinesWith !== undefined ? { combinesWith } : {}),
    // null (authored "no fragment") and undefined both coerce to omitted —
    // Pattern types these as `?: string`, so only a real string is forwarded.
    ...(typeof data.touchLayoutFragment === "string"
      ? { touchLayoutFragment: data.touchLayoutFragment }
      : {}),
    ...(typeof data.reorderRules === "string" ? { reorderRules: data.reorderRules } : {}),
    ...(data.frequencyInCorpus !== undefined
      ? { frequencyInCorpus: data.frequencyInCorpus }
      : {}),
    ...(provenance !== undefined ? { provenance } : {}),
    ...(demo !== undefined ? { demo } : {}),
    ...(data.group_visibility !== undefined
      ? { group_visibility: data.group_visibility }
      : {}),
    ...(data.priority !== undefined ? { priority: data.priority } : {}),
  });
}

// ---------------------------------------------------------------------------
// ConfirmedAlphabet + PlacementWorklist (spec 071 marks question series).
// Mirrors of the additive contract types in confirmedAlphabet.ts — the
// three-store alphabet model and the mechanism-gallery handoff. Validated at
// the session/phase-result boundaries where the stores are persisted.
// ---------------------------------------------------------------------------

export const DeclaredRoleSchema = z.enum(["letter", "mark"]);

export const AttestedStackSchema = z.object({
  base: z.string().min(1),
  // Order-preserving: closest-to-base first; at least one mark per stack.
  marks: z.array(z.string().min(1)).min(1),
  // Pair-level provenance (#1784): only text-sample evidence is recorded
  // explicitly; absent = attested by non-text means.
  source: z.enum(["text"]).optional(),
});

export const ConfirmedAlphabetSchema = z.object({
  bases: z.array(z.string().min(1)),
  marks: z.array(z.string().min(1)),
  attestedStacks: z.array(AttestedStackSchema),
  declaredRoles: z.record(z.string(), DeclaredRoleSchema),
});

export const AttachmentStateSchema = z.enum(["attested", "plausible-accepted", "blocked"]);

export const MarkInputOrderSchema = z.enum(["prefix", "postfix"]);

export const MarkUnitSchema = z.object({
  mark: z.string().min(1),
  inputOrder: MarkInputOrderSchema,
});

export const BlockedCombinationSchema = z.object({
  base: z.string().min(1),
  mark: z.string().min(1),
});

export const PlacementWorklistSchema = z.object({
  ownLetterUnits: z.array(z.string()),
  markUnits: z.array(MarkUnitSchema),
  blockedCombinations: z.array(BlockedCombinationSchema),
  allowedContexts: z.record(z.string(), z.array(z.string())).optional(),
  bareMarkAllowed: z.record(z.string(), z.boolean()).optional(),
});

// The S4 whole-keyboard output-form decision (spec 071). Carried on
// SurveyPhaseResult/SurveySession as `marksOutputForm`.
export const OutputFormSchema = z.enum(["ready-made", "base-plus-mark"]);

// The S4 backspace decision (issue #2302; spec 071 amendment 2026-10-19):
// its own axis alongside the output form. Carried on
// SurveyPhaseResult/SurveySession as `marksBackspace`.
export const BackspaceBehaviourSchema = z.enum(["peel", "whole-stack"]);

// The context-tolerance station's decision (spec 078). Carried on
// SurveyPhaseResult/SurveySession as `marksContextTolerance`.
export const MarksContextToleranceDecisionSchema = z.object({
  decision: z.enum(["accept", "partial", "decline"]),
  acceptedSiteIds: z.array(z.string()),
  proposedSiteIds: z.array(z.string()),
  fingerprint: z.string(),
  appliedFingerprint: z.string().optional(),
  // Spec 106 FR-060: how the decision was reached. Absent pre-US6.
  origin: z.enum(["default", "asked"]).optional(),
});

// The single authoritative key-budget determination (spec 052, keyBudget.ts).
// The band ids are the PROGRAMMATIC form — axis A7's display strings are a
// projection of these, never the other way round.
export const KeyBudgetBandSchema = z.enum(["many", "ralt-only", "fully-booked"]);

export const KeyBudgetSchema = z.object({
  band: KeyBudgetBandSchema,
  spareKeys: z.number().int().min(0),
  notes: z.string(),
  planes: z.object({
    shiftBound: z.number().int().min(0),
    altgrBound: z.number().int().min(0),
    stockKeys: z.number().int().min(0),
  }),
});

// ---------------------------------------------------------------------------
// Decision record (specs/053-decision-audit) — the append-only per-keyboard
// audit. These mirror decisionRecord.ts; the guards at the bottom of this file
// pin them to it.
//
// The record is read back from two untrusted-ish boundaries — a persisted draft
// written by an older build, and a `.studio/decision-record.json` inside a
// downloaded package — so its runtime schema is not decoration: it is what lets
// `parseDecisionRecord` drop the entries that do not validate and keep the ones
// that do, instead of failing the whole read (contract §5, SC-009).
// ---------------------------------------------------------------------------

export const DecisionEventKindSchema = z.enum(["survey-answer", "editor-action"]);

export const DecisionAgencySchema = z.enum(["base-derived", "tool-proposed", "hand-set"]);

export const DecisionProposalSourceSchema = z.enum([
  "langtags", "cldr", "corpus", "axis-fill", "base", "identity", "region", "derived-from-axis",
  "analysis",
]);

export const DecisionProvenanceSchema = z.object({
  agency: DecisionAgencySchema,
  source: DecisionProposalSourceSchema.optional(),
  // The tool's offer, kept when the author overrode it (spec 078).
  proposed: z.object({
    value: z.string(),
    siteIds: z.array(z.string()).optional(),
  }).optional(),
});

export const EditorActionTypeSchema = z.enum(["gallery_edit", "mechanism_edit", "touch_edit"]);

// `.optional()`, never `.default(0)` — a default would re-introduce, at the
// record boundary, exactly the "unmeasured reads as zero" coercion FR-005a
// forbids (specs/055-legible-decision-trail research D-06). Absent = not
// measured; present `0` = measured, unchanged.
export const EditorActionSummarySchema = z.object({
  keysRemoved: z.number().int().min(0).optional(),
  keysAdded: z.number().int().min(0).optional(),
  mechanismsAssigned: z.number().int().min(0).optional(),
  touchKeysAffected: z.number().int().min(0).optional(),
  sample: z.array(z.string()),
  sampleTruncated: z.boolean(),
});

export const DiffHunkSchema = z.object({
  oldStart: z.number().int().min(0),
  oldLines: z.number().int().min(0),
  newStart: z.number().int().min(0),
  newLines: z.number().int().min(0),
  lines: z.array(z.string()),
});

export const DecisionFileChangeSchema = z.object({
  path: z.string().min(1),
  hunks: z.array(DiffHunkSchema),
  magnitude: z.object({
    added: z.number().int().min(0),
    removed: z.number().int().min(0),
  }),
});

export const DecisionImpactSchema = z.discriminatedUnion("state", [
  z.object({
    state: z.literal("captured"),
    // Non-empty (contract §3): zero changed files is the separate
    // `{ state: "none" }` variant, never an empty capture.
    files: z.array(DecisionFileChangeSchema).min(1),
    magnitude: z.object({
      added: z.number().int().min(0),
      removed: z.number().int().min(0),
    }),
    sharedWith: z.array(z.string().min(1)).optional(),
  }),
  z.object({ state: z.literal("none") }),
  z.object({
    state: z.literal("unavailable"),
    // Mirrors ImpactUnavailableReason. `no-working-copy-yet` is spec 059 FR-012:
    // a decision recorded before instantiation, whose effect is not yet
    // resolvable rather than permanently unavailable.
    reason: z.enum([
      "lock-gate-dependency",
      "no-rederivable-write-path",
      "no-working-copy-yet",
    ]),
  }),
]);

// The survey-answer payload is enumerated per `answerType` rather than typed as
// one loose `value`, so the value discipline the contract derives from
// SurveyAnswer is enforced at runtime too: a `boolean` question carrying a
// string is a validation failure here, not a surprise downstream.
const SURVEY_ANSWER_BASE = { kind: z.literal("survey-answer"), questionId: z.string().min(1) };

export const StartContributionSchema = z.object({
  kind: z.literal("base-contribution"),
  startId: z.string().min(1),
  baseDisplayName: z.string().min(1),
  // Absent = could not be measured; `0` is reserved for a genuinely empty
  // starting layout (specs/055-legible-decision-trail data-model.md §3).
  startingKeyCount: z.number().int().min(0).optional(),
  derivedAxes: z.array(z.string()),
  inheritedMetadata: z.array(z.object({ field: z.string(), value: z.string() })),
  instantiationMode: z.enum(["new-from-base", "adapt-existing"]),
});

// Any JSON value (spec 090 US5, D-090-48): a `decision` payload's `value` is
// the providing module's own value type, and the record validates only that
// it is JSON — never a per-module shape (see JsonValue in decisionRecord.ts).
// Recursive via z.lazy; the explicit ZodType annotation is what keeps the
// inferred type the contract's JsonValue rather than `unknown`.
export const JsonValueSchema: z.ZodType<JsonValue> = z.lazy(() =>
  z.union([
    z.string(),
    z.number(),
    z.boolean(),
    z.null(),
    z.array(JsonValueSchema),
    z.record(z.string(), JsonValueSchema),
  ]),
);

export const DecisionPayloadSchema = z.union([
  z.object({ ...SURVEY_ANSWER_BASE, answerType: z.literal("char-list"), value: z.array(z.string()) }),
  z.object({ ...SURVEY_ANSWER_BASE, answerType: z.literal("boolean"), value: z.boolean() }),
  z.object({ ...SURVEY_ANSWER_BASE, answerType: z.literal("char-single"), value: z.string() }),
  z.object({ ...SURVEY_ANSWER_BASE, answerType: z.literal("key-name"), value: z.string() }),
  z.object({ ...SURVEY_ANSWER_BASE, answerType: z.literal("store-content"), value: z.string() }),
  z.object({ ...SURVEY_ANSWER_BASE, answerType: z.literal("select"), value: z.string() }),
  z.object({ ...SURVEY_ANSWER_BASE, answerType: z.literal("text"), value: z.string() }),
  z.object({
    kind: z.literal("editor-action"),
    actionType: EditorActionTypeSchema,
    summary: EditorActionSummarySchema,
  }),
  StartContributionSchema,
  z.object({
    kind: z.literal("decision"),
    decisionId: z.string().min(1),
    value: JsonValueSchema,
    // Bounded at the same literal the recording host truncates to
    // (DECISION_SUMMARY_LIMIT in decisionRecord.ts): one clause, never a
    // rendering of the value.
    summary: z.string().min(1).max(DECISION_SUMMARY_LIMIT),
    disposition: z.literal("seed-derivation-failed").optional(),
    dispositionErrorClass: z.string().min(1).max(100).optional(),
  }),
]);

export const DecisionEntrySchema = z.object({
  entryId: z.string().min(1),
  stepId: z.string().min(1),
  payload: DecisionPayloadSchema,
  provenance: DecisionProvenanceSchema,
  recordedAt: z.number().int().min(0),
  supersedes: z.string().min(1).nullable(),
  // Absent = never captured; null = captured then shed. Both are legal reads,
  // and the trail says different things about them — so the schema must admit
  // both rather than collapsing them.
  impact: DecisionImpactSchema.nullable().optional(),
});

export const DecisionRecordSchema = z.object({
  format: z.literal(DECISION_RECORD_FORMAT),
  version: z.number().int().min(1),
  keyboardId: z.string().min(1).nullable(),
  entries: z.array(DecisionEntrySchema),
  truncated: z.object({ shedCount: z.number().int().min(0) }).nullable(),
});

// ---------------------------------------------------------------------------
// HelpDocsAnswers (spec 061) — the author-supplied side of a keyboard's shipped
// documentation, mirroring help-docs.ts.
// ---------------------------------------------------------------------------

export const HelpDocsAnswersSchema = z.object({
  description: z.string(),
  usageTips: z.array(z.string()),
  credits: z.string().optional(),
  contactInfo: z.string().optional(),
  projectHomeUrl: z.string().optional(),
  projectHelpUrl: z.string().optional(),
  docLanguage: z.enum(["english", "target", "bilingual"]).optional(),
  docLanguageTags: z.array(z.string().min(1)).min(1).max(2).optional(),
  designRationale: z.string().optional(),
  fontGuidance: z.string().optional(),
  canonicalOrder: z.string().optional(),
  scriptGlossary: z.string().optional(),
  exampleWords: z.string().optional(),
  scopeVariety: z.string().optional(),
  provenanceBasis: z.string().optional(),
  troubleshooting: z.string().optional(),
  knownLimitations: z.string().optional(),
  relatedKeyboards: z.string().optional(),
  furtherReading: z.string().optional(),
});

// ---------------------------------------------------------------------------
// Documentation completeness (spec 080) — mirrors doc-members.ts.
// ---------------------------------------------------------------------------

export const DocMemberIdSchema = z.enum([
  "readme-md",
  "history-md",
  "license-md",
  "readme-htm",
  "welcome-htm",
  "help-php",
]);

export const DocSourceTierSchema = z.enum(["derived", "inherited", "authored"]);

export const DocMemberStateSchema = z.object({
  member: DocMemberIdSchema,
  path: z.string(),
  tier: DocSourceTierSchema,
  placeholder: z.boolean(),
  fillStepId: z.string(),
  warnings: z.array(z.string()),
});

export const StartDocumentationProfileSchema = z.object({
  level: z.enum(["none", "minimal", "full", "unknown"]),
  members: z.array(DocMemberIdSchema),
  welcomeConvention: z.enum(["folder", "flat", "absent"]),
  welcomeImages: z.array(z.string()),
  hasUsableDescription: z.boolean(),
});

export const HistoryEntryStateSchema = z.object({
  status: z.enum(["proposed", "confirmed", "edited", "dismissed"]),
  proposal: z.object({
    version: z.string(),
    dateIso: z.string(),
    bullets: z.array(z.string()),
  }),
  editedBullets: z.array(z.string()).nullable(),
});

export const LayoutChartFileSchema = z.object({
  filename: z.string(),
  platform: z.enum(["desktop", "phone", "tablet"]),
  layerId: z.string(),
  svg: z.string(),
});

export const ChartPreferenceSchema = z.enum(["keep-base-images", "regenerate"]);

export const DocFixProposalStateSchema = z.enum(["accepted", "declined"]);

export const DocFixProposalsSchema = z.object({
  pagename: DocFixProposalStateSchema.optional(),
  bodySync: z.enum(["welcome", "help", "declined"]).optional(),
  imageWidth: DocFixProposalStateSchema.optional(),
});

export const DocLintInputSchema = z.object({
  keyboardId: z.string(),
  keyboardVersion: z.string(),
  targets: z.array(z.string()),
  layerIds: z.array(z.string()),
  displayName: z.string(),
  copyrightHolders: z.object({
    license: z.string().optional(),
    kmn: z.string().optional(),
    kps: z.string().optional(),
    readme: z.string().optional(),
    history: z.string().optional(),
  }),
  // zod 4: `z.record` over an enum key is exhaustive; the contract is Partial.
  members: z.partialRecord(DocMemberIdSchema, z.string()),
  deletedFilenames: z.array(z.string()),
  startHistoryMdText: z.string().optional(),
});

// ---------------------------------------------------------------------------
// IRRule ownership (spec 076 FR-002) — the additive optional ownership slice
// of IRRule. `ownedByBehaviour` is a sibling of the existing `ownedByPattern`,
// not a replacement (a discriminated union would be a breaking IR change); the
// two markers are mutually exclusive on one rule, enforced by the refinement
// below. Deliberately scoped to the ownership slice rather than the whole
// rule: the full rule surface is validated structurally elsewhere, and this
// schema's job is the ownership contract + its drift guard.
// ---------------------------------------------------------------------------

export const IRRuleOwnershipSchema = z
  .object({
    ownedByPattern: z.string().optional(),
    ownedByBehaviour: z.string().optional(),
  })
  .refine((data) => data.ownedByPattern === undefined || data.ownedByBehaviour === undefined, {
    message:
      "IRRule MUST NOT carry both ownedByPattern and ownedByBehaviour: the two ownership markers are mutually exclusive (spec 076 FR-002).",
    path: ["ownedByBehaviour"],
  });

// ---------------------------------------------------------------------------
// Layout-tab edits (spec 117, contracts/layout-ops.md) — layoutOps.ts and
// kmnEdits.ts mirrors. The `kmn-edits` decision persists with the decision set,
// so a value this build writes must be one it can read back.
// ---------------------------------------------------------------------------

export const ModifierTokenSchema = z.enum([
  "SHIFT",
  "CAPS",
  "NCAPS",
  "ALT",
  "RALT",
  "LALT",
  "CTRL",
  "RCTRL",
  "LCTRL",
]);

const LayerComboSchema = z.array(ModifierTokenSchema);

const LayoutContextElementSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("text"), text: z.string().min(1) }),
  z.object({ kind: z.literal("deadkey"), deadkeyId: z.string().min(1) }),
]);

const LayoutNulSchema = z.object({ kind: z.literal("nul") });

export const LayoutOutputSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("text"), text: z.string().min(1) }),
  z.object({ kind: z.literal("deadkey"), deadkeyId: z.string().min(1) }),
  LayoutNulSchema,
]);

const LayoutContextSchema = z.array(LayoutContextElementSchema);

const LayoutBecomesSchema = z.union([z.array(LayoutContextElementSchema), LayoutNulSchema]);

const layoutOpBase = {
  seq: z.number().int().nonnegative(),
  at: z.number(),
  vkey: z.string().min(1),
  layer: LayerComboSchema,
};

export const LayoutOperationSchema = z.discriminatedUnion("op", [
  z.object({ ...layoutOpBase, op: z.literal("set-key"), output: LayoutOutputSchema }),
  z.object({ ...layoutOpBase, op: z.literal("clear-key") }),
  z.object({
    ...layoutOpBase,
    op: z.literal("set-row"),
    context: LayoutContextSchema,
    becomes: LayoutBecomesSchema,
  }),
  z.object({ ...layoutOpBase, op: z.literal("remove-row"), context: LayoutContextSchema }),
  z.object({ ...layoutOpBase, op: z.literal("decline-case-partner"), partner: z.string().min(1) }),
]);

// ---------------------------------------------------------------------------
// Code-tab edits (spec 117 US8, contracts/code-edits.md). IR nodes and stores
// are persisted whole; their shapes are owned by the codec and written only by
// this build, so they are checked structurally (an object with the fields every
// consumer reads) rather than field by field.
// ---------------------------------------------------------------------------

const IRNodeSchema = z.custom<IRNode>(
  (v) =>
    typeof v === "object" &&
    v !== null &&
    typeof (v as { nodeId?: unknown }).nodeId === "string" &&
    ("context" in v || "sourceText" in v || "anchor" in v),
  "expected an IR rule, comment, or raw fragment",
);

const StoreValueSchema = z.custom<StoreValue>(
  (v) =>
    typeof v === "object" &&
    v !== null &&
    typeof (v as { name?: unknown }).name === "string" &&
    Array.isArray((v as { items?: unknown }).items) &&
    typeof (v as { isSystem?: unknown }).isSystem === "boolean",
  "expected a store value",
);

const IRGroupSchema = z.custom<IRGroup>(
  (v) =>
    typeof v === "object" &&
    v !== null &&
    typeof (v as { name?: unknown }).name === "string" &&
    Array.isArray((v as { rules?: unknown }).rules),
  "expected a group",
);

const IRBeginSchema = z.object({ encoding: z.enum(["Unicode", "ANSI"]), main: z.string() });

const IRHeaderPatchSchema = z.object({
  name: z.string().optional(),
  bcp47: z.array(z.string()).optional(),
  copyright: z.string().optional(),
  version: z.string().optional(),
  targets: z.array(z.string()).optional(),
  storeDirectives: z.array(z.string()).optional(),
});

const ContentAnchorSchema = z.object({
  container: z.discriminatedUnion("kind", [
    z.object({ kind: z.literal("group"), name: z.string(), usingKeys: z.boolean() }),
    z.object({ kind: z.literal("raw") }),
  ]),
  text: z.string(),
  prev: z.string().optional(),
  next: z.string().optional(),
  keystroke: z.object({ vkey: z.string(), modifiers: z.array(z.string()) }).optional(),
});

export const IRChangeSchema = z.discriminatedUnion("change", [
  z.object({ change: z.literal("insert"), at: ContentAnchorSchema, node: IRNodeSchema }),
  z.object({ change: z.literal("remove"), at: ContentAnchorSchema, old: IRNodeSchema }),
  z.object({ change: z.literal("replace"), at: ContentAnchorSchema, old: IRNodeSchema, node: IRNodeSchema }),
  z.object({
    change: z.literal("set-store"),
    name: z.string(),
    value: StoreValueSchema,
    previous: StoreValueSchema.optional(),
    after: z.string().optional(),
  }),
  z.object({
    change: z.literal("remove-store"),
    name: z.string(),
    previous: StoreValueSchema,
    after: z.string().optional(),
  }),
  z.object({ change: z.literal("add-group"), group: IRGroupSchema, after: z.string().optional() }),
  z.object({ change: z.literal("remove-group"), previous: IRGroupSchema, after: z.string().optional() }),
  z.object({ change: z.literal("set-begin"), begin: IRBeginSchema, previous: IRBeginSchema }),
  z.object({ change: z.literal("set-header"), header: IRHeaderPatchSchema, previous: IRHeaderPatchSchema }),
]);

const OwnerRefSchema = z.object({
  change: z.number().int().nonnegative(),
  owner: z.enum(["deadkeys", "rules-step", "layout-tab", "code-tab", "identity", "assign-tab", "another-step"]),
  step: z.enum(["mark-guards", "context-tolerance", "caps", "touch-form"]).optional(),
});

const entryBase = { seq: z.number().int().nonnegative(), at: z.number() };

export const CodeEditSchema = z.object({
  ...entryBase,
  op: z.literal("code-apply"),
  changes: z.array(IRChangeSchema),
  overrides: z.array(OwnerRefSchema),
});

export const ReviewKeptSchema = z.object({
  ...entryBase,
  op: z.literal("review-kept"),
  target: z.number().int().nonnegative(),
});

export const KmnEditSchema = z.union([LayoutOperationSchema, CodeEditSchema, ReviewKeptSchema]);

export const KmnEditsValueSchema = z
  .object({ entries: z.array(KmnEditSchema) })
  .superRefine((value, ctx) => {
    for (let i = 1; i < value.entries.length; i++) {
      if (value.entries[i]!.seq <= value.entries[i - 1]!.seq) {
        ctx.addIssue({
          code: "custom",
          message: "kmn-edits entries MUST have strictly increasing seq (spec 117, contracts/layout-ops.md).",
          path: ["entries", i, "seq"],
        });
      }
    }
  });

// ---------------------------------------------------------------------------
// KMN IR element unions (spec 116). Mirrors of StoreItem / ContextElement /
// OutputElement, pinned in BOTH directions by the drift guards at the bottom of
// this file: the schema's inferred type must be assignable to the contract union
// and the union back to the schema's, so a kind added to the contract without a
// schema member (or the reverse) fails the build.
// ---------------------------------------------------------------------------

export const StoreItemSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("char"), value: z.string() }),
  z.object({ kind: z.literal("vkey"), name: z.string() }),
  z.object({ kind: z.literal("deadkey"), id: z.number() }),
  z.object({ kind: z.literal("namedDeadkey"), name: z.string() }),
  z.object({ kind: z.literal("any") }),
  z.object({ kind: z.literal("outs"), storeRef: z.string() }),
  z.object({ kind: z.literal("raw"), text: z.string() }),
]);

export const ContextElementSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("char"), value: z.string() }),
  z.object({ kind: z.literal("vkey"), name: z.string(), modifiers: z.array(z.string()) }),
  z.object({ kind: z.literal("deadkey"), id: z.number() }),
  z.object({ kind: z.literal("namedDeadkey"), name: z.string() }),
  z.object({ kind: z.literal("any"), storeRef: z.string() }),
  z.object({ kind: z.literal("notany"), storeRef: z.string() }),
  z.object({ kind: z.literal("context"), offset: z.number() }),
  z.object({ kind: z.literal("index"), storeRef: z.string(), offset: z.number() }),
  z.object({ kind: z.literal("baselayout"), value: z.string() }),
  z.object({ kind: z.literal("if"), store: z.string(), value: z.string() }),
  z.object({ kind: z.literal("platform"), value: z.string() }),
  z.object({ kind: z.literal("raw"), text: z.string() }),
]);

// Self-recursive through `set.value`, so the schema carries an explicit annotation
// and the recursion goes through z.lazy. That annotation only checks the object
// literals ARE contract members; it cannot notice a contract kind the schema lacks,
// so the member list is kept apart and `_OutputElementKindsGuard` pins its kinds.
const outputElementOptions = [
  z.object({ kind: z.literal("char"), value: z.string() }),
  z.object({ kind: z.literal("deadkey"), id: z.number() }),
  z.object({ kind: z.literal("namedDeadkey"), name: z.string() }),
  z.object({ kind: z.literal("beep") }),
  z.object({ kind: z.literal("nul") }),
  z.object({ kind: z.literal("context"), offset: z.number() }),
  z.object({ kind: z.literal("index"), storeRef: z.string(), offset: z.number() }),
  z.object({ kind: z.literal("outs"), storeRef: z.string() }),
  z.object({ kind: z.literal("useGroup"), groupName: z.string() }),
  z.object({ kind: z.literal("layer"), value: z.string() }),
  z.object({
    kind: z.literal("set"),
    storeRef: z.string(),
    value: z.array(z.lazy((): z.ZodType<OutputElement> => OutputElementSchema)),
  }),
  z.object({ kind: z.literal("save"), storeRef: z.string() }),
  z.object({ kind: z.literal("reset"), storeRef: z.string() }),
  z.object({ kind: z.literal("call"), storeRef: z.string() }),
  z.object({ kind: z.literal("return") }),
  z.object({ kind: z.literal("raw"), text: z.string() }),
] as const;

export const OutputElementSchema: z.ZodType<OutputElement> = z.discriminatedUnion(
  "kind",
  outputElementOptions,
);

// ---------------------------------------------------------------------------
// Compile-time drift guards.
//
// Each canonical schema's inferred type must stay assignable to the locked
// interface it mirrors. If a field is added, removed, or retyped on the
// interface without the schema being updated to match, the corresponding alias
// resolves to `Expect<false>` and fails the build.
//
// DeepStripUndefined (utils/schemaGuards) bridges zod's `.optional()` (which infers `T | undefined`)
// to the contract's exactOptionalPropertyTypes `?:` form, so the guard reacts
// to real drift rather than to that representational difference. The reverse
// direction — that the schema is not *stricter* than real data — is covered at
// runtime by schemas.test.ts, which parses every fixture and data record.
// ---------------------------------------------------------------------------

type Equal<X, Y> =
  (<T>() => T extends X ? 1 : 2) extends <T>() => T extends Y ? 1 : 2 ? true : false;

// IRRule ownership (spec 076 FR-002). Unlike the AssignableTo guards below,
// this one pins the KEY SET: an `ownedBy*` field added to the IRRule interface
// without updating IRRuleOwnershipSchema (or vice versa) fails the build here.
// Key-set pinning is required because structural assignability ignores a
// missing `?:` member in both directions — the documented limit of the
// AssignableTo guards (see the TouchKeyIR note below). The runtime complement
// is the "ownership fields survive a parse" suite in schemas.test.ts.
type _IRRuleOwnershipKeysGuard = Expect<
  Equal<keyof z.infer<typeof IRRuleOwnershipSchema>, Extract<keyof IRRule, `ownedBy${string}`>>
>;

// These aliases are intentionally unused at the value level — their declaration
// is the assertion. A failure surfaces here as a constraint error on `Expect`.
// KMN IR element unions (spec 116): both directions, so a missing member on
// either side fails the build.
type _StoreItemGuard = Expect<AssignableTo<z.infer<typeof StoreItemSchema>, StoreItem>>;
type _StoreItemReverseGuard = Expect<AssignableTo<StoreItem, z.infer<typeof StoreItemSchema>>>;
type _ContextElementGuard = Expect<AssignableTo<z.infer<typeof ContextElementSchema>, ContextElement>>;
type _ContextElementReverseGuard = Expect<
  AssignableTo<ContextElement, z.infer<typeof ContextElementSchema>>
>;
type _OutputElementGuard = Expect<AssignableTo<z.infer<typeof OutputElementSchema>, OutputElement>>;
// OutputElementSchema is annotated (it is self-recursive), so its inferred type IS the
// contract type and the two guards above cannot see a missing member. Pin the kind set.
type _OutputElementKindsGuard = Expect<
  Equal<z.infer<(typeof outputElementOptions)[number]>["kind"], OutputElement["kind"]>
>;
type _PatternGuard = Expect<AssignableTo<z.infer<typeof PatternSchema>, Pattern>>;
type _PatternQuestionGuard = Expect<
  AssignableTo<z.infer<typeof PatternQuestionSchema>, PatternQuestion>
>;
type _TestVectorGuard = Expect<AssignableTo<z.infer<typeof TestVectorSchema>, TestVector>>;
type _DemoObjectGuard = Expect<AssignableTo<z.infer<typeof DemoObjectSchema>, DemoObject>>;
type _CriterionGuard = Expect<AssignableTo<z.infer<typeof CriterionSchema>, Criterion>>;
type _RemovalCapabilityGuard = Expect<AssignableTo<z.infer<typeof RemovalCapabilitySchema>, RemovalCapability>>;
// CarveDisposition. Provenance is informational but the union is
// closed, so pin all three members of the record.
type _CarveDispositionGuard = Expect<
  AssignableTo<z.infer<typeof CarveDispositionSchema>, CarveDisposition>
>;
type _CarveDispositionValueGuard = Expect<
  AssignableTo<z.infer<typeof CarveDispositionValueSchema>, CarveDispositionValue>
>;
type _CarveDispositionProvenanceGuard = Expect<
  AssignableTo<z.infer<typeof CarveDispositionProvenanceSchema>, CarveDispositionProvenance>
>;
type _FallbackPolicyGuard = Expect<
  AssignableTo<z.infer<typeof FallbackPolicySchema>, FallbackPolicy>
>;
type _FallbackPolicyReverseGuard = Expect<
  AssignableTo<FallbackPolicy, z.infer<typeof FallbackPolicySchema>>
>;
// AxisFill (spec §7.2). `axis`/`value` are validated loosely (see
// AxisFillSchema doc) so the guard only pins `source`, which is where real
// drift (a renamed/added fill-source literal) would occur.
type _AxisFillSourceGuard = Expect<
  AssignableTo<z.infer<typeof AxisFillSourceSchema>, AxisFillSource>
>;
type _AxisFillGuard = Expect<
  AssignableTo<Omit<z.infer<typeof AxisFillSchema>, "axis" | "value">, Omit<AxisFill, "axis" | "value">>
>;
type _ScaleGuard = Expect<AssignableTo<z.infer<typeof ScaleSchema>, Scale>>;
type _DiacriticBehaviorGuard = Expect<
  AssignableTo<z.infer<typeof DiacriticBehaviorSchema>, DiacriticBehavior>
>;
type _ScriptClassGuard = Expect<AssignableTo<z.infer<typeof ScriptClassSchema>, ScriptClass>>;
// The provenance enum schema and the TouchKeyProvenance contract union must
// stay in lockstep (spec-014 FR-008, Art. I drift guard). NonNullable strips
// the optional `?:` form so the guard compares the underlying union only.
type _TouchKeyProvenanceGuard = Expect<
  AssignableTo<z.infer<typeof TouchKeyProvenanceSchema>, NonNullable<TouchKeyProvenance>>
>;
// Touch IR schemas (spec-014 US3). `TouchKeyIRSchema` / `TouchLayoutIRSchema`
// carry an explicit `z.ZodType<LooseOptional<...>>` annotation (required for the
// self-recursive `z.lazy()`), so the PRIMARY drift guard is the annotation
// itself: a renamed/removed/retyped field makes the `z.object({...})` literal
// non-assignable to that ZodType and fails the build at the schema declaration
// (you cannot widen the annotation without also widening `LooseOptional<TouchKeyIR>`,
// which is pinned to the contract). These aliases pin the inferred OUTPUT back
// to the contract as belt-and-braces.
// ConfirmedAlphabet + PlacementWorklist (spec 071) — the three-store alphabet
// model and the gallery handoff must stay in lockstep with confirmedAlphabet.ts.
type _DeclaredRoleGuard = Expect<AssignableTo<z.infer<typeof DeclaredRoleSchema>, DeclaredRole>>;
type _AttestedStackGuard = Expect<AssignableTo<z.infer<typeof AttestedStackSchema>, AttestedStack>>;
type _ConfirmedAlphabetGuard = Expect<
  AssignableTo<z.infer<typeof ConfirmedAlphabetSchema>, ConfirmedAlphabet>
>;
type _AttachmentStateGuard = Expect<
  AssignableTo<z.infer<typeof AttachmentStateSchema>, AttachmentState>
>;
type _MarkUnitGuard = Expect<AssignableTo<z.infer<typeof MarkUnitSchema>, MarkUnit>>;
type _BlockedCombinationGuard = Expect<
  AssignableTo<z.infer<typeof BlockedCombinationSchema>, BlockedCombination>
>;
type _PlacementWorklistGuard = Expect<
  AssignableTo<z.infer<typeof PlacementWorklistSchema>, PlacementWorklist>
>;
type _OutputFormGuard = Expect<AssignableTo<z.infer<typeof OutputFormSchema>, OutputForm>>;
type _BackspaceBehaviourGuard = Expect<
  AssignableTo<z.infer<typeof BackspaceBehaviourSchema>, BackspaceBehaviour>
>;
type _MarksContextToleranceDecisionGuard = Expect<
  AssignableTo<z.infer<typeof MarksContextToleranceDecisionSchema>, MarksContextToleranceDecision>
>;
// KeyBudget (spec 052 FR-016) — the single key-budget determination. Its band
// set is load-bearing: the A7 projection is total and bijective on exactly
// these three members, so adding or renaming one without updating the schema
// (and the projection) would silently change which keyboards decision rule 10
// fires on.
type _KeyBudgetBandGuard = Expect<AssignableTo<z.infer<typeof KeyBudgetBandSchema>, KeyBudgetBand>>;
type _KeyBudgetGuard = Expect<AssignableTo<z.infer<typeof KeyBudgetSchema>, KeyBudget>>;
type _TouchKeyIRGuard = Expect<AssignableTo<z.infer<typeof TouchKeyIRSchema>, TouchKeyIR>>;
// LIMIT OF THE COMPILE-TIME GUARD, stated because it is not obvious and was
// verified empirically (spec 063 T008): for `TouchKeyIRSchema` specifically,
// NO compile-time alias here can catch an ADDITIVE optional field the schema
// omits. Two effects compound —
//   1. the explicit `z.ZodType<LooseOptional<TouchKeyIR>>` annotation the
//      self-recursive `z.lazy()` requires makes `z.infer<typeof
//      TouchKeyIRSchema>` resolve to the ANNOTATION, not to the `z.object({…})`
//      literal, so the literal's real key set is erased before any guard sees
//      it; and
//   2. structural assignability ignores a missing `?:` member in both
//      directions anyway, so even an un-annotated comparison would pass.
// Deleting `layer:` from the object literal above therefore typechecks clean
// while zod's default strip behaviour silently drops the field at every parse
// boundary. The guard for these fields is consequently a RUNTIME one — see the
// "additive optional fields survive a parse" suite in schemas.touch.test.ts,
// which is the assertion that fails if the schema and the interface drift apart.
// TouchLayoutIR is guarded on its `platforms` slice (the touch-key + provenance
// payload — the spec-014 durability target). `nodeIds` is intentionally not run
// through DeepStripUndefined: that helper rewrites the `[string, IRNodeRef]`
// tuple as an array and broadens the element union, a representational artifact
// unrelated to real drift. `nodeIds` is still validated structurally by
// `z.tuple([z.string(), IRNodeRefSchema])` in the schema and at runtime by the
// round-trip test.
type _TouchLayoutPlatformsGuard = Expect<
  AssignableTo<z.infer<typeof TouchLayoutIRSchema>["platforms"], TouchLayoutIR["platforms"]>
>;
// The KeyboardIR schema validates the touch surface precisely + passes the rest
// through; its inferred `touchLayout` output must stay assignable to the
// contract's `touchLayout` field (again on the platforms slice, same tuple
// caveat as above).
type _KeyboardIRTouchGuard = Expect<
  AssignableTo<
    NonNullable<z.infer<typeof KeyboardIRSchema>["touchLayout"]>["platforms"],
    TouchLayoutIR["platforms"]
  >
>;
// Facets (spec 048 FR-003/FR-004). `FacetValueSchema`'s inferred output must
// stay assignable to the `FacetValue` contract, and `KeyboardIRSchema`'s
// `facets`/`facetOverrides` fields must stay assignable to `KeyboardIR`'s.
type _FacetProvenanceGuard = Expect<
  AssignableTo<z.infer<typeof FacetProvenanceSchema>, FacetProvenance>
>;
type _FacetValueGuard = Expect<AssignableTo<z.infer<typeof FacetValueSchema>, FacetValue>>;
type _KeyboardIRFacetsGuard = Expect<
  AssignableTo<
    NonNullable<z.infer<typeof KeyboardIRSchema>["facets"]>,
    NonNullable<KeyboardIR["facets"]>
  >
>;
type _KeyboardIRFacetOverridesGuard = Expect<
  AssignableTo<
    NonNullable<z.infer<typeof KeyboardIRSchema>["facetOverrides"]>,
    NonNullable<KeyboardIR["facetOverrides"]>
  >
>;
// Decision record (specs/053-decision-audit). The record is BOTH persisted in a
// draft and shipped inside a downloaded package, so a schema that has drifted
// from the type would mean a record this build writes is one it cannot read
// back. The payload guard is the sharpest of these: it pins the enumerated
// per-`answerType` value shapes to the union `DecisionPayload` derives from
// `SurveyAnswer`, so a new `AnswerType` member cannot land with the schema
// silently admitting the wrong value type for it.
type _DecisionAgencyGuard = Expect<AssignableTo<z.infer<typeof DecisionAgencySchema>, DecisionAgency>>;
type _DecisionProposalSourceGuard = Expect<
  AssignableTo<z.infer<typeof DecisionProposalSourceSchema>, DecisionProposalSource>
>;
type _DecisionProvenanceGuard = Expect<
  AssignableTo<z.infer<typeof DecisionProvenanceSchema>, DecisionProvenance>
>;
type _EditorActionTypeGuard = Expect<
  AssignableTo<z.infer<typeof EditorActionTypeSchema>, EditorActionType>
>;
type _EditorActionSummaryGuard = Expect<
  AssignableTo<z.infer<typeof EditorActionSummarySchema>, EditorActionSummary>
>;
type _DiffHunkGuard = Expect<AssignableTo<z.infer<typeof DiffHunkSchema>, DiffHunk>>;
type _DecisionFileChangeGuard = Expect<
  AssignableTo<z.infer<typeof DecisionFileChangeSchema>, DecisionFileChange>
>;
type _DecisionImpactGuard = Expect<AssignableTo<z.infer<typeof DecisionImpactSchema>, DecisionImpact>>;
type _StartContributionGuard = Expect<
  AssignableTo<z.infer<typeof StartContributionSchema>, StartContribution>
>;
type _JsonValueGuard = Expect<AssignableTo<z.infer<typeof JsonValueSchema>, JsonValue>>;
type _DecisionPayloadGuard = Expect<AssignableTo<z.infer<typeof DecisionPayloadSchema>, DecisionPayload>>;
type _DecisionEntryGuard = Expect<AssignableTo<z.infer<typeof DecisionEntrySchema>, DecisionEntry>>;
type _DecisionRecordGuard = Expect<AssignableTo<z.infer<typeof DecisionRecordSchema>, DecisionRecord>>;
type _HelpDocsAnswersGuard = Expect<
  AssignableTo<z.infer<typeof HelpDocsAnswersSchema>, HelpDocsAnswers>
>;
// Documentation completeness (spec 080) — doc-members.ts mirrors.
type _DocMemberStateGuard = Expect<
  AssignableTo<z.infer<typeof DocMemberStateSchema>, DocMemberState>
>;
type _StartDocumentationProfileGuard = Expect<
  AssignableTo<z.infer<typeof StartDocumentationProfileSchema>, StartDocumentationProfile>
>;
type _HistoryEntryStateGuard = Expect<
  AssignableTo<z.infer<typeof HistoryEntryStateSchema>, HistoryEntryState>
>;
type _LayoutChartFileGuard = Expect<
  AssignableTo<z.infer<typeof LayoutChartFileSchema>, LayoutChartFile>
>;
type _ChartPreferenceGuard = Expect<
  AssignableTo<z.infer<typeof ChartPreferenceSchema>, ChartPreference>
>;
type _DocFixProposalsGuard = Expect<
  AssignableTo<z.infer<typeof DocFixProposalsSchema>, DocFixProposals>
>;
type _DocLintInputGuard = Expect<AssignableTo<z.infer<typeof DocLintInputSchema>, DocLintInput>>;
// Layout-tab edits (spec 117). The forward guards pin every field; the `op` /
// `kind` key-set guards catch a union member added to the type but not the
// schema (structural assignability cannot see a schema that is narrower).
type _ModifierTokenGuard = Expect<Equal<z.infer<typeof ModifierTokenSchema>, ModifierToken>>;
type _LayoutOutputGuard = Expect<AssignableTo<z.infer<typeof LayoutOutputSchema>, LayoutOutput>>;
type _LayoutOutputKindsGuard = Expect<
  Equal<z.infer<typeof LayoutOutputSchema>["kind"], LayoutOutput["kind"]>
>;
type _LayoutOperationGuard = Expect<
  AssignableTo<z.infer<typeof LayoutOperationSchema>, LayoutOperation>
>;
type _LayoutOperationOpsGuard = Expect<
  Equal<z.infer<typeof LayoutOperationSchema>["op"], LayoutOperation["op"]>
>;
type _KmnEditsValueGuard = Expect<AssignableTo<z.infer<typeof KmnEditsValueSchema>, KmnEditsValue>>;
// The entry union's key set: a `KmnEdit` arm added to the type but not the schema would be
// dropped at the draft-load boundary, so a saved Code-tab edit would not survive a reload.
type _KmnEditOpsGuard = Expect<Equal<z.infer<typeof KmnEditSchema>["op"], KmnEdit["op"]>>;
type _CodeEditGuard = Expect<AssignableTo<z.infer<typeof CodeEditSchema>, CodeEdit>>;
type _ReviewKeptGuard = Expect<AssignableTo<z.infer<typeof ReviewKeptSchema>, ReviewKept>>;
type _IRChangeGuard = Expect<AssignableTo<z.infer<typeof IRChangeSchema>, IRChange>>;
type _OwnerRefGuard = Expect<Equal<z.infer<typeof OwnerRefSchema>["owner"], OwnerRef["owner"]>>;
type _ContentAnchorKeystrokeGuard = Expect<
  Equal<NonNullable<z.infer<typeof ContentAnchorSchema>["keystroke"]>, NonNullable<ContentAnchor["keystroke"]>>
>;
type _IRChangeKindsGuard = Expect<Equal<z.infer<typeof IRChangeSchema>["change"], IRChange["change"]>>;
