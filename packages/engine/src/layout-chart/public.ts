// Public surface of the layout-chart area: exactly the names the engine root
// (../index.ts) re-exports from it. Add a new public name here, not in
// ../index.ts. This area's index.ts stays its internal barrel.

// spec 080 FR-013..016 — deterministic SVG layout charts (research R1/R2).
export {
  renderLayoutCharts,
  DESKTOP_GEOMETRY,
  DESKTOP_GEOMETRY_ISO,
  DESKTOP_ISO_GEOMETRY,
} from "./index.js";
export type {
  DesktopIsoGeometryKey,
} from "./index.js";
