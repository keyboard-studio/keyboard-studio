import { defined } from "./utils/defined";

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

export function makeBaseKeyboard(init: BaseKeyboardInit): BaseKeyboard {
  const { id, path, script, targets, displayName, version, sourceUrl, packageId, languages } = init;
  return { id, path, script, targets, displayName, version, ...defined({ sourceUrl, packageId, languages }) };
}
