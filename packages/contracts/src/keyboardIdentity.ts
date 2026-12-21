import type { RoutingGroup } from "./scaffolder";

export type ScriptFamily =
  | "indic"
  | "sea"
  | "rtl"
  | "syllabic"
  | "logographic"
  | "alpha-nonlatin"
  | "other";

export interface KeyboardIdentity {
  languageName: string;
  bcp47Tag: string;
  displayName: string;
  copyrightHolder: string;
  routingGroup: RoutingGroup;
  scriptFamily?: ScriptFamily;
}

export type KeyboardIdentityInit = KeyboardIdentity;

export function makeKeyboardIdentity(init: KeyboardIdentityInit): KeyboardIdentity {
  return {
    languageName: init.languageName,
    bcp47Tag: init.bcp47Tag,
    displayName: init.displayName,
    copyrightHolder: init.copyrightHolder,
    routingGroup: init.routingGroup,
    ...(init.scriptFamily !== undefined ? { scriptFamily: init.scriptFamily } : {}),
  };
}
