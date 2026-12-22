export type {
  Glottocode,
  Iso639P3,
  Script,
  LanguoidLevel,
  LanguoidRecord,
  Languoid,
  RelatednessOptions,
  RelatednessResult,
  KeyboardStartCandidate,
} from "./types.js";

export { getLanguoid, byIso639p3, ancestors } from "./catalog.js";
export { relatedLanguages } from "./relatedness.js";

import { byIso639p3 } from "./catalog.js";
import {
  capResults,
  compareRelatedness,
  isCloser,
  relatedLanguages,
} from "./relatedness.js";
import type {
  Glottocode,
  Iso639P3,
  RelatednessOptions,
  RelatednessResult,
} from "./types.js";

/** Relatives of every languoid matching `iso` that have an ISO 639-3 code. */
export function relatedIsoCodes(
  iso: Iso639P3,
  { maxResults, ...filters }: RelatednessOptions = {},
): RelatednessResult[] {
  const targets = byIso639p3(iso);
  const own = new Set(targets.map((t) => t.glottocode));
  const best = new Map<Glottocode, RelatednessResult>();
  for (const target of targets)
    // maxResults applies to the union, so it is not passed down.
    for (const r of relatedLanguages(target.glottocode, filters)) {
      const gc = r.languoid.glottocode;
      const known = best.get(gc);
      if (
        r.languoid.iso639p3 !== undefined &&
        !own.has(gc) &&
        (!known || isCloser(r, known))
      )
        best.set(gc, r);
    }
  return capResults([...best.values()].sort(compareRelatedness), maxResults);
}
