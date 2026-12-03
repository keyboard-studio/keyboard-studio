// Public surface of the codec area: exactly the names the engine root
// (../index.ts) re-exports from it. Add a new public name here, not in
// ../index.ts. This area's index.ts stays its internal barrel.

// KeyboardIR codec public surface.
export {
  parse as parseKmn,
  emit as emitKmn,
  emitRule,
  emitStore,
  parseKvks,
  unescapeXml,
  emitKvks,
  parseTouchLayout,
  emitTouchLayout,
  TOUCH_LAYOUT_JSON_INDENT,
  OPAQUE_REASONS,
  isKeyboardSource,
  NOT_A_KEYBOARD_SOURCE_MESSAGE,
} from "./index.js";
export type { ParseResult, OpaqueReason } from "./index.js";
export { conformTouchLayoutToKeymanSchema } from "./index.js";
export type { ConformTouchLayoutResult } from "./index.js";

// The studio's working-copy fingerprint (spec 094 R7) hashes with the same helper.
export { computeSha256Hex } from "./index.js";
