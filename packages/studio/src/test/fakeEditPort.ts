// editPort/fakeEditPort -- a port for tests: it records what each edit would
// write and answers with scripted outcomes, so a rule can be tested without
// rendering a component, mounting an apply host or touching a store.

import type { OpenChange } from "../lib/openApply/types.ts";
import type { Edit, EditPort } from "../lib/editPort/editPort.ts";
import { isHeld, type EditOutcome } from "../lib/editPort/outcome.ts";

export interface FakeEditPort extends EditPort {
  /** Every edit run so far, in order. `change` is what the update realization built (null in copy mode). */
  readonly calls: Array<{ mode: "copy" | "update"; change: OpenChange | null; outcome: EditOutcome }>;
  /** The changes the update realization built, in order (nulls omitted). */
  readonly changes: OpenChange[];
  /** Settle the oldest "pending" edit: "applied" runs its `onHeld`; "failed" drops it. */
  settlePending(outcome: "applied" | "failed"): void;
}

/**
 * `mode` picks the realization. `script` gives the outcome of each update-mode
 * edit in turn (default "applied"); a copy-mode edit answers with whatever its
 * `copy` returns. A scripted "pending" holds `onHeld` until `settlePending`.
 */
export function createFakeEditPort(opts: { mode: "copy" | "update"; script?: EditOutcome[] }): FakeEditPort {
  const calls: FakeEditPort["calls"] = [];
  const changes: OpenChange[] = [];
  const pending: Array<() => void> = [];
  const script = [...(opts.script ?? [])];

  const run = (edit: Edit, onHeld?: () => void): EditOutcome => {
    if (opts.mode === "copy") {
      const outcome = edit.copy();
      calls.push({ mode: "copy", change: null, outcome });
      if (isHeld(outcome)) onHeld?.();
      return outcome;
    }
    const built = edit.update();
    const change = built === "unchanged" ? null : built;
    if (change !== null) changes.push(change);
    const outcome: EditOutcome =
      built === null ? "failed" : built === "unchanged" ? "unchanged" : (script.shift() ?? "applied");
    calls.push({ mode: "update", change, outcome });
    const held = (): void => {
      edit.onUpdateHeld?.();
      onHeld?.();
    };
    if (isHeld(outcome)) held();
    else if (outcome === "pending") pending.push(held);
    return outcome;
  };

  return {
    calls,
    changes,
    apply: (edit) => (opts.mode === "copy" ? run(edit) : Promise.resolve(run(edit))),
    applyNow: run,
    settlePending(outcome) {
      const held = pending.shift();
      if (outcome === "applied") held?.();
    },
  };
}
