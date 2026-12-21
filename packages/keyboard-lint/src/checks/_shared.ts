// Shared helpers for check-18-* (touch-layout / DISCUS) checks.

import {
  buildTouchKeyRuleIndex, type KeyboardIR, type LintFinding, type TouchKeyRuleIndex, type TouchLayoutIR,
} from "@keyboard-studio/contracts";

/** Finding location for touch checks: parsed IR has no source line, so `line: 0` ("whole file"). */
export function makeLocation(touchLayoutPath: string): NonNullable<LintFinding["location"]> {
  return { file: touchLayoutPath, line: 0 };
}

// Layout walks + exemption vocabulary live in contracts' touch-key-diagnostics.ts
// (spec 063 T114, FR-040 one-implementation); re-exported so check imports are unchanged.
export {
  walkTouchKeys, walkTouchKeysDeep, isRulelessByConvention, isFrameKeyLabel, isProducingKeyClass,
  TOUCH_RULELESS_ID_PREFIXES, TOUCH_SENTINEL_KEY_IDS as TOUCH_SENTINEL_IDS,
} from "@keyboard-studio/contracts";
export type { TouchKeyContext } from "@keyboard-studio/contracts";

/** Everything a JOINED check needs: rules and layout together (spec 063 T033 / contract §5.4). */
export interface JoinedCheckInputs {
  readonly ir: KeyboardIR;
  readonly layout: TouchLayoutIR;
  readonly ruleIndex: TouchKeyRuleIndex;
}

/**
 * Resolve joined inputs, stating layout PRECEDENCE once: `ir.touchLayout`
 * (canonical, spec-014) > `contextLayout` (touch gallery's derived layout) >
 * `vfsLayout` (file on disk). Undefined without a keyboard IR (no rules, no
 * join — degrading to layout-only would report dead keys everywhere) or
 * without any layout.
 */
export function resolveJoinedCheckInputs(
  keyboardIR: KeyboardIR | undefined,
  contextLayout: TouchLayoutIR | undefined,
  vfsLayout: TouchLayoutIR | undefined,
): JoinedCheckInputs | undefined {
  const layout = keyboardIR?.touchLayout ?? contextLayout ?? vfsLayout;
  if (keyboardIR === undefined || layout === undefined) return undefined;
  return { ir: keyboardIR, layout, ruleIndex: buildTouchKeyRuleIndex(keyboardIR) };
}
