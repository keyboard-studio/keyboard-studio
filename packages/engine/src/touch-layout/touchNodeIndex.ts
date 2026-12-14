/**
 * touchNodeIndex -- the `TouchLayoutIR.nodeIds` address index for a set of
 * platforms, built with the same address builders and per-layer occurrence order a
 * parse uses. An applier that renames, drops or adds keys on the IR rebuilds it so
 * the old index does not keep resolving an address the layout no longer has.
 */

import { createKeyOccurrenceCounter, type TouchLayoutIR } from "@keyboard-studio/contracts";
import { touchKeyAddress, touchSubKeyAddress } from "../pattern-apply/touchKeyAddress.js";

export function touchNodeIndex(platforms: TouchLayoutIR["platforms"]): TouchLayoutIR["nodeIds"] {
  const nodeIds: TouchLayoutIR["nodeIds"] = [];
  for (const platform of platforms) {
    for (const layer of platform.layers) {
      const nextOccurrence = createKeyOccurrenceCounter();
      for (const row of layer.rows) {
        for (const key of row.keys) {
          const occurrence = nextOccurrence(key.id);
          nodeIds.push([touchKeyAddress(platform.id, layer.id, key.id, occurrence), { kind: "touchKey", nodeId: key.nodeId }]);
          for (const sk of key.sk ?? []) {
            nodeIds.push([
              touchSubKeyAddress(platform.id, layer.id, key.id, "sk", sk.id, occurrence),
              { kind: "touchKey", nodeId: sk.nodeId },
            ]);
          }
        }
      }
    }
  }
  return nodeIds;
}
