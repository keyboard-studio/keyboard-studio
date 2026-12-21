import type { RoutingGroup } from "./scaffolder";
import { defined } from "./utils/defined";

export type ScriptFamily = "indic" | "sea" | "rtl" | "syllabic" | "logographic" | "alpha-nonlatin" | "other";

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
  const { languageName, bcp47Tag, displayName, copyrightHolder, routingGroup, scriptFamily } = init;
  return { languageName, bcp47Tag, displayName, copyrightHolder, routingGroup, ...defined({ scriptFamily }) };
}
