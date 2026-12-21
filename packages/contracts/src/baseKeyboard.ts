import { stripUndefined } from "./utils/charUtils";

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

// Result spreads into a literal as optional keys that satisfy exactOptionalPropertyTypes.
const defined = <T extends object>(obj: T) =>
  stripUndefined(obj) as unknown as { [K in keyof T]?: Exclude<T[K], undefined> };

export function makeBaseKeyboard(init: BaseKeyboardInit): BaseKeyboard {
  return {
    id: init.id,
    path: init.path,
    script: init.script,
    targets: init.targets,
    displayName: init.displayName,
    version: init.version,
    ...defined({ sourceUrl: init.sourceUrl, packageId: init.packageId, languages: init.languages }),
  };
}
