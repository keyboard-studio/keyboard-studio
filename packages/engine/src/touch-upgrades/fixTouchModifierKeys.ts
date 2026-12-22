// Consistent Ctrl / RAlt touch keys (spec 111 T059b). The per-key rule is
// `touchModifierKeyPatch` in contracts, shared with the 18.17 check.

import { touchModifierKeyPatch } from "@keyboard-studio/contracts";
import {
  spliceTouchLayoutText,
  touchLayerKeys,
  touchPlatforms,
  type RawKey,
} from "../touch-layout/touchLayoutDocument.js";

function patchKey(layerId: string, key: RawKey, ids: ReadonlySet<string>): boolean {
  const patch = touchModifierKeyPatch(layerId, key, ids);
  if (patch.id !== undefined) key.id = patch.id;
  if (patch.text !== undefined) key.text = patch.text;
  if (patch.sp !== undefined) key.sp = patch.sp;
  if (patch.nextlayer !== undefined) key.nextlayer = patch.nextlayer;
  let changed = Object.keys(patch).length > 0;
  for (const sub of [...(key.sk ?? []), ...(key.multitap ?? [])]) {
    changed = patchKey(layerId, sub as RawKey, ids) || changed;
  }
  return changed;
}

export function fixTouchModifierKeysRaw(rawJson: string): { json: string; changed: boolean } {
  return spliceTouchLayoutText(rawJson, (doc) => {
    let changed = false;
    for (const [, { layer: layers }] of touchPlatforms(doc)) {
      const ids = new Set(layers.flatMap((l) => (typeof l.id === "string" ? [l.id] : [])));
      for (const layer of layers) {
        if (typeof layer.id !== "string") continue;
        for (const key of touchLayerKeys(layer)) {
          changed = patchKey(layer.id, key, ids) || changed;
        }
      }
    }
    return changed;
  });
}
