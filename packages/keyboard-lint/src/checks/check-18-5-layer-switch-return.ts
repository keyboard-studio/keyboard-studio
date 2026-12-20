// Check 18.5 — KM_WARN_LAYER_SWITCH_NO_RETURN: every layer switched into via
// `nextlayer` must contain a key with `nextlayer` set (some exit; full
// reachability back to "default" is not traced). Hardware-modifier layers
// (e.g. Shift) are never "switched into" here — releasing the modifier is
// their return path, invisible to the static layout. SPEC 058: also hosts
// KM_WARN_TOUCH_MISSING_LAYER (dangling nextlayer, 0x091 analogue).

import {
  findMissingTouchLayers, type LintFinding, type TouchKeyIR, type TouchLayoutIR,
} from "@keyboard-studio/contracts";
import { makeLocation } from "./_shared.js";

/** All `nextlayer` targets in a key list, recursively through sk/multitap/flick. */
function collectNextlayerKeys(keys: TouchKeyIR[]): string[] {
  return keys.flatMap((key) => [
    ...(key.nextlayer ? [key.nextlayer] : []),
    ...collectNextlayerKeys(key.sk ?? []),
    ...collectNextlayerKeys(key.multitap ?? []),
    ...collectNextlayerKeys(Object.values(key.flick ?? {}).filter((v): v is TouchKeyIR => v !== undefined)),
  ]);
}

export function checkLayerSwitchReturn(ir: TouchLayoutIR, touchLayoutPath: string): LintFinding[] {
  const findings: LintFinding[] = [];
  for (const platform of ir.platforms) {
    const layerKeys = new Map(platform.layers.map((l) => [l.id, l.rows.flatMap((r) => r.keys)]));
    // Self-references are not a real switch, as source or as exit.
    const switchedInto = new Set<string>();
    for (const [sourceLayerId, keys] of layerKeys) {
      for (const target of collectNextlayerKeys(keys)) {
        if (target !== sourceLayerId) switchedInto.add(target);
      }
    }
    for (const targetLayerId of switchedInto) {
      const keys = layerKeys.get(targetLayerId);
      if (!keys) continue; // missing target layer — KM_WARN_TOUCH_MISSING_LAYER's issue
      if (collectNextlayerKeys(keys).every((t) => t === targetLayerId)) {
        findings.push({
          code: "KM_WARN_LAYER_SWITCH_NO_RETURN",
          severity: "warning",
          layer: "C",
          message: `Platform "${platform.id}" layer "${targetLayerId}" is switched into but has no key ` +
            `with a nextlayer value (no exit).`,
          location: makeLocation(touchLayoutPath),
          hint: `Add a key with nextlayer set in layer "${targetLayerId}" on ${platform.id} ` +
            `so users can navigate to another layer.`,
        });
      }
    }
  }
  return findings;
}

// KM_WARN_TOUCH_MISSING_LAYER: nextlayer pointing at an undeclared layer —
// the key does nothing, and our reachability BFS under-credits the intended
// layer. DO NOT PROMOTE TO ERROR: upstream warns, hundreds of corpus
// keyboards contain instances, and a first error-severity Layer C code
// breaks the layer boundary for all of them. Detection (per-platform
// resolution, one finding per (layer, missing-target)) is
// findMissingTouchLayers in contracts (spec 058 T114); prose only here.
export function checkTouchMissingLayer(ir: TouchLayoutIR, touchLayoutPath: string): LintFinding[] {
  return findMissingTouchLayers(ir).map((finding) => {
    const platform = String(finding.fields.platform);
    const layerId = String(finding.fields.layerId);
    const target = String(finding.fields.target);
    return {
      code: "KM_WARN_TOUCH_MISSING_LAYER",
      severity: "warning",
      layer: "C",
      message: `Platform "${platform}" layer "${layerId}" has a key whose nextlayer is "${target}", ` +
        `but that platform declares no such layer.`,
      location: makeLocation(touchLayoutPath),
      hint: `Add a layer with id "${target}" to platform "${platform}", or repoint the key at an existing layer. ` +
        `As written the key does nothing, and every key on the intended layer becomes unreachable.`,
    };
  });
}
