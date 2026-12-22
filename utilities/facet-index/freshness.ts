// Freshness plumbing for the per-keyboard facet index (spec 070 T010; FR-005).
// not stable across checkouts/CI — research D6).
import { createHash } from "node:crypto";
import { unicodeVersion } from "./ucd/generated/scriptLookup.ts";
import type { FacetIndex, IndexManifest } from "./types.ts";
import type { ScannedKeyboard } from "./scan.ts";

export const TOOL_VERSION = "1";
export const INDEX_SCHEMA_VERSION = 1;
export const CLASSIFIER_VERSION = "script@3;strategy-fingerprint@1;target-mix@1";
export const scannerVersion = `facet-index@${TOOL_VERSION};schema@${INDEX_SCHEMA_VERSION};${CLASSIFIER_VERSION}`;
export { unicodeVersion };

export function hashBytes(bytes: Buffer): string {
  return createHash("sha256").update(bytes).digest("hex");
}

export function computeSourceHashes(kb: Pick<ScannedKeyboard, "sources">): Record<string, string> {
  const sorted = [...kb.sources].sort((a, b) => a.path.localeCompare(b.path));
  return Object.fromEntries(sorted.map((src) => [src.path, hashBytes(src.bytes)]));
}

export function sourceHashesEqual(
  a: Record<string, string> | undefined,
  b: Record<string, string> | undefined,
): boolean {
  if (!a || !b) return false;
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every((k) => a[k] === b[k]);
}

export function versionBumpForcesFullRescan(
  priorManifest: IndexManifest | undefined,
  current: { scannerVersion: string; unicodeVersion: string },
): boolean {
  return (
    !priorManifest ||
    priorManifest.scannerVersion !== current.scannerVersion ||
    priorManifest.unicodeVersion !== current.unicodeVersion
  );
}

export interface RescanPlan {
  dirtyIds: string[];
  carryForwardIds: string[];
  fullRescan: boolean;
}

export function planRescan(
  prior: FacetIndex | null,
  scanned: ReadonlyArray<{ id: string; sourceHashes: Record<string, string> }>,
  current: { scannerVersion: string; unicodeVersion: string },
): RescanPlan {
  const fullRescan = !prior || versionBumpForcesFullRescan(prior.manifest, current);
  const unchanged = (kb: (typeof scanned)[number]) =>
    !fullRescan && sourceHashesEqual(prior!.keyboards[kb.id]?.freshness.sourceHashes, kb.sourceHashes);
  return {
    dirtyIds: scanned.filter((kb) => !unchanged(kb)).map((kb) => kb.id),
    carryForwardIds: scanned.filter(unchanged).map((kb) => kb.id),
    fullRescan,
  };
}
