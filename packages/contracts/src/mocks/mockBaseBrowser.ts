import type { BaseBrowserService } from "../baseBrowser";
import type { BaseKeyboard } from "../baseKeyboard";
import { sampleBaseKeyboards } from "../fixtures/index";

const byId = new Map(sampleBaseKeyboards.map((kb) => [kb.id, kb] as const));
const sortedById = (keyboards: readonly BaseKeyboard[]) => [...keyboards].sort((a, b) => a.id.localeCompare(b.id));

export const mockBaseBrowser: BaseBrowserService = {
  listAll() {
    return Promise.resolve(sortedById(sampleBaseKeyboards));
  },
  search(query, opts) {
    const q = query.toLowerCase();
    return Promise.resolve(
      sortedById(
        sampleBaseKeyboards.filter((kb) => {
          // All three tests run for every keyboard; none short-circuits another.
          const matchesQuery = q === "" || kb.id.toLowerCase().includes(q) || kb.displayName.toLowerCase().includes(q);
          const matchesScript = opts?.script === undefined || kb.script === opts.script;
          const matchesTarget = opts?.target === undefined || kb.targets.includes(opts.target);
          return matchesQuery && matchesScript && matchesTarget;
        }),
      ),
    );
  },
  getById(id) {
    return Promise.resolve(byId.get(id));
  },
};
