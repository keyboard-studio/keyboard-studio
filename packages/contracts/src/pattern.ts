// Pattern schema: the Day-1 contract. THIS interface is canonical.
// Prose spec: specs/005-pattern-schema/spec.md (spec.md §5 is a stub pointer).
// Runtime mirror + data-file validation: ./schemas.ts (zod; bound to this file by compile-time
// drift guards: edit a field here and its schema there in the same change, or the build fails).

import type { StrategyId } from "./strategy";
import type { IRNodeRef } from "./keyboard-ir";

export interface DemoObject {
  filled_kmn?: string | null;
  touch_layout_fragment?: string | null;
  sample_keys?: string[] | null;
  sample_output?: string[] | null;
}

/**
 * The three spec §5 values (desktop, touch, reorder) are the engine's routing categories; the rest
 * are directory names of the content/patterns YAML tree that loader and gallery must accept.
 */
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
  | "key-name" // a virtual-key name (K_A, K_SEMICOLON, etc.)
  | "store-content" // a quoted store body string
  | "boolean"
  | "select" // one of `options`
  | "text"; // free-form plain-language answer (LLM maps to slot)

export interface PatternQuestion {
  /** Referenced by the kmnFragment placeholders. */
  id: string;
  prompt: string;
  answerType: AnswerType;
  options?: Array<{ value: string; label: string }>;
  /**
   * Static default; the live default may be derived per session with its own provenance, so
   * optional here is no licence to ask blank (spec §3c / §5 "Base-derived pre-fill").
   */
  default?: string;
  /**
   * Omitted means true: the validator blocks submission while the slot is empty. `false` lets the
   * fragment leave it empty if the result still passes Layer A validation (the "optional slot"
   * carve-out). Adjudicated mechanically, with no heuristic or LLM judgment.
   * @see spec.md §14 Decision 1
   */
  required?: boolean;
}

export interface TestVector {
  /** Keyman virtual-key strings: K_XXXX (named) or U_XXXX (uppercase hex, 4-6 digits). U+XXXX is not valid. */
  input: string[];
  expectedOutput: string;
  description?: string;
}

export interface Pattern {
  /** snake_case, globally unique. */
  id: string;
  title: string;
  description: string;
  category: PatternCategory;
  /** BCP47 script subtags or base-keyboard IDs the pattern is offered to; empty means everyone. */
  appliesTo: string[];
  /**
   * The strategy card (S-01..S-13, spec section 7.3) this pattern implements.
   * @see spec.md §5, §7.3
   */
  strategyId?: StrategyId;
  /**
   * Secondary cards it combines with: the "Combines well with" line of section 7.3 and the
   * "+ secondaries" output of the decision tree (section 7.2).
   * @see spec.md §5, §7.3
   */
  combinesWith?: StrategyId[];
  /**
   * Omitted means 'survey' (picked from the gallery). 'imported': opaque IR, not survey-editable
   * in v1. 'recognized': lifted from an imported IR by the pattern recognizer, survey-editable.
   * @see spec.md §5a — KeyboardIR; pending ratification at #232 joint session.
   */
  origin?: "survey" | "imported" | "recognized";
  /**
   * IR nodes a recognized Pattern owns: what the emitter overwrites on a slot edit and the carve
   * gallery suppresses.
   * @see spec.md §5a — IRNodeRef; pending ratification at #232 joint session.
   */
  ownedNodes?: IRNodeRef[];
  /**
   * The author edited slots of a recognized Pattern, so it is authoritative on re-emit.
   * @see spec.md §5a — recognized-then-edited semantics; ratified at #232.
   */
  authorModified?: boolean;
  questions: PatternQuestion[];
  /** KMN with {{slotId}} placeholders; valid KMN once the slots are filled. */
  kmnFragment: string;
  /** Partial keyman-touch-layout JSON, same placeholders. */
  touchLayoutFragment?: string;
  /** KMN reorder group fragment, same placeholders. */
  reorderRules?: string;
  /** Must pass the Layer A validator and the WASM oracle after slot substitution. */
  tests: TestVector[];
  validatedForFamilies: string[];
  /** From keymanapp/keyboards/release/. */
  sourceKeyboards: string[];
  reviewedBy: string;
  /** YYYY-MM-DD. */
  reviewDate: string;
  frequencyInCorpus?: number;

  // Content-layer fields of the YAML sources; the loader may strip them before engine use.
  provenance?: Array<{
    keyboard: string;
    rule?: string;
    notes?: string;
  }>;
  /** A string is the legacy single-string demo. */
  demo?: string | DemoObject | null;
  /** "all", or the group the pattern is restricted to. */
  group_visibility?: string;
  /** Lower = earlier in the gallery. */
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

const OPTIONAL_KEYS = [
  "strategyId",
  "combinesWith",
  "origin",
  "ownedNodes",
  "authorModified",
  "touchLayoutFragment",
  "reorderRules",
  "frequencyInCorpus",
  "provenance",
  "demo",
  "group_visibility",
  "priority",
] as const;

function copyDefined<T, K extends keyof T>(to: T, from: T, keys: readonly K[]): void {
  for (const key of keys) if (from[key] !== undefined) to[key] = from[key];
}

/** Copies the Pattern fields only, leaving out optional ones whose value is `undefined`. */
export function makePattern(init: PatternInit): Pattern {
  const {
    id, title, description, category, appliesTo, questions, kmnFragment, tests,
    validatedForFamilies, sourceKeyboards, reviewedBy, reviewDate,
  } = init;
  const pattern: Pattern = {
    id, title, description, category, appliesTo, questions, kmnFragment, tests,
    validatedForFamilies, sourceKeyboards, reviewedBy, reviewDate,
  };
  copyDefined<Pattern, (typeof OPTIONAL_KEYS)[number]>(pattern, init, OPTIONAL_KEYS);
  return pattern;
}
