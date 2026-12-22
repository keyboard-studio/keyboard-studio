// IRPath: a typed key-path over `KeyboardIR`, as a readonly tuple of string keys and the
// `ArrayIndex` sentinel. An invalid path is a compile error (Design AC / G1), and because the type
// is derived from `KeyboardIR`, renaming or removing a field invalidates every path naming it
// (Drift AC / G2). Traversal stops at `TouchKeyIR`: its self-recursive sk/flick/multitap tree is
// not part of P2 paths (G4 / research R3). There is no zod mirror: this is a compile-time path
// algebra, not a runtime data boundary (research R4). Do not add one to schemas.ts.
//
// Covers the physical surface (`header.*`, `stores[]`, `groups[].rules[].{context,output}`,
// `comments[]`, `raw[]`, `recognizedPatterns[]`), the touch surface
// (`touchLayout.platforms[].layers[].rows[].keys[]`), and the visual one
// (`visualKeyboard.layers[].keys[]`). The type is derived, so there is no codegen step to forget.

import type {
  KeyboardIR,
  RawKmnFragment,
  TouchKeyIR,
  StoreItem,
  ContextElement,
  OutputElement,
} from "./keyboard-ir.js";
import type { Pattern } from "./pattern.js";

/** An array-traversal step, `[]` in display form. A discriminated singleton so the type system can tell it apart from plain string keys. */
export type ArrayIndex = { readonly kind: "[]" };

export const ARRAY_INDEX: ArrayIndex = { kind: "[]" } as const;

export type PathSegment = string | ArrayIndex;

// Types whose fields are not recursed into. Sealed to primitives (plus the leaf unions below) so
// we never accidentally "look inside" a discriminated union that is meant to be atomic.
type PrimitiveLike = string | number | boolean | null | undefined | symbol | bigint;

// Element types a path ends at. Pattern is a separate contract. Opaque fragments are not
// survey-editable in v1 (out-of-scope rule, spec §16): `raw[]` is addressable (the list is
// addressable for `inputs`), but sub-fields such as `sourceText` / `reason` must not be write
// targets; listing it here makes any path deeper than `raw[]` a compile error.
type AtomicLeaf = StoreItem | ContextElement | OutputElement | Pattern | RawKmnFragment;

// TouchKeyIR is self-recursive via sk/flick/multitap, so we stop here (G4): a path may resolve
// TO a TouchKeyIR (`keys[]`) but goes no further.
type BoundaryType = TouchKeyIR;

// Caps the recursive expander so TS does not hit its recursion limit. The deepest real path has 9
// segments (touchLayout.platforms[].layers[].rows[].keys[]); the margin of 3 allows future IR
// extensions without a constant change.
type MAX_PATH_DEPTH = 12;

// Every path that extends `Acc` into `T`: arrays and objects yield `Acc` itself (the array or
// object is a valid endpoint) plus the paths of their elements / fields; primitives, atomic
// leaves and boundary types yield `Acc` only; `undefined` (optional wrapper) is stripped.
// `Depth` counts steps.
type PathsInto<
  T,
  Acc extends readonly PathSegment[],
  Depth extends readonly unknown[] = [],
> = Depth["length"] extends MAX_PATH_DEPTH
  ? Acc
  : [T] extends [PrimitiveLike]
    ? Acc
    : [T] extends [AtomicLeaf]
      ? Acc
      : [T] extends [BoundaryType]
        ? Acc
        : T extends undefined
          ? never
          : T extends readonly (infer Elem)[]
            ?
                | Acc
                | PathsInto<
                    NonNullable<Elem>,
                    readonly [...Acc, ArrayIndex],
                    readonly [...Depth, unknown]
                  >
            : T extends object
              ?
                  | Acc
                  | {
                      [K in keyof Required<T>]: PathsInto<
                        NonNullable<T[K]>,
                        readonly [...Acc, K & string],
                        readonly [...Depth, unknown]
                      >;
                    }[keyof Required<T>]
              : Acc;

/**
 * Exactly the paths that name a real location in `keyboard-ir.ts` (G1, G2): an invalid tuple is not
 * assignable (compile error), and a renamed or removed IR field fails typecheck. The empty tuple is
 * the root `KeyboardIR`; non-empty tuples name a sub-location. Build values with `irPath(...)`,
 * render with `formatIRPath`.
 */
export type IRPath = PathsInto<KeyboardIR, readonly []>;

/**
 * Typed builder: `irPath("groups", ARRAY_INDEX, "rules", ARRAY_INDEX, "output")`. An invalid
 * segment sequence is a compile error; `irPath()` returns the empty tuple, the root.
 */
export function irPath<const T extends IRPath>(...segments: T): T {
  return segments;
}

/**
 * Display string for the dashboard (G5), e.g. "groups[].rules[].output"; "(root)" for the empty
 * path. Presentation only: the tuple is the comparison key of the orphan-input lint.
 */
export function formatIRPath(path: IRPath): string {
  if (path.length === 0) return "(root)";
  const segments: readonly PathSegment[] = path;
  let text = "";
  segments.forEach((segment, i) => {
    const suffixesKey =
      typeof segment !== "string" && typeof segments[i - 1] === "string" && segment.kind === "[]";
    text += (i === 0 || suffixesKey ? "" : ".") + (typeof segment === "string" ? segment : "[]");
  });
  return text;
}

/**
 * `true` if A extends B, else `false`; for type-level assertions that a path is (or is not) a valid
 * IRPath (ir-path.type-assertions.ts, ir-path.test.ts). Re-exported from the package root via
 * `index.ts` `export *`.
 */
export type AssignableTo<A, B> = A extends B ? true : false;
