// Fragment resolution for session assignments: MechanismAssignment[] -> the
// substituted .kmn fragment texts, one per unique mechanism, with the
// keyboard-wide output form applied (spec 106 FR-020) and the deadkey /
// layer-switch merges that keep one store pair per deadkey (spec 083 US6).
//
// Shared by applyAssignmentsToIr (the IR-level application) and by the text
// entry point applyAssignments; neither re-derives which fragments to emit.

import type { MechanismAssignment, MechanismRef } from "@keyboard-studio/contracts";
import type { Pattern } from "@keyboard-studio/contracts";
import type { DeadkeyConflict } from "../deadkey-lifecycle/index.js";
import { substituteSlots } from "./substitute.js";
import {
  applyOutputFormSeam,
  DEADKEY_PATTERN,
  DEADKEY_PATTERNS,
  POSTFIX_COMPOSE_PATTERN,
  type OutputFormOptions,
} from "./outputFormSeam.js";

/** One resolved fragment, ready to be lowered and merged. */
export interface ResolvedFragment {
  /** The substituted fragment text. */
  text: string;
  /**
   * Set for pattern fragments (not output-form seam units): a `&`-prefixed
   * store in such a fragment is reported, never hoisted.
   */
  patternId?: string;
  /** Resolution warnings raised before this fragment was pushed (keeps warning order). */
  warningsSoFar: number;
}

export interface ResolvedAssignmentFragments {
  fragments: ResolvedFragment[];
  warnings: string[];
  conflicts: DeadkeyConflict[];
}


/**
 * The `deadkey_single_tap` fragment always carries two escapes that keep the
 * trigger's own character typeable: trigger twice, and trigger then space.
 * An optional `escapes` slot (space-separated tokens, e.g. "double-tap space")
 * records which ones the author kept; a line whose token is absent is
 * dropped. A third token, "altgr", adds `+ [RALT trigger] > char` so AltGr +
 * the trigger types the character directly (sil_cameroon_qwerty's ; deadkey
 * keeps all three). No `escapes` slot means double-tap and space only —
 * assignments recorded before the slot existed keep exactly what they had.
 */
function applyDeadkeyEscapes(text: string, slotValues: Record<string, string>): string {
  const escapes = slotValues["escapes"];
  if (escapes === undefined) return text;
  const kept = new Set(escapes.split(/\s+/).filter((t) => t.length > 0));
  const name = slotValues["deadkeyName"] ?? "";
  const trigger = slotValues["triggerKey"] ?? "";
  const doubleTap = `dk(${name}) + [${trigger}] >`;
  const space = `dk(${name}) + [K_SPACE] >`;
  const lines = text.split("\n").filter((line) => {
    const l = line.trim();
    if (!kept.has("double-tap") && l.startsWith(doubleTap)) return false;
    if (!kept.has("space") && l.startsWith(space)) return false;
    return true;
  });
  const accentChar = slotValues["accentChar"] ?? "";
  if (kept.has("altgr") && trigger !== "" && accentChar !== "") {
    // U+ notation, not a quoted literal: the character may itself be a quote.
    const output = [...accentChar]
      .map((c) => `U+${(c.codePointAt(0) ?? 0).toString(16).toUpperCase().padStart(4, "0")}`)
      .join(" ");
    lines.push(`+ [RALT ${trigger}] > ${output}`);
  }
  return lines.join("\n");
}

/**
 * `postfix_compose` keeps its bare-mark line (`+ [key] > mark`, after the
 * compose rule in source) only while its `escapes` slot carries "bare".
 */
function applyPostfixEscapes(text: string, slotValues: Record<string, string>): string {
  const kept = new Set((slotValues["escapes"] ?? "").split(/\s+/));
  if (kept.has("bare")) return text;
  return text
    .split("\n")
    .filter((line) => !line.trim().startsWith("+ ["))
    .join("\n");
}

/**
 * Stable deduplication key for a MechanismRef: patternId + serialized slotValues.
 * Two refs that would produce identical substituted output collapse to one.
 */
export function mechanismKey(ref: MechanismRef): string {
  const slots = ref.slotValues ?? {};
  const sortedSlots = Object.keys(slots)
    .sort()
    .map((k) => `${k}=${slots[k] ?? ""}`)
    .join(";");
  return `${ref.patternId}::${sortedSlots}`;
}

/**
 * Resolve the physical assignments to their substituted fragments. Touch
 * entries are ignored; refs are deduplicated by (patternId, slotValues).
 */
export function resolveAssignmentFragments(
  assignments: ReadonlyArray<MechanismAssignment>,
  getPattern: (id: string) => Pattern | undefined,
  options: OutputFormOptions = {},
): ResolvedAssignmentFragments {
  const warnings: string[] = [];
  const conflicts: DeadkeyConflict[] = [];

  // Step 1: collect all physical MechanismRefs and deduplicate.
  const seen = new Map<string, MechanismRef>();
  for (const assignment of assignments) {
    if (assignment.modality !== "physical") continue;
    for (const ref of assignment.mechanisms) {
      const key = mechanismKey(ref);
      if (!seen.has(key)) {
        seen.set(key, ref);
      }
    }
  }

  // Merge multiple modifier_as_layer_switch refs into one so that all
  // layer-switch assignments (RAlt and any other generalized modifier combo —
  // see modifierCombos.ts) share a single store(altgrKeys)/store(altgrOutput)
  // pair. Having multiple refs with the same patternId but different slots
  // would produce duplicate store declarations → KMN compile error.
  const LAYER_SWITCH_PATTERN = "modifier_as_layer_switch";
  const layerSwitchRefs = [...seen.values()].filter((r) => r.patternId === LAYER_SWITCH_PATTERN);
  // With an output form recorded the seam pairs keys with outputs itself:
  // joining outputs here would misalign a multi-code-point output.
  if (layerSwitchRefs.length > 1 && options.outputForm === undefined) {
    for (const r of layerSwitchRefs) seen.delete(mechanismKey(r));
    const merged: MechanismRef = {
      ...layerSwitchRefs[0]!,
      slotValues: {
        altgrKeyList: layerSwitchRefs
          .map((r) => r.slotValues?.["altgrKeyList"] ?? "")
          .filter(Boolean)
          .join(" "),
        altgrOutputList: layerSwitchRefs
          .map((r) => r.slotValues?.["altgrOutputList"] ?? "")
          .join(""),
      },
    };
    seen.set(mechanismKey(merged), merged);
  }

  // Merge multiple deadkey_single_tap refs so they produce combined
  // store(bases)/store(output) pairs instead of overwriting each other via the
  // replace-by-name logic (which would silently drop compose rules).
  //
  // Grouping is by (triggerKey, deadkeyName), not by triggerKey alone:
  // - Same trigger AND same name = one deadkey accumulating pairs (the S-02
  //   multi-char flow: a source ref plus its case-pair companion). Merging is
  //   correct pair accumulation, not a conflict (spec 083 US6: the conflict is
  //   about *another* deadkey occupying the trigger).
  // - Same trigger but DIFFERENT names = two distinct deadkey identities
  //   colliding on one key. Each name-group still merges internally so no
  //   pairs are lost, but a `trigger-in-use` conflict is appended to
  //   `conflicts` instead of silently merging. The emitted KMN keeps both
  //   deadkeys' rules and stores (first-wins ordering preserved): it may be
  //   degraded — the second trigger rule is unreachable at runtime — but it
  //   is non-lossy and the collision is explicit.
  const deadkeyRefs = [...seen.values()].filter((r) => r.patternId === DEADKEY_PATTERN);
  if (deadkeyRefs.length > 1) {
    // Group by (triggerKey, deadkeyName); only groups with >1 ref need merging.
    const byTriggerAndName = new Map<string, typeof deadkeyRefs>();
    for (const r of deadkeyRefs) {
      const k = `${r.slotValues?.["triggerKey"] ?? ""}::${r.slotValues?.["deadkeyName"] ?? ""}`;
      if (!byTriggerAndName.has(k)) byTriggerAndName.set(k, []);
      byTriggerAndName.get(k)!.push(r);
    }
    // Merge each multi-ref group into one ref — unless an output form is
    // recorded, when the seam plans each group from its raw refs (a joined
    // accentedForms cannot carry an output of more than one code point, nor
    // a deadkey_single_tap_nfd ref's markChars). The merged ref takes the
    // position of the group's FIRST member in `seen` so first-wins ordering
    // is preserved: with refs [acute, grave, acute], the merged acute group
    // must still emit before grave (delete-then-append would wrongly let the
    // second name win at runtime).
    const mergedOfMember = new Map<string, MechanismRef>();
    const firstMemberKeys = new Set<string>();
    for (const [, group] of byTriggerAndName) {
      if (group.length <= 1 || options.outputForm !== undefined) continue;
      const first = group[0]!;
      const escapes = group.find((r) => r.slotValues?.["escapes"] !== undefined)?.slotValues?.["escapes"];
      const merged: MechanismRef = {
        ...first,
        slotValues: {
          triggerKey:    first.slotValues?.["triggerKey"] ?? "",
          deadkeyName:   first.slotValues?.["deadkeyName"] ?? "",
          baseLetters:   group.map((r) => r.slotValues?.["baseLetters"] ?? "").join(""),
          accentedForms: group.map((r) => r.slotValues?.["accentedForms"] ?? "").join(""),
          // Double-tap emits the first ref's accentChar (consistent with single-char case).
          accentChar: first.slotValues?.["accentChar"] ?? "",
          // The deadkey's escapes are the author's choice for the whole
          // deadkey — the first ref that recorded one carries it.
          ...(escapes !== undefined ? { escapes } : {}),
        },
      };
      for (const r of group) mergedOfMember.set(mechanismKey(r), merged);
      firstMemberKeys.add(mechanismKey(first));
    }
    if (mergedOfMember.size > 0) {
      const emitted = new Set<MechanismRef>();
      const reordered = new Map<string, MechanismRef>();
      for (const [key, ref] of seen) {
        const merged = mergedOfMember.get(key);
        if (merged === undefined) {
          reordered.set(key, ref);
        } else if (firstMemberKeys.has(key) && !emitted.has(merged)) {
          // First member's slot: emit the merged group here, in place.
          reordered.set(mechanismKey(merged), merged);
          emitted.add(merged);
        }
        // Non-first members of a merged group are dropped.
      }
      seen.clear();
      for (const [key, ref] of reordered) seen.set(key, ref);
    }

    // First-wins at runtime: mergeGroupBlock PREPENDS each fragment's lines
    // and Keyman fires the first matching rule, so the last-processed
    // fragment's trigger rule would win. Reverse the deadkey refs among their
    // own slots so the FIRST-assigned deadkey's trigger rule is emitted first
    // and keeps working while the collision is unresolved. Non-deadkey refs
    // keep their positions; only relative order within deadkey refs changes.
    const deadkeyKeys = [...seen.keys()].filter(
      (k) => DEADKEY_PATTERNS.has(seen.get(k)?.patternId ?? ""),
    );
    if (deadkeyKeys.length > 1) {
      // Unmerged refs (an output form is recorded) reverse as whole
      // trigger + name groups, so each deadkey's own pairs keep their order.
      const groups = new Map<string, MechanismRef[]>();
      for (const k of deadkeyKeys) {
        const r = seen.get(k)!;
        const g = `${r.slotValues?.["triggerKey"] ?? ""}::${r.slotValues?.["deadkeyName"] ?? ""}`;
        groups.set(g, [...(groups.get(g) ?? []), r]);
      }
      const reversedValues = [...groups.values()].reverse().flat();
      const swapped = new Map(
        deadkeyKeys.map((k, i) => [k, reversedValues[i]!] as const),
      );
      const reordered = new Map<string, MechanismRef>();
      for (const [key, ref] of seen) {
        const replacement = swapped.get(key);
        if (replacement !== undefined) {
          reordered.set(mechanismKey(replacement), replacement);
        } else {
          reordered.set(key, ref);
        }
      }
      seen.clear();
      for (const [key, ref] of reordered) seen.set(key, ref);
    }

    // Cross-name trigger sharing: distinct deadkey identities on one key.
    // Singles (never merged) count here too — the check runs over every
    // surviving deadkey ref, not just the merged groups.
    const namesByTrigger = new Map<string, Set<string>>();
    for (const r of seen.values()) {
      if (!DEADKEY_PATTERNS.has(r.patternId)) continue;
      const trigger = r.slotValues?.["triggerKey"] ?? "";
      const name = r.slotValues?.["deadkeyName"] ?? "";
      if (!namesByTrigger.has(trigger)) namesByTrigger.set(trigger, new Set());
      namesByTrigger.get(trigger)!.add(name);
    }
    for (const [trigger, names] of namesByTrigger) {
      if (names.size <= 1) continue;
      const sortedNames = [...names].sort();
      conflicts.push({
        kind: "trigger-in-use",
        message:
          `[pattern-apply] deadkey_single_tap refs with different deadkey names ` +
          `(${sortedNames.map((n) => `"${n}"`).join(", ")}) share trigger key ` +
          `"${trigger === "" ? "(none)" : trigger}": only the first trigger rule wins ` +
          `at runtime. Both deadkeys' rules and stores were kept (no pairs lost); ` +
          `the author must choose merge / reassign / cancel.`,
        keys: trigger === "" ? [] : [trigger],
        names: sortedNames,
      });
    }
  }

  if (seen.size === 0) {
    return { fragments: [], warnings, conflicts };
  }

  // Step 2: resolve each unique ref to a substituted fragment, every output
  // in the keyboard-wide form (spec 106 FR-020; see outputFormSeam.ts).
  const fragments: ResolvedFragment[] = [];

  for (const unit of applyOutputFormSeam([...seen.values()], options)) {
    if (unit.kind === "raw") {
      fragments.push({
        warningsSoFar: warnings.length,
        text: unit.escapeSlots !== undefined ? applyDeadkeyEscapes(unit.text, unit.escapeSlots) : unit.text,
      });
      continue;
    }
    const ref = unit.ref;
    const pattern = getPattern(ref.patternId);
    if (pattern === undefined) {
      warnings.push(
        `[pattern-apply] unknown patternId "${ref.patternId}" — fragment skipped`
      );
      continue;
    }

    // Handle patterns with an empty or whitespace-only kmnFragment gracefully:
    // nothing to inject, no error.
    if (!pattern.kmnFragment || pattern.kmnFragment.trim() === "") {
      continue;
    }

    const slotValues = ref.slotValues ?? {};
    const { text, unresolved } = substituteSlots(pattern.kmnFragment, slotValues);

    // Validate required slots: a question with required === undefined defaults to true.
    const missingRequired: string[] = [];
    for (const question of pattern.questions) {
      const isRequired = question.required !== false;
      if (isRequired && unresolved.includes(question.id)) {
        missingRequired.push(question.id);
      }
    }

    if (missingRequired.length > 0) {
      warnings.push(
        `[pattern-apply] pattern "${ref.patternId}" missing required slot(s): ` +
          missingRequired.join(", ") +
          " — fragment skipped"
      );
      continue;
    }

    // Warn about unresolved optional slots but still emit the fragment.
    const optionalUnresolved = unresolved.filter(
      (id) => !missingRequired.includes(id)
    );
    if (optionalUnresolved.length > 0) {
      warnings.push(
        `[pattern-apply] pattern "${ref.patternId}" has unresolved optional slot(s): ` +
          optionalUnresolved.join(", ") +
          " — emitting fragment with placeholder(s) intact"
      );
    }

    fragments.push({
      warningsSoFar: warnings.length,
      patternId: ref.patternId,
      text: DEADKEY_PATTERNS.has(ref.patternId)
        ? applyDeadkeyEscapes(text, slotValues)
        : ref.patternId === POSTFIX_COMPOSE_PATTERN
          ? applyPostfixEscapes(text, slotValues)
          : text,
    });
  }

  return { fragments, warnings, conflicts };
}

