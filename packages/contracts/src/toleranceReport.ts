// specs/062-canonical-context-tolerance/spec.md: canonical-equivalence context tolerance.
// Contracts-only data: the engine's both-forms simulator comparison produces this shape and
// packages/keyboard-lint consumes it without importing the engine (lint-not-to-engine).

import type { CompilerDiagnostic } from "./compileResult";
import type { IRRule, IRStore } from "./keyboard-ir";
import type { SourceLocation } from "./lintFinding";
import type { SimKeyInput } from "./simulation";

/**
 * - "tolerant": the rule fires identically whichever canonical form the context holds.
 * - "made-tolerant": a gap was found and a generated context variant is confirmed.
 * - "not-analysed": no verdict (an opaque construct, or a store whose `index()` pairing makes
 *   decomposed-member insertion unsafe).
 */
export type ToleranceStatus = "tolerant" | "made-tolerant" | "not-analysed";

export interface RuleToleranceFinding {
  ruleId: string;
  location: SourceLocation;
  status: ToleranceStatus;
  /** The failing keystroke sequence, present only when a gap was found: the reproducible case spec 062 Story 2 requires. */
  failingKeystrokes?: SimKeyInput[];
  /** Text before the keystroke in precomposed form, present with `failingKeystrokes`. Optional and additive (spec 078). */
  precedingText?: string;
  /** The two differing outputs as raw codepoints; naming them (FR-012) is the consumer's rendering concern. */
  precomposedOutput?: string;
  decomposedOutput?: string;
  notAnalysedReason?: string;
}

/**
 * Validation rule (SC-006): `findings.length + notAnalysedCount` must equal the keyboard's total
 * rule count; a report failing it is a producer bug, not a clean result.
 */
export interface ToleranceReport {
  /** One per rule the codec could model. */
  findings: RuleToleranceFinding[];
  /** Opaque (`RawKmnFragment`) rules, counted apart so the SC-006 invariant is checkable. */
  notAnalysedCount: number;
  /** Diagnostics of the simulation-only compile, which forces `&TARGETS 'any'` and so may add web-only errors; carried, not dropped. */
  compileDiagnostics?: CompilerDiagnostic[];
  /**
   * The producer skipped the analysis, e.g. over the caller's rule-count budget (#2406). Every
   * finding is then "not-analysed" and the SC-006 invariant still holds.
   */
  skipped?: { ruleCount: number; ruleBudget: number };
}

/**
 * A proposed IR mutation making one rule tolerant; never applied without confirmation (FR-009).
 * Producer: `packages/engine/src/pattern-apply/context-variants.ts`.
 */
export interface ContextVariant {
  sourceRuleId: string;
  /** Only "added-rule" is generated today. */
  kind: "added-rule" | "added-store-members";
  /** Idempotency name-prefix checked before insertion: a re-run replaces rather than duplicates (FR-011). */
  generatedMarker: string;
  /** Set when the source rule has an unaccompanied-key fallback (spec Story 1 Acceptance Scenario 3) the tolerant rule must precede. */
  precedesFallbackRuleId?: string;
  /**
   * What the keyboard's own rule produces for the precomposed context: the form FR-007's "own-form"
   * write-back normalizes to. The generated rule defaults to its NFD form ("echo", FR-007's
   * default); a write-back policy switch (spec 062 US3) rewrites it without recompiling.
   * Absent on spec 062 US4's backspace-unwrap variants; `undefined` is not the empty string.
   */
  precomposedOutput?: string;
}

/** What a keyboard can produce, derived from its `KeyboardIR` alone. */
export interface OutputRepertoire {
  /** Produced forms after the closure: a superset of what the keyboard really produces. */
  clusters: ReadonlySet<string>;
  /** Combining marks of any atom, sorted by code point. */
  marks: readonly string[];
  /** Non-mark atom starts, including base-layout fallback characters. */
  bases: readonly string[];
  /** Maximum marks per cluster used for the closure. */
  stackDepth: 1 | 2 | 3;
  /** Output-referenced stores that neither the IR nor a `storeSketch` resolves. */
  unresolved: readonly { storeName: string; reason: string }[];
  /** A size bound cut the closure short; consumers needing completeness must refuse. */
  truncated?: boolean;
  /** The bounds that fired, in a fixed order; present exactly when `truncated` is. */
  truncatedBy?: readonly string[];
}

export interface NormalizationMap {
  /** NFC or NFD form of a cluster, never the cluster itself. */
  from: string;
  /** The produced cluster. */
  to: string;
  /** Other produced clusters with the same NFC form. */
  ambiguous?: readonly string[];
}

export interface NormalizationStep {
  groupName: "generated_context_normalize";
  /** `entryPoints.main` before insertion. */
  originalEntry: string;
  /** Named with the `generated_cn_` prefix. */
  stores: IRStore[];
  /** Packed rules, then `match > use(originalEntry)` and `nomatch > use(originalEntry)`. */
  rules: IRRule[];
  /** Packed rules only. */
  ruleCount: number;
  /** Up to 5 deterministic examples for the author preview. */
  examples: { pasted: string; result: string }[];
}

export type NormalizationRefusalReason =
  | "no-unicode-entry"
  | "opaque-entry"
  | "opaque-output-store"
  | "time-bound"
  | "no-alternates"
  | "name-collision";

export type NormalizationStepResult =
  | { kind: "step"; step: NormalizationStep; cacheKey: string; maps: NormalizationMap[] }
  | { kind: "refused"; reason: NormalizationRefusalReason; detail?: string };

/** Authoring-cache entry, used only while `cacheKey` equals the current source's key. */
export interface StoredNormalizationStep {
  cacheKey: string;
  result: NormalizationStepResult;
}
