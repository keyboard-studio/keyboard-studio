// Check 18.14 — KM_LINT_TOUCH_LAYER_MISSING_CONTROL_KEYS.

import type { TouchKeyIR, TouchLayoutIR } from "@keyboard-studio/contracts";
import { findMissingRequiredTouchKeys, REQUIRED_TOUCH_KEY_IDS } from "@keyboard-studio/contracts";
import { checkFailed, checkPassed, type CheckResult, criteriaFinding } from "./_shared.js";

/** Non-canonical touch IDs for the required control keys, with their fix. */
const NON_CANONICAL: ReadonlyMap<string, string> = new Map([ ["T_LOPT", "K_LOPT"],
  ["T_BKSP", "K_BKSP"], ["T_ENTER", "K_ENTER"]]);

/** All key IDs on a layer, descending into longpress/multitap/flick sub-keys. */
function allKeyIds(layer: { rows: Array<{ keys: TouchKeyIR[] }> }): string[] {
  const visit = (key: TouchKeyIR): string[] => [
    ...(key.id.length > 0 ? [key.id] : []),
    ...(key.sk ?? []).flatMap(visit), ...(key.multitap ?? []).flatMap(visit),
    ...(key.flick ? Object.values(key.flick).flatMap((sub) => (sub ? visit(sub) : [])) : []),
  ];
  return layer.rows.flatMap((row) => row.keys.flatMap(visit));
}

/** 18.14 — findings for layers missing required keys and for T_ control IDs. */
export function checkTouchRequiredKeys(ir: TouchLayoutIR, path: string): CheckResult {
  const findings: ReturnType<typeof criteriaFinding>[] = [];
  const add = (message: string, hint: string): void => {
    findings.push(criteriaFinding({ code: "KM_LINT_TOUCH_LAYER_MISSING_CONTROL_KEYS", file: path, message, hint }));
  };

  // (a) Required keys per layer.
  for (const f of findMissingRequiredTouchKeys(ir)) {
    const platform = String(f.fields.platform);
    const layerId = String(f.fields.layerId);
    const missing = f.fields.missingKeyIds as readonly string[];
    add(`Platform "${platform}" layer "${layerId}" is missing the required key(s) ${missing.join(", ")}.`,
      `Add ${missing.join(", ")} to the layer. Keyman requires ${REQUIRED_TOUCH_KEY_IDS.join(", ")} on every layer.`);
  }

  // (b) Non-canonical T_ IDs for the required control keys.
  const bad = new Map<string, string>(); // T_ id -> first platform/layer seen
  for (const platform of ir.platforms) {
    for (const layer of platform.layers) {
      for (const id of allKeyIds(layer)) {
        const upper = id.toUpperCase();
        if (NON_CANONICAL.has(upper) && !bad.has(upper)) {
          bad.set(upper, `${platform.id}/${layer.id}`);
        }
      }
    }
  }
  for (const [tId, where] of bad) {
    const canonical = NON_CANONICAL.get(tId)!;
    add(`Non-canonical touch key ID ${tId} (seen on ${where}): use ${canonical} for the standard control key.`,
      `Rename the key ID from ${tId} to ${canonical} so it resolves as a real control key.`);
  }

  if (findings.length > 0)
    return checkFailed("KM_LINT_TOUCH_LAYER_MISSING_CONTROL_KEYS", findings);
  const layerCount = ir.platforms.reduce((n, p) => n + p.layers.length, 0);
  return checkPassed("KM_LINT_TOUCH_LAYER_MISSING_CONTROL_KEYS", [
    `Checked ${layerCount} layer(s): every layer carries ${REQUIRED_TOUCH_KEY_IDS.join(", ")}, all with canonical K_ IDs.`,
  ]);
}
