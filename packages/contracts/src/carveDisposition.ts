/**
 * Per carved combination, the author's allow/block choice. Kept in the studio working-copy store,
 * never in the IR or the emitted keyboard. Keyed by `comboId`, the carve-node id.
 * Lifecycle: created on carve (pre-filled per `provenance`), optionally flipped by the author
 * (provenance becomes "author-override", value toggles), read but never modified on every recompile,
 * deleted on un-carve. Recompile writes a disposition only for genuinely new combos; stale entries
 * (whose `comboId` no longer resolves to a live carve node) are dropped at read time, never
 * resurrected.
 * @see specs/076-rule-behaviours/data-model.md — "## CarveDisposition (new, @keyboard-studio/contracts)"
 * @see specs/076-rule-behaviours/contracts/carve-disposition.md
 * @see spec.md FR-022
 */
export type CarveDispositionValue = "block" | "allow-host";

/**
 * Where the value came from; informational, does not affect compilation.
 * - "closed-keyboard-card": the card was accepted, so pre-fill `block`.
 * - "closed-keyboard-card-declined": declined (sparse Latin overlay), so pre-fill `allow-host`.
 * - "bulk-default": the card is unanswered, so pre-fill follows the FR-005 proposal rule.
 * - "author-override": the author flipped this row in the carve gallery; the value is theirs.
 */
export type CarveDispositionProvenance =
  | "closed-keyboard-card"
  | "closed-keyboard-card-declined"
  | "bulk-default"
  | "author-override"
  // A deadkey-context carve: the ruling forbids host fallback ("deadkey carves never fall through"),
  // so it pre-fills `block` regardless of the bulk default and the gallery offers no Allow option.
  | "deadkey-requirement";

export interface CarveDisposition {
  /** Rule nodeId, or <storeNodeId>#<index> for slot carves. */
  comboId: string;
  disposition: CarveDispositionValue;
  provenance: CarveDispositionProvenance;
}
