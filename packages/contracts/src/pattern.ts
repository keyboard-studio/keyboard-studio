import type { StrategyId } from "./strategy";
import type { IRNodeRef } from "./keyboard-ir";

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

export interface Pattern {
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
  provenance?: Array<{
    keyboard: string;
    rule?: string;
    notes?: string;
  }>;
  demo?: string | DemoObject | null;
  group_visibility?: string;
  priority?: number;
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
  provenance?: Array<{
    keyboard: string;
    rule?: string;
    notes?: string;
  }>;
  demo?: string | DemoObject | null;
  group_visibility?: string;
  priority?: number;
};

// Result lists the required fields first, then the optional ones that are set.
export function makePattern(init: PatternInit): Pattern {
  // Reads a set field twice (test, then copy), as callers that pass accessors have always seen.
  const optional = <K extends keyof PatternInit>(key: K) =>
    (init[key] !== undefined ? { [key]: init[key] } : {}) as unknown as { [P in K]?: Exclude<PatternInit[P], undefined> };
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
    ...optional("strategyId"),
    ...optional("combinesWith"),
    ...optional("origin"),
    ...optional("ownedNodes"),
    ...optional("authorModified"),
    ...optional("touchLayoutFragment"),
    ...optional("reorderRules"),
    ...optional("frequencyInCorpus"),
    ...optional("provenance"),
    ...optional("demo"),
    ...optional("group_visibility"),
    ...optional("priority"),
  };
}
