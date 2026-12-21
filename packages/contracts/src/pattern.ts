import type { StrategyId } from "./strategy";
import type { IRNodeRef } from "./keyboard-ir";
import { stripUndefined } from "./utils/charUtils";

export interface DemoObject {
  filled_kmn?: string | null;
  touch_layout_fragment?: string | null;
  sample_keys?: string[] | null;
  sample_output?: string[] | null;
}

export type PatternCategory =
  | "desktop"
  | "touch"
  | "reorder"
  | "substitute"
  | "transliteration"
  | "ime"
  | "validation";

export type AnswerType =
  | "char-list"
  | "char-single"
  | "key-name"
  | "store-content"
  | "boolean"
  | "select"
  | "text";

export interface PatternQuestion {
  id: string;
  prompt: string;
  answerType: AnswerType;
  options?: Array<{ value: string; label: string }>;
  default?: string;
  required?: boolean;
}

export interface TestVector {
  input: string[];
  expectedOutput: string;
  description?: string;
}

export type PatternInit = {
  id: string;
  title: string;
  description: string;
  category: PatternCategory;
  appliesTo: string[];
  strategyId?: StrategyId;
  combinesWith?: StrategyId[];
  origin?: "survey" | "imported" | "recognized";
  ownedNodes?: IRNodeRef[];
  authorModified?: boolean;
  questions: PatternQuestion[];
  kmnFragment: string;
  touchLayoutFragment?: string;
  reorderRules?: string;
  tests: TestVector[];
  validatedForFamilies: string[];
  sourceKeyboards: string[];
  reviewedBy: string;
  reviewDate: string;
  frequencyInCorpus?: number;
  provenance?: Array<{ keyboard: string; rule?: string; notes?: string }>;
  demo?: string | DemoObject | null;
  group_visibility?: string;
  priority?: number;
};

export interface Pattern extends PatternInit {}

// Result spreads into a literal as optional keys that satisfy exactOptionalPropertyTypes.
const defined = <T extends object>(obj: T) =>
  stripUndefined(obj) as unknown as { [K in keyof T]?: Exclude<T[K], undefined> };

// Result lists the required fields first, then the optional ones that are set.
export function makePattern(init: PatternInit): Pattern {
  return {
    id: init.id,
    title: init.title,
    description: init.description,
    category: init.category,
    appliesTo: init.appliesTo,
    questions: init.questions,
    kmnFragment: init.kmnFragment,
    tests: init.tests,
    validatedForFamilies: init.validatedForFamilies,
    sourceKeyboards: init.sourceKeyboards,
    reviewedBy: init.reviewedBy,
    reviewDate: init.reviewDate,
    ...defined({
      strategyId: init.strategyId,
      combinesWith: init.combinesWith,
      origin: init.origin,
      ownedNodes: init.ownedNodes,
      authorModified: init.authorModified,
      touchLayoutFragment: init.touchLayoutFragment,
      reorderRules: init.reorderRules,
      frequencyInCorpus: init.frequencyInCorpus,
      provenance: init.provenance,
      demo: init.demo,
      group_visibility: init.group_visibility,
      priority: init.priority,
    }),
  };
}
