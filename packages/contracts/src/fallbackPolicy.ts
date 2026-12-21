/**
 * What a key that is not in the keyboard does: nothing ("swallow") or the computer's own layout.
 * @see specs/076-rule-behaviours/fallback-surface-design.md
 */
export type FallbackPolicy = "swallow" | "pass-through";

export const DEFAULT_FALLBACK_POLICY: FallbackPolicy = "swallow";
