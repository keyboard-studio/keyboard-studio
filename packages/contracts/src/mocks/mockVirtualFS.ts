// see spec.md section 11 — VirtualFS in-memory helper for mock services

import type { VirtualFS } from "../virtualFS";
import { createVirtualFS } from "../virtualFS";

export function makeMockVirtualFS(
  entries: Array<{ path: string; content: string }>
): VirtualFS {
  return createVirtualFS(
    entries.map(({ path, content }) => ({ path, content, isBinary: false }))
  );
}

export const scaffoldedFS: VirtualFS = makeMockVirtualFS([
  { path: "source/my_keyboard.kmn", content: "c My Keyboard\n&name='My Keyboard'\n" },
  { path: "source/my_keyboard.kps", content: "<Package/>\n" },
  { path: "source/my_keyboard.kvks", content: "<KeyboardVisualKeyboard/>\n" },
  { path: "source/my_keyboard.keyman-touch-layout", content: '{"phone":{"layer":[]}}\n' },
  // criteria SS1 (spec §12 line 843): exact "Copyright © <year> <holder>" syntax required.
  { path: "LICENSE.md", content: "Copyright © 2026 Test Contributor\n\nMIT License\n" },
  { path: "HISTORY.md", content: "## 1.0 (2026-06-02)\n* Initial release.\n" },
  { path: "README.md", content: "# My Keyboard\n" },
  { path: "welcome.htm", content: "<html><body>Welcome</body></html>\n" },
  { path: "help/my_keyboard.php", content: "<?php // help ?>\n" },
]);
