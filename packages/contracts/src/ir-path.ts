import type {
  KeyboardIR,
  RawKmnFragment,
  TouchKeyIR,
  StoreItem,
  ContextElement,
  OutputElement,
} from "./keyboard-ir.js";
import type { Pattern } from "./pattern.js";

export type ArrayIndex = { readonly kind: "[]" };

export const ARRAY_INDEX: ArrayIndex = { kind: "[]" } as const;

export type PathSegment = string | ArrayIndex;

// A path may end at these types but never descends into them.
type PrimitiveLike = string | number | boolean | null | undefined | symbol | bigint;
type AtomicLeaf = StoreItem | ContextElement | OutputElement | Pattern | RawKmnFragment;

type BoundaryType = TouchKeyIR;
type MAX_PATH_DEPTH = 12;

// Union of every segment tuple that starts with Acc and continues into T; Depth counts the steps taken.
type PathsInto<T, Acc extends readonly PathSegment[], Depth extends readonly unknown[] = []> =
  Depth["length"] extends MAX_PATH_DEPTH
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
              ? Acc | PathsInto<NonNullable<Elem>, readonly [...Acc, ArrayIndex], readonly [...Depth, unknown]>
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

// Every valid location in KeyboardIR as a segment tuple; the empty tuple is the root.
export type IRPath = PathsInto<KeyboardIR, readonly []>;

export function irPath<const T extends IRPath>(...segments: T): T {
  return segments;
}

// Display form: ["groups", ARRAY_INDEX, "rules"] renders as "groups[].rules".
export function formatIRPath(path: IRPath): string {
  const segments: readonly PathSegment[] = path;
  if (segments.length === 0) return "(root)";
  const parts: string[] = [];
  for (let i = 0; i < segments.length; i++) {
    const seg = segments[i];
    const next = segments[i + 1];
    if (typeof seg !== "string") parts.push("[]");
    else if (next !== undefined && typeof next === "object" && next.kind === "[]") {
      parts.push(`${seg}[]`);
      i++;
    } else parts.push(seg);
  }
  return parts.join(".");
}

export type AssignableTo<A, B> = A extends B ? true : false;
