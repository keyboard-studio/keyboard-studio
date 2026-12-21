import type { IRPath, AssignableTo, ArrayIndex } from "./ir-path.js";
import { ARRAY_INDEX } from "./ir-path.js";

// Loading this file has always loaded ir-path; the value use keeps the import from being elided.
void ARRAY_INDEX;

type IsTrue<T extends true> = T;
type I = ArrayIndex;

// Compile-time checks only: the build fails when a path below changes validity.
type _ValidPaths = IsTrue<
  AssignableTo<
    | readonly ["groups", I, "rules", I, "output"]
    | readonly ["groups", I, "rules", I, "context"]
    | readonly ["stores", I]
    | readonly ["stores", I, "name"]
    | readonly ["header", "bcp47"]
    | readonly ["header", "keyboardId"]
    | readonly ["comments", I]
    | readonly ["recognizedPatterns", I]
    | readonly ["touchLayout", "platforms", I, "layers", I, "rows", I, "keys", I]
    | readonly ["visualKeyboard", "layers", I, "keys", I]
    | readonly ["raw", I]
    | readonly [],
    IRPath
  >
>;

type _InvalidPaths = IsTrue<
  [
    AssignableTo<
      | readonly ["nonExistentTopLevel"]
      | readonly ["header", "bogusChild"]
      | readonly ["groups", "rules"]
      | readonly ["stors"]
      | readonly ["raw", I, "sourceText"]
      | readonly ["raw", I, "reason"],
      IRPath
    >,
  ] extends [false]
    ? true
    : false
>;
