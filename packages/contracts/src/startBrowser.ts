// see spec.md section 8 step 1 — base-keyboard browser (GitHub API client)

import type { StartKeyboard, KeymanPlatformTarget } from "./startKeyboard";

/**
 * Reads the keymanapp/keyboards `release/` tree via the GitHub API and surfaces candidate base
 * keyboards to the survey at step 1 of the §8 pipeline. Falls back to an offline US-English bundle
 * when the API is unavailable (spec §4: "offline fallback US-English bundle").
 * Implementations MUST NOT use Node `fs` or DOM APIs; all I/O sits behind the Promise return type so
 * test doubles can supply static fixture lists.
 * @see spec.md §8 step 1
 * @see spec.md §4 (base-keyboard browser entry)
 */
export interface StartBrowserService {
  /**
   * All keyboards in the `release/` tree, ordered by `id` ascending. The US-English fallback
   * (`id: "basic_kbdus"`) is always present, even offline.
   * @see spec.md §8 step 1
   */
  listAll(): Promise<StartKeyboard[]>;

  /**
   * `query` is matched case-insensitively against `id` and `displayName` (empty returns everything
   * the opts allow); `opts.script` filters on a BCP47 script subtag (e.g. "Latn"), `opts.target` on
   * the platform in a keyboard's `targets` (e.g. "web"). Ordered by relevance then `id`.
   * @see spec.md §8 step 1
   */
  search(
    query: string,
    opts?: { script?: string; target?: KeymanPlatformTarget }
  ): Promise<StartKeyboard[]>;

  /**
   * By snake_case `id` (e.g. "basic_kbdus"); `undefined` when neither the release tree nor the
   * offline bundle has it.
   * @see spec.md §8 step 1
   */
  getById(id: string): Promise<StartKeyboard | undefined>;
}
