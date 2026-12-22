// Internal traversal helpers shared by touch coverage and reachability; not part of the
// package surface.

import type { TouchKeyIR, TouchLayoutIR } from "./keyboard-ir.js";

/** A key's direct longpress, multitap and flick sub-keys, in that order. */
export function touchSubKeys(key: TouchKeyIR): TouchKeyIR[] {
  const subs: TouchKeyIR[] = [...(key.sk ?? []), ...(key.multitap ?? [])];
  if (key.flick) {
    for (const sub of Object.values(key.flick)) if (sub) subs.push(sub);
  }
  return subs;
}

function addNextLayers(key: TouchKeyIR, into: Set<string>): void {
  if (key.nextlayer) into.add(key.nextlayer);
  for (const sub of touchSubKeys(key)) addNextLayers(sub, into);
}

type TouchPlatform = TouchLayoutIR["platforms"][number];
type TouchLayer = TouchPlatform["layers"][number];

/**
 * A platform's layers reachable from `default` over `nextlayer` chains (sub-keys included),
 * breadth-first. Shared by touch coverage and reachability so the two cannot disagree.
 */
export function reachableTouchLayers(platform: TouchPlatform): TouchLayer[] {
  const byId = new Map<string, TouchLayer>();
  for (const layer of platform.layers) byId.set(layer.id, layer);
  // Entries added while iterating are visited too, which makes this loop the BFS queue.
  const reached = new Map<string, TouchLayer>();
  const start = byId.get("default");
  if (start) reached.set("default", start);
  for (const [, layer] of reached) {
    const targets = new Set<string>();
    for (const row of layer.rows) for (const key of row.keys) addNextLayers(key, targets);
    for (const id of targets) {
      const target = byId.get(id);
      if (target && !reached.has(id)) reached.set(id, target);
    }
  }
  return [...reached.values()];
}
