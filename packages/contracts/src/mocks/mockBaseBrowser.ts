import type { BaseBrowserService } from "../baseBrowser";
import { sampleBaseKeyboards } from "../fixtures/index";
import { indexById, sortedById } from "./byId";

const byId = indexById(sampleBaseKeyboards);

export const mockBaseBrowser: BaseBrowserService = {
  listAll: () => Promise.resolve(sortedById(sampleBaseKeyboards)),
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
  getById: (id) => Promise.resolve(byId.get(id)),
};
