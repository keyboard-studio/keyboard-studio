// touchPlacementEdits -- the touch step's placement, removal and restore edits,
// each as a write-port `Edit` (lib/editPort): the update realization is the
// `touch` change that writes the touch file (one undo record), the copy
// realization is the draft (`charTouch`) or overlay change the gallery already
// made. The rules are `touchAssignmentDraft.ts`'s; this file only says how an edit
// is carried in each mode, so a handler makes one call:
//
//   port.applyNow(placeEdit(placements, deps), afterHeld)
//
// On update, a placement is never put in the in-progress `charTouch` set: the file
// is the truth, so a placement is never shown twice (file and draft) and a
// declined or refused one leaves the file, the grid and `charTouch` as they were.

import type { Dispatch, SetStateAction } from "react";
import type { TouchAssignment } from "@keyboard-studio/contracts";
import type { Edit } from "../../lib/editPort/editPort.ts";
import type { EditOutcome } from "../../lib/editPort/outcome.ts";
import type { TouchKeyRestoreEntry } from "../../stores/openUndoStore.ts";
import {
  acceptCasePair,
  assignmentsToWrite,
  casePairPlacement,
  placeMechanisms,
  type TouchCasePair,
  type TouchPlacement,
} from "./touchAssignmentDraft.ts";

export interface TouchPlacementDeps {
  /** The undo step's plain label. */
  label: string;
  /** The in-progress draft the copy realization writes. */
  setCharTouch: Dispatch<SetStateAction<Map<string, TouchAssignment>>>;
  /** Update only: characters now written in the file stay on the walk list this visit. */
  markSessionPlaced: (chars: readonly string[]) => void;
}

/**
 * Place `placements`. `copy` replaces the default copy realization (the draft
 * gets the placements) for a caller whose copy side does more, such as the
 * sibling-accent bulk group.
 */
export function placeEdit(placements: readonly TouchPlacement[], deps: TouchPlacementDeps, copy?: () => EditOutcome): Edit {
  const assignments = assignmentsToWrite(placements);
  return {
    update: () => (assignments.length === 0 ? "unchanged" : { kind: "touch", edit: { assignments }, label: deps.label }),
    onUpdateHeld: () => {
      if (assignments.length > 0) deps.markSessionPlaced(assignments.map((a) => a.target));
    },
    copy:
      copy ??
      (() => {
        deps.setCharTouch((prev) => placeMechanisms(prev, placements));
        return "applied";
      }),
  };
}

/**
 * Accept a case pair. On copy the draft's stale-base guard decides inside the state
 * updater (against the draft as it is then, not as it was at render); on update the
 * base placement is already in the file, so the capital is written as its own change.
 */
export function casePairEdit(proposal: TouchCasePair, deps: TouchPlacementDeps): Edit {
  return placeEdit([casePairPlacement(proposal)], deps, () => {
    deps.setCharTouch((prev) => acceptCasePair(prev, proposal));
    return "applied";
  });
}

/** Delete one existing touch method: a `removeIds` change on update, the overlay's deletion on copy. */
export function deleteMethodEdit(
  id: string,
  deps: { label: string; deleteTouchKey: (id: string) => void; unreadable: boolean },
): Edit {
  return {
    update: () => ({ kind: "touch", edit: { removeIds: [id] }, label: deps.label }),
    copy: () => {
      // A touch file that cannot be read is read-only (the notice says so).
      if (deps.unreadable) return "failed";
      deps.deleteTouchKey(id);
      return "applied";
    },
  };
}

/**
 * Restore a deleted touch method. On update the saved key goes back through the
 * seam (and is refused, with a notice, when the key there has changed since the
 * deletion); with no saved entries there is nothing to restore.
 */
export function restoreMethodEdit(
  id: string,
  entries: TouchKeyRestoreEntry[] | undefined,
  deps: { label: string; restoreTouchKey: (id: string) => void },
): Edit {
  return {
    update: () =>
      entries === undefined ? null : { kind: "touch", edit: { restoreKeys: entries, ids: [id] }, label: deps.label },
    copy: () => {
      deps.restoreTouchKey(id);
      return "applied";
    },
  };
}
