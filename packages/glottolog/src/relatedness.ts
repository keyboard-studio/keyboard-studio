import { ancestorCodes, familyMembers, getLanguoid } from "./catalog.js";
import type {
  Glottocode,
  RelatednessOptions,
  RelatednessResult,
} from "./types.js";

/** Closest first: deeper shared subgroup, then shorter path, then glottocode. */
export function compareRelatedness(
  a: RelatednessResult,
  b: RelatednessResult,
): number {
  return (
    b.sharedSubgroupDepth - a.sharedSubgroupDepth ||
    a.pathLength - b.pathLength ||
    a.languoid.glottocode.localeCompare(b.languoid.glottocode)
  );
}

export function isCloser(a: RelatednessResult, b: RelatednessResult): boolean {
  return compareRelatedness(a, b) < 0;
}

export function capResults<T>(items: T[], maxResults?: number): T[] {
  return maxResults === undefined
    ? items
    : items.slice(0, Math.max(0, maxResults));
}

export function relatedLanguages(
  glottocode: Glottocode,
  opts: RelatednessOptions = {},
): RelatednessResult[] {
  const target = getLanguoid(glottocode);
  const path = ancestorCodes(glottocode);
  if (!target || target.isPseudoFamily || !path.length) return [];

  const results: RelatednessResult[] = [];
  for (const gc of familyMembers(target.familyId)) {
    const languoid = getLanguoid(gc);
    if (
      gc === glottocode ||
      !languoid ||
      (opts.levels && !opts.levels.includes(languoid.level))
    )
      continue;
    const other = ancestorCodes(gc);
    let shared = 0;
    while (shared < path.length && path[shared] === other[shared]) shared++;
    // shared is 0 only for the family root, which is in no subgroup.
    if (shared && !(shared < (opts.minSharedDepth ?? 0)))
      results.push({
        languoid,
        sharedSubgroupDepth: shared,
        pathLength: path.length + other.length - 2 * shared + 2,
      });
  }
  return capResults(results.sort(compareRelatedness), opts.maxResults);
}
