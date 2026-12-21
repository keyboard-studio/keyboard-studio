export type KeymanPlatformTarget =
  | "windows"
  | "macosx"
  | "linux"
  | "web"
  | "mobile"
  | "tablet";

export interface BaseKeyboard {
  id: string;
  path: string;
  script: string;
  targets: KeymanPlatformTarget[];
  displayName: string;
  version: string;
  sourceUrl?: string;
  packageId?: string;
  languages?: string[];
}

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

export function makeBaseKeyboard(init: BaseKeyboardInit): BaseKeyboard {
  // Reads a set field twice (test, then copy), as callers that pass accessors have always seen.
  const optional = <K extends "sourceUrl" | "packageId" | "languages">(key: K) =>
    (init[key] !== undefined ? { [key]: init[key] } : {}) as unknown as { [P in K]?: Exclude<BaseKeyboardInit[P], undefined> };
  return {
    id: init.id,
    path: init.path,
    script: init.script,
    targets: init.targets,
    displayName: init.displayName,
    version: init.version,
    ...optional("sourceUrl"),
    ...optional("packageId"),
    ...optional("languages"),
  };
}
