// Check 18.16 — KM_LINT_TOUCH_CAPS_LAYER.

import type { TouchKeyIR, TouchLayoutIR } from "@keyboard-studio/contracts";
import {
  caseCounterpart, isTouchCapsLayerId, isTouchFrameKey, isTouchOneShotKey,
  isTouchShiftLayerId, TOUCH_CAPS_FROM_SHIFT, touchDoubleTapTarget, unshiftedTouchLayerId,
} from "@keyboard-studio/contracts";
import { checkFailed, checkPassed as pass, type CheckResult, criteriaFinding } from "./_shared.js";

const CODE = "KM_LINT_TOUCH_CAPS_LAYER";

type Layer = TouchLayoutIR["platforms"][number]["layers"][number];

const topKeys = (layer: Layer): TouchKeyIR[] => layer.rows.flatMap((r) => r.keys);
const switchingKeys = (keys: TouchKeyIR[]): TouchKeyIR[] =>
  keys.filter((k) => k.nextlayer !== undefined && k.nextlayer !== "" && !isTouchFrameKey(k));
const doubleTapHint = (target: string, layer: string): string =>
  `Add a multitap { "id": "T_CAPS", "text": "*ShiftLock*", "nextlayer": "${target}" } to the ${layer} layer's K_SHIFT.`;

/** 18.16 — touch caps layer complete. `ir` undefined means no touch layout. */
export function checkTouchCapsLayer(ir: TouchLayoutIR | undefined,
  path: string, opts: { mnemonic?: boolean; bcp47?: string } = {}): CheckResult {
  if (opts.mnemonic === true) {
    return pass(CODE, ["Mnemonic layout: the touch caps layer does not apply."]);
  }
  if (ir === undefined) {
    return pass(CODE, ["No touch layout: the touch caps layer does not apply."]);
  }

  const findings: ReturnType<typeof criteriaFinding>[] = [];
  let checkedPlatforms = 0;
  const add = (message: string, hint: string): void => {
    findings.push(criteriaFinding({ code: "KM_LINT_TOUCH_CAPS_LAYER", file: path, message, hint }));
  };
  const addKeys = (keys: TouchKeyIR[], message: string, hint: string): void => {
    if (keys.length > 0) add(`${message}: ${keys.map((k) => k.id).join(", ")}.`, hint);
  };

  for (const platform of ir.platforms) {
    const def = platform.layers.find((l) => l.id === "default");
    if (def === undefined) continue;
    const defKeys = topKeys(def);
    // Held to uppercase only when Shift gives it (or nothing): AZERTY e-acute case.
    const shiftKeys = topKeys(platform.layers.find((l) => l.id === "shift") ?? { id: "shift", rows: [] });
    const cased = defKeys.flatMap((k) => {
      if (k.text === undefined) return [];
      const c = caseCounterpart(k.text, opts.bcp47);
      if (c === null || c.direction !== "toUpper") return [];
      const shiftText = shiftKeys.find((s) => s.id === k.id)?.text ?? "";
      return shiftText === "" || shiftText === c.counterpart
        ? [{ key: k, upper: c.counterpart }]
        : [];
    });
    if (cased.length === 0) continue;
    checkedPlatforms += 1;
    const where = `Platform "${platform.id}"`;

    const caps = platform.layers.find((l) => l.id === "caps");
    if (caps === undefined) {
      add(`${where}: no caps layer.`,
        "Add a caps layer holding the uppercase of every letter on default, reached by double-tapping Shift.");
      continue;
    }

    const shift = defKeys.find((k) => k.id === "K_SHIFT");
    const doubleTap = shift?.multitap?.some((m) => m.nextlayer === "caps") === true;
    if (!doubleTap) {
      add(`${where}: Shift on default has no double-tap to caps.`, doubleTapHint("caps", "default"));
    }

    const capsKeys = topKeys(caps);
    const lacking = cased.filter(({ key, upper }) => !capsKeys.some((c) => c.id === key.id && c.text === upper));
    if (lacking.length > 0) {
      add(`${where}: caps layer lacks: ${lacking.map(({ key, upper }) => `${upper} (${key.id})`).join(", ")}.`,
        "Put the uppercase counterpart of each default-layer letter on the same key of the caps layer.");
    }

    addKeys(switchingKeys(capsKeys), `${where}: caps-layer keys switch layer after typing`,
      "Remove nextlayer from the caps layer's character keys so Caps Lock stays on.");

    // Capsifesto: the right-alt and ctrl variants, one-shot Shift and Shift labels.
    const ids = new Set(platform.layers.map((l) => l.id));
    for (const [shiftId, capsId] of TOUCH_CAPS_FROM_SHIFT) {
      if (capsId === "caps") continue;
      if (ids.has(shiftId) && !ids.has(capsId)) {
        add(`${where}: no ${capsId} layer although ${shiftId} exists.`,
          `Add a ${capsId} layer copied from ${shiftId}, reached by double-tapping Shift.`);
      } else if (ids.has(capsId)) {
        addKeys(switchingKeys(topKeys(platform.layers.find((l) => l.id === capsId)!)),
          `${where}: ${capsId} keys switch layer after typing`,
          `Remove nextlayer from the ${capsId} layer's character keys so Caps Lock stays on.`);
      }
    }
    for (const layer of platform.layers) {
      const target = touchDoubleTapTarget(layer.id, ids);
      if (target === undefined || layer.id === "default") continue;
      const shiftKey = topKeys(layer).find((k) => k.id === "K_SHIFT");
      if (shiftKey !== undefined && shiftKey.multitap?.some((m) => m.nextlayer === target) !== true) {
        add(`${where}: Shift on ${layer.id} has no double-tap to ${target}.`,
          doubleTapHint(target, layer.id));
      }
    }
    for (const layer of platform.layers) {
      if (layer.id === "default" || isTouchCapsLayerId(layer.id)) continue;
      addKeys(topKeys(layer).filter((k) => k.nextlayer === undefined && isTouchOneShotKey(k.sp)),
        `${where}: ${layer.id} character keys stay on the layer after typing`,
        'Give them "nextlayer": "default" so Shift is one-shot.');
    }
    for (const layer of platform.layers) {
      const isShift = isTouchShiftLayerId(layer.id);
      if (!isShift && !isTouchCapsLayerId(layer.id)) continue;
      const back = unshiftedTouchLayerId(layer.id, ids);
      if (back === undefined) continue;
      const label = isShift ? "*Shifted*" : "*ShiftedLock*";
      const wrong = topKeys(layer).filter((k) => k.id === "K_SHIFT" && (k.text !== label || k.nextlayer !== back));
      if (wrong.length > 0) {
        add(`${where}: Shift on ${layer.id} is not ${label} returning to ${back}.`,
          `Set the layer's K_SHIFT text to ${label} and nextlayer to ${back}.`);
      }
    }
  }

  if (findings.length > 0) return checkFailed(CODE, findings);
  if (checkedPlatforms === 0) {
    return pass(CODE, ["No cased letters on the touch default layer: the touch caps layer does not apply."]);
  }
  return pass(CODE, [
    `Checked ${checkedPlatforms} platform(s): the caps layer is complete and reached by double-tapping Shift.`]);
}
