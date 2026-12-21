// see spec.md section 8 step 1 — StartBrowserService mock

import type { StartBrowserService } from "../startBrowser";
import type { StartKeyboard } from "../startKeyboard";
import { sampleStartKeyboards } from "../fixtures/index";

const byId = new Map<string, StartKeyboard>(
  sampleStartKeyboards.map((kb) => [kb.id, kb])
);

const sortedById = (keyboards: StartKeyboard[]) =>
  Promise.resolve(keyboards.sort((a, b) => a.id.localeCompare(b.id)));

/** @see spec.md §8 step 1 */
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
