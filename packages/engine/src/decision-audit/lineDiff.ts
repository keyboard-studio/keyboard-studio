// Engine-local LCS line diff (specs/053-decision-audit research D-06). The same pair of texts
// must always give byte-identical hunks: the record is compared across builds (SC-005).
// @see specs/053-decision-audit/contracts/decision-record.contract.md §2, §6

import { DECISION_DIFF_CONTEXT_LINES, type DiffHunk } from "@keyboard-studio/contracts";

// Above this many LCS table cells (~16 MB as Uint32Array) the diff is one whole replacement.
const MAX_LCS_CELLS = 4_000_000;

const tagged = (tag: " " | "-" | "+") => (text: string): string => tag + text;

/** Unified-diff lines (tag + text) turning `a` into `b`; on a tie a deletion precedes an insertion. */
function editScript(a: readonly string[], b: readonly string[]): string[] {
  const n = a.length;
  const m = b.length;
  const width = m + 1;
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

/** `\r\n` and `\n` both end a line, so a CRLF file does not diff as wholly changed. */
export function diffLines(
  before: string,
  after: string,
  contextLines: number = DECISION_DIFF_CONTEXT_LINES,
): readonly DiffHunk[] {
  if (before === after) return [];
  const a = before.split(/\r?\n/);
  const b = after.split(/\r?\n/);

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

function groupIntoHunks(ops: readonly string[], contextLines: number): DiffHunk[] {
  // Inclusive op ranges: each change with its context, merged when they overlap or abut.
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
      // 1-based, except that a side contributing no lines reports the line it follows.
      oldStart: oldSkipped + (oldLines > 0 ? 1 : 0),
      oldLines,
      newStart: newSkipped + (newLines > 0 ? 1 : 0),
      newLines,
      lines: ops.slice(start, end + 1),
    };
  });
}

export function diffMagnitude(hunks: readonly DiffHunk[]): { added: number; removed: number } {
  const lines = hunks.flatMap((hunk) => hunk.lines);
  return {
    added: lines.filter((line) => line.startsWith("+")).length,
    removed: lines.filter((line) => line.startsWith("-")).length,
  };
}
