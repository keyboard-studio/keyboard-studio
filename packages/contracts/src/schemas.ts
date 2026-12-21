import { z } from "zod";
import type { Pattern, PatternCategory, PatternQuestion, TestVector, DemoObject } from "./pattern";
import { makePattern } from "./pattern";
import type { Criterion } from "./criteria";
import type { RemovalCapability } from "./removalCapability";
import type { TouchKeyProvenance, TouchKeyIR, TouchLayoutIR } from "./keyboard-ir";
import type { AxisFill, AxisFillSource } from "./axisFill";
import type { Scale, ScriptClass } from "./axes";
import type { StrategyId } from "./strategy";
import { stripUndefined } from "./utils/charUtils";

const strings = z.array(z.string());
const optionalString = z.string().optional();
const optionalNumber = z.number().optional();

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
export const TouchKeyIRSchema: z.ZodType<LooseOptional<TouchKeyIR>> = z.lazy(() => {
  const subKey = TouchKeyIRSchema.optional();
  const subKeys = z.array(TouchKeyIRSchema).optional();
  return z.object({
    nodeId: z.string(),
    id: z.string(),
    text: optionalString,
    provenance: TouchKeyProvenanceSchema.optional().transform((p) => p ?? DEFAULT_TOUCH_PROVENANCE),
    hint: optionalString,
    output: optionalString,
    nextlayer: optionalString,
    sk: subKeys,
    flick: z
      .object({ n: subKey, s: subKey, e: subKey, w: subKey, ne: subKey, nw: subKey, se: subKey, sw: subKey })
      .optional(),
    multitap: subKeys,
    sp: optionalNumber,
    width: optionalNumber,
    pad: optionalNumber,
  });
});

export const TouchLayoutIRSchema = z.object({
  platforms: z.array(
    z.object({
      id: z.enum(["phone", "tablet", "desktop"]),
      font: optionalString,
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
  sample_keys: strings.nullable().optional(),
  sample_output: strings.nullable().optional(),
});

const QuestionOptionSchema = z.object({ value: z.string(), label: z.string() });

export const PatternQuestionSchema = z.object({
  id: z.string(),
  prompt: z.string(),
  answerType: AnswerTypeSchema,
  options: z.array(QuestionOptionSchema).optional(),
  default: optionalString,
  required: z.boolean().optional(),
});

export const TestVectorSchema = z.object({
  input: strings,
  expectedOutput: z.string(),
  description: optionalString,
});

const ProvenanceEntrySchema = z.object({
  keyboard: z.string(),
  rule: optionalString,
  notes: optionalString,
});

export const PatternSchema = z.object({
  id: z.string(),
  title: z.string(),
  description: z.string(),
  category: PatternCategorySchema,
  appliesTo: strings,
  strategyId: StrategyIdSchema.optional(),
  combinesWith: z.array(StrategyIdSchema).optional(),
  origin: z.enum(["survey", "imported", "recognized"]).optional(),
  ownedNodes: z.array(IRNodeRefSchema).optional(),
  authorModified: z.boolean().optional(),
  questions: z.array(PatternQuestionSchema),
  kmnFragment: z.string(),
  touchLayoutFragment: optionalString,
  reorderRules: optionalString,
  tests: z.array(TestVectorSchema),
  validatedForFamilies: strings,
  sourceKeyboards: strings,
  reviewedBy: z.string(),
  reviewDate: z.string(),
  frequencyInCorpus: optionalNumber,
  provenance: z.array(ProvenanceEntrySchema).optional(),
  demo: z.union([z.string(), DemoObjectSchema, z.null()]).optional(),
  group_visibility: optionalString,
  priority: optionalNumber,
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

const scalarText = z.union([z.string(), z.number()]);

// Shape of a pattern file as authored (YAML): lenient scalars, unknown keys kept. toPattern() normalises it.
export const RawPatternSchema = z
  .object({
    id: scalarText,
    title: z.string(),
    description: z.string(),
    category: z.string(),
    appliesTo: strings,
    strategyId: optionalString,
    combinesWith: strings.optional(),
    questions: z.array(
      z.object({
        id: z.string(),
        prompt: z.string(),
        answerType: z.string(),
        options: z.array(QuestionOptionSchema.passthrough()).optional(),
        default: optionalString,
        required: z.boolean().optional(),
      }),
    ),
    kmnFragment: z.string(),
    touchLayoutFragment: z.string().nullish(),
    reorderRules: z.string().nullish(),
    tests: z.array(TestVectorSchema),
    validatedForFamilies: strings,
    sourceKeyboards: strings,
    reviewedBy: scalarText,
    reviewDate: scalarText,
    frequencyInCorpus: optionalNumber,
    provenance: z.array(ProvenanceEntrySchema.passthrough()).optional(),
    demo: z.union([z.string(), z.object({}).passthrough(), z.null()]).optional(),
    group_visibility: optionalString,
    priority: optionalNumber,
  })
  .passthrough();

export type RawPattern = z.infer<typeof RawPatternSchema>;

// Result spreads into a literal as optional keys that satisfy exactOptionalPropertyTypes.
const defined = <T extends object>(obj: T) =>
  stripUndefined(obj) as unknown as { [K in keyof T]?: Exclude<T[K], undefined> };

export function toPattern(data: RawPattern): Pattern {
  const text = (value: string | null | undefined) => (typeof value === "string" ? value : undefined);
  return makePattern({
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
    ...defined({
      strategyId: data.strategyId as StrategyId | undefined,
      combinesWith: data.combinesWith as StrategyId[] | undefined,
      touchLayoutFragment: text(data.touchLayoutFragment),
      reorderRules: text(data.reorderRules),
      frequencyInCorpus: data.frequencyInCorpus,
      provenance: data.provenance as Pattern["provenance"],
      demo: data.demo as Pattern["demo"],
      group_visibility: data.group_visibility,
      priority: data.priority,
    }),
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
