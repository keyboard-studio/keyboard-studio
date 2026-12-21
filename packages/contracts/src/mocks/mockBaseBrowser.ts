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
        sampleBaseKeyboards.filter(
          (kb) =>
            (kb.id.toLowerCase().includes(q) || kb.displayName.toLowerCase().includes(q)) &&
            (opts?.script === undefined || kb.script === opts.script) &&
            (opts?.target === undefined || kb.targets.includes(opts.target)),
        ),
      ),
    );
  },
  getById(id) {
    return Promise.resolve(byId.get(id));
  },
};
