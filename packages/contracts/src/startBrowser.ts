// see spec.md section 8 step 1 — base-keyboard browser (GitHub API client)

import type { StartKeyboard, KeymanPlatformTarget } from "./startKeyboard";

/**
 * Reads the keymanapp/keyboards `release/` tree via the GitHub API and surfaces candidate base
 * keyboards to the survey at step 1 of the §8 pipeline. Falls back to an offline US-English bundle
 * when the API is unavailable (spec §4: "offline fallback US-English bundle").
 * @see spec.md §8 step 1
 * @see spec.md §4 (base-keyboard browser entry)
 */
export interface StartBrowserService {
  /** @see spec.md §8 step 1 */
  listAll(): Promise<StartKeyboard[]>;

  /** @see spec.md §8 step 1 */
  search(
    query: string,
    opts?: { script?: string; target?: KeymanPlatformTarget }
  ): Promise<StartKeyboard[]>;

  /** @see spec.md §8 step 1 */
  getById(id: string): Promise<StartKeyboard | undefined>;
}
