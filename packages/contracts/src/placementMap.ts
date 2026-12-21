import { stripUndefined } from "./utils/charUtils";

export type PlacementMechanism = "direct" | "deadkey" | "store-index" | "opaque";

export type PriorSource = "corpus" | "unicode-decomp" | "confusable" | "phonetic" | "manual";

export interface PlacementCandidate {
  vkey: string;
  modifiers: string[];
  mechanism: PlacementMechanism;
  priorSource: PriorSource;
  // Independent keyboards agreeing on this placement; 0 unless priorSource is "corpus".
  priorCount: number;
  // In [0, 1].
  confidence: number;
}

export interface PlacementEntry {
  // "U+XXXX", uppercase hex.
  codepoint: string;
  // Best first, in the producer's blending order; never re-sorted here.
  candidates: PlacementCandidate[];
}

export interface PlacementMap {
  entries: PlacementEntry[];
  bcp47Context?: string;
  baseLayoutFamily?: string;
  pinnedPriorsVersion?: string;
}

export type PlacementMapInit = PlacementMap;

export function makePlacementMap(init: PlacementMapInit): PlacementMap {
  return stripUndefined({ ...init });
}

export function topCandidate(entry: PlacementEntry): PlacementCandidate | undefined {
  return entry.candidates[0];
}

// Groups of 2+ entries whose top candidates land on the same key and modifier set (modifier order ignored).
export function collisions(map: PlacementMap): PlacementEntry[][] {
  const slotOf = (c: PlacementCandidate) => `${c.vkey}|${[...c.modifiers].sort().join(",")}`;
  const bySlot = new Map<string, PlacementEntry[]>();
  for (const entry of map.entries) {
    const top = topCandidate(entry);
    if (top === undefined) continue;
    const slot = slotOf(top);
    const group = bySlot.get(slot);
    if (group) group.push(entry);
    else bySlot.set(slot, [entry]);
  }
  return [...bySlot.values()].filter((group) => group.length > 1);
}
