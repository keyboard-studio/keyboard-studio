import { z } from "zod";
import type { Pattern, PatternCategory, PatternQuestion, TestVector, DemoObject } from "./pattern";
import { makePattern } from "./pattern";
import type { Criterion } from "./criteria";
import type { RemovalCapability } from "./removalCapability";
import type { TouchKeyProvenance, TouchKeyIR, TouchLayoutIR } from "./keyboard-ir";
import type { AxisFill, AxisFillSource } from "./axisFill";
import type { Scale, ScriptClass } from "./axes";
import type { StrategyId } from "./strategy";

export const StrategyIdSchema = z.enum([
  "S-01", "S-02", "S-03", "S-04", "S-05", "S-06", "S-07", "S-08", "S-09", "S-10", "S-11", "S-12", "S-13",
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

export const ScaleSchema = z.enum(["tiny", "small", "medium", "large", "massive"]);

export const ScriptClassSchema = z.enum(["alphabetic", "abugida", "abjad", "syllabary", "logographic"]);

export const AxisFillSourceSchema = z.enum(["script-class-prior", "import-derived"]);

export const AxisFillSchema = z.object({
  axis: z.string(),
  value: z.unknown(),
  source: AxisFillSourceSchema,
});

// Literals, not unions: a prior may only ever fill an axis with its unmarked value.
export const AxisPriorCellSchema = z.object({
  markInputOrder: z.literal("prefix").optional(),
  diacriticBehavior: z.literal("none"),
  multiMode: z.literal("single"),
  constraintEnforcement: z.literal("none"),
  remapPosture: z.literal("addition").optional(),
});

export const AxisPriorTableSchema = z.record(ScriptClassSchema, z.record(ScaleSchema, AxisPriorCellSchema));

export const TouchKeyProvenanceSchema = z.enum(["base-derived", "physical-suggested", "hand-set"]);

export const IRNodeRefSchema = z.object({
  kind: z.enum(["rule", "store", "group", "touchKey", "kvksKey", "comment", "raw"]),
  nodeId: z.string(),
});

export const DEFAULT_TOUCH_PROVENANCE: TouchKeyProvenance = "hand-set";

// T with every optional key turned into a required `X | undefined`, at all depths.
type LooseOptional<T> = T extends (infer U)[]
  ? LooseOptional<U>[]
  : T extends object
    ? {
        [K in keyof T]: Pick<T, K> extends Required<Pick<T, K>> ? LooseOptional<T[K]> : LooseOptional<T[K]> | undefined;
      }
    : T;

// Parsing always materialises `provenance`, defaulting to DEFAULT_TOUCH_PROVENANCE.
// Every key gets a schema object of its own, here and below: schema identity is observable.
export const TouchKeyIRSchema: z.ZodType<LooseOptional<TouchKeyIR>> = z.lazy(() =>
  z.object({
    nodeId: z.string(),
    id: z.string(),
    text: z.string().optional(),
    provenance: TouchKeyProvenanceSchema.optional().transform((p) => p ?? DEFAULT_TOUCH_PROVENANCE),
    hint: z.string().optional(),
    output: z.string().optional(),
    nextlayer: z.string().optional(),
    sk: z.array(TouchKeyIRSchema).optional(),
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
  }),
);

export const TouchLayoutIRSchema = z.object({
  platforms: z.array(
    z.object({
      id: z.enum(["phone", "tablet", "desktop"]),
      font: z.string().optional(),
      layers: z.array(
        z.object({
          id: z.string(),
          rows: z.array(z.object({ keys: z.array(TouchKeyIRSchema) })),
        }),
      ),
    }),
  ),
  nodeIds: z.array(z.tuple([z.string(), IRNodeRefSchema])),
});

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

// Only the fields the studio reads are checked; the rest of the IR passes through untouched.
export const KeyboardIRSchema = z
  .object({
    origin: z.enum(["scaffolded", "imported", "synthesized"]),
    touchLayout: TouchLayoutIRSchema.optional(),
  })
  .passthrough();

const criterionBase = {
  id: z.string(),
  section: z.string(),
  description: z.string(),
  principle: DiscusPrincipleSchema.optional(),
};

export const CriterionSchema = z.discriminatedUnion("band", [
  z.object({ ...criterionBase, band: z.literal("scaffolder-bake"), scaffolderRule: z.string() }),
  z.object({ ...criterionBase, band: z.literal("layer-c-enforce"), lintRuleId: z.string() }),
  z.object({ ...criterionBase, band: z.literal("yellow-survey"), surveyQuestionId: z.string() }),
  z.object({ ...criterionBase, band: z.literal("red-checklist"), preSubmitChecklistText: z.string() }),
]);

// The raw forms below are built from scratch, never derived from the strict schemas above.
const RawPatternQuestionSchema = z.object({
  id: z.string(),
  prompt: z.string(),
  answerType: z.string(),
  options: z.array(z.object({ value: z.string(), label: z.string() }).passthrough()).optional(),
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

const RawDemoSchema = z.union([z.string(), z.object({}).passthrough(), z.null()]).optional();

// Shape of a pattern file as authored (YAML): lenient scalars, unknown keys kept. toPattern() normalises it.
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

// Field reads happen in this order, and a set optional scalar is read twice (test, then copy).
export function toPattern(data: RawPattern): Pattern {
  const required = {
    id: String(data.id),
    title: String(data.title),
    description: String(data.description),
    category: data.category as PatternCategory,
    appliesTo: data.appliesTo,
    questions: data.questions as PatternQuestion[],
    kmnFragment: data.kmnFragment,
    tests: data.tests as TestVector[],
    validatedForFamilies: data.validatedForFamilies,
    sourceKeyboards: data.sourceKeyboards,
    reviewedBy: String(data.reviewedBy),
    reviewDate: String(data.reviewDate),
  };
  const strategyId = data.strategyId as StrategyId | undefined;
  const combinesWith = data.combinesWith as StrategyId[] | undefined;
  const provenance = data.provenance as Pattern["provenance"];
  const demo = data.demo as Pattern["demo"];
  return makePattern({
    ...required,
    ...(strategyId !== undefined ? { strategyId } : {}),
    ...(combinesWith !== undefined ? { combinesWith } : {}),
    ...(typeof data.touchLayoutFragment === "string" ? { touchLayoutFragment: data.touchLayoutFragment } : {}),
    ...(typeof data.reorderRules === "string" ? { reorderRules: data.reorderRules } : {}),
    ...(data.frequencyInCorpus !== undefined ? { frequencyInCorpus: data.frequencyInCorpus } : {}),
    ...(provenance !== undefined ? { provenance } : {}),
    ...(demo !== undefined ? { demo } : {}),
    ...(data.group_visibility !== undefined ? { group_visibility: data.group_visibility } : {}),
    ...(data.priority !== undefined ? { priority: data.priority } : {}),
  });
}

type DeepStripUndefined<T> = T extends (infer U)[]
  ? DeepStripUndefined<U>[]
  : T extends object
    ? { [K in keyof T]: DeepStripUndefined<Exclude<T[K], undefined>> }
    : T;
type Expect<T extends true> = T;
type AssignableTo<S, T> = [DeepStripUndefined<S>] extends [T] ? true : false;

// Compile-time drift guards: a schema that stops matching its contract type fails the build here.
type _DriftGuards = [
  Expect<AssignableTo<z.infer<typeof PatternSchema>, Pattern>>,
  Expect<AssignableTo<z.infer<typeof PatternQuestionSchema>, PatternQuestion>>,
  Expect<AssignableTo<z.infer<typeof TestVectorSchema>, TestVector>>,
  Expect<AssignableTo<z.infer<typeof DemoObjectSchema>, DemoObject>>,
  Expect<AssignableTo<z.infer<typeof CriterionSchema>, Criterion>>,
  Expect<AssignableTo<z.infer<typeof RemovalCapabilitySchema>, RemovalCapability>>,
  Expect<AssignableTo<z.infer<typeof AxisFillSourceSchema>, AxisFillSource>>,
  Expect<AssignableTo<Omit<z.infer<typeof AxisFillSchema>, "axis" | "value">, Omit<AxisFill, "axis" | "value">>>,
  Expect<AssignableTo<z.infer<typeof ScaleSchema>, Scale>>,
  Expect<AssignableTo<z.infer<typeof ScriptClassSchema>, ScriptClass>>,
  Expect<AssignableTo<z.infer<typeof TouchKeyProvenanceSchema>, NonNullable<TouchKeyProvenance>>>,
  Expect<AssignableTo<z.infer<typeof TouchKeyIRSchema>, TouchKeyIR>>,
  Expect<AssignableTo<z.infer<typeof TouchLayoutIRSchema>["platforms"], TouchLayoutIR["platforms"]>>,
  Expect<
    AssignableTo<NonNullable<z.infer<typeof KeyboardIRSchema>["touchLayout"]>["platforms"], TouchLayoutIR["platforms"]>
  >,
];
