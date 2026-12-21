import type {
  KeyboardIR,
  RawKmnFragment,
  TouchKeyIR,
  StoreItem,
  ContextElement,
  OutputElement,
} from "./keyboard-ir";
import type { Pattern } from "./pattern";

export type ArrayIndex = { readonly kind: "[]" };

export const ARRAY_INDEX: ArrayIndex = { kind: "[]" } as const;

export type PathSegment = string | ArrayIndex;

// A path may end at these types but never descends into them.
type Primitive = string | number | boolean | null | undefined | symbol | bigint;
type Opaque = StoreItem | ContextElement | OutputElement | Pattern | RawKmnFragment;

type MaxDepth = 12;

// Union of every segment tuple that starts with Acc and continues into T; Depth counts the steps taken.
type PathsInto<T, Acc extends readonly PathSegment[], Depth extends readonly unknown[] = []> =
  Depth["length"] extends MaxDepth
    ? Acc
    : [T] extends [Primitive]
      ? Acc
      : [T] extends [Opaque]
        ? Acc
        : [T] extends [TouchKeyIR]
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
  let text = "";
  segments.forEach((segment, i) => {
    const joinsKey = typeof segment !== "string" && segment.kind === "[]" && typeof segments[i - 1] === "string";
    text += (i === 0 || joinsKey ? "" : ".") + (typeof segment === "string" ? segment : "[]");
  });
  return text;
}

export type AssignableTo<A, B> = A extends B ? true : false;
