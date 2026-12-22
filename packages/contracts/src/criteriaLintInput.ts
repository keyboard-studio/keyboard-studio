// CriteriaLintInput — the extra inputs the spec 084 Batch 1 Layer C checks consume (criteria
// §§1/2/7/8/9/12/13/15), assembled by the studio's criteria assembly (assembleLintContext) and
// carried on LintContext.
//
// Why this shape: keyboard-lint may import contracts only — it must NOT import the engine
// (spec §10) — but two of its inputs are produced by engine parsers (parseKvks for the .kvks,
// parseKps* for the .kps). The studio assembly runs those parsers and hands the results over in
// this contracts-level shape, exactly as LintContext.docLintInput carries the documentation
// checks' inputs. Facts read back from the judged files are CHECK-NOW inputs (spec 084 triage),
// never precertification.
import type { KvksIR } from "./keyboard-ir.js";
import type { FontCoverage } from "./fontGlyphCoverage.js";

/** Where the judged keyboard sits in the keyboards repository tree. */
export type CriteriaPlacement = "release" | "experimental" | "legacy" | "unknown";

export interface CriteriaLintInput {
  /** Parsed .kvks; absent when there is none or it failed to parse (`kvksPath` tells which). */
  kvks?: KvksIR;
  /**
   * VFS path of the judged .kvks, present iff a .kvks file exists in the VFS at all. Criterion 7.16
   * (kvks not blank) turns on this: an absent file is not a blank file, and the two must not share
   * a verdict.
   */
  kvksPath?: string;
  /** Raw text of the judged .kps package file, when one exists. */
  kpsText?: string;
  /** Raw `<File><Name>` entries of the .kps. */
  kpsFileNames: readonly string[];
  /** Raw font paths of the .kps: OSK / display fonts plus .ttf/.otf `<File>` entries. */
  kpsFontRefs: readonly string[];
  /** BCP47 language tags declared by the .kps (engine parseKps). */
  kpsLanguages: readonly string[];
  /**
   * Platform targets declared by the .kps (engine parseKps), e.g. ["windows", "web"]. Batch 2
   * (criterion 8.13): compared against the .kmn IR header targets and the compiled members in the
   * .kps file list. Empty when the .kps is absent or unparseable.
   */
  kpsTargets: readonly string[];
  /**
   * Family names (name table IDs 16, else 1) of the .kps-listed fonts present in the VFS (Batch 3,
   * criterion 8.7). The extraction runs in the studio assembly (fontFamilyNames.ts) because it
   * reads raw VFS binaries; only the family names cross into keyboard-lint. A listed font the VFS
   * lacks contributes none: its absence is itself the 8.7 finding's substance.
   */
  kpsFontFamilies: readonly string[];
  /**
   * cmap coverage of the .kps-listed fonts present in the VFS (issue #2593, criterion 18.13).
   * Same extraction point as kpsFontFamilies: the studio assembly reads the raw VFS binaries
   * (fontCmap.ts) and only the covered ranges cross into keyboard-lint. A listed font the VFS lacks
   * contributes no entry; a present font whose cmap cannot be read (TTC, truncated, unsupported
   * format) contributes none either, never a false "missing glyph" finding.
   */
  kpsFontCoverage: readonly FontCoverage[];
  /**
   * The author has attested that this keyboard's numeric region subtag is explicitly contrastive
   * (Batch 3, criterion 12.3's exception clause). Authored host only, sourced from
   * criteriaRecordStore; the foreign host passes false: no attestation exists for a keyboard the
   * author does not own.
   */
  contrastiveRegionAttested: boolean;
  /** Display name declared by the .kps (engine parseKps), when present. */
  kpsDisplayName?: string;
  /**
   * Repository placement (criterion 13.1). The authored host passes "release" — the generator and
   * the managed-PR pipeline only ever place a studio-built keyboard under `release/`. The foreign
   * host derives it from the catalog keyboard's repo path.
   */
  placement: CriteriaPlacement;
  /**
   * Check-level gate of criterion 15.3 (legacy listed as deprecated in the .kps); the resolver's
   * applicability gate (§15 resolves Not applicable otherwise) is the outer guard. The foreign host
   * passes true (§§15–16 apply by default there), the authored host the derived package fact.
   */
  deprecationInPlay: boolean;
  /** Run the foreign-mode stray-scratch-file scan (criterion 1.13); the authored host never sets it: there 1.13 is precertified by generation. */
  scratchScan: boolean;
  /**
   * VFS path of the judged .kpj (`<keyboardId>.kpj` at the VFS root), present iff it exists (KPJ
   * pair, criteria 1.10b / 2.7). Like `kvksPath`, presence is the signal: an absent .kpj is a named
   * missing input in the assembly, never a verdict; a present one is judged on its text.
   */
  kpjPath?: string;
  /** Raw .kpj text; the KPJ-pair checks read `<Options><Version>` from it (the parseKpjFlags regex style), the same raw-text handoff as `kpsText` for criterion 15.3. */
  kpjText?: string;
  /** .kps Keyboards-tab selection (engine parseKpsPackageDetails): first non-empty `<OSKFont>` / `<DisplayFont>`; empty when none is selected (Group A2, criterion 10.1b). */
  kpsFontSelected: string;
  /** `<Options>` ReadMeFile / WelcomeFile / LicenseFile texts; empty when unselected (Group A2, criterion 10.7b). */
  kpsDetailsReadme: string;
  kpsDetailsWelcome: string;
  kpsDetailsLicense: string;
  /** `<FollowKeyboardVersion>` is present under `<Options>` (Group A2, 10.8b). */
  kpsFollowKeyboardVersion: boolean;
  /** `<Info><Description>` text; empty when absent (Group A2, criterion 10.9b). */
  kpsDescription: string;
  /** Repository context for the /review Group A2 repo/PR twins (Batch 5) and the Group C extraneous-files check. Set by the /review assembly only; absent on the authored and Compare surfaces (they see only a folder, never the repo). */
  reviewContext?: ReviewContext;
}

/** /review-only context (Batch 5 + Group C). Paths are repo-relative POSIX paths. */
export interface ReviewContext {
  /** The keyboard's folder in the repo, e.g. "release/gff/gff_amharic". */
  repoPath: string;
  /** File list for the extraneous-file checks: the full repo tree at the pinned sha (published keyboards) or the PR's changed files (PRs). */
  treePaths?: readonly string[];
  /** The PR description (PR sources only). */
  prBody?: string;
  /** True when the judged target is a pull request. */
  isPr: boolean;
  /** HISTORY.md text, when the file exists in the judged VFS. */
  historyMd?: string;
  /** Criterion 1.5 (PR targets only): tiers where the keyboard's folder exists at the base commit. Absent when not a PR or the base-commit lookup failed: the assembly then names the missing input rather than letting the row pass or fail undecided. */
  idConflictAtBase?: {
    baseSha: string;
    existingTiers: readonly string[];
  };
  /** Criterion 2.6 (PR targets only): the .kmn's declared version at the base commit, for the "strictly greater" comparison. Absent when not a PR or the base .kmn cannot be fetched (API error; the assembly names the missing input). A present entry with no `version` means the base declares none (or the .kmn is new): nothing to increment from. */
  baseKmnVersion?: {
    baseSha: string;
    version?: string;
  };
  /**
   * Criterion 17.1 (PR targets only): what reviewers have said on the PR — `diff` line comments
   * (threads a reviewer can resolve), `conversation` comments, and `reviews` submitted as "Request
   * changes" or "Comment" (a review can carry only a summary, with no line comment). Absent when
   * not a PR or any count could not be read.
   */
  prCommentCounts?: {
    diff: number;
    conversation: number;
    reviews: number;
  };
}
