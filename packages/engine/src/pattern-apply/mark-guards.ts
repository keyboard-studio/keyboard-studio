// Mark guards (spec 071, US8): the two generated behaviors that make the
// attachment matrix LOAD-BEARING on the produced keyboard, both derived from
// the marks-series worklist (the same tables as everything else — R5):
//
//   1. BLOCKING (FR-021; spec 106 FR-012): each mark may follow only the
//      contexts its attachment row allows — the checked bases, the space
//      column, and the mark before it in an attested stack. One rule per
//      mark, `notany(generated_marks_allowed_<hex>) '<mark>' > context(1)`,
//      swallows it after anything else (digits, punctuation, unchecked
//      bases); a `nul '<mark>' > nul` rule ahead of it swallows it at buffer
//      start unless the mark's "start of line" box is ticked (issue #2374:
//      per-mark, replacing the old keyboard-wide bare-mark answer). A ticked
//      mark additionally carries U+000A in its allowed store, so it also
//      passes after a line break. Implemented as a
//      generated non-using-keys guard group entered via `match > use(...)`
//      from the entry group (the standard KMN post-processing idiom), so it
//      works regardless of which keys the gallery later assigns. Generated
//      stores never hold `nul`/`beep` (keymanapp/keyboards#4181).
//
//   2. STEPWISE BACKSPACE UNWRAP (the design-note recipe): when the
//      recorded backspace answer is `peel` under the ready-made output
//      form, each composed unit pairs with its one-mark-shorter
//      predecessor in a generated store pair, and one
//      `any(from) + [K_BKSP] > index(to,1)` rule peels marks step by step.
//      (Under base-plus-mark output the peel is native — one code point per
//      backspace — so no rules are generated.)
//
//   3. WHOLE-STACK BACKSPACE (issue #2302; spec 071 amendment 2026-10-19 —
//      the R7 family the AS-BUILT flagged as net-new): when the recorded
//      backspace answer is `whole-stack`, one rule per covered emitted
//      sequence that is more than one code point deletes the whole sequence
//      on a single backspace press. Coverage is deliberately BOUNDED, not
//      every guard-reachable sequence: the attested stacks and each of
//      their emitted prefixes, plus — under base-plus-mark — every allowed
//      one-mark letter+mark pair, attested or not (issue #2335 — the guard
//      lets those through, so they are reachable on screen). Under
//      ready-made the single character clears natively, EXCEPT fallback
//      combinations with no single character, which emit base+mark and
//      need the rule too (#2335). The residual is the unattested
//      multi-mark stack: the guard can still let one through (a mark
//      allowed after the previous mark by some other base's attested
//      stack, or a producing rule emitting base+mark for the next mark to
//      land on), and no rule covers it whole — one press clears only a
//      covered suffix of it. Enumerating every guard-reachable stack is
//      combinatorial in the mark set; the bound above is the recorded
//      decision, not an oversight.
//
// Backspace behaviour is its OWN recorded answer (contracts'
// `BackspaceBehaviour`), interrelated with the output form yet
// independent of it: generation fires only for the pairing the emitted
// text does not already produce natively. Callers that pass no answer
// get the historical default `peel` — under ready-made that reproduces
// the pre-#2302 always-unwrap behaviour for completions recorded before
// the answer existed.
//
// Pure IR → IR: never touches raw .kmn text; generated nodes carry
// `generated_marks_` name prefixes so they are recognizable and re-runs
// replace rather than duplicate (idempotent).

import { makeRule } from "@keyboard-studio/contracts";
import type {
  AttestedStack,
  BackspaceBehaviour,
  IRGroup,
  IRRule,
  IRStore,
  KeyboardIR,
  PlacementWorklist,
} from "@keyboard-studio/contracts";

// The entry-group choice and the terminal-rule constraint are shared with
// touch-rule synthesis (spec 063) — see ir-insert.ts's module doc for why they
// are not private to this module any more.
import {
  entryGroupOf,
  insertBeforeTerminalRules,
  insertBlockBeforeTerminalRules,
} from "./ir-insert.js";
// The composed-unit -> one-mark-shorter pairing is shared with spec 062 US4's
// backspace-unwrap generator — see mark-decomposition.ts's module doc.
import { oneMarkShorterPair, type OneMarkShorterPair } from "./mark-decomposition.js";
import { ruleLhsKind } from "../shared/rule-shape.js";
import { outputFormString } from "../marks/output-form-policy.js";

export const MARKS_GUARD_GROUP = "generated_marks_guard";
export const MARKS_ALLOWED_STORE_PREFIX = "generated_marks_allowed_";
export const MARKS_UNWRAP_FROM_STORE = "generated_marks_unwrap_from";
export const MARKS_UNWRAP_TO_STORE = "generated_marks_unwrap_to";
export const MARKS_WHOLESTACK_RULE_PREFIX = "gen-marks-wholestack-rule-";
export const MARKS_WHOLESTACK_COMMENT = "generated: whole-stack backspace (marks series)";

/**
 * Whether a rule is one this module generated for whole-stack backspace.
 * Recognized by nodeId prefix OR trailing comment: the projection re-parses
 * KMN text, where nodeIds are lost but the comment survives (issue #2335).
 */
function isWholeStackRule(rule: IRRule): boolean {
  return (
    rule.nodeId.startsWith(MARKS_WHOLESTACK_RULE_PREFIX) ||
    rule.trailingComment === MARKS_WHOLESTACK_COMMENT
  );
}

export interface MarkGuardsResult {
  ir: KeyboardIR;
  blockingRuleCount: number;
  unwrapPairCount: number;
  /** Whole-stack deletion rules generated (`whole-stack` answer; see module doc point 3). */
  wholeStackRuleCount: number;
  /**
   * Set when an existing match rule already ends with a `use(...)` to a
   * group other than the marks guard group — kmcmplib allows only one
   * trailing `use()` per rule, so chaining a second hop would break that
   * foreign rule. The guard hop is skipped (the foreign rule is left
   * untouched) rather than silently reordering someone else's use() chain.
   */
  guardHopSkipped?: boolean;
}

/**
 * Whether an output element is a `use(...)` group transition targeting
 * `groupName` — either the structured `{kind:"useGroup"}` node (what this
 * module and the parser's non-match `use()` path emit) or the `{kind:"raw"}`
 * node the parser produces for `match > use(...)` / `nomatch > use(...)`
 * lines (see codec/parse.ts's match/nomatch case, which preserves the RHS
 * verbatim as raw text rather than parsing it structurally).
 */
function isUseGroupOutputFor(el: { kind: string; groupName?: string; text?: string }, groupName: string): boolean {
  if (el.kind === "useGroup") return el.groupName === groupName;
  // The raw text can carry the rule's trailing comment (`use(x) c ...`)
  // when the .kmn was parsed back, as the projection does every cycle.
  if (el.kind === "raw") return stripTrailingComment(el.text ?? "") === `use(${groupName})`;
  return false;
}

/** A raw output's text without a trailing ` c comment`. */
function stripTrailingComment(text: string): string {
  return text.replace(/\s+c(\s.*)?$/s, "").trim();
}

/** Whether a store is one this module generates (and so strips on a re-run). */
function isGeneratedStore(name: string): boolean {
  return (
    name === MARKS_UNWRAP_FROM_STORE ||
    name === MARKS_UNWRAP_TO_STORE ||
    name.startsWith(MARKS_ALLOWED_STORE_PREFIX)
  );
}

/** Lowest `&VERSION` at which the guard's `notany(...)` + `context(n)` rules compile. */
export const GUARD_MIN_FORMAT_VERSION = "14.0";

/**
 * The `&VERSION` text to emit: `declared` when it parses and is at least
 * {@link GUARD_MIN_FORMAT_VERSION}, else the minimum. Never lowers a declared
 * version (a base at 15.0 keeps 15.0, which its touch layout may need).
 */
export function atLeastMinimumFormatVersion(declared: string | null): string {
  const [major, minor] = (declared ?? "").split(".").map((n) => Number.parseInt(n, 10));
  const [minMajor, minMinor] = GUARD_MIN_FORMAT_VERSION.split(".").map((n) => Number.parseInt(n, 10)) as [number, number];
  const atLeast =
    major !== undefined && !Number.isNaN(major) &&
    (major > minMajor || (major === minMajor && (minor ?? 0) >= minMinor));
  return atLeast ? (declared as string) : GUARD_MIN_FORMAT_VERSION;
}

/** `&VERSION` store raised to {@link GUARD_MIN_FORMAT_VERSION} when lower; any other store untouched. */
function withMinimumFormatVersion(store: IRStore): IRStore {
  if (!store.isSystem || store.name.toUpperCase() !== "VERSION") return store;
  const declared = store.items.map((i) => (i.kind === "char" ? i.value : "?")).join("");
  const next = atLeastMinimumFormatVersion(declared);
  if (next === declared) return store;
  return { ...store, items: [...next].map((value) => ({ kind: "char" as const, value })) };
}

/** Whether an output element is any `use(...)` group transition (structured or raw). */
function isAnyUseGroupOutput(el: { kind: string; text?: string }): boolean {
  if (el.kind === "useGroup") return true;
  if (el.kind === "raw") return /^use\([^)]*\)$/.test(stripTrailingComment(el.text ?? ""));
  return false;
}

/** The group a `use(...)` output element names (structured or raw), or null. */
function groupTargetOf(el: { kind: string; groupName?: string; text?: string }): string | null {
  if (el.kind === "useGroup") return el.groupName ?? null;
  if (el.kind === "raw") return /^use\(([^)]*)\)$/.exec(stripTrailingComment(el.text ?? ""))?.[1]?.trim() ?? null;
  return null;
}

const GUARD_HOP_NODE_ID: Record<"match" | "nomatch", string> = {
  match: "gen-marks-guard-hop",
  nomatch: "gen-marks-guard-hop-nomatch",
};

/**
 * Enter the guard group from the end of a `use()` chain that starts at
 * `firstTarget`. Follows each context group whose `match`/`nomatch` rules
 * hand off to the SAME further group; the first group that ends the chain
 * gets a hop on BOTH `match` (one of its rules fired) and `nomatch` (none
 * did) — a context group's `match` alone would enter the guard only after,
 * say, a deadkey composition. Mutates the (already copied) `groups`' rule
 * arrays. Returns false when the chain cannot be followed: a missing or
 * `using keys` target, a fork (`match` and `nomatch` to different groups),
 * or a cycle.
 */
function hopAtChainEnd(groups: IRGroup[], firstTarget: string | null): boolean {
  const visited = new Set<string>();
  let name = firstTarget;
  while (name !== null) {
    if (visited.has(name) || name === MARKS_GUARD_GROUP) return false;
    visited.add(name);
    const group = groups.find((g) => g.name === name);
    if (group === undefined || group.usingKeys) return false;
    const exits = (["match", "nomatch"] as const).map((kind) => {
      const rule = group.rules.find((r) => ruleLhsKind(r) === kind);
      const last = rule?.output[rule.output.length - 1];
      return last !== undefined && isAnyUseGroupOutput(last) ? groupTargetOf(last) : null;
    });
    if (exits[0] === null && exits[1] === null) {
      for (const kind of ["match", "nomatch"] as const) {
        const index = group.rules.findIndex((r) => ruleLhsKind(r) === kind);
        const hop = { kind: "useGroup" as const, groupName: MARKS_GUARD_GROUP };
        group.rules =
          index === -1
            ? [
                ...group.rules,
                makeRule(
                  {
                    nodeId: GUARD_HOP_NODE_ID[kind],
                    lhsKind: kind,
                    output: [hop],
                    trailingComment: "generated: marks-series guard hop",
                  },
                  group,
                ),
              ]
            : group.rules.map((r, i) => (i === index ? { ...r, output: [...r.output, hop] } : r));
      }
      return true;
    }
    if (exits[0] !== exits[1]) return false;
    name = exits[0] ?? null;
  }
  return false;
}

const MARK = /\p{M}/u;

const lastCodePoint = (s: string): string => [...s].at(-1) ?? "";

const hex = (mark: string): string =>
  [...mark].map((c) => c.codePointAt(0)!.toString(16).toUpperCase().padStart(4, "0")).join("_");

const byCodePoint = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/**
 * Per mark, the characters it may directly follow, sorted. A mark's allowed
 * set is every plain base not blocked with it, its `allowedContexts`, and,
 * for a mark stacked on another in an attested stack, the mark before it
 * (base-plus-mark) and the precomposed prefix (ready-made). A mark whose
 * "start of line" box is ticked (issue #2374, `worklist.bareMarkAllowed`)
 * additionally allows U+000A, so it passes after a line break — the
 * space-box idiom. Every mark the worklist knows of gets an entry, even an
 * empty one: digits, punctuation and buffer start are always outside the
 * set (buffer start is handled by the per-mark `nul` rule in buildGuard,
 * not by the store).
 */
function allowedByMark(
  worklist: PlacementWorklist,
  stacks: readonly AttestedStack[],
): Map<string, string[]> {
  const blocked = new Set(worklist.blockedCombinations.map((b) => `${b.base}\u0000${b.mark}`));

  const marks = new Set<string>();
  for (const u of worklist.markUnits) marks.add(u.mark);
  for (const b of worklist.blockedCombinations) marks.add(b.mark);
  for (const m of Object.keys(worklist.allowedContexts ?? {})) marks.add(m);
  for (const s of stacks) for (const m of s.marks) marks.add(m);
  for (const unit of worklist.ownLetterUnits) {
    for (const ch of unit.normalize("NFD")) if (MARK.test(ch)) marks.add(ch);
  }

  const allowed = new Map<string, Set<string>>([...marks].map((m) => [m, new Set<string>()]));
  const plainBases = worklist.ownLetterUnits.filter((u) => !MARK.test(u.normalize("NFD")));
  for (const mark of marks) {
    const set = allowed.get(mark)!;
    for (const base of plainBases) {
      if (!blocked.has(`${base}\u0000${mark}`)) set.add(lastCodePoint(base));
    }
    for (const ch of worklist.allowedContexts?.[mark] ?? []) set.add(ch);
    // Issue #2374: a ticked "start of line" box allows the mark after a line
    // break (the space-box idiom — U+000A joins the allowed store).
    if (worklist.bareMarkAllowed?.[mark] === true) set.add("\n");
  }

  // Stacks: the same reachability walk as wholeStackSequences — the first
  // blocked pair ends the run. A stack is attested in the case the sample
  // text showed; its case counterpart (when that base is in the alphabet)
  // stacks the same way, which matters under ready-made, where the mark
  // follows the precomposed capital.
  const plainBaseSet = new Set(plainBases);
  const caseCounterparts = stacks.flatMap((stack) => {
    const other = stack.base === stack.base.toUpperCase() ? stack.base.toLowerCase() : stack.base.toUpperCase();
    return other !== stack.base && plainBaseSet.has(other) ? [{ ...stack, base: other }] : [];
  });
  for (const stack of [...stacks, ...caseCounterparts]) {
    for (let k = 1; k < stack.marks.length; k++) {
      if (stack.marks.slice(0, k + 1).some((m) => blocked.has(`${stack.base}\u0000${m}`))) break;
      const set = allowed.get(stack.marks[k]!)!;
      set.add(stack.marks[k - 1]!);
      set.add(lastCodePoint((stack.base + stack.marks.slice(0, k).join("")).normalize("NFC")));
    }
  }

  return new Map(
    [...allowed.entries()]
      .sort(([a], [b]) => byCodePoint(a, b))
      .map(([mark, set]) => [mark, [...set].sort(byCodePoint)]),
  );
}

function bufferStartRule(mark: string, output: IRRule["output"]): IRRule {
  return makeRule(
    {
      nodeId: `gen-marks-start-${hex(mark)}`,
      nulContext: true,
      preContext: [{ kind: "char", value: mark }],
      output,
      trailingComment: "generated: bare mark at buffer start (marks series)",
    },
    { usingKeys: false },
  );
}

function buildGuard(
  worklist: PlacementWorklist,
  stacks: readonly AttestedStack[],
): { group: IRGroup; stores: IRStore[] } | null {
  const allowed = allowedByMark(worklist, stacks);
  if (allowed.size === 0) return null;
  const rules: IRRule[] = [];
  const stores: IRStore[] = [];
  for (const [mark, contexts] of allowed) {
    const id = hex(mark);
    // Issue #2374: per-mark "start of line" box. Unticked (default) keeps the
    // buffer-start swallow rule; ticked omits it (the bare mark passes — the
    // `notany` rule below cannot match with no preceding char) and U+000A is
    // already in the mark's allowed store (see allowedByMark), so it also
    // passes after a line break.
    if (worklist.bareMarkAllowed?.[mark] !== true) {
      rules.push(bufferStartRule(mark, [{ kind: "nul" }]));
    }
    if (contexts.length === 0) {
      // Nothing allowed: an empty store cannot back notany(), and every
      // preceding character is outside the set anyway.
      rules.push(
        makeRule(
          {
            nodeId: `gen-marks-block-${id}`,
            preContext: [{ kind: "char", value: mark }],
            output: [{ kind: "nul" }],
            trailingComment: "generated: mark outside its allowed contexts (marks series)",
          },
          { usingKeys: false },
        ),
      );
      continue;
    }
    const storeName = `${MARKS_ALLOWED_STORE_PREFIX}${id}`;
    stores.push({
      nodeId: `gen-marks-allowed-${id}`,
      name: storeName,
      items: contexts.map((value) => ({ kind: "char" as const, value })),
      isSystem: false,
    });
    rules.push(
      makeRule(
        {
          nodeId: `gen-marks-block-${id}`,
          preContext: [{ kind: "notany", storeRef: storeName }, { kind: "char", value: mark }],
          output: [{ kind: "context", offset: 1 }],
          trailingComment: "generated: mark outside its allowed contexts (marks series)",
        },
        { usingKeys: false },
      ),
    );
  }
  return {
    group: {
      nodeId: "gen-marks-guard-group",
      name: MARKS_GUARD_GROUP,
      usingKeys: false,
      rules,
      readonly: false,
    },
    stores,
  };
}

function buildUnwrap(
  worklist: PlacementWorklist,
  outputForm: "ready-made" | "base-plus-mark",
  backspace: BackspaceBehaviour,
): { stores: IRStore[]; rule: IRRule } | null {
  // Peel under ready-made is the generated pairing; under base-plus-mark
  // the peel is native, and `whole-stack` under ready-made is native too
  // (the single character clears whole) — both generate nothing.
  if (outputForm !== "ready-made" || backspace !== "peel") return null;
  // Composed units: single code point with a canonical mark decomposition.
  // One-mark-shorter predecessor, re-composed (é̂ -> é -> e) — shared with
  // context-variants.ts's addBackspaceUnwrap (spec 062 US4).
  const pairs = [...worklist.ownLetterUnits]
    .map((unit) => oneMarkShorterPair(unit))
    .filter((p): p is OneMarkShorterPair => p !== undefined);
  if (pairs.length === 0) return null;
  const stores: IRStore[] = [
    {
      nodeId: "gen-marks-unwrap-from",
      name: MARKS_UNWRAP_FROM_STORE,
      items: pairs.map((p) => ({ kind: "char" as const, value: p.unit })),
      isSystem: false,
    },
    {
      nodeId: "gen-marks-unwrap-to",
      name: MARKS_UNWRAP_TO_STORE,
      items: pairs.map((p) => ({ kind: "char" as const, value: p.to })),
      isSystem: false,
    },
  ];
  const rule: IRRule = makeRule(
    {
      nodeId: "gen-marks-unwrap-rule",
      preContext: [{ kind: "any", storeRef: MARKS_UNWRAP_FROM_STORE }],
      keystroke: { kind: "vkey", name: "K_BKSP", modifiers: [] },
      output: [{ kind: "index", storeRef: MARKS_UNWRAP_TO_STORE, offset: 1 }],
      trailingComment: "generated: stepwise backspace unwrap (marks series)",
    },
    { usingKeys: true },
  );
  return { stores, rule };
}

/**
 * The emitted sequences a whole-stack backspace press clears whole, in the
 * order their rules must be tried: longest first, so a multi-mark stack
 * clears in one press instead of matching its own shorter prefix's rule.
 * This is the deliberate bound stated in the module doc (point 3) —
 * attested stacks and their prefixes, plus allowed one-mark pairs under
 * base-plus-mark — NOT every guard-reachable sequence: an unattested
 * multi-mark stack is the residual and is not cleared whole.
 *
 * Every attested stack contributes itself and each emitted prefix (base +
 * first k marks, formed under `outputForm`) — a typist passes through the
 * prefixes while building the stack, and each is a complete on-screen
 * sequence in its own right. A sequence is reachable only when none of its
 * base×mark pairs is blocked (the worklist's blocked combinations);
 * prefixes of a reachable stack are nested, so the first blocked pair ends
 * the run. Under ready-made a prefix that forms a single character is
 * absent: it clears natively. A fallback prefix (no single character)
 * stays — it is on screen as base+mark (issue #2335).
 *
 * Under base-plus-mark, allowed-but-unattested letter+mark pairs join the
 * set (#2335): the guard lets an allowed mark follow its letter whether or
 * not the pair was attested, so the sequence is reachable and one press
 * must clear it whole. Plain base letters (no marks) are deliberately
 * absent under both forms: they carry no rule and backspace keeps its
 * native one-character behaviour for them.
 */
function wholeStackSequences(
  worklist: PlacementWorklist,
  stacks: readonly AttestedStack[],
  outputForm: "ready-made" | "base-plus-mark",
): string[] {
  const blocked = new Set(
    worklist.blockedCombinations.map((b) => `${b.base}\u0000${b.mark}`),
  );
  const sequences = new Set<string>();
  for (const stack of stacks) {
    for (let k = 1; k <= stack.marks.length; k++) {
      const prefix = stack.marks.slice(0, k);
      if (prefix.some((m) => blocked.has(`${stack.base}\u0000${m}`))) break;
      const formed = outputFormString(stack.base + prefix.join(""), outputForm);
      if ([...formed].length > 1) sequences.add(formed);
    }
  }
  if (outputForm === "base-plus-mark") {
    for (const unit of worklist.ownLetterUnits) {
      // Blocked combinations are recorded against the bare base; a composed
      // own-letter unit (é) is blocked through its base (e) as well as
      // through itself.
      const bareBase = [...unit.normalize("NFD")][0] ?? unit;
      for (const { mark } of worklist.markUnits) {
        if (blocked.has(`${unit}\u0000${mark}`) || blocked.has(`${bareBase}\u0000${mark}`)) {
          continue;
        }
        const formed = outputFormString(unit + mark, outputForm);
        if ([...formed].length > 1) sequences.add(formed);
      }
    }
  }
  return [...sequences].sort(
    (a, b) => [...b].length - [...a].length || (a < b ? -1 : a > b ? 1 : 0),
  );
}

function buildWholeStack(
  worklist: PlacementWorklist,
  outputForm: "ready-made" | "base-plus-mark",
  backspace: BackspaceBehaviour,
  stacks: readonly AttestedStack[],
): IRRule[] {
  // Whole-stack is the generated pairing under base-plus-mark, and under
  // ready-made for fallback combinations only (wholeStackSequences omits
  // every single-character prefix there). Peel generates none of these.
  if (backspace !== "whole-stack") return [];
  return wholeStackSequences(worklist, stacks, outputForm).map((sequence, i) =>
    makeRule(
      {
        nodeId: `${MARKS_WHOLESTACK_RULE_PREFIX}${i + 1}`,
        preContext: [...sequence].map((ch) => ({ kind: "char" as const, value: ch })),
        keystroke: { kind: "vkey", name: "K_BKSP", modifiers: [] },
        output: [{ kind: "nul" }],
        trailingComment: MARKS_WHOLESTACK_COMMENT,
      },
      { usingKeys: true },
    ),
  );
}

/**
 * Apply the mark guards to a working-copy IR. Idempotent: previously
 * generated guard groups/stores/rules (recognized by their names/nodeIds) are
 * replaced, never duplicated. A worklist with nothing to block and nothing to
 * unwrap returns the IR unchanged (same reference).
 *
 * `backspace` is the recorded backspace answer (issue #2302); it defaults
 * to `"peel"`, the historical behaviour for completions recorded before
 * the answer existed. `stacks` is the confirmed alphabet's attested-stack
 * list — the whole-stack generator's source table (the same tables as
 * everything else, R5); it is consulted for the base-plus-mark +
 * `whole-stack` pairing, and by the guard for which marks may stack.
 * Buffer-start behaviour is per mark (issue #2374): the worklist's
 * `bareMarkAllowed` channel — ticked marks pass at buffer start and after
 * line breaks, unticked marks are swallowed at buffer start.
 */
export function applyMarkGuards(
  ir: KeyboardIR,
  worklist: PlacementWorklist,
  outputForm: "ready-made" | "base-plus-mark",
  backspace: BackspaceBehaviour = "peel",
  stacks: readonly AttestedStack[] = [],
): MarkGuardsResult {
  const guard = buildGuard(worklist, stacks);
  const guardGroup = guard?.group ?? null;
  const unwrap = buildUnwrap(worklist, outputForm, backspace);
  const wholeStackRules = buildWholeStack(worklist, outputForm, backspace, stacks);

  // Whether the input IR already carries any previously generated artifact
  // that the strip below would remove. Checked before stripping so a
  // worklist with nothing to block/unwrap can still tell "genuinely nothing
  // to do" (return the IR unchanged, same reference) apart from "there was a
  // previous run's guard/unwrap that must be torn down" — otherwise a
  // worklist that regresses from blocked pairs to none would leave stale
  // guards behind (D-6).
  const hadPriorArtifacts =
    ir.groups.some((g) => g.name === MARKS_GUARD_GROUP) ||
    ir.stores.some((s) => isGeneratedStore(s.name)) ||
    ir.groups.some((g) =>
      g.rules.some(
        (r) =>
          r.nodeId === "gen-marks-unwrap-rule" ||
          isWholeStackRule(r) ||
          (ruleLhsKind(r) !== "input" && Object.values(GUARD_HOP_NODE_ID).includes(r.nodeId)) ||
          r.output.some((o) => isUseGroupOutputFor(o, MARKS_GUARD_GROUP)),
      ),
    );

  if (guardGroup === null && unwrap === null && wholeStackRules.length === 0 && !hadPriorArtifacts) {
    return { ir, blockingRuleCount: 0, unwrapPairCount: 0, wholeStackRuleCount: 0 };
  }

  // Strip any previously generated artifacts (idempotent re-run, and the
  // block->none regression above). Never
  // mutates a rule object shared with the input IR — every rule that needs
  // changing is rebuilt as a new object.
  const groups = ir.groups
    .filter((g) => g.name !== MARKS_GUARD_GROUP)
    .map((g) => ({
      ...g,
      rules: g.rules
        .filter(
          (r) =>
            r.nodeId !== "gen-marks-unwrap-rule" &&
            !isWholeStackRule(r) &&
            !(ruleLhsKind(r) !== "input" && Object.values(GUARD_HOP_NODE_ID).includes(r.nodeId)),
        )
        .map((r) =>
          r.output.some((o) => isUseGroupOutputFor(o, MARKS_GUARD_GROUP))
            ? {
                ...r,
                output: r.output.filter((o) => !isUseGroupOutputFor(o, MARKS_GUARD_GROUP)),
              }
            : r,
        )
        // A match/nomatch rule left with no output was only ever the guard
        // hop: one parsed back from a .kmn has lost its generated nodeId.
        // Dropping it lets the hop be re-added whole, comment included.
        .filter((r) => !(ruleLhsKind(r) !== "input" && r.output.length === 0)),
    }));
  const stores = ir.stores
    .filter((s) => !isGeneratedStore(s.name))
    // `context()` after `notany()` compiles only at &VERSION 14.0+ (kmcmplib
    // KM_ERROR_KMCMP_5251171), and the guard rules use exactly that. A
    // starting keyboard declaring an older format version (basic_kbdfr: 10.0)
    // would otherwise fail to compile once the guard is generated. Owner
    // ruling: this raise is automatic, an exception to the "author's separate
    // decision" rule keyIdMinting.ts states for touch-key ids.
    .map((s) => (guard !== null && guard.stores.length > 0 ? withMinimumFormatVersion(s) : s));
  if (guard !== null) stores.push(...guard.stores);

  const entry = entryGroupOf(groups);
  let guardHopSkipped = false;

  if (unwrap !== null && entry !== undefined) {
    stores.push(...unwrap.stores);
    entry.rules = insertBeforeTerminalRules(entry.rules, unwrap.rule);
  }

  if (wholeStackRules.length > 0 && entry !== undefined) {
    // One contiguous block, longest sequence first (buildWholeStack's
    // ordering) — the block helper's contract, not a loop's accident.
    entry.rules = insertBlockBeforeTerminalRules(entry.rules, wholeStackRules);
  }

  if (guardGroup !== null && entry !== undefined) {
    // Enter the guard group after every entry-group rule fires: extend the
    // existing `match` rule when one exists, otherwise add one.
    const existingMatchIndex = entry.rules.findIndex((r) => ruleLhsKind(r) === "match");
    if (existingMatchIndex !== -1) {
      const existingMatch = entry.rules[existingMatchIndex]!;
      const alreadyHasHop = existingMatch.output.some((o) =>
        isUseGroupOutputFor(o, MARKS_GUARD_GROUP),
      );
      const lastOutput = existingMatch.output[existingMatch.output.length - 1];
      const endsWithForeignUseGroup =
        lastOutput !== undefined &&
        isAnyUseGroupOutput(lastOutput) &&
        !isUseGroupOutputFor(lastOutput, MARKS_GUARD_GROUP);
      if (alreadyHasHop) {
        // Already present from a previous run — nothing to do.
      } else if (endsWithForeignUseGroup) {
        // The rule already ends in a use() to some other group; kmcmplib
        // allows only one trailing use() per rule, so the foreign rule is
        // left untouched. Enter the guard at the END of that chain instead
        // (Cameroon's `match > use(deadkeys)` shape); skip only when the
        // chain cannot be followed to a context group that ends it.
        guardHopSkipped = !hopAtChainEnd(groups, groupTargetOf(lastOutput));
      } else {
        const updatedMatch: IRRule = {
          ...existingMatch,
          output: [...existingMatch.output, { kind: "useGroup", groupName: MARKS_GUARD_GROUP }],
        };
        entry.rules = entry.rules.map((r, i) => (i === existingMatchIndex ? updatedMatch : r));
      }
    } else {
      entry.rules = [
        ...entry.rules,
        makeRule(
          {
            nodeId: "gen-marks-guard-hop",
            lhsKind: "match",
            output: [{ kind: "useGroup", groupName: MARKS_GUARD_GROUP }],
            trailingComment: "generated: marks-series guard hop",
          },
          entry,
        ),
      ];
    }
  }

  return {
    ir: {
      ...ir,
      stores,
      groups: guardGroup !== null ? [...groups, guardGroup] : groups,
    },
    blockingRuleCount: guardGroup?.rules.length ?? 0,
    unwrapPairCount: unwrap !== null ? unwrap.stores[0]?.items.length ?? 0 : 0,
    wholeStackRuleCount: wholeStackRules.length,
    ...(guardHopSkipped ? { guardHopSkipped: true } : {}),
  };
}
