// lineDiff — LCS line diff over `.kmn` text, emitting unified hunks.
//
// Engine-local on purpose (specs/053-decision-audit research D-06). No package
// in this repo depends on a diff library, and the persisted decision record's
// shape would otherwise be tied to a third-party formatter's patch text. The
// input is line-structured `.kmn`; the output need is a compact, reviewable hunk
// list for the trail and the packaged sidecar.
//
// DETERMINISM IS A CONTRACT, not a nicety: the record is compared across builds
// and re-applied in the SC-005 agreement test, so the same pair of texts must
// always produce byte-identical hunks. Two things secure that — the backtrack
// tie-break below is fixed (deletions before insertions), and the oversized-input
// fallback is a single whole-file replace rather than anything input-dependent.
//
// @see specs/053-decision-audit/contracts/decision-record.contract.md §2, §6

import { DECISION_DIFF_CONTEXT_LINES, type DiffHunk } from "@keyboard-studio/contracts";

/**
 * Ceiling on the LCS table, in cells.
 *
 * A step-boundary diff is normally a handful of changed lines inside an
 * otherwise-identical file, and the prefix/suffix trim reduces it to exactly
 * that — so this only bites on a genuinely wholesale rewrite (a Track-2
 * re-instantiation, say). Rather than allocate a table proportional to two whole
 * keyboards, such a pair degrades to one replace-everything hunk, the honest
 * summary of "this bears no line-level relation to what came before".
 *
 * 4M cells is ~16 MB as a Uint32Array — the largest allocation worth making on
 * a UI thread for an audit read.
 */
const MAX_LCS_CELLS = 4_000_000;

const tagged = (tag: " " | "-" | "+") => (text: string): string => tag + text;

/**
 * Unified-diff lines (tag + text) turning `a` into `b`, by classic LCS with a fixed tie-break:
 * on an equal-length choice a deletion precedes an insertion. Arbitrary but STABLE, which is
 * the property the record depends on.
 *
 * Callers pass already-trimmed cores; the common prefix/suffix are re-attached
 * as unchanged lines by {@link diffLines}.
 */
function editScript(a: readonly string[], b: readonly string[]): string[] {
  const n = a.length;
  const m = b.length;
  const width = m + 1;
  // Oversized: one wholesale replacement, deletions first, matching the LCS tie-break
  // so the two code paths agree on ordering.
  if (n === 0 || m === 0 || (n + 1) * width > MAX_LCS_CELLS) {
    return [...a.map(tagged("-")), ...b.map(tagged("+"))];
  }

  // lcs[i * width + j] is the LCS length of a[i..] and b[j..].
  const lcs = new Uint32Array((n + 1) * width);
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      const cell = i * width + j;
      lcs[cell] = a[i] === b[j] ? lcs[cell + width + 1]! + 1 : Math.max(lcs[cell + width]!, lcs[cell + 1]!);
    }
  }

  const ops: string[] = [];
  let i = 0;
  let j = 0;
  while (i < n || j < m) {
    if (i < n && j < m && a[i] === b[j]) {
      ops.push(` ${a[i]!}`);
      i++;
      j++;
    } else if (j === m || (i < n && lcs[(i + 1) * width + j]! >= lcs[i * width + j + 1]!)) {
      ops.push(`-${a[i++]!}`);
    } else {
      ops.push(`+${b[j++]!}`);
    }
  }
  return ops;
}

/**
 * Unified line diff over two `.kmn` texts.
 *
 * Returns an empty array for identical input — "no hunks" is how a decision that
 * changed nothing is represented, and the caller turns that into
 * `DecisionImpact { state: "none" }` rather than an empty `"captured"`.
 *
 * `\r\n` and `\n` both end a line and the `\r` is dropped, so a CRLF `.kmn` does not
 * diff as "every line changed". That normalisation is diff-local: the emitted `.kmn`
 * is untouched, and the hunk text is what the author sees, not what ships.
 *
 * @param before       text at the previous step boundary
 * @param after        text at this step boundary
 * @param contextLines unchanged lines kept either side of each change
 */
export function diffLines(
  before: string,
  after: string,
  contextLines: number = DECISION_DIFF_CONTEXT_LINES,
): readonly DiffHunk[] {
  if (before === after) return [];
  const a = before.split(/\r?\n/);
  const b = after.split(/\r?\n/);

  // Trim the common prefix/suffix before running LCS. For a step-boundary diff
  // this is the whole optimisation: it turns "two 2000-line files" into "the
  // dozen lines that actually differ", and is why MAX_LCS_CELLS almost never bites.
  const shorter = Math.min(a.length, b.length);
  let prefix = 0;
  while (prefix < shorter && a[prefix] === b[prefix]) prefix++;
  let suffix = 0;
  while (suffix < shorter - prefix && a[a.length - 1 - suffix] === b[b.length - 1 - suffix]) suffix++;

  const ops = [
    ...a.slice(0, prefix).map(tagged(" ")),
    ...editScript(a.slice(prefix, a.length - suffix), b.slice(prefix, b.length - suffix)),
    ...a.slice(a.length - suffix).map(tagged(" ")),
  ];
  return groupIntoHunks(ops, Math.max(0, contextLines));
}

/**
 * Turn a flat edit script into unified hunks with `contextLines` of context,
 * coalescing changes whose context windows touch.
 */
function groupIntoHunks(ops: readonly string[], contextLines: number): DiffHunk[] {
  // Inclusive op ranges: each change with its context, merged when they overlap or abut
  // (`<= end + 1`) so two changes a context-width apart read as one hunk rather than
  // two that share their context lines.
  const ranges: Array<[start: number, end: number]> = [];
  ops.forEach((op, index) => {
    if (op.startsWith(" ")) return;
    const start = Math.max(0, index - contextLines);
    const end = Math.min(ops.length - 1, index + contextLines);
    const last = ranges[ranges.length - 1];
    if (last !== undefined && start <= last[1] + 1) last[1] = end;
    else ranges.push([start, end]);
  });

  let at = 0;
  let oldSeen = 0;
  let newSeen = 0;
  const advanceTo = (index: number): void => {
    for (; at < index; at++) {
      if (!ops[at]!.startsWith("+")) oldSeen++;
      if (!ops[at]!.startsWith("-")) newSeen++;
    }
  };
  return ranges.map(([start, end]) => {
    advanceTo(start);
    const oldSkipped = oldSeen;
    const newSkipped = newSeen;
    advanceTo(end + 1);
    const oldLines = oldSeen - oldSkipped;
    const newLines = newSeen - newSkipped;
    return {
      // Unified-diff convention: 1-based start, except that a side contributing
      // no lines reports the line it follows (which is the skipped count itself).
      oldStart: oldSkipped + (oldLines > 0 ? 1 : 0),
      oldLines,
      newStart: newSkipped + (newLines > 0 ? 1 : 0),
      newLines,
      lines: ops.slice(start, end + 1),
    };
  });
}

/** Added/removed line counts across a hunk list — the `magnitude` of an impact. */
export function diffMagnitude(hunks: readonly DiffHunk[]): { added: number; removed: number } {
  const lines = hunks.flatMap((hunk) => hunk.lines);
  return {
    added: lines.filter((line) => line.startsWith("+")).length,
    removed: lines.filter((line) => line.startsWith("-")).length,
  };
}
