// IRPath: a typed key-path over `KeyboardIR`, as a readonly tuple of string keys and the
// `ArrayIndex` sentinel. An invalid path is a compile error (Design AC / G1), and because the type
// is derived from `KeyboardIR`, renaming or removing a field invalidates every path naming it
// (Drift AC / G2). Traversal stops at `TouchKeyIR`: its self-recursive sk/flick/multitap tree is
// not part of P2 paths (G4 / research R3). There is no zod mirror: this is a compile-time path
// algebra, not a runtime data boundary (research R4). Do not add one to schemas.ts.

import type {
  KeyboardIR,
  RawKmnFragment,
  TouchKeyIR,
  StoreItem,
  ContextElement,
  OutputElement,
} from "./keyboard-ir.js";
import type { Pattern } from "./pattern.js";

/** An array-traversal step, `[]` in display form. */
export type ArrayIndex = { readonly kind: "[]" };

export const ARRAY_INDEX: ArrayIndex = { kind: "[]" } as const;

export type PathSegment = string | ArrayIndex;

type PrimitiveLike = string | number | boolean | null | undefined | symbol | bigint;

// Element types a path ends at. Pattern is a separate contract. Opaque fragments are not
// survey-editable in v1 (out-of-scope rule, spec §16): `raw[]` is addressable, its sub-fields are not.
type AtomicLeaf = StoreItem | ContextElement | OutputElement | Pattern | RawKmnFragment;

// A path may resolve to a TouchKeyIR (`keys[]`) but goes no further (G4).
type BoundaryType = TouchKeyIR;

// The deepest real path has 9 segments (touchLayout.platforms[].layers[].rows[].keys[]).
type MAX_PATH_DEPTH = 12;

// Every path that extends `Acc` into `T`: arrays and objects yield `Acc` itself plus the paths of
// their elements / fields; leaves and boundary types yield `Acc` only. `Depth` counts steps.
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
 * Exactly the paths that name a real location in `keyboard-ir.ts` (G1, G2). The empty tuple is the
 * root `KeyboardIR`.
 */
export type IRPath = PathsInto<KeyboardIR, readonly []>;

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

/** `true` if A extends B, else `false`; for type-level assertions. */
export type AssignableTo<A, B> = A extends B ? true : false;
