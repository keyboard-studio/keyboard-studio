// Public surface of the cldr-import area: exactly the names the engine root
// (../index.ts) re-exports from it. Add a new public name here, not in
// ../index.ts. This area's index.ts stays its internal barrel.

// CLDR 43.1 legacy keyboard import (desktop + Android touch).
export {
  CLDR_INDEX,
  CLDR_REPO,
  CLDR_TAG,
  cldrAttributionPath,
  cldrFileUrl,
  cldrSourceCommit,
  cldrStartKeyboards,
  deadkeyNameFor,
  expandModifiers,
  formForLocale,
  groupCldrIndex,
  importCldrDesktopKeyboard,
  importCldrKeyboard,
  importCldrTouchLayout,
  isoToVkey,
  makeDesktopTouchResolver,
  parseCldrLegacyKeyboard,
} from "./index.js";
export type {
  CldrDesktopImportReport,
  CldrDesktopImportResult,
  CldrIndexEntry,
  CldrLegacyKeyboard,
  CldrLegacyKeyMap,
  CldrLegacyMap,
  CldrLegacyTransform,
  CldrPickerGroup,
  CldrSkippedItem,
  CldrTouchImportReport,
  CldrTouchImportResult,
  CldrTouchKeyResolver,
  ImportCldrKeyboardOptions,
  ImportCldrKeyboardResult,
} from "./index.js";
