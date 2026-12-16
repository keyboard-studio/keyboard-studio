// outputFormUniformity — projection-time assertion (spec 106 plan P2.4) that
// the generated keyboard text follows the one output form. Diagnostic only:
// the projection pushes a warning, never user-facing.
//
// A "run" is a maximal sequence of adjacent literal characters in one rule
// output or one store. Under base-plus-mark a run must already be NFD; under
// ready-made it must already be NFC (no base+mark pair with a single-character
// form left decomposed). Touch layout U_ ids are checked the same way
// (issue #2335): an id whose decode is in the wrong form must be covered by
// a generated touch-form rule.

import { decodeUnicodeKeyId, ruleContextElements } from "@keyboard-studio/contracts";
import type { KeyboardIR, OutputForm } from "@keyboard-studio/contracts";
import { collectTouchUnicodeKeyIds, parseKmn, TOUCH_FORM_COMMENT } from "@keyboard-studio/engine";

function runsOf(ir: KeyboardIR): string[] {
  const runs: string[] = [];
  for (const group of ir.groups) {
    for (const rule of group.rules) {
      let run = "";
      for (const el of rule.output) {
        if (el.kind === "char") {
          run += el.value;
        } else if (run !== "") {
          runs.push(run);
          run = "";
        }
      }
      if (run !== "") runs.push(run);
    }
  }
  for (const store of ir.stores) {
    if (store.isSystem) continue;
    let run = "";
    for (const item of store.items) {
      if (item.kind === "char") {
        run += item.value;
      } else if (run !== "") {
        runs.push(run);
        run = "";
      }
    }
    if (run !== "") runs.push(run);
  }
  return runs;
}

/** The distinct runs in `kmn` that are in the wrong form for `form`. */
export function formViolations(kmn: string, keyboardId: string, form: OutputForm): Set<string> {
  const target = form === "base-plus-mark" ? "NFD" : "NFC";
  const bad = new Set<string>();
  for (const run of runsOf(parseKmn(kmn, keyboardId).ir)) {
    if (run.normalize(target) !== run) bad.add(run);
  }
  return bad;
}

const hex = (s: string): string =>
  [...s].map((c) => `U+${(c.codePointAt(0) ?? 0).toString(16).toUpperCase().padStart(4, "0")}`).join(" ");

/**
 * Warning text for runs the assignments introduced in the wrong form, or
 * `undefined` when none. `before` is the violation set of the text the
 * assignments were applied to, so the starting keyboard's own text is not blamed.
 */
export function outputFormWarning(
  before: ReadonlySet<string>,
  after: ReadonlySet<string>,
  form: OutputForm,
): string | undefined {
  const introduced = [...after].filter((run) => !before.has(run));
  if (introduced.length === 0) return undefined;
  return `[project-working-copy] output form ${form} not uniform in generated rules: ${introduced
    .map(hex)
    .join(", ")}`;
}

/**
 * Touch layout U_ ids whose decode is in the wrong form for `form` and that
 * no generated touch-form rule in `kmn` covers (issue #2335). The generated
 * rules (step 2.8b) normally cover every such id, so a non-empty result
 * means a hand-written rule claimed the id (generation skips those — the
 * author's rule wins) or the generation regressed. Diagnostic only, same
 * channel as {@link outputFormWarning}.
 */
export function touchLayoutFormViolations(
  touchLayoutJson: string,
  kmn: string,
  keyboardId: string,
  form: OutputForm,
): Set<string> {
  const ids = collectTouchUnicodeKeyIds(touchLayoutJson);
  const bad = new Set<string>();
  if (ids === null) return bad;
  const target = form === "base-plus-mark" ? "NFD" : "NFC";
  const covered = new Set<string>();
  for (const group of parseKmn(kmn, keyboardId).ir.groups) {
    for (const rule of group.rules) {
      if (rule.trailingComment !== TOUCH_FORM_COMMENT) continue;
      for (const el of ruleContextElements(rule)) {
        if (el.kind === "vkey") covered.add(el.name);
      }
    }
  }
  for (const id of ids) {
    const decoded = decodeUnicodeKeyId(id);
    if (decoded === undefined) continue;
    if (decoded.normalize(target) !== decoded && !covered.has(id)) bad.add(id);
  }
  return bad;
}

/** Warning text for uncovered wrong-form touch ids, or `undefined` when none. */
export function touchLayoutFormWarning(
  violations: ReadonlySet<string>,
  form: OutputForm,
): string | undefined {
  if (violations.size === 0) return undefined;
  return `[project-working-copy] output form ${form} not uniform in touch layout ids: ${[...violations].join(", ")}`;
}
