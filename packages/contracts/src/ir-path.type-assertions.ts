// Compile-time assertions for IRPath (Design AC / G1, Drift AC / G2). They live in a non-test file
// so that `tsc --noEmit` (`pnpm typecheck`) compiles them; vitest only transpiles. No runtime code,
// and not a module other files should import. A dedicated non-test file avoids wiring
// `types: ["vitest/globals"]` into the typecheck tsconfig, which would surface pre-existing type
// issues in ~16 other contracts test files. Add assertions here when new IR fields appear or new
// out-of-scope paths need guarding (e.g. further RawKmnFragment sub-field rejections).
// A valid path that stops being an IRPath (a renamed KeyboardIR field) fails its alias (G2); an
// invalid path that becomes valid makes its @ts-expect-error unnecessary, which also fails (G1).

import type { IRPath, AssignableTo } from "./ir-path.js";
import { ARRAY_INDEX } from "./ir-path.js";

type IsTrue<T extends true> = T;
type Idx = { kind: "[]" };

type _Assert_PhysicalRulesOutput = IsTrue<
  AssignableTo<readonly ["groups", Idx, "rules", Idx, "output"], IRPath>
>;
type _Assert_PhysicalRulesContext = IsTrue<
  AssignableTo<readonly ["groups", Idx, "rules", Idx, "context"], IRPath>
>;
type _Assert_StoreArray = IsTrue<AssignableTo<readonly ["stores", Idx], IRPath>>;
type _Assert_StoreName = IsTrue<AssignableTo<readonly ["stores", Idx, "name"], IRPath>>;
type _Assert_HeaderBcp47 = IsTrue<AssignableTo<readonly ["header", "bcp47"], IRPath>>;
type _Assert_HeaderKeyboardId = IsTrue<AssignableTo<readonly ["header", "keyboardId"], IRPath>>;
type _Assert_CommentsArray = IsTrue<AssignableTo<readonly ["comments", Idx], IRPath>>;
// Pattern and RawKmnFragment are atomic leaves: their arrays are valid endpoints.
type _Assert_RecognizedPatternsArray = IsTrue<
  AssignableTo<readonly ["recognizedPatterns", Idx], IRPath>
>;
type _Assert_RawArray = IsTrue<AssignableTo<readonly ["raw", Idx], IRPath>>;
// Touch and visual surfaces (G3).
type _Assert_TouchPath = IsTrue<
  AssignableTo<
    readonly ["touchLayout", "platforms", Idx, "layers", Idx, "rows", Idx, "keys", Idx],
    IRPath
  >
>;
type _Assert_VisualPath = IsTrue<
  AssignableTo<readonly ["visualKeyboard", "layers", Idx, "keys", Idx], IRPath>
>;
type _Assert_RootPath = IsTrue<AssignableTo<readonly [], IRPath>>;

// Removing any @ts-expect-error below must make `pnpm typecheck` fail. Each assignment stays on
// one line so the directive covers its error. Opaque fragments are not survey-editable in v1
// (out-of-scope rule), hence RawKmnFragment is an AtomicLeaf and `raw[]` is as deep as a path goes.

// @ts-expect-error "nonExistentTopLevel" is not a key of KeyboardIR
const _neg_badTopLevel: IRPath = ["nonExistentTopLevel"] as const;
// @ts-expect-error "bogusChild" is not a key of IRHeader
const _neg_badHeaderChild: IRPath = ["header", "bogusChild"] as const;
// @ts-expect-error no ArrayIndex between "groups" and "rules"
const _neg_missingArrayIndex: IRPath = ["groups", "rules"] as const;
// @ts-expect-error "stors" is a typo for "stores"
const _neg_typoTopLevel: IRPath = ["stors"] as const;
// @ts-expect-error RawKmnFragment is an atomic leaf: `raw[]` is valid, its sub-fields are not
const _neg_rawSourceText: IRPath = ["raw", ARRAY_INDEX, "sourceText"] as const;
// @ts-expect-error RawKmnFragment is an atomic leaf
const _neg_rawReason: IRPath = ["raw", ARRAY_INDEX, "reason"] as const;

// The `void` keeps these assertion-only bindings from being reported as unused.
void [
  _neg_badTopLevel,
  _neg_badHeaderChild,
  _neg_missingArrayIndex,
  _neg_typoTopLevel,
  _neg_rawSourceText,
  _neg_rawReason,
];
