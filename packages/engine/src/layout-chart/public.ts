// Public surface of the layout-chart area: exactly the names the engine root
// (../index.ts) re-exports from it. Add a new public name here, not in
// ../index.ts. This area's index.ts stays its internal barrel.

// spec 080 FR-013..016 — deterministic SVG layout charts (research R1/R2).
export {
  renderLayoutCharts,
  layoutChartFilename,
  LAYOUT_CHART_PREFIX,
  isLayoutChartFilename,
  layoutChartPlatformFromFilename,
  sanitizeLayerIdForFilename,
  classifyKeyLegibility,
  FALLBACK_FONT_STACK,
  EMPTY_KEYCAP_CLASS,
  NO_GLYPH_LABEL_CLASS,
  SCRIPT_COVERAGE_RANGES,
  isCodePointCovered,
  formatCodePointLabel,
  DESKTOP_GEOMETRY,
  DESKTOP_GEOMETRY_ISO,
  DESKTOP_GEOMETRY_WIDTH,
  DESKTOP_ISO_GEOMETRY,
  DESKTOP_ISO_ROW_COUNT,
  DESKTOP_ISO_ROW_SPACE,
} from "./index.js";
export type {
  DesktopIsoGeometryKey,
  KeyLegibilityKind,
  KeyLegibilityResult,
  ScriptCoverageRange,
} from "./index.js";
