// see spec.md section 8 step 1 — StartBrowserService mock

import type { StartBrowserService } from "../startBrowser";
import type { StartKeyboard } from "../startKeyboard";
import { sampleStartKeyboards } from "../fixtures/index";

// In-memory index keyed by StartKeyboard.id for O(1) getById lookups, built once at module load from
// the fixture list.
const byId = new Map<string, StartKeyboard>(
  sampleStartKeyboards.map((kb) => [kb.id, kb])
);

const sortedById = (keyboards: StartKeyboard[]) =>
  Promise.resolve(keyboards.sort((a, b) => a.id.localeCompare(b.id)));

/**
 * In-memory mock of {@link StartBrowserService}: returns fixture data without invoking the real
 * implementation. Lists come back as a stable copy sorted by id.
 * @see spec.md §8 step 1
 */
export const mockStartBrowser: StartBrowserService = {
  listAll: () => sortedById([...sampleStartKeyboards]),

  search(query, opts) {
    const q = query.toLowerCase();
    return sortedById(
      sampleStartKeyboards.filter(
        (kb) =>
          (kb.id.toLowerCase().includes(q) || kb.displayName.toLowerCase().includes(q)) &&
          (opts?.script === undefined || kb.script === opts.script) &&
          (opts?.target === undefined || kb.targets.includes(opts.target))
      )
    );
  },

  getById: (id) => Promise.resolve(byId.get(id)),
};
