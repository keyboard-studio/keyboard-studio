// Public surface of the icon area: exactly the names the engine root
// (../index.ts) re-exports from it. Add a new public name here, not in
// ../index.ts. This area's index.ts stays its internal barrel.

export { encodeIco, encodeIconSet, scaleRgba, ICO_SIZES } from "./icoEncoder.js";
export type { RgbaImage } from "./icoEncoder.js";
export { setKeyboardIcon, removeKeyboardIcon, ensureBitmapStore } from "./setKeyboardIcon.js";
