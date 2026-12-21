/**
 * How the Carve Gallery can remove a KMN rule node; classified once at import.
 * @see packages/engine/src/recognizer/classifyRemovalCapabilities.ts
 * @see spec.md §7.3 (S-01, S-02 strategy cards)
 */
export type RemovalCapability =
  /** S-01 direct key→character rule: a plain rule deletion. */
  | "removable:simple"
  /**
   * S-02 parallel-store deadkey rule: the character's slot in the output store becomes `nul`.
   * Also the fan-out members of an S-06 two-trigger chain Pattern (#2235, queue-2235-ruling.md §2
   * settlement: capability follows shape, not strategy); the chain's other members take their
   * ordinary unowned shape verdicts.
   */
  | "removable:slot-fill"
  /**
   * A `RawKmnFragment`, which the editor cannot safely rewrite. Also the guarded posture of typed
   * rules with a name-carrying deadkey element (#2238), kept deliberately (Decision 1b) until a
   * separate consumer ruling reclassifies them. One exemption: rules owned by an S-06 Pattern
   * (#2235 settlement §2.3) take per-member shape verdicts. Any wider revisit of 1b remains the
   * separate consumer ruling #2232/#2238 reserved.
   */
  | "not-removable:opaque"
  /** Prior context longer than 1, or `context(N)` on the LHS; out of scope for v1 carving. */
  | "not-removable:context-sensitive"
  /**
   * No known category: S-05/S-07/S-09 shapes, AltGr planes beyond the S-01 five-key guard, and the
   * arming rules of an S-06 chain (#2235 settlement); the chain's edge / fallback / double-press
   * members land at "not-removable:context-sensitive" by the same rule.
   */
  | "not-removable:unknown";
