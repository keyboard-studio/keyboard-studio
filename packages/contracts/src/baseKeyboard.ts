
export type KeymanPlatformTarget = "windows" | "macosx" | "linux" | "web" | "mobile" | "tablet";

export type BaseKeyboardInit = {
  id: string;
  path: string;
  script: string;
  targets: KeymanPlatformTarget[];
  displayName: string;
  version: string;
  sourceUrl?: string;
  packageId?: string;
  languages?: string[];
};

export interface BaseKeyboard extends BaseKeyboardInit {}

// Reads a set field twice (test, then copy), as callers that pass accessors have always seen.
const optional = <T extends object, K extends keyof T>(init: T, key: K) =>
  (init[key] !== undefined ? { [key]: init[key] } : {}) as unknown as { [P in K]?: Exclude<T[P], undefined> };

export function makeBaseKeyboard(init: BaseKeyboardInit): BaseKeyboard {
  return {
    id: init.id,
    path: init.path,
    script: init.script,
    targets: init.targets,
    displayName: init.displayName,
    version: init.version,
    ...optional(init, "sourceUrl"),
    ...optional(init, "packageId"),
    ...optional(init, "languages"),
  };
}
