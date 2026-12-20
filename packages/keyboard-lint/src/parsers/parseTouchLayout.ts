// .keyman-touch-layout parsing: the canonical shared implementation is in
// @keyboard-studio/contracts (engine codec and keyboard-lint parse
// identically); re-exported under the names the lint checks use, keeping a
// contracts-only dependency (must not import the engine, spec §10).

export { parseTouchLayoutFromVfs as parseTouchLayout, touchLayoutPath } from "@keyboard-studio/contracts";
