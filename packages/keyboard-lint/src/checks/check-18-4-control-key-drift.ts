// Check 18.4 — KM_WARN_CONTROL_KEY_DRIFT: within a platform, control keys
// (K_BKSP, K_ENTER) must not move or resize across layers. Geometry = sp +
// width + position; asymmetric sp/width (defined vs. unset) IS drift, and
// position is always checked. SPEC 058: also hosts the joined codes
// KM_WARN_TOUCH_DUPLICATE_KEY_ID and KM_WARN_TOUCH_MISSING_REQUIRED_KEY —
// both WARNING (no Layer C code may be an error; no criteria.json rows).

import {
  findDuplicateTouchKeyIds, findMissingRequiredTouchKeys, REQUIRED_TOUCH_KEY_IDS,
  type LintFinding, type TouchLayoutIR,
} from "@keyboard-studio/contracts";
import { makeLocation, walkTouchKeys, type TouchKeyContext } from "./_shared.js";

const CONTROL_KEY_IDS = new Set(["K_BKSP", "K_ENTER"]);

interface KeyGeometry {
  sp: number | undefined; width: number | undefined; rowIndex: number; keyIndex: number; layerId: string;
}

/** Baseline = first layer (per platform) carrying the key; later layers compare against it. */
export function checkControlKeyDrift(ir: TouchLayoutIR, touchLayoutPath: string): LintFinding[] {
  const findings: LintFinding[] = [];
  let currentPlatform: TouchKeyContext["platform"] | undefined;
  let baseline = new Map<string, KeyGeometry>();

  walkTouchKeys(ir, ({ platform, layer, rowIndex, key, keyIndex }) => {
    if (platform !== currentPlatform) { currentPlatform = platform; baseline = new Map(); }
    if (!CONTROL_KEY_IDS.has(key.id)) return;
    const geometry: KeyGeometry = { sp: key.sp, width: key.width, rowIndex, keyIndex, layerId: layer.id };
    const base = baseline.get(key.id);
    if (!base) { baseline.set(key.id, geometry); return; }

    const unset = (v: number | undefined) => (v !== undefined ? String(v) : "unset");
    const drifts = ([
      ["row", base.rowIndex, geometry.rowIndex, String(base.rowIndex + 1), String(geometry.rowIndex + 1)],
      ["position in row", base.keyIndex, geometry.keyIndex, String(base.keyIndex + 1), String(geometry.keyIndex + 1)],
      ["sp", base.sp, geometry.sp, unset(base.sp), unset(geometry.sp)],
      ["width", base.width, geometry.width, unset(base.width), unset(geometry.width)],
    ] as const)
      .filter(([, from, to]) => from !== to)
      .map(([label, , , from, to]) => `${label} changed from ${from} (layer "${base.layerId}") to ${to}`);

    if (drifts.length > 0) {
      findings.push({
        code: "KM_WARN_CONTROL_KEY_DRIFT",
        severity: "warning",
        layer: "C",
        message: `Control key "${key.id}" on platform "${platform.id}" has inconsistent geometry ` +
          `in layer "${layer.id}": ${drifts.join("; ")}.`,
        location: makeLocation(touchLayoutPath),
        hint: `Restore "${key.id}" to the same position and size it has in the baseline layer ` +
          `on ${platform.id} so users can always find it.`,
      });
    }
  });
  return findings;
}

// KM_WARN_TOUCH_DUPLICATE_KEY_ID: same id twice on one layer makes the
// compiler's key lookup ambiguous. Detection (three exemptions — incl. the
// per-key `layer` override, without which ~13,900 corpus findings vs ~1,170
// with it — and report-on-second-occurrence) is findDuplicateTouchKeyIds in
// contracts (spec 058 T114, FR-040); only the prose lives here. Scope is per
// (platform, layer): same id on default and shift is normal.
export function checkTouchDuplicateKeyId(ir: TouchLayoutIR, touchLayoutPath: string): LintFinding[] {
  return findDuplicateTouchKeyIds(ir).map((finding) => {
    const { keyId, layerOverride } = finding.fields;
    return {
      code: "KM_WARN_TOUCH_DUPLICATE_KEY_ID",
      severity: "warning",
      layer: "C",
      message: `Platform "${String(finding.fields.platform)}" layer "${String(finding.fields.layerId)}" ` +
        `has more than one key with id "${String(keyId)}"` +
        `${typeof layerOverride === "string" ? ` and layer override "${layerOverride}"` : ""}` +
        `, so a rule keyed on it is ambiguous.`,
      location: makeLocation(touchLayoutPath),
      hint: `Give one of them a distinct id, or set a per-key \`layer\` override on one ` +
        `so the two emit under different modifier states.`,
    };
  });
}

// KM_WARN_TOUCH_MISSING_REQUIRED_KEY (0x093 analogue): upstream CRequiredKeys
// = [K_LOPT, K_BKSP, K_ENTER] (kmc-kmn constants.ts), required of EVERY layer
// of every platform — the set does not vary; inventing a per-platform set
// would be a rule upstream does not have. Detection is
// findMissingRequiredTouchKeys in contracts (spec 058 T114).
export function checkTouchMissingRequiredKey(ir: TouchLayoutIR, touchLayoutPath: string): LintFinding[] {
  return findMissingRequiredTouchKeys(ir).map((finding) => {
    const platform = String(finding.fields.platform);
    const layerId = String(finding.fields.layerId);
    const missing = finding.fields.missingKeyIds as readonly string[];
    return {
      code: "KM_WARN_TOUCH_MISSING_REQUIRED_KEY",
      severity: "warning",
      layer: "C",
      message: `Platform "${platform}" layer "${layerId}" is missing the required key(s) ${missing.join(", ")}.`,
      location: makeLocation(touchLayoutPath),
      hint: `Add ${missing.join(", ")} to layer "${layerId}" on ${platform}. Keyman Developer requires ` +
        `${REQUIRED_TOUCH_KEY_IDS.join(", ")} on every layer of every platform.`,
    };
  });
}
