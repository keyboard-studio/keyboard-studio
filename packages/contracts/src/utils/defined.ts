import { stripUndefined } from "./charUtils";

// Result spreads into a literal as optional keys that satisfy exactOptionalPropertyTypes.
export function defined<T extends object>(obj: T) {
  return stripUndefined(obj) as unknown as { [K in keyof T]?: Exclude<T[K], undefined> };
}
