/**
 * Named opaque-feature reasons for RawKmnFragment.reason (decision D8, spec §14).
 *
 * Each construct that cannot be represented as a typed IR node is assigned one
 * of these reason strings. The carve gallery renders a deletable card per
 * RawKmnFragment; the reason string drives the card label.
 */

export const OPAQUE_REASONS = {
  OPTION_STORE_DIRECTIVE: "option-store-directive",
  IF_OPTION_STORE: "if-option-store",
  CALL_RETURN: "call-return",
  // An indexed `context(N)` reference the typed IR cannot model: N greater
  // than one in context position used to land here, but 076 FR-004 types that
  // case, so this now covers only degenerate offsets — `context(0)` anywhere,
  // and `context(1)` in context position (N must be > 1 there).
  INDEXED_CONTEXT: "indexed-context",
  OUTS_EXPANSION: "outs-expansion",
  // Retained for persisted working copies: the legacy reader opaqued SMP
  // `U+XXXXX` literals. The Keyman lexer reads them as characters (spec 116),
  // so the new reader is not expected to produce it.
  SMP_LITERAL: "smp-literal",
  // Bracketed menu-store literal (`store( a_menu ) '[1ae 2a …]'`) — the
  // old-style multi-tap menu syntax from the Keyman advanced docs. The
  // bracketed entries are key sequences, not literal characters, so the
  // store is preserved opaque rather than expanded character by character.
  MENU_STORE_SYNTAX: "menu-store-syntax",
  // Retained for persisted working copies: pre-#2238 parses attributed
  // dk(name) rules/stores to this reason. The codec no longer produces it
  // (#2238 types named deadkeys as {kind:"namedDeadkey"} elements);
  // consumers that recover named deadkeys from fragments (contracts'
  // scanNamedRawEntries) key off this string for old drafts.
  NAMED_DEADKEY: "named-deadkey",
  UNKNOWN_PRE_BEGIN: "unknown-pre-begin",
  // Store-body range notation (`X .. Y`, spec 042). A well-formed range is
  // expanded eagerly into char items in parseStoreItems, but a range whose
  // endpoints run backwards or don't decode can't be modelled faithfully, so
  // the whole store is preserved opaque with one of these reasons rather than
  // fabricating a wrong-direction interior or dropping data silently.
  DESCENDING_RANGE: "descending-range",
  MALFORMED_RANGE: "malformed-range",
  // A line under a `$kmfl:` or `$weaver:` compile target: written for another
  // engine, so Keyman ignores it and it is preserved verbatim (spec 116).
  FOREIGN_COMPILE_TARGET: "foreign-compile-target",
  // A statement Keyman 19 removed from the language (`clearcontext`, `fix`,
  // `switch`, `key`). The Keyman grammar rejects the line, so it is preserved
  // verbatim (spec 116).
  REMOVED_STATEMENT: "removed-statement",
  // A keystroke (`+ ...`) with more than one element. kmcmplib uses only the
  // first element and warns, so the rule is preserved verbatim rather than
  // typed with a guess (spec 116).
  MULTI_ELEMENT_KEYSTROKE: "multi-element-keystroke",
  // A session-assignment fragment the codec could not read as a whole: its
  // text is applied verbatim as one opaque fragment rather than dropped.
  ASSIGNMENT_FRAGMENT_UNMODELLED: "assignment-fragment-unmodelled",
} as const;

export type OpaqueReason = (typeof OPAQUE_REASONS)[keyof typeof OPAQUE_REASONS];
