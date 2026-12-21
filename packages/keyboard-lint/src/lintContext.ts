// lintWithContext(): package-internal entry carrying the optional inputs the
// locked LintEngineService.lint() cannot (inventory/keyboardIR are absent at
// phase-exit gates). Each optional input gates its checks; absent -> silently
// skipped, so no other surface's findings change.

import type {
  CriteriaLintInput, DocLintInput, KeyboardIR, LinguistInventory, LintFinding,
  ToleranceReport, TouchLayoutIR, VirtualFS,
} from "@keyboard-studio/contracts";
import { runCriteriaChecks } from "./criteriaChecks.js";
import { parseTouchLayout, touchLayoutPath } from "./parsers/parseTouchLayout.js";
import { checkLongpress } from "./checks/check-18-1-longpress.js";
import { checkTouchRows } from "./checks/check-18-2-touch-rows.js";
import { checkKeysPerRow } from "./checks/check-18-3-keys-per-row.js";
import {
  checkControlKeyDrift, checkTouchDuplicateKeyId, checkTouchMissingRequiredKey,
} from "./checks/check-18-4-control-key-drift.js";
import { checkLayerSwitchReturn, checkTouchMissingLayer } from "./checks/check-18-5-layer-switch-return.js";
import { checkInventoryCoverage } from "./checks/check-18-6-inventory-coverage.js";
import {
  checkTouchCoverage, checkTouchKeyIdCase, checkTouchKeyNoRule, checkTouchRuleOrphan,
} from "./checks/check-18-6-touch-coverage.js";
import { checkContextTolerance } from "./checks/check-19-x-context-tolerance.js";
import { resolveJoinedCheckInputs } from "./checks/_shared.js";
import { mergeResults } from "./checks/criteria/_shared.js";
import { checkHistoryOrder } from "./checks/docs/check-3-3-history-order.js";
import { checkHistoryCumulative } from "./checks/docs/check-3-4-history-cumulative.js";
import { checkHistoryEntryFormat } from "./checks/docs/check-3-5-history-entry-format.js";
import { checkHistoryVersionMatch } from "./checks/docs/check-3-6-7-1-version-match.js";
import { checkHistoryStaleFileRefs } from "./checks/docs/check-3-7-history-stale-refs.js";
import { checkCopyrightHolder } from "./checks/docs/check-4-7-copyright-holder.js";
import { checkReadmeTargets } from "./checks/docs/check-5-7-readme-targets.js";
import { checkHtmlWellFormed } from "./checks/docs/check-11-5-html-wellformed.js";
import { checkOskLayersListed } from "./checks/docs/check-11-2-osk-layers.js";
import { checkOskImageConstrained } from "./checks/docs/check-11-8-osk-image.js";
import { checkDataStatesComplete } from "./checks/docs/check-11-6-data-states.js";
import { checkPagenameFormat } from "./checks/docs/check-11-7-pagename-format.js";
import { checkBodyParity } from "./checks/docs/check-11-9-body-parity.js";
import { checkStyleParity } from "./checks/docs/check-11-10-style-parity.js";

type RunResult = { findings: LintFinding[]; verifiedByCode: Map<string, string[]> };

/**
 * US7/FR-019 documentation checks (thirteen codes; 3.6/7.1 share a module)
 * plus 11.2/11.8, in criteria order. Pure and total: absent input members
 * name their met-moot reason rather than silently passing.
 */
export function runDocChecks(input: DocLintInput): RunResult {
  const merged = mergeResults(...[
    checkHistoryOrder, checkHistoryCumulative, checkHistoryEntryFormat, checkHistoryVersionMatch,
    checkHistoryStaleFileRefs, checkCopyrightHolder, checkReadmeTargets, checkHtmlWellFormed,
    checkOskLayersListed, checkOskImageConstrained, checkDataStatesComplete, checkPagenameFormat,
    checkBodyParity, checkStyleParity,
  ].map((check) => check(input)));
  // checkHistoryVersionMatch verifies two codes with the same lines.
  const v36 = merged.verifiedByCode.get("KM_LINT_HISTORY_VERSION_MISMATCH");
  if (v36 !== undefined) merged.verifiedByCode.set("KM_LINT_KMN_VERSION_MISMATCH", v36);
  return merged;
}

/**
 * Optional compile-gate inputs. Gates: Phase E -> 18.1–18.5 (no context);
 * compile -> 18.6 desktop (keyboardIR + inventory), 19.x (toleranceReport,
 * spec 062); touch gallery -> 18.6 touch (touchLayout + touchInventory,
 * spec 035 FR-008); submit -> all. 18.7 currency is in criteriaChecks.
 */
export interface LintContext {
  keyboardIR?: KeyboardIR;
  /** Structured inventory; required (with keyboardIR) for 18.6 desktop. */
  inventory?: LinguistInventory;
  /** Derived/edited layout the touch gallery previews; required for 18.6 touch. */
  touchLayout?: TouchLayoutIR;
  /** Flattened inventory chars (engine touchCoverage shape); required for 18.6 touch. */
  touchInventory?: readonly string[];
  /** Precomputed both-forms diagnostic (spec 062 US2), produced engine-side. */
  toleranceReport?: ToleranceReport;
  /** Documentation member texts (spec 076); required for the US7/FR-019 checks. */
  docLintInput?: DocLintInput;
  /** Engine-parsed .kvks/.kps facts; only the criteria assembly sets this. */
  criteriaInput?: CriteriaLintInput;
}

/** Locked lint() delegates here with {} so 18.6 skips at the phase-exit gate. */
export async function lintWithContext(fs: VirtualFS, keyboardId: string, ctx: LintContext): Promise<RunResult> {
  const tlPath = touchLayoutPath(keyboardId);
  const findings: LintFinding[] = [];
  const verifiedByCode = new Map<string, string[]>();
  const collect = (r: { code: string; findings: LintFinding[]; verified: string[] }) => {
    findings.push(...r.findings);
    if (r.verified.length > 0) verifiedByCode.set(r.code, r.verified);
  };
  const collectRun = (r: RunResult) => {
    findings.push(...r.findings);
    for (const [code, lines] of r.verifiedByCode) verifiedByCode.set(code, lines);
  };

  // 18.1–18.5 + spec 063 layout-only structural checks (no join needed).
  const ir = parseTouchLayout(fs, keyboardId);
  if (ir) {
    collect(checkLongpress(ir, tlPath));
    collect(checkTouchRows(ir, tlPath));
    for (const check of [checkKeysPerRow, checkControlKeyDrift, checkLayerSwitchReturn,
      checkTouchDuplicateKeyId, checkTouchMissingRequiredKey, checkTouchMissingLayer]) {
      findings.push(...check(ir, tlPath));
    }
  }

  if (ctx.keyboardIR && ctx.inventory) {
    findings.push(...checkInventoryCoverage(ctx.keyboardIR, ctx.inventory, `source/${keyboardId}.kmn`));
  }

  // Joined checks: one resolver states layout precedence (IR > context > VFS
  // parse) and gates on a keyboard IR (spec 063).
  const joined = resolveJoinedCheckInputs(ctx.keyboardIR, ctx.touchLayout, ir ?? undefined);
  if (ctx.touchLayout && ctx.touchInventory) {
    // Rule index threaded when available (FR-007) so rule-backed T_ keys credit.
    findings.push(...checkTouchCoverage(ctx.touchLayout, ctx.touchInventory, tlPath, joined?.ruleIndex, joined?.ir));
  }
  if (joined) {
    for (const check of [checkTouchKeyNoRule, checkTouchRuleOrphan, checkTouchKeyIdCase]) {
      findings.push(...check(joined, tlPath));
    }
  }

  // 19.x: report computed engine-side; checkContextTolerance's ir is unused
  // (findings carry their own location) but kept for check-shape parity.
  if (ctx.keyboardIR && ctx.toleranceReport) {
    findings.push(...checkContextTolerance(ctx.keyboardIR, ctx.toleranceReport));
  }
  if (ctx.docLintInput) collectRun(runDocChecks(ctx.docLintInput));
  if (ctx.criteriaInput) collectRun(runCriteriaChecks(fs, keyboardId, ctx.keyboardIR, ctx.criteriaInput));

  return { findings, verifiedByCode };
}

/** 19.x only (spec 078): compile gate's post-analysis call, nothing else in the result. */
export function lintContextTolerance(ir: KeyboardIR, report: ToleranceReport): LintFinding[] {
  return checkContextTolerance(ir, report);
}
