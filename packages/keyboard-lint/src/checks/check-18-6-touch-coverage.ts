// Check 18.6 (touch surface) — KM_LINT_TOUCH_UNCOVERED: sibling code on the
// desktop check's criterion row (18.6-inventory-fully-covered), not a second
// criterion — criteria.json count is test-enforced. No origin condition
// (imported bases are the primary audience), no raw-fragment skip (walks a
// TouchLayoutIR, not IR rules). Traversal is contracts' computeTouchCoverage;
// this package cannot import engine (`lint-not-to-engine`, spec §10).
//
// SPEC 058: also hosts the three JOINED 18.6 codes — KM_LINT_TOUCH_KEY_NO_RULE,
// KM_LINT_TOUCH_RULE_ORPHAN, KM_HINT_TOUCH_KEY_ID_CASE. They live here, not in
// the desktop module, because they answer rules-vs-layout join questions and
// must fire on imported keyboards. No criteria.json rows (lintRuleId is 1:1
// with a row); every code stays WARNING-OR-HINT — Developer has exactly one
// error (0x05A, routed to Layer A′) and this package ships zero error checks.
// Detection for all three is in contracts (spec 058 T114, FR-040); the
// English prose composed from structured `fields` is what remains here.

import {
  computeTouchCoverage, findDeadTouchKeys, findTouchKeyIdCaseMismatches, findTouchRuleOrphans,
  formatUncoveredTouchMessage, toUPlusNotation,
  type KeyboardIR, type LintFinding, type TouchKeyRuleIndex, type TouchLayoutIR,
} from "@keyboard-studio/contracts";
import { makeLocation } from "./_shared.js";

type JoinedInputs = { ir: KeyboardIR; layout: TouchLayoutIR; ruleIndex: TouchKeyRuleIndex };

/**
 * One finding per inventory char with no reachable touch mechanism. With a
 * ruleIndex (spec 063 FR-007) a T_* key whose output lives in a .kmn rule is
 * credited; the IR beside it feeds the contracts resolver (spec 104 T025) —
 * an index without its IR falls back to legacy crediting, never a crash.
 */
export function checkTouchCoverage(
  layout: TouchLayoutIR,
  inventory: readonly string[],
  touchLayoutPath: string,
  ruleIndex?: TouchKeyRuleIndex,
  ir?: KeyboardIR
): LintFinding[] {
  const { uncovered } = computeTouchCoverage(
    layout, inventory,
    ruleIndex !== undefined ? { ruleIndex, ...(ir !== undefined ? { ir } : {}) } : {}
  );
  return uncovered.map((ch) => {
    const chNFC = ch.normalize("NFC");
    return {
      code: "KM_LINT_TOUCH_UNCOVERED",
      severity: "warning",
      layer: "C",
      message: `${formatUncoveredTouchMessage(chNFC)}.`,
      location: makeLocation(touchLayoutPath),
      hint: `Add "${chNFC}" (${toUPlusNotation(chNFC)}) to the touch layout — e.g. as a longpress (sk) option, ` +
        `a flick direction, or a multitap entry on a reachable key in the touch gallery.`,
    };
  });
}

// KM_LINT_TOUCH_KEY_NO_RULE (0x092 analogue): a T_XXXX key with no rule is
// pressable to no effect. The exemptions in findDeadTouchKeys are the design
// — each is a real idiom for a legitimately rule-less key; without them this
// fires thousands of times on the corpus.
export function checkTouchKeyNoRule(inputs: JoinedInputs, touchLayoutPath: string): LintFinding[] {
  return findDeadTouchKeys(inputs).map((finding) => {
    const keyId = String(finding.fields.keyId);
    const addRule = `Add a rule such as \`+ [${keyId}] > <output>\`, or rename the key ` +
      `to a self-outputting \`U_<HEX>\` id`;
    return {
      code: "KM_LINT_TOUCH_KEY_NO_RULE",
      severity: finding.severity,
      layer: "C",
      message: `Touch key "${keyId}" (${String(finding.fields.platform)} layer ` +
        `"${String(finding.fields.layerId)}") has no rule, so pressing it does nothing.`,
      location: makeLocation(touchLayoutPath),
      hint: finding.fields.hasOpaque === true
        ? `${addRule}. Reported as a hint only because this keyboard contains content the parser ` +
          `could not read, which may already define a rule for this key.`
        : `${addRule} (which needs no rule). If the key is meant to be inert, give it a sentinel id ` +
          `such as \`T_BLANK\` with \`sp\` 9 or 10.`,
    };
  });
}

// KM_LINT_TOUCH_RULE_ORPHAN: a rule keyed on an id no reachable key carries
// (sil_cameroon_azerty ships exactly this). Fires only when a layout exists —
// that guard lives in the detector. The near-miss case earns its keep: a U_
// id self-outputs before any rule runs, silently bypassing the guard rule.
export function checkTouchRuleOrphan(inputs: JoinedInputs, touchLayoutPath: string): LintFinding[] {
  return findTouchRuleOrphans(inputs).map((finding) => {
    const keyId = String(finding.fields.keyIdAsWritten);
    const nearMiss = finding.fields.nearMissId;
    const [message, hint]: [string, string] =
      finding.fields.reason === "unreachable-layer"
        ? [
            `A rule is keyed on touch key "${keyId}", which exists only on a layer nothing navigates to.`,
            `Add a \`nextlayer\` path to the layer carrying "${keyId}", or move the key onto a layer ` +
            `reachable from "default".`,
          ]
        : typeof nearMiss === "string" && finding.fields.nearMissSelfOutputs === true
          ? [
              `A rule is keyed on touch key "${keyId}", but no key carries that id — the layout has ` +
            `"${nearMiss}" instead, which outputs its character directly and therefore bypasses the rule.`,
              `Rename the layout key "${nearMiss}" to "${keyId}" so the rule fires. As "${nearMiss}" it ` +
            `self-outputs before any rule runs, so any guard on "${keyId}" is silently skipped.`,
            ]
          : [
              `A rule is keyed on touch key "${keyId}", but no key of any layer of any platform carries that id.`,
              `Add a key with id "${keyId}" to the touch layout, or remove the rule if the character ` +
            `is reached another way.`,
            ];
    return {
      code: "KM_LINT_TOUCH_RULE_ORPHAN",
      severity: "warning",
      layer: "C",
      message,
      location: makeLocation(touchLayoutPath),
      hint,
    };
  });
}

// KM_HINT_TOUCH_KEY_ID_CASE: kmcmplib interns key names case-insensitively
// (compiles here); Developer's validator compares case-sensitively and warns.
// Hint severity — nothing is broken, it is latent.
export function checkTouchKeyIdCase(
  inputs: { layout: TouchLayoutIR; ruleIndex: TouchKeyRuleIndex },
  touchLayoutPath: string
): LintFinding[] {
  return findTouchKeyIdCaseMismatches(inputs).map((finding) => {
    const keyId = String(finding.fields.keyId);
    const differing = finding.fields.ruleSpellings as readonly string[];
    return {
      code: "KM_HINT_TOUCH_KEY_ID_CASE",
      severity: "hint",
      layer: "C",
      message: `Touch key "${keyId}" is spelled ${differing.map((s) => `"${s}"`).join(", ")} in its rule(s). ` +
        `This compiles here, but Keyman Developer compares key ids case-sensitively and will warn.`,
      location: makeLocation(touchLayoutPath),
      hint: `Use one spelling in both places — e.g. rename the rule's key to "${keyId}" — so the ` +
        `keyboard is warning-free in Keyman Developer too.`,
    };
  });
}
