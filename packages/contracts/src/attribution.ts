// Attribution captured during authoring (spec 064, data-model.md).

/**
 * Captured once per keyboard and held on the working copy, so it persists via the existing
 * localStorage draft (spec 034 US3) with no new storage. This is the SINGLE source feeding
 * LICENSE.md, IRHeader.copyright, and the .kps <Copyright>/<Author> fields (FR-003) — 22 shipped
 * keyboards disagree between their LICENSE.md and .kmn precisely because those were written
 * independently.
 */
export interface Attribution {
  /** Pre-filled from the authenticated GitHub profile's `name` (D7). */
  authorName: string;

  /**
   * Lands in `.kps <Author URL="mailto:…">`, and pre-fills the Phase F contact question via
   * SurveyContext (FR-016).
   */
  authorEmail?: string;

  /** Free-text copyright holder (D1), defaulting to `authorName` when blank. */
  copyrightHolder: string;
}

export function effectiveHolder(a: Attribution): string {
  return a.copyrightHolder.trim() || a.authorName.trim();
}
