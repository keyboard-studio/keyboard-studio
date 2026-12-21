// specs/007-strategy-selection/spec.md §7.5.1: corpus-scale evaluation of the §7.2 decision tree.
// A `StrategyDivergence` is emitted for each corpus keyboard whose recognizer-dominant strategy
// disagrees with the §7.2 tree's pick for the axis vector derived from its IR. An offline artifact
// of utilities/corpus-eval (the supportability-scanner tradition of §13): never part of the survey
// walk, never a `Pattern` (§5). The §7.5.1 amendment forward-declared the type as prose only.
// Divergence clusters are the tree-rule discovery mechanism; the EuroLatin and IPA mismatches of
// the §7.5 hand table were found by hand.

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
  /** Corpus-relative `.kmn` path with forward slashes. */
  sourcePath: string;
  /** Always a clean status: the §7.5.1 round-trip only runs over keyboards that pass Layer A′. */
  importStatus: ImportStatus;
  /** The axis vector the tree ran on (derived values + prior fills). */
  axes: DiscoveryAxisVector;
  /** Axis values filled by the script-class prior, mirroring the survey result's `axisFills` round-trip (§7.2). */
  axisFills: AxisFill[];
  /** The §7.2 tree's primary strategy for `axes`. */
  treePrimary: StrategyId;
  /** The §7.2 tree's secondaries for `axes` (may be empty). */
  treeSecondaries: StrategyId[];
  /** The §7.2 rule that fixed the primary. */
  triggeredRule: PrimaryRuleNumber;
  /** Arg-max of `recognizedTally`; a tie goes to the lexicographically smallest id. */
  recognizedPrimary: StrategyId;
  /** Owned-rule counts per strategy the recognizer lifted. */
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
