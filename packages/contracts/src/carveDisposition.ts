/**
 * Per carved combination, the author's allow/block choice. Kept in the studio working-copy store,
 * never in the IR or the emitted keyboard.
 * @see specs/076-rule-behaviours/data-model.md — "## CarveDisposition (new, @keyboard-studio/contracts)"
 * @see specs/076-rule-behaviours/contracts/carve-disposition.md
 * @see spec.md FR-022
 */
export type CarveDispositionValue = "block" | "allow-host";

/** Informational only. "bulk-default": the card is unanswered, so pre-fill follows the FR-005 proposal rule. */
export type CarveDispositionProvenance =
  | "closed-keyboard-card"
  | "closed-keyboard-card-declined"
  | "bulk-default"
  | "author-override"
  // The ruling forbids host fallback for deadkey carves ("deadkey carves never fall through"), so these rows pre-fill `block`.
  | "deadkey-requirement";

export interface CarveDisposition {
  /** Rule nodeId, or <storeNodeId>#<index> for slot carves. */
  comboId: string;
  disposition: CarveDispositionValue;
  provenance: CarveDispositionProvenance;
}
