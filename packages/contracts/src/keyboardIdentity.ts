// see spec.md §8 step 3 (Phase A — Identity + routing)

import type { RoutingGroup } from "./scaffolder";

/**
 * Script subfamily for non-Roman routing groups (spec §9).
 * `"syllabic"` intentionally differs from `ScriptClass`'s `"syllabary"`: `ScriptClass` is an A2
 * discovery-axis value used by the §7.2 strategy selector. Do not unify them.
 * `"logographic"` is RESERVED for CJK: Hangul (Hang) and Han (Hani) are detected at
 * `primary_script` in Phase A and stub-gated there (script_not_supported_stub, §16 / §14
 * Decision 5).
 * @see spec.md §9 (Three-group routing)
 */
export type ScriptFamily =
  | "indic"
  | "sea"
  | "rtl"
  | "syllabic"
  | "logographic"
  | "alpha-nonlatin"
  | "other";

/**
 * Distinct from {@link KeyboardProvenance} (non-gating intake metadata, spec §8 step 3).
 * @see spec.md §8 step 3
 */
export interface KeyboardIdentity {
  languageName: string;
  bcp47Tag: string;
  displayName: string;
  copyrightHolder: string;
  /** Three-group routing, user-confirmed in Phase A (spec §9). */
  routingGroup: RoutingGroup;
  /** @see spec.md §9 */
  scriptFamily?: ScriptFamily;
}

export type KeyboardIdentityInit = KeyboardIdentity;

/** @see spec.md §8 step 3 */
export function makeKeyboardIdentity(
  init: KeyboardIdentityInit
): KeyboardIdentity {
  const { languageName, bcp47Tag, displayName, copyrightHolder, routingGroup, scriptFamily } = init;
  return {
    languageName,
    bcp47Tag,
    displayName,
    copyrightHolder,
    routingGroup,
    ...(scriptFamily !== undefined ? { scriptFamily } : {}),
  };
}
