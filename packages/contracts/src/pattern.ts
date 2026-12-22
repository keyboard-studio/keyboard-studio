// Pattern schema: the Day-1 contract. THIS interface is canonical.
// Prose spec: specs/005-pattern-schema/spec.md (spec.md §5 is a stub pointer).
// Runtime mirror + data-file validation: ./schemas.ts (zod; bound to this file by compile-time
// drift guards: edit a field here and its schema there in the same change, or the build fails).

import type { StrategyId } from "./strategy";
import type { IRNodeRef } from "./keyboard-ir";

/** Structured demo object as stored in content YAML files. */
export interface DemoObject {
  filled_kmn?: string | null;
  touch_layout_fragment?: string | null;
  sample_keys?: string[] | null;
  sample_output?: string[] | null;
}

/**
 * Gallery categories a pattern can belong to. The three spec §5 values (desktop, touch, reorder)
 * are the engine-canonical routing categories; the rest (substitute, transliteration, ime,
 * validation) are the actual directory names of the content/patterns YAML tree and must be
 * accepted by the loader and the gallery.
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
  /** Stable identifier referenced in kmnFragment placeholders. */
  id: string;
  prompt: string;
  answerType: AnswerType;
  options?: Array<{ value: string; label: string }>;
  /**
   * Statically-known default. The live default may instead be derived per session (base, corpus,
   * axis fill, CLDR/identity) and carry its own provenance; optionality is a static-slot vs.
   * runtime-fill split, not licence to ask blank (spec §3c / §5 "Base-derived pre-fill").
   */
  default?: string;
  /**
   * Whether this slot must be filled before a Pattern can be applied. `true` (or omitted, the safe
   * default: every slot is required unless explicitly marked optional): the validator blocks
   * submission when the slot is empty post-substitution (spec §14 Decision 1). `false`: the
   * substituted fragment may leave it empty IF the result still passes Layer A validation (spec §14
   * Decision 1's explicit carve-out for the "optional slot"). Adjudicated mechanically; no
   * heuristic or LLM judgment is involved.
   * @see spec.md §14 Decision 1
   */
  required?: boolean;
}

export interface TestVector {
  /**
   * Key sequence to simulate. Each element must be a Keyman virtual-key string: K_XXXX (named
   * virtual key, e.g. "K_A", "K_QUOTE") or U_XXXX (Unicode virtual key, uppercase hex codepoint,
   * 4-6 digits, e.g. "U_0915"). U+XXXX (codepoint literal syntax) is NOT valid here; use U_XXXX.
   */
  input: string[];
  expectedOutput: string;
  description?: string;
}

export interface Pattern {
  /** Stable, snake_case, globally unique. Example: "latin_deadkey_acute". */
  id: string;
  title: string;
  description: string;
  category: PatternCategory;
  /**
   * Restricts which projects this pattern is offered to: BCP47 script subtags (e.g. "Deva",
   * "Arab") or base-keyboard IDs. An empty array means unrestricted (offered to all groups); a
   * non-empty one restricts it to the listed subtags or IDs.
   */
  appliesTo: string[];
  /**
   * The strategy card (S-01..S-13, spec section 7.3) this pattern implements. The strategy
   * selector uses it to map a decision-tree result to the pattern(s) the gallery should surface.
   * @see spec.md §5, §7.3
   */
  strategyId?: StrategyId;
  /**
   * Secondary strategy cards it commonly combines with (e.g. ["S-04"]): the "Combines well with"
   * line of section 7.3 and the "+ secondaries" output of the decision tree (section 7.2).
   * @see spec.md §5, §7.3
   */
  combinesWith?: StrategyId[];
  /**
   * Where this Pattern instance came from. Omitted means 'survey' (author picked it from the
   * gallery). 'imported': round-tripped as opaque IR, not survey-editable in v1 (rendered in the
   * carve gallery as a deletable card). 'recognized': the pattern recognizer lifted node clusters
   * from an imported IR into it; survey-editable via the {{slotId}} flow.
   * @see spec.md §5a — KeyboardIR; pending ratification at #232 joint session.
   */
  origin?: "survey" | "imported" | "recognized";
  /**
   * IR nodes a recognized Pattern owns (populated by the recognizer; empty/omitted for
   * origin='survey'). Back-references: the emitter overwrites them on a slot edit, and the carve
   * gallery suppresses those IR cards (already represented by the parent Pattern card).
   * @see spec.md §5a — IRNodeRef; pending ratification at #232 joint session.
   */
  ownedNodes?: IRNodeRef[];
  /**
   * The author manually edited slots of a recognized Pattern, so it is authoritative on re-emit.
   * Distinguishes an untouched recognized pattern (safe to re-derive on re-import) from an
   * overridden one. Default false/omitted; only meaningful when origin='recognized'.
   * @see spec.md §5a — recognized-then-edited semantics; ratified at #232.
   */
  authorModified?: boolean;
  questions: PatternQuestion[];
  /** KMN rule fragment with {{slotId}} placeholders; syntactically valid KMN once the slots are filled. May span multiple rule lines and store declarations. */
  kmnFragment: string;
  /** Partial keyman-touch-layout JSON, same placeholders. Present for touch-category patterns and desktop patterns that imply a touch counterpart (e.g. longpress menu from a deadkey). */
  touchLayoutFragment?: string;
  /** KMN reorder group fragment, same placeholders. Present for reorder-category patterns. */
  reorderRules?: string;
  /** Round-trip test vectors. Must pass the Layer A validator and the WASM oracle after slot substitution before the pattern is admitted to the library. */
  tests: TestVector[];
  validatedForFamilies: string[];
  /** Source keyboards from keymanapp/keyboards/release/ used during mining. */
  sourceKeyboards: string[];
  reviewedBy: string;
  /** YYYY-MM-DD. */
  reviewDate: string;
  frequencyInCorpus?: number;

  // Content-layer fields of the YAML sources; the loader may strip them before engine use.

  /** Source keyboards with example rules demonstrating this pattern: a keyboard path, optionally a rule excerpt and notes. Content-layer only; the loader may omit it when building engine Pattern objects. */
  provenance?: Array<{
    keyboard: string;
    rule?: string;
    notes?: string;
  }>;
  /** Structured demo with the four sub-fields present in content YAML; the loader passes it through as-is and the engine may extract `filled_kmn` for compilation. A string is the legacy single-string demo. */
  demo?: string | DemoObject | null;
  /** Gallery visibility scope: "all" shows it to every user group; other values restrict it to the named group (e.g. a language-family group ID). Used by the pattern-library loader filter. */
  group_visibility?: string;
  /** Ordering priority within the gallery (lower number = higher priority); the pattern-library loader's PatternFilter uses it to select a priority tier. */
  priority?: number;
}

/**
 * Input shape consumed by `makePattern`. Mirrors `Pattern`'s fields, but optional properties may be
 * supplied as `undefined` or omitted entirely; `makePattern` strips the `undefined`-valued keys so
 * the resulting `Pattern` satisfies `exactOptionalPropertyTypes`.
 */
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

/**
 * Construct a `Pattern` from a `PatternInit`, copying the Pattern fields only and leaving out
 * optional ones whose value is `undefined`, so the result is clean under `exactOptionalPropertyTypes`.
 */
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
