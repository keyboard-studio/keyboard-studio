// specs/007-strategy-selection/spec.md §7.5.1: corpus-scale evaluation of the §7.2 decision tree.
// A `StrategyDivergence` is emitted for each corpus keyboard whose recognizer-dominant strategy
// disagrees with the §7.2 tree's pick for the axis vector derived from its IR. An offline artifact
// of utilities/corpus-eval (the supportability-scanner tradition of §13): never part of the survey
// walk, never a `Pattern` (§5). The §7.5.1 amendment forward-declared the type as prose only.
// Divergence clusters (many keyboards mis-routed the same way) are the tree-rule discovery
// mechanism; the EuroLatin and IPA mismatches of the §7.5 hand table were found by hand, the corpus
// pass finds the rest. A record carries enough provenance to triage without re-running the pass:
// the derived axis vector, the tree's pick, the recognizer's tally, and the import-fidelity context.

import type { DiscoveryAxisVector } from "./axes";
import type { AxisFill } from "./axisFill";
import type { ImportStatus } from "./keyboard-ir";
import type { PrimaryRuleNumber, StrategyId } from "./strategy";

/**
 * Agreement test (§7.5.1): a keyboard agrees when its recognizer-dominant strategy is the tree's
 * primary or one of its secondaries, as the §7.5 hand table encodes (`sil_yoruba8` agrees through
 * the S-11 wrapper). Anything else yields one of these records.
 */
export interface StrategyDivergence {
  /** The `<id>` directory of the corpus `release/` tree. */
  keyboardId: string;
  /**
   * Corpus-relative `.kmn` path with forward slashes, e.g.
   * `release/sil/sil_euro_latin/source/sil_euro_latin.kmn`; provenance for re-checking the record
   * against the exact source it was derived from.
   */
  sourcePath: string;
  /**
   * Always one of the two clean statuses: the §7.5.1 round-trip only runs over keyboards that pass
   * Layer A′. (`ParseFailure` / `RoundTripDivergence` keyboards are counted in the run summary,
   * never given a record.)
   */
  importStatus: ImportStatus;
  /** The axis vector the tree ran on (derived values + prior fills). */
  axes: DiscoveryAxisVector;
  /**
   * Axis values the script-class prior filled rather than the extractor deriving them from IR
   * structure, mirroring the survey result's `axisFills` round-trip (§7.2), so a triage reader can
   * tell "measured" from "assumed the unmarked default".
   */
  axisFills: AxisFill[];
  /** The §7.2 tree's primary strategy for `axes`. */
  treePrimary: StrategyId;
  /** The §7.2 tree's secondaries for `axes` (may be empty). */
  treeSecondaries: StrategyId[];
  /** The §7.2 rule that fixed the primary (provenance for cluster triage). */
  triggeredRule: PrimaryRuleNumber;
  /**
   * The dominant `strategyId` among the keyboard's recognized patterns: arg-max of
   * `recognizedTally`. A tie goes to the lexicographically smallest id and the tally shows the tie;
   * the tally is the authority, this field its headline.
   */
  recognizedPrimary: StrategyId;
  /** Owned-rule counts per strategy the recognizer lifted; only lifted strategies appear, and counts sum to the number of recognized rules. */
  recognizedTally: Partial<Record<StrategyId, number>>;
  /** Fraction (0–1) of the keyboard's rules the recognizer lifted. */
  recognizedRatio: number;
}

/**
 * Divergences sharing one mis-routing signature, the unit of tree-rule discovery (§7.5.1): the same
 * tree primary by the same rule against the same recognizer-dominant strategy.
 */
export interface StrategyDivergenceCluster {
  treePrimary: StrategyId;
  /** The §7.2 rule that fixed that primary for every member. */
  triggeredRule: PrimaryRuleNumber;
  recognizedPrimary: StrategyId;
  count: number;
  /** Sorted. */
  keyboardIds: string[];
}
