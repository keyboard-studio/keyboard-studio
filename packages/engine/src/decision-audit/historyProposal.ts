// Proposed first HISTORY.md entry (spec 080 FR-010, research R6); `dateIso` is injected (R12).

import type { HistoryProposal } from "@keyboard-studio/contracts";
import { DOTTED_CIRCLE } from "@keyboard-studio/contracts";
import { isCombiningMarkChar } from "../character-discovery/characterMap.js";
import { HISTORY_INITIAL_RELEASE_BULLET, adaptedFromBullet } from "../shared/renderHistoryMd.js";

/** The facts the proposed HISTORY entry states (no new journal, R6). */
export interface HistoryProposalSeed {
  /** `null` on a net-new (Track 1) build. */
  base: { id: string; version: string } | null;
  charactersAdded: string[];
  /** Human-readable mechanism names, in application order. */
  mechanismsAssigned: string[];
  charactersRemoved: number;
}

export function historyEntryHeading(version: string, dateIso: string): string {
  return `## ${version} (${dateIso})`;
}

const INLINE_LIST_CAP = 10;

function inlineList(items: readonly string[]): string {
  const shown = items
    .slice(0, INLINE_LIST_CAP)
    .map((item) => (isCombiningMarkChar([...item][0] ?? "") ? DOTTED_CIRCLE + item : item))
    .join(", ");
  return items.length > INLINE_LIST_CAP ? `${shown}, and ${items.length - INLINE_LIST_CAP} more` : shown;
}

const characters = (count: number): string => `${count} ${count === 1 ? "character" : "characters"}`;

/** The proposed first HISTORY entry (FR-010). Criterion 3.5 with `historyEntryHeading`; an adaptation always gets its "Adapted from" bullet (FR-012 / criterion 19.2). */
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
