// The per-case store reset (contract guarantee 4): every studio store a walk
// touches is reset before and after each case, so cases sharing one vitest
// process (the one-invocation PR lane, research R1) never see each other's
// state. The only store writes the author makes outside a product action;
// boundary.test.ts allow-lists this function by file and name.

import { resetSession } from "../../lib/freshSession.ts";

// The product's own session reset is the one list of per-project stores (it
// covers the testing store the Trial step driver writes, and the rebuild
// trail), so a case never sees another case's state.
export function resetAuthorStores(): void {
  resetSession();
}
