// useMergedFindings — merge the validator's findings with every extra
// findings source's, in list order (issue #2943).
//
// SurveyView passes its extra sources as ONE list literal, one hook call per
// entry; adding a source is adding that entry — the merge itself never
// changes. Each source hook is memoised and returns a stable array identity
// while its inputs are unchanged, so this hook caches on element identity:
// the merged array keeps its identity across renders until the base or one
// of the sources actually changes (the store publish effect in SurveyView
// depends on that stability). When every extra source is empty the base
// array is returned as-is, exactly as the hand-written memo did. (Not
// criteria/mergeFindings.ts's mergeLintFindings: that dedupes by
// code+message and has no base-identity passthrough.) The cache write during
// render is safe: `merged` is a pure function of the identity key, so a
// discarded concurrent render cannot poison it — do not move it to an
// effect, which would break the identity guarantee for one render.

import { useRef } from "react";
import type { LintFinding } from "@keyboard-studio/contracts";

interface MergeCache {
  base: LintFinding[];
  sources: readonly LintFinding[][];
  merged: LintFinding[];
}

export function useMergedFindings(
  base: LintFinding[],
  sources: readonly LintFinding[][],
): LintFinding[] {
  const cacheRef = useRef<MergeCache | null>(null);
  const cache = cacheRef.current;
  if (
    cache !== null &&
    cache.base === base &&
    cache.sources.length === sources.length &&
    cache.sources.every((source, i) => source === sources[i])
  ) {
    return cache.merged;
  }
  const merged = sources.every((source) => source.length === 0)
    ? base
    : [...base, ...sources.flat()];
  cacheRef.current = { base, sources, merged };
  return merged;
}
