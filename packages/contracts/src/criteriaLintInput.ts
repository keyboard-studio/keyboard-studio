// Extra inputs of the spec 084 Batch 1 Layer C checks (criteria §§1/2/7/8/9/12/13/15), assembled by
// the studio (assembleLintContext) and carried on LintContext. keyboard-lint may import contracts
// only, never the engine (spec §10), so the studio runs the engine parsers and hands over the results.
// Facts read back from the judged files are CHECK-NOW inputs (spec 084 triage), never precertification.
import type { KvksIR } from "./keyboard-ir.js";
import type { FontCoverage } from "./fontGlyphCoverage.js";

export type CriteriaPlacement = "release" | "experimental" | "legacy" | "unknown";

export interface CriteriaLintInput {
  /** Parsed .kvks; absent when there is none or it failed to parse (`kvksPath` tells which). */
  kvks?: KvksIR;
  /** Present iff a .kvks exists in the VFS. Criterion 7.16 (kvks not blank): an absent file is not a blank one. */
  kvksPath?: string;
  kpsText?: string;
  /** Raw `<File><Name>` entries of the .kps. */
  kpsFileNames: readonly string[];
  /** Raw font paths of the .kps: OSK / display fonts plus .ttf/.otf `<File>` entries. */
  kpsFontRefs: readonly string[];
  kpsLanguages: readonly string[];
  /** Batch 2 (criterion 8.13): compared with the .kmn header targets and the compiled members. Empty without a readable .kps. */
  kpsTargets: readonly string[];
  /**
   * Family names (name table IDs 16, else 1) of the .kps-listed fonts present in the VFS (Batch 3,
   * criterion 8.7). A listed font the VFS lacks contributes none: its absence is the 8.7 finding.
   */
  kpsFontFamilies: readonly string[];
  /**
   * cmap coverage of the .kps-listed fonts present in the VFS (issue #2593, criterion 18.13).
   * A missing or unreadable font contributes no entry, never a false "missing glyph" finding.
   */
  kpsFontCoverage: readonly FontCoverage[];
  /** The author attests the numeric region subtag is contrastive (Batch 3, criterion 12.3's exception clause); false on the foreign host. */
  contrastiveRegionAttested: boolean;
  kpsDisplayName?: string;
  /** Repository placement (criterion 13.1). The authored host passes "release"; the foreign host derives it from the repo path. */
  placement: CriteriaPlacement;
  /**
   * Check-level gate of criterion 15.3 (legacy listed as deprecated in the .kps); the resolver's
   * applicability gate (§15 resolves Not applicable otherwise) is the outer guard. The foreign host
   * passes true (§§15–16 apply by default there), the authored host the derived package fact.
   */
  deprecationInPlay: boolean;
  /** Foreign-mode stray-scratch-file scan (criterion 1.13); in authored mode 1.13 is precertified by generation. */
  scratchScan: boolean;
  /** Present iff `<keyboardId>.kpj` exists at the VFS root (KPJ pair, criteria 1.10b / 2.7). */
  kpjPath?: string;
  /** Raw .kpj text, the same handoff as `kpsText` for criterion 15.3. */
  kpjText?: string;
  /** First non-empty `<OSKFont>` / `<DisplayFont>`; empty when none is selected (Group A2, criterion 10.1b). */
  kpsFontSelected: string;
  /** `<Options>` ReadMeFile / WelcomeFile / LicenseFile texts; empty when unselected (Group A2, criterion 10.7b). */
  kpsDetailsReadme: string;
  kpsDetailsWelcome: string;
  kpsDetailsLicense: string;
  /** `<FollowKeyboardVersion>` is present under `<Options>` (Group A2, 10.8b). */
  kpsFollowKeyboardVersion: boolean;
  /** `<Info><Description>` text; empty when absent (Group A2, criterion 10.9b). */
  kpsDescription: string;
  /** Set by the /review assembly only (Group A2 repo/PR twins of Batch 5, Group C extraneous files). */
  reviewContext?: ReviewContext;
}

/** /review-only context (Batch 5 + Group C). Paths are repo-relative POSIX paths. */
export interface ReviewContext {
  repoPath: string;
  /** Repo tree at the pinned sha (published keyboards) or the PR's changed files. */
  treePaths?: readonly string[];
  prBody?: string;
  isPr: boolean;
  historyMd?: string;
  /** Criterion 1.5 (PR targets only): tiers where the keyboard's folder exists at the base commit. Absent when not a PR or the lookup failed. */
  idConflictAtBase?: {
    baseSha: string;
    existingTiers: readonly string[];
  };
  /** Criterion 2.6 (PR targets only): the .kmn's version at the base commit; no `version` means nothing to increment from. */
  baseKmnVersion?: {
    baseSha: string;
    version?: string;
  };
  /** Criterion 17.1 (PR targets only): reviewer comment counts; absent when any count could not be read. */
  prCommentCounts?: {
    diff: number;
    conversation: number;
    reviews: number;
  };
}
