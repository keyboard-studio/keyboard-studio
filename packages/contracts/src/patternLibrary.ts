// see spec.md section 5 / section 7.2 / section 8 step 4 — pattern-library service

import type { Pattern } from "./pattern";
import type { StartKeyboard } from "./startKeyboard";
import type { DiscoveryAxisVector } from "./axes";
import type { PatternMatch } from "./patternMatch";

/**
 * Serves the curated `Pattern[]` catalog to the gallery (§8 step 4). Patterns are parameterized
 * KMN skeletons tagged with a `strategyId` (§5, §7.3). The `filterFor` method runs the §7.2
 * strategy-selector decision tree and returns patterns ranked by their match to the user's
 * discovery axis vector, mirroring the gallery ordering: primary-strategy patterns first,
 * secondaries next, then unrestricted patterns whose `appliesTo` matches the base keyboard's script.
 * Implementations own only retrieval and ranking; slot substitution and validation happen outside
 * this service (ValidatorService.validateFragment).
 * @see spec.md §5 (Pattern schema)
 * @see spec.md §7.2 (decision tree)
 * @see spec.md §7.3 (strategy catalog)
 * @see spec.md §8 step 4 (gallery — Phase C)
 */
export interface PatternLibraryService {
  /**
   * The complete curated catalog, unfiltered, ordered by `id` ascending, all categories (desktop,
   * touch, reorder). Callers wanting strategy-ranked subsets use `filterFor()`.
   * @see spec.md §5
   */
  listAll(): Promise<Pattern[]>;

  /**
   * Fetch one pattern by its stable snake_case `id` (e.g. "latin_deadkey_acute_single"); `undefined`
   * when not in the catalog. Used by the gallery to load a pattern's full detail view (questions,
   * kmnFragment, test vectors) on selection.
   * @see spec.md §5
   */
  getById(id: string): Promise<Pattern | undefined>;

  /**
   * Return ranked pattern matches for the given base keyboard and optional axis vector, applying
   * the §7.2 decision tree.
   * Each `PatternMatch` carries `rank` (1 = top of gallery), `reason` ("primary-strategy",
   * "secondary-strategy", "appliesTo-match" or "user-expanded") and `patternId` for joining back via
   * `getById`, so the gallery UI is a pure renderer that infers no ordering reasons itself.
   * With `axes` the decision tree fires: patterns whose `strategyId` matches the primary
   * recommendation first, secondaries next, then patterns whose `appliesTo` includes `base.script`
   * or is empty. Without `axes` only `appliesTo` matching applies and every match has
   * `reason: "appliesTo-match"`.
   * Reorder-category patterns are included only when the base keyboard's script group (derived
   * from `base.script`, §9) requires curated reorder selection; QWERTY/QWERTZ and AZERTY groups
   * receive NFD normalization automatically, so their reorder patterns are excluded.
   * @param base - The chosen base keyboard; its `script` field drives `appliesTo` matching and
   * Three-group routing (§9).
   * @param axes - Optional fully-computed discovery axis vector (§7.1); pass the merged vector
   * after Phase B completes.
   * @see spec.md §7.2
   * @see spec.md §8 step 4 (Phase C gallery ordering)
   */
  filterFor(
    base: StartKeyboard,
    axes?: DiscoveryAxisVector
  ): Promise<PatternMatch[]>;
}
