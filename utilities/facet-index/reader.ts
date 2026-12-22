// Consumer-facing read surface over a built `FacetIndex` (spec 070 T019).
import type { Categorization, FacetIndex, KeyboardRecord } from "./types.js";

export function getKeyboard(index: FacetIndex, keyboardId: string): KeyboardRecord {
  const record = index.keyboards[keyboardId];
  if (!record) throw new Error(`unknown keyboard: ${keyboardId}`);
  return record;
}

export function readFacet(index: FacetIndex, keyboardId: string, facetId: string): Categorization {
  const categorization = getKeyboard(index, keyboardId).facets[facetId];
  if (!index.manifest.facetIds.includes(facetId)) throw new Error(`unknown facet id: ${facetId}`);
  // record is a build-time invariant violation (X3), not a normal lookup
  if (!categorization) {
    throw new Error(`facet-index invariant violation (X3): keyboard "${keyboardId}" has no record for facet "${facetId}"`);
  }
  return categorization;
}
