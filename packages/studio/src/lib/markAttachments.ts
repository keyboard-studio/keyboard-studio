// markAttachments — derive, from the marks series' placement worklist, which
// bases each lone combining mark may compose onto (spec 106 FR-021, R5).
//
// The engine's output-form seam turns a lone-mark key into a postfix compose
// rule under ready-made, over exactly these bases: the bare letters the
// designer placed, minus the combinations the attachment matrix blocked —
// plus, for a mark that stacks on an earlier mark in an attested stack, the
// precomposed prefix character (issue #2335): in e + circumflex + acute the
// acute key follows the precomposed e-circumflex on screen under ready-made,
// so that character must be one of acute's bases or the stack can never
// compose to its single ready-made character.

import type { AttestedStack, PlacementWorklist } from "@keyboard-studio/contracts";

/**
 * Per mark, the allowed bases (each a single code point): bare bases whose
 * NFD is themselves, then the single-code-point precomposed prefixes of
 * attested stacks the mark completes. `stacks` is optional so callers
 * without the confirmed alphabet keep the bare-base behaviour.
 */
export function markAttachmentsFromWorklist(
  worklist: PlacementWorklist,
  stacks: readonly AttestedStack[] = [],
): Record<string, string[]> {
  const bareBases = worklist.ownLetterUnits.filter((unit) => [...unit.normalize("NFD")].length === 1);
  const blockedByMark = new Map<string, Set<string>>();
  for (const b of worklist.blockedCombinations) {
    const set = blockedByMark.get(b.mark) ?? new Set<string>();
    set.add(b.base);
    blockedByMark.set(b.mark, set);
  }

  // Stacking prefixes per mark, in stack order. A stack whose case
  // counterpart base is also a placed letter stacks the same way (the
  // mark-guards allowed-context walk makes the same counterpart step), so
  // the capital prefix joins the mark's bases alongside the small one when
  // the capital base is placed. The first blocked pair in the run ends it:
  // a prefix built on a blocked combination is unreachable, so the mark
  // after it gets no base from this stack.
  const bareBaseSet = new Set(bareBases);
  const caseCounterparts = stacks.flatMap((stack) => {
    const other =
      stack.base === stack.base.toUpperCase() ? stack.base.toLowerCase() : stack.base.toUpperCase();
    return other !== stack.base && bareBaseSet.has(other) ? [{ ...stack, base: other }] : [];
  });
  const prefixesByMark = new Map<string, string[]>();
  for (const stack of [...stacks, ...caseCounterparts]) {
    for (let k = 1; k < stack.marks.length; k++) {
      const run = stack.marks.slice(0, k + 1);
      if (run.some((m) => blockedByMark.get(m)?.has(stack.base))) break;
      const prefix = (stack.base + stack.marks.slice(0, k).join("")).normalize("NFC");
      if ([...prefix].length !== 1) continue;
      const mark = stack.marks[k]!;
      const list = prefixesByMark.get(mark) ?? [];
      if (!list.includes(prefix)) list.push(prefix);
      prefixesByMark.set(mark, list);
    }
  }

  const out: Record<string, string[]> = {};
  for (const { mark } of worklist.markUnits) {
    const blocked = blockedByMark.get(mark) ?? new Set<string>();
    const bases = bareBases.filter((base) => !blocked.has(base));
    for (const prefix of prefixesByMark.get(mark) ?? []) {
      if (!bases.includes(prefix)) bases.push(prefix);
    }
    out[mark] = bases;
  }
  return out;
}
