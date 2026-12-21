import type {
  ContextElement,
  IRGroup,
  IRRule,
  OutputElement,
  TargetSelector,
} from "./keyboard-ir.js";

// The touch key↔rule join's struck-key resolution (§2.1) depends on this: the struck key is
// the first vkey element after plus-separators are filtered out.
/** True for the codec's synthetic `+` element marking where pre-context ends and the keystroke begins. */
export function isPlusSeparator(el: { kind: string; text?: string }): boolean {
  return el.kind === "raw" && el.text?.trim() === "+";
}

// Readers (spec 116 FR-032..FR-036). Following kmcmplib: in a `using keys` group the keystroke
// is the single element after the last `+`, or the last element without one; other groups have
// no keystroke. Offsets (`index(s,n)`, `context(n)`) count 1-based over
// `[nul?, ...conditions, ...preContext, keystroke?]`, never the separator.

export interface RuleElementLike {
  kind: string;
  text?: string;
}

export interface RuleLike<E extends RuleElementLike = RuleElementLike> {
  context: readonly E[];
  matchKind?: "match" | "nomatch" | undefined;
}

export interface RuleGroupLike {
  usingKeys: boolean;
}

export type LhsKind = "match" | "nomatch" | "input";

const PREFIX_RES = { platform: /^platform\s*\(/i, layer: /^layer\s*\(/i };

function isNul(el: RuleElementLike): boolean {
  return el.kind === "raw" && el.text?.trim().toLowerCase() === "nul";
}

// `if()`, `baselayout()` and `platform(...)` (typed or raw) produce no context character.
function isCondition(el: RuleElementLike): boolean {
  return (
    ["if", "baselayout", "platform"].includes(el.kind) ||
    (el.kind === "raw" && hasRawCallPrefix(el.text ?? "", "platform"))
  );
}

interface Parts<E> {
  /** Leading `nul` and conditions, in source order. */
  head: E[];
  preContext: E[];
  keystroke: E | undefined;
  extras: E[];
}

function split<E extends RuleElementLike>(rule: RuleLike<E>, usingKeys: boolean): Parts<E> {
  const parts: Parts<E> = { head: [], preContext: [], keystroke: undefined, extras: [] };
  if (rule.matchKind !== undefined) return parts;
  const context = rule.context;
  let start = context.findIndex((el) => !isNul(el) && !isCondition(el));
  if (start < 0) start = context.length;
  parts.head = context.slice(0, start);
  const body = context.slice(start);
  const separator = usingKeys ? body.map((el) => isPlusSeparator(el)).lastIndexOf(true) : -1;
  const before = body.slice(0, separator < 0 ? body.length : separator).filter((el) => !isPlusSeparator(el));
  if (!usingKeys) {
    parts.preContext = before;
  } else if (separator < 0) {
    parts.keystroke = before.pop();
    parts.preContext = before;
  } else {
    parts.preContext = before;
    [parts.keystroke, ...parts.extras] = body.slice(separator + 1);
  }
  return parts;
}

export function ruleLhsKind(rule: { matchKind?: "match" | "nomatch" | undefined }): LhsKind {
  return rule.matchKind ?? "input";
}

export function ruleHasNulContext(rule: RuleLike): boolean {
  return split(rule, false).head.some(isNul);
}

/** The head run of `if`/`baselayout`/`platform` conditions, without `nul`. */
export function ruleConditions<E extends RuleElementLike>(rule: RuleLike<E>): E[] {
  return split(rule, false).head.filter((el) => !isNul(el));
}

/** Context elements between the head run and the keystroke (no separator, no `nul`). */
export function rulePreContext<E extends RuleElementLike>(
  rule: RuleLike<E>,
  group: RuleGroupLike,
): E[] {
  return split(rule, group.usingKeys).preContext;
}

/** Undefined for `match`/`nomatch` rules and outside `using keys` groups. */
export function ruleKeystroke<E extends RuleElementLike>(
  rule: RuleLike<E>,
  group: RuleGroupLike,
): E | undefined {
  return split(rule, group.usingKeys).keystroke;
}

/** {@link ruleKeystroke} assuming a `using keys` group, for call sites with no group in scope. */
export function ruleKeystrokeLoose<E extends RuleElementLike>(rule: RuleLike<E>): E | undefined {
  return split(rule, true).keystroke;
}

function upToKeystroke<E>(parts: Parts<E>): E[] {
  const list = [...parts.head, ...parts.preContext];
  if (parts.keystroke !== undefined) list.push(parts.keystroke);
  return list;
}

/** All context elements in source order minus the `+` separator, read as a `using keys` rule. */
export function ruleContextElements<E extends RuleElementLike>(rule: RuleLike<E>): E[] {
  const parts = split(rule, true);
  return [...upToKeystroke(parts), ...parts.extras];
}

/** Elements after the first keystroke element; kmcmplib warns and ignores them. */
export function ruleExtraKeystrokeElements<E extends RuleElementLike>(
  rule: RuleLike<E>,
  group: RuleGroupLike,
): E[] {
  return split(rule, group.usingKeys).extras;
}

/** The context element a 1-based `index(s,n)` / `context(n)` offset names. */
export function elementAtOffset<E extends RuleElementLike>(
  rule: RuleLike<E>,
  group: RuleGroupLike,
  n: number,
): E | undefined {
  if (!Number.isInteger(n) || n < 1) return undefined;
  return upToKeystroke(split(rule, group.usingKeys))[n - 1];
}

// Writers (spec 116 FR-036)

export interface MakeRuleParts {
  lhsKind?: LhsKind;
  nulContext?: boolean;
  conditions?: ContextElement[];
  preContext?: ContextElement[];
  keystroke?: ContextElement;
  output: OutputElement[];
  nodeId: string;
  trailingComment?: string;
  targetSelector?: TargetSelector;
  ownedByPattern?: string;
  ownedByBehaviour?: string;
  rulesStepAdded?: true;
  sourceLine?: number;
}

type ExtraKey = "targetSelector" | "ownedByPattern" | "ownedByBehaviour" | "rulesStepAdded" | "sourceLine";
type RuleExtras = { [K in ExtraKey]?: MakeRuleParts[K] | undefined };

function copyExtras(from: RuleExtras, to: RuleExtras): void {
  if (from.targetSelector !== undefined) to.targetSelector = from.targetSelector;
  if (from.ownedByPattern !== undefined) to.ownedByPattern = from.ownedByPattern;
  if (from.ownedByBehaviour !== undefined) to.ownedByBehaviour = from.ownedByBehaviour;
  if (from.rulesStepAdded !== undefined) to.rulesStepAdded = from.rulesStepAdded;
  if (from.sourceLine !== undefined) to.sourceLine = from.sourceLine;
}

/**
 * An `IRRule` shaped as the codec parser produces it: the `+` separator is written only
 * between a non-empty lead (`nul`, conditions, pre-context) and a keystroke in a `using keys` group.
 */
export function makeRule(parts: MakeRuleParts, group: Pick<IRGroup, "usingKeys">): IRRule {
  const lhsKind = parts.lhsKind ?? "input";
  const context: ContextElement[] = [];
  if (lhsKind === "input") {
    if (parts.nulContext === true) context.push({ kind: "raw", text: "nul" });
    context.push(...(parts.conditions ?? []), ...(parts.preContext ?? []));
    if (parts.keystroke !== undefined) {
      if (context.length > 0 && group.usingKeys) context.push({ kind: "raw", text: "+" });
      context.push(parts.keystroke);
    }
  }
  const rule: IRRule = { nodeId: parts.nodeId, context, output: parts.output };
  if (parts.trailingComment !== undefined) rule.trailingComment = parts.trailingComment;
  if (lhsKind !== "input") rule.matchKind = lhsKind;
  copyExtras(parts, rule);
  return rule;
}

/** A new rule with the patched parts replaced; `keystroke: undefined` given explicitly removes it. */
export function withRuleParts(
  rule: IRRule,
  group: Pick<IRGroup, "usingKeys">,
  patch: Partial<Pick<MakeRuleParts, "nulContext" | "conditions" | "preContext" | "output" | "lhsKind">> & {
    keystroke?: ContextElement | undefined;
  },
): IRRule {
  const parts: MakeRuleParts = {
    lhsKind: patch.lhsKind ?? ruleLhsKind(rule),
    nulContext: patch.nulContext ?? ruleHasNulContext(rule),
    conditions: patch.conditions ?? ruleConditions(rule),
    preContext: patch.preContext ?? rulePreContext(rule, group),
    output: patch.output ?? rule.output,
    nodeId: rule.nodeId,
  };
  const keystroke = "keystroke" in patch ? patch.keystroke : ruleKeystroke(rule, group);
  if (keystroke !== undefined) parts.keystroke = keystroke;
  if (rule.trailingComment !== undefined) parts.trailingComment = rule.trailingComment;
  copyExtras(rule, parts);
  return makeRule(parts, group);
}

/** Strict whole-text reading of a raw `layer('x')`, `platform('x')` or `set(&layer='x')` call. */
export type RawElementClass =
  | { kind: "layer"; value: string }
  | { kind: "platform"; value: string }
  | { kind: "setLayer"; value: string }
  | { kind: "other" };

const QUOTED = `\\s*(?:'([^']*)'|"([^"]*)")\\s*\\)$`;
const CALL_RES = [
  ["layer", new RegExp(`^layer\\(${QUOTED}`, "i")],
  ["platform", new RegExp(`^platform\\(${QUOTED}`, "i")],
  ["setLayer", new RegExp(`^set\\(\\s*&layer\\s*=${QUOTED}`, "i")],
] as const;

export function classifyRawElement(text: string): RawElementClass {
  const trimmed = text.trim();
  for (const [kind, re] of CALL_RES) {
    const match = re.exec(trimmed);
    if (match) return { kind, value: (match[1] ?? match[2]) as string };
  }
  return { kind: "other" };
}

/** Loose reading: the trimmed text merely starts like a `platform(` / `layer(` call. */
export function hasRawCallPrefix(text: string, fn: "platform" | "layer"): boolean {
  return PREFIX_RES[fn].test(text.trim());
}
