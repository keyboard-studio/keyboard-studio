// Small shared IR-traversal helpers for the construction classifiers (spec 041).
import type { KeyboardIR, IRGroup, IRRule, ContextElement } from "@keyboard-studio/contracts";

export interface RuleRef {
  group: IRGroup;
  rule: IRRule;
  location: string;
}

// is stable under comment/whitespace-only edits (FR-006).
export function eachRule(ir: KeyboardIR): RuleRef[] {
  return ir.groups.flatMap((group) =>
    group.rules.map((rule, index) => ({ group, rule, location: `group(${group.name})#${index}` })),
  );
}

export function ruleVkeys(rule: IRRule): string[] {
  return rule.context.flatMap((el) => (el.kind === "vkey" ? [el.name] : []));
}

export function ruleKey(rule: IRRule): ContextElement | undefined {
  return rule.context[rule.context.length - 1];
}

export function ruleContextPrefix(rule: IRRule): ContextElement[] {
  return rule.context.slice(0, -1);
}

export function isKeystrokeRule(rule: IRRule, group: IRGroup): boolean {
  const kind = ruleKey(rule)?.kind;
  return !!group.usingKeys && (kind === "vkey" || kind === "char" || kind === "any" || kind === "notany");
}
