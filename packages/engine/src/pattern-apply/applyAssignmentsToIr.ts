// applyAssignmentsToIr — "the keyboard IR with this session's assignments applied".
//
// One module owns what a physical assignment does to a keyboard:
//   - which fragments are emitted (resolveAssignmentFragments),
//   - each fragment lowered through the codec (never a line parser of its own),
//   - merged BY GROUP NAME into the IR: fragment rules are placed at the start
//     of the group (first-wins ordering for the deadkey trigger rules), the
//     match / nomatch tail directives stay last, a same-name store is replaced
//     in place, new stores are added, a group the keyboard lacks is appended,
//   - a rule or store whose canonical form is already in the keyboard is not
//     added twice (idempotency).
//
// Two views come out of one pass, so they cannot drift:
//   - `ir`    — a clone of the start IR with the fragments applied (preview
//               consumers: produced sets, oe2 sole-source detection).
//   - `edits` — the same change as KmnEdit[] against the start IR, carrying
//               each fragment line verbatim (comments and blank lines
//               included), for `spliceKmn` to project onto the start text the
//               way carves do.
//
// A fragment the codec cannot read as a whole is kept as an opaque
// RawKmnFragment (and its text applied verbatim), never dropped.

import type {
  IRGroup,
  IRRule,
  IRStore,
  KeyboardIR,
  MechanismAssignment,
  Pattern,
  RawKmnFragment,
} from "@keyboard-studio/contracts";
import { ruleLhsKind } from "@keyboard-studio/contracts";
import type { DeadkeyConflict } from "../deadkey-lifecycle/index.js";
import { joinContinuations } from "../codec/continuation.js";
import { emitRule, emitStore } from "../codec/emit.js";
import { sameGroupName } from "../codec/groupName.js";
import { OPAQUE_REASONS } from "../codec/opaque-reasons.js";
import { parse } from "../codec/parse.js";
import type { OutputFormOptions } from "./outputFormSeam.js";
import { resolveAssignmentFragments } from "./assignmentFragments.js";
import { spliceKmn, type KmnEdit, type SpliceKmnResult } from "./spliceKmn.js";

export interface AssignmentsOnIr {
  /** The start IR with the session's assignments applied. Never mutates the start IR. */
  ir: KeyboardIR;
  /** The same change as edits against the start IR (verbatim fragment text). */
  edits: KmnEdit[];
  warnings: string[];
  conflicts: DeadkeyConflict[];
}

// ---------------------------------------------------------------------------
// Fragment lowering (codec-backed)
// ---------------------------------------------------------------------------

/** One source line (or continuation chain) of a lowered fragment. */
interface Item {
  /** The line verbatim. */
  text: string;
  /** Rule nodes the line carries (several when one line expands to many). */
  rules: IRRule[];
  /** An opaque construct the codec kept verbatim. */
  raw?: RawKmnFragment;
  /** Set for a `match` / `nomatch` group-transition directive. */
  tail?: "match" | "nomatch";
  /** Canonical form for duplicate detection; undefined for cosmetic lines. */
  key: string | undefined;
}

interface LoweredStore {
  node: IRStore;
  text: string;
}

interface LoweredGroup {
  name: string;
  header: string;
  usingKeys: boolean;
  items: Item[];
}

interface LoweredFragment {
  stores: LoweredStore[];
  systemStores: string[];
  groups: LoweredGroup[];
  opaque?: RawKmnFragment;
}

// The wrapper gives the codec a `begin` and a group to read bare fragment
// rules in; fragment line N is wrapper line N + WRAPPER_LINES.
const WRAPPER = "begin Unicode > use(main)\ngroup(main) using keys\n";
const WRAPPER_LINES = 2;

const isCosmetic = (trimmed: string): boolean =>
  trimmed === "" || trimmed === "c" || trimmed.startsWith("c ") || trimmed.startsWith("//");

function lowerFragment(text: string, mint: (kind: string) => string): LoweredFragment {
  const lines = text.split("\n");
  let ir: KeyboardIR;
  try {
    ir = parse(WRAPPER + text, "fragment").ir;
  } catch {
    const raw: RawKmnFragment = {
      nodeId: mint("raw"),
      origin: "imported",
      sourceText: text,
      reason: OPAQUE_REASONS.ASSIGNMENT_FRAGMENT_UNMODELLED,
    };
    const items: Item[] = lines.map((line) => {
      const trimmed = line.trim();
      return { text: line, rules: [], key: isCosmetic(trimmed) ? undefined : trimmed };
    });
    return {
      stores: [],
      systemStores: [],
      groups: [{ name: "main", header: "group(main) using keys", usingKeys: true, items }],
      opaque: raw,
    };
  }

  const at = (sourceLine: number | undefined): number | undefined =>
    sourceLine === undefined ? undefined : sourceLine - 1 - WRAPPER_LINES;

  const storeAt = new Map<number, IRStore[]>();
  for (const s of ir.stores) {
    const i = at(s.sourceLine);
    if (i !== undefined && i >= 0) storeAt.set(i, [...(storeAt.get(i) ?? []), s]);
  }
  const groupAt = new Map<number, IRGroup>();
  const ruleAt = new Map<number, { rule: IRRule; usingKeys: boolean }[]>();
  for (const g of ir.groups) {
    const gi = at(g.sourceLine);
    if (gi !== undefined && gi >= 0) groupAt.set(gi, g);
    for (const r of g.rules) {
      const i = at(r.sourceLine);
      if (i !== undefined && i >= 0) {
        ruleAt.set(i, [...(ruleAt.get(i) ?? []), { rule: r, usingKeys: g.usingKeys }]);
      }
    }
  }
  const rawAt = new Map<number, RawKmnFragment>();
  for (const f of ir.raw) {
    const i = at(f.sourceLine);
    if (i !== undefined && i >= 0) rawAt.set(i, f);
  }
  const span = new Map<number, number>(
    joinContinuations(WRAPPER + text).map((l) => [l.line - 1 - WRAPPER_LINES, l.segments.length]),
  );

  const stores: LoweredStore[] = [];
  const systemStores: string[] = [];
  const groups: LoweredGroup[] = [];
  const bare: Item[] = [];
  let current: LoweredGroup | undefined;

  for (let i = 0; i < lines.length; i++) {
    const n = span.get(i) ?? 1;
    const lineText = lines.slice(i, i + n).join("\n");
    const trimmed = lineText.trim();
    const here = i;
    i += n - 1;

    const lineStores = storeAt.get(here);
    if (lineStores !== undefined) {
      for (const node of lineStores) {
        if (node.isSystem) systemStores.push(trimmed);
        else stores.push({ node: { ...node, nodeId: mint("store") }, text: lineText });
      }
      continue;
    }
    const header = groupAt.get(here);
    if (header !== undefined) {
      current = { name: header.name, header: lineText, usingKeys: header.usingKeys, items: [] };
      groups.push(current);
      continue;
    }
    const rules = (ruleAt.get(here) ?? []).map((e) => ({
      ...e,
      rule: stripPosition({ ...e.rule, nodeId: mint("rule") }),
    }));
    const raw = rawAt.get(here);
    const lhs = rules[0] === undefined ? "input" : ruleLhsKind(rules[0].rule);
    const tail = lhs === "input" ? undefined : lhs;
    const item: Item = {
      text: lineText,
      rules: rules.map((e) => e.rule),
      ...(raw !== undefined ? { raw: { ...raw, nodeId: mint("raw") } } : {}),
      ...(tail !== undefined ? { tail } : {}),
      key:
        rules.length > 0
          ? rules.map((e) => emitRule(e.rule, e.usingKeys).trim()).join("\n")
          : isCosmetic(trimmed)
            ? undefined
            : trimmed,
    };
    (current !== undefined ? current.items : bare).push(item);
  }

  // Bare lines before the first group header belong to group(main) by
  // convention (spec 005 §5 note; documented in the pattern-apply docs).
  if (bare.length > 0) {
    const main = groups.find((g) => sameGroupName(g.name, "main"));
    if (main !== undefined) main.items.unshift(...bare);
    else groups.unshift({ name: "main", header: "group(main) using keys", usingKeys: true, items: bare });
  }
  return { stores, systemStores, groups };
}

function stripPosition(rule: IRRule): IRRule {
  const { sourceLine: _sourceLine, consumedSourceLines: _consumed, ...rest } = rule;
  return rest;
}

// ---------------------------------------------------------------------------
// Merge
// ---------------------------------------------------------------------------

interface TailEntry {
  item: Item;
  /** Set when the directive is in the start keyboard (so removing it is a delete edit). */
  existingNodeId?: string;
}

interface WorkGroup {
  group: IRGroup;
  /** A group the start keyboard lacks: assembled whole at the end. */
  isNew: boolean;
  header: string;
  /** Start-keyboard groups: new lines, most recently merged chunk first. */
  head: Item[][];
  tail: TailEntry[];
  /** Start-keyboard directives replaced by a newer one (delete edits). */
  removed: string[];
  /** Appended groups: the whole body. */
  items: Item[];
}

const isDuplicate = (key: string | undefined, existing: Set<string>): boolean =>
  key !== undefined && existing.has(key);

export function applyAssignmentsToIr(
  startIr: KeyboardIR,
  assignments: ReadonlyArray<MechanismAssignment>,
  getPattern: (id: string) => Pattern | undefined,
  options: OutputFormOptions = {},
): AssignmentsOnIr {
  const resolved = resolveAssignmentFragments(assignments, getPattern, options);
  const warnings = [...resolved.warnings];
  if (resolved.fragments.length === 0) return { ir: startIr, edits: [], warnings, conflicts: resolved.conflicts };
  // Fragment-level warnings slot in where the fragment was resolved, so the
  // list reads in the order the fragments were processed.
  const late: { at: number; text: string }[] = [];

  const taken = new Set<string>();
  for (const g of startIr.groups) {
    taken.add(g.nodeId);
    for (const r of g.rules) taken.add(r.nodeId);
  }
  for (const s of startIr.stores) taken.add(s.nodeId);
  for (const f of startIr.raw) taken.add(f.nodeId);
  let seq = 0;
  const mint = (kind: string): string => {
    let id: string;
    do id = `assigned-${kind}-${++seq}`;
    while (taken.has(id));
    return id;
  };

  const ir: KeyboardIR = {
    ...startIr,
    stores: [...startIr.stores],
    groups: startIr.groups.map((g) => ({ ...g, rules: [...g.rules] })),
    raw: [...startIr.raw],
  };

  // Everything already in the keyboard, in canonical form (idempotency).
  const existing = new Set<string>();
  for (const s of startIr.stores) existing.add(emitStore(s).trim());
  for (const g of startIr.groups) for (const r of g.rules) existing.add(emitRule(r, g.usingKeys).trim());
  for (const f of startIr.raw) for (const l of f.sourceText.split("\n")) existing.add(l.trim());

  const startStoreIds = new Set(startIr.stores.map((s) => s.nodeId));
  const replaced = new Map<string, string>(); // start store nodeId -> text
  const addedStores: { node: IRStore; text: string }[] = [];
  const work: WorkGroup[] = [];

  for (const fragment of resolved.fragments) {
    const lowered = lowerFragment(fragment.text, mint);
    if (fragment.patternId !== undefined && lowered.systemStores.length > 0) {
      late.push({ at: fragment.warningsSoFar, text:
        `[pattern-apply] pattern "${fragment.patternId}" contains system store(s) (& prefix): ` +
          lowered.systemStores.join(", ") +
          " — system stores are not hoisted; they must live in the .kmn header" });
    }
    if (lowered.opaque !== undefined) {
      late.push({ at: fragment.warningsSoFar, text:
        `[pattern-apply] fragment${fragment.patternId !== undefined ? ` of pattern "${fragment.patternId}"` : ""} could not be read by the codec — applied verbatim as an opaque fragment` });
    }

    // Stores: a same-name store is replaced in place; others are added.
    for (const { node, text } of lowered.stores) {
      const canonical = emitStore(node).trim();
      const idx = ir.stores.findIndex((s) => s.name === node.name);
      if (idx !== -1) {
        const old = ir.stores[idx]!;
        existing.delete(emitStore(old).trim());
        const next: IRStore = { ...node, nodeId: old.nodeId };
        if (old.sourceLine !== undefined) next.sourceLine = old.sourceLine;
        ir.stores[idx] = next;
        existing.add(canonical);
        const pending = addedStores.find((a) => a.node.nodeId === old.nodeId);
        if (pending !== undefined) {
          pending.node = next;
          pending.text = text;
        } else if (emitStore(old).trim() !== canonical) {
          replaced.set(old.nodeId, text);
        }
      } else if (!isDuplicate(canonical, existing)) {
        ir.stores.push(node);
        addedStores.push({ node, text });
        existing.add(canonical);
      }
    }

    // Groups, merged by name.
    for (const fg of lowered.groups) {
      let wg = work.find((w) => sameGroupName(w.group.name, fg.name));
      if (wg === undefined) {
        const startGroup = ir.groups.find((g) => sameGroupName(g.name, fg.name));
        if (startGroup !== undefined) {
          const lastTail = lastIndex(startGroup.rules, (r) => ruleLhsKind(r) !== "input");
          wg = {
            group: startGroup,
            isNew: false,
            header: "",
            head: [],
            tail:
              lastTail === -1
                ? []
                : startGroup.rules.slice(lastTail).map((r) => ({
                    item: { text: "", rules: [r], key: emitRule(r, startGroup.usingKeys).trim(), ...(ruleLhsKind(r) !== "input" ? { tail: ruleLhsKind(r) as "match" | "nomatch" } : {}) },
                    existingNodeId: r.nodeId,
                  })),
            removed: [],
            items: [],
          };
          work.push(wg);
        }
      }
      if (wg === undefined) {
        // A group the keyboard lacks: append it whole (no dedupe), as written.
        const group: IRGroup = { nodeId: mint("group"), name: fg.name, usingKeys: fg.usingKeys, rules: [], readonly: false };
        ir.groups.push(group);
        work.push({ group, isNew: true, header: fg.header, head: [], tail: [], removed: [], items: fg.items });
        existing.add(fg.header.trim());
        for (const item of fg.items) if (item.key !== undefined) existing.add(item.key);
        continue;
      }
      mergeInto(wg, fg, existing);
      for (const item of fg.items) if (item.key !== undefined) existing.add(item.key);
    }
    if (lowered.opaque !== undefined) {
      const main = work.find((w) => sameGroupName(w.group.name, "main"));
      ir.raw.push({ ...lowered.opaque, ...(main !== undefined ? { groupNodeId: main.group.nodeId } : {}) });
    }
  }

  // Materialise the IR and the edits from the merged state.
  const edits: KmnEdit[] = [];
  for (const [nodeId, text] of replaced) edits.push({ kind: "replace", nodeId, text });
  for (const { node, text } of addedStores) {
    if (!startStoreIds.has(node.nodeId)) edits.push({ kind: "insert", anchor: { before: "begin" }, text });
  }
  const block = (items: Item[]): string => items.map((i) => i.text).join("\n") + "\n";
  for (const w of work) {
    if (w.isNew) {
      w.group.rules = w.items.flatMap((i) => i.rules);
      for (const i of w.items) if (i.raw !== undefined) ir.raw.push({ ...i.raw, groupNodeId: w.group.nodeId });
      edits.push({
        kind: "insert-group",
        groupNodeId: w.group.nodeId,
        text: [w.header, ...w.items.map((i) => i.text)].join("\n"),
      });
      continue;
    }
    const head = w.head.flat();
    const added = w.tail.filter((e) => e.existingNodeId === undefined).map((e) => e.item);
    const removed = new Set(w.removed);
    w.group.rules = [
      ...head.flatMap((i) => i.rules),
      ...w.group.rules.filter((r) => !removed.has(r.nodeId)),
      ...added.flatMap((i) => i.rules),
    ];
    for (const i of [...head, ...added]) {
      if (i.raw !== undefined) ir.raw.push({ ...i.raw, groupNodeId: w.group.nodeId });
    }
    if (head.length > 0) {
      edits.push({ kind: "insert", anchor: { after: "group-start", groupNodeId: w.group.nodeId }, text: block(head) });
    }
    for (const nodeId of w.removed) edits.push({ kind: "delete", nodeId });
    if (added.length > 0) {
      edits.push({ kind: "insert", anchor: { after: "group-body-end", groupNodeId: w.group.nodeId }, text: block(added) });
    }
  }
  const ordered: string[] = [];
  resolved.warnings.forEach((w, i) => {
    for (const l of late) if (l.at === i) ordered.push(l.text);
    ordered.push(w);
  });
  for (const l of late) if (l.at >= resolved.warnings.length) ordered.push(l.text);
  return { ir, edits, warnings: ordered, conflicts: resolved.conflicts };
}

function lastIndex<T>(arr: readonly T[], pred: (t: T) => boolean): number {
  for (let i = arr.length - 1; i >= 0; i--) if (pred(arr[i] as T)) return i;
  return -1;
}

/**
 * Merge a fragment group into a working group: new body lines go FIRST (so a
 * later fragment's trigger rule sits above an earlier one's), the match /
 * nomatch tail stays last, and a new directive replaces the last directive of
 * its kind. Duplicates are judged against everything already in the keyboard,
 * including the directive being replaced.
 */
function mergeInto(wg: WorkGroup, fg: LoweredGroup, existing: Set<string>): void {
  const newBody: Item[] = [];
  const newTail: Item[] = [];
  for (const item of fg.items) {
    if (item.tail !== undefined) newTail.push(item);
    else if (!isDuplicate(item.key, existing)) newBody.push(item);
  }
  const mergeTail = (region: TailEntry[]): void => {
    for (const t of newTail) {
      const at = lastIndex(region, (e) => e.item.tail === t.tail);
      // The very same directive is already the tail: keep it. Removing it and
      // then refusing the new one as a duplicate would lose it.
      if (at !== -1 && region[at]!.item.key === t.key) continue;
      if (at !== -1) {
        const [gone] = region.splice(at, 1);
        if (gone?.existingNodeId !== undefined) wg.removed.push(gone.existingNodeId);
      }
      if (!isDuplicate(t.key, existing)) region.push({ item: t });
    }
  };
  if (wg.isNew) {
    const tailStart = lastIndex(wg.items, (i) => i.tail !== undefined);
    const preTail = tailStart === -1 ? wg.items : wg.items.slice(0, tailStart);
    const region: TailEntry[] = (tailStart === -1 ? [] : wg.items.slice(tailStart)).map((item) => ({ item }));
    mergeTail(region);
    wg.items = [...newBody, ...preTail, ...region.map((e) => e.item)];
  } else {
    mergeTail(wg.tail);
    wg.head.unshift(newBody);
  }
}

/** Project the edits onto the start text (the same splice carves use). */
export function projectAssignedKmn(
  startText: string,
  startIr: KeyboardIR,
  edits: readonly KmnEdit[],
): SpliceKmnResult {
  // INHERITED from the line-split text injector: an appended group came out
  // one blank line further from a file that ends with a newline. Kept so the
  // projected bytes are unchanged; dropping it is a deliberate later change.
  const tail = startText.split("\n");
  let blank = 0;
  while (blank < tail.length && tail[tail.length - 1 - blank]!.trim() === "") blank++;
  const endsWithNewline = startText.endsWith("\n");
  const realBlank = blank - (endsWithNewline ? 1 : 0);
  const extra = realBlank > 0 && endsWithNewline ? 1 : 0;
  // INHERITED too: a match directive added to the file's last group followed
  // the file's final-newline blank line, and a group appended after it came
  // straight after the directive, with no blank line between.
  const lastGroup = [...startIr.groups]
    .filter((g) => g.sourceLine !== undefined)
    .sort((x, y) => (y.sourceLine ?? 0) - (x.sourceLine ?? 0))[0];
  const isFileEndTail = (e: KmnEdit): e is Extract<KmnEdit, { kind: "insert" }> =>
    e.kind === "insert" &&
    "after" in e.anchor &&
    e.anchor.after === "group-body-end" &&
    lastGroup !== undefined &&
    e.anchor.groupNodeId === lastGroup.nodeId;
  const hasNewGroup = edits.some((e) => e.kind === "insert-group");
  let folded = "";
  const rest: KmnEdit[] = [];
  for (const e of edits) {
    if (isFileEndTail(e) && hasNewGroup) folded += e.text.endsWith("\n") ? e.text : `${e.text}\n`;
    else if (isFileEndTail(e) && endsWithNewline) rest.push({ ...e, text: `\n${e.text}` });
    else rest.push(e);
  }
  let first = true;
  const shaped = rest.map((e) => {
    if (e.kind !== "insert-group" || !first) return e;
    first = false;
    return { ...e, text: (extra > 0 ? "\n" : "") + folded + e.text };
  });
  return spliceKmn(startText, startIr, shaped);
}
