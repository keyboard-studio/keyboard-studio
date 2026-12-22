// see spec.md section 12 — mocks barrel

// makeMockVirtualFS is for mock fixtures only; new callers use createVirtualFS().
export { makeMockVirtualFS, scaffoldedFS } from "./mockVirtualFS";
export { mockStartBrowser } from "./mockStartBrowser";
export { mockPatternLibrary, mockPatternByIdSync } from "./mockPatternLibrary";
export { mockScaffolder } from "./mockScaffolder";
export { mockOutputService } from "./mockOutputService";
