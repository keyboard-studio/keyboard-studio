// see spec.md section 5 / section 7.2 / section 8 step 4 — pattern-library service

import type { Pattern } from "./pattern";
import type { StartKeyboard } from "./startKeyboard";
import type { DiscoveryAxisVector } from "./axes";
import type { PatternMatch } from "./patternMatch";

/**
 * Serves the curated `Pattern[]` catalog to the gallery (§8 step 4). Patterns are parameterized
 * KMN skeletons tagged with a `strategyId` (§5, §7.3). The `filterFor` method runs the §7.2
 * strategy-selector decision tree and returns patterns ranked by their match to the user's
 * discovery axis vector.
 * @see spec.md §5 (Pattern schema)
 * @see spec.md §7.2 (decision tree)
 * @see spec.md §7.3 (strategy catalog)
 * @see spec.md §8 step 4 (gallery — Phase C)
 */
export interface PatternLibraryService {
  /** @see spec.md §5 */
  listAll(): Promise<Pattern[]>;

  /** @see spec.md §5 */
  getById(id: string): Promise<Pattern | undefined>;

  /**
   * Return ranked pattern matches for the given base keyboard and optional axis vector, applying
   * the §7.2 decision tree.
   * Reorder-category patterns are included only when the base keyboard's script group (derived
   * from `base.script`, §9) requires curated reorder selection.
   * @param base - The chosen base keyboard; its `script` field drives `appliesTo` matching and
   * Three-group routing (§9).
   * @param axes - Optional fully-computed discovery axis vector (§7.1).
   * @see spec.md §7.2
   * @see spec.md §8 step 4 (Phase C gallery ordering)
   */
  filterFor(
    base: StartKeyboard,
    axes?: DiscoveryAxisVector
  ): Promise<PatternMatch[]>;
}
