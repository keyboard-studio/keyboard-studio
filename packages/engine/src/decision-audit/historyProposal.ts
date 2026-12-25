// historyProposal — builds the proposed first HISTORY.md entry from the
// recorded changes to the working copy (spec 080 FR-010, research R6).
//
// Pure: no VFS, no store reads, no Date usage — the caller injects `dateIso`
// (R12 determinism, matching `generateStubs(emitYear)` /
// `stageAdaptHistory(dateIso)`). The seeds are exactly what the decision
// record already captures (base identity, characters added, mechanisms
// chosen, characters removed) — no new journal.
//
// `renderHistoryMd` (packages/engine/src/shared/renderHistoryMd.ts) is the
// separate seam that turns a stored `HistoryProposal`/`HistoryEntryState`
// into the shipped HISTORY.md text for either authoring track; this module
// only builds the proposal the author is shown and may confirm or edit.

import type { HistoryProposal } from "@keyboard-studio/contracts";
import { DOTTED_CIRCLE } from "@keyboard-studio/contracts";
import { isCombiningMarkChar } from "../character-discovery/characterMap.js";
import { HISTORY_INITIAL_RELEASE_BULLET, adaptedFromBullet } from "../shared/renderHistoryMd.js";

/** The facts the proposed HISTORY entry states (no new journal — R6). */
export interface HistoryProposalSeed {
  /** Adaptation attribution; `null` on a net-new (Track 1) build. */
  base: { id: string; version: string } | null;
  /** Characters the keyboard now types that the starting keyboard did not. */
  charactersAdded: string[];
  /** Human-readable mechanism names, in application order. */
  mechanismsAssigned: string[];
  /** Characters of the starting keyboard this keyboard no longer types. */
  charactersRemoved: number;
}

/** `## <version> (<dateIso>)` — the one heading shape both authoring tracks use. */
export function historyEntryHeading(version: string, dateIso: string): string {
  return `## ${version} (${dateIso})`;
}

// Inline lists (characters added, mechanisms assigned) are capped so a large
// character-discovery batch doesn't produce an unreadable one-line bullet.
const INLINE_LIST_CAP = 10;

// Combining marks are isolated on a dotted-circle carrier for inline HISTORY text.
function inlineList(items: readonly string[]): string {
  const shown = items
    .slice(0, INLINE_LIST_CAP)
    .map((item) => (isCombiningMarkChar([...item][0] ?? "") ? DOTTED_CIRCLE + item : item))
    .join(", ");
  return items.length > INLINE_LIST_CAP ? `${shown}, and ${items.length - INLINE_LIST_CAP} more` : shown;
}

const characters = (count: number): string => `${count} ${count === 1 ? "character" : "characters"}`;

/**
 * The proposed first HISTORY entry (FR-010): the base it started from (when
 * any), characters added, mechanisms chosen, characters removed — in that bullet
 * order. Criterion 3.5 format (heading + bullet items) is satisfied by the
 * caller pairing this with `historyEntryHeading` (or `renderHistoryMd`, which
 * derives the same heading). An adaptation seed always yields the "Adapted
 * from" bullet (FR-012 / criterion 19.2); an otherwise-empty, non-adaptation
 * seed yields the single "Initial release." bullet, matching the Track 1
 * stub content it would otherwise replace.
 */
export function buildHistoryProposal(
  seed: HistoryProposalSeed,
  version: string,
  dateIso: string,
): HistoryProposal {
  const { base, charactersAdded, mechanismsAssigned, charactersRemoved } = seed;
  const bullets: string[] = [];
  if (base !== null) bullets.push(adaptedFromBullet(base.id, base.version));
  if (charactersAdded.length > 0) {
    bullets.push(`Added ${characters(charactersAdded.length)}: ${inlineList(charactersAdded)}.`);
  }
  if (mechanismsAssigned.length > 0) bullets.push(`Assigned mechanisms: ${inlineList(mechanismsAssigned)}.`);
  if (charactersRemoved > 0) bullets.push(`Removed ${characters(charactersRemoved)}.`);
  if (bullets.length === 0) bullets.push(HISTORY_INITIAL_RELEASE_BULLET);
  return { version, dateIso, bullets };
}
