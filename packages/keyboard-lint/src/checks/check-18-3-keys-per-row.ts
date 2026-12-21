// Check 18.3 — KM_WARN_TOUCH_KEYS_PER_ROW: at most 10 keys per row on phone,
// 13 on tablet. One finding per offending row.
//
// Thresholds + interactive-key count live in contracts' row-metrics.ts
// (spec 065 T022): three consumers read the one table there, and this package
// cannot import engine (dependency-cruiser `lint-not-to-engine`).

import {
  countInteractiveRowKeys, platformMaxKeysPerRow, type LintFinding, type TouchLayoutIR,
} from "@keyboard-studio/contracts";
import { makeLocation } from "./_shared.js";

export function checkKeysPerRow(ir: TouchLayoutIR, touchLayoutPath: string): LintFinding[] {
  const findings: LintFinding[] = [];
  for (const platform of ir.platforms) {
    const maxKeys = platformMaxKeysPerRow(platform.id);
    if (maxKeys === undefined) continue;
    for (const layer of platform.layers) {
      layer.rows.forEach((row, rowIdx) => {
        const keyCount = countInteractiveRowKeys(row.keys);
        if (keyCount > maxKeys) {
          findings.push({
            code: "KM_WARN_TOUCH_KEYS_PER_ROW",
            severity: "warning",
            layer: "C",
            message: `Platform "${platform.id}" layer "${layer.id}" row ${rowIdx + 1} has ${keyCount} key(s); ` +
              `maximum is ${maxKeys}.`,
            location: makeLocation(touchLayoutPath),
            hint: `Remove keys from row ${rowIdx + 1} of layer "${layer.id}" on ${platform.id} ` +
              `until it has ${maxKeys} or fewer to avoid crowding on small screens.`,
          });
        }
      });
    }
  }
  return findings;
}
