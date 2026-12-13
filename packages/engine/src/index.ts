// The engine package's public barrel. Every area owns its public surface in
// <area>/public.ts (explicit named re-exports; an area's index.ts stays its
// internal barrel), so adding a public name edits that file, not this one.
// This file is only `export *` lines, one per area; the surface-shape test
// (public-surface.test.ts) enforces that.

export * from "./base-fallback/public.js";
export * from "./caps/public.js";
export * from "./character-discovery/public.js";
// cldr-import has no public surface: no production caller outside the
// engine (public-surface-lint, issue #3063). Re-add its public.ts and this
// line when a caller lands.
export * from "./codec/public.js";
export * from "./compiler/public.js";
export * from "./deadkey-lifecycle/public.js";
export * from "./decision-audit/public.js";
export * from "./facet-transform/public.js";
export * from "./facets/public.js";
export * from "./icon/public.js";
export * from "./inventory/public.js";
export * from "./ir-query/public.js";
export * from "./kmn-diff/public.js";
export * from "./layout-attribution/public.js";
export * from "./layout-chart/public.js";
export * from "./layout-ops/public.js";
export * from "./ldml-export/public.js";
export * from "./loader/public.js";
export * from "./marks/public.js";
export * from "./osk/public.js";
export * from "./output/public.js";
export * from "./package-descriptor/public.js";
export * from "./pattern-apply/public.js";
export * from "./pattern-library/public.js";
export * from "./placement/public.js";
export * from "./recognizer/public.js";
export * from "./scaffolder/public.js";
export * from "./shared/public.js";
export * from "./start-browser/public.js";
export * from "./strategy-selector/public.js";
export * from "./stub-mutator/public.js";
export * from "./touch-upgrades/public.js";
export * from "./validator/public.js";

// The headless simulate() API is exposed via the `./simulator` subpath export,
// NOT from this main entry. The vendored Keyman engine uses bare import
// specifiers (e.g. `@keymanapp/common-types`) that resolve via tsconfig paths at
// compile time but cannot be resolved by browser bundlers like Vite. Keeping
// simulator off the main entry prevents the browser-targeted SPA from following
// that import chain.
