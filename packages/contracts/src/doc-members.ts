// Documentation completeness (spec 080, data-model.md): additive contract types for the six
// documentation members every produced package ships. Every runtime-boundary type here has a zod
// mirror in schemas.ts pinned by a compile-time drift guard (Article I).

import type { KeyboardIR, KvksIR, TouchLayoutIR } from "./keyboard-ir";

// §1 Documentation member + source tier

/** The six shipped documentation members, in checklist order (FR-001). */
export type DocMemberId =
  | "readme-md"
  | "history-md"
  | "license-md"
  | "readme-htm"
  | "welcome-htm"
  | "help-php";

export const DOC_MEMBER_IDS: readonly DocMemberId[] = [
  "readme-md",
  "history-md",
  "license-md",
  "readme-htm",
  "welcome-htm",
  "help-php",
];

const FIXED_PATHS: Record<Exclude<DocMemberId, "help-php">, string> = {
  "readme-md": "README.md",
  "history-md": "HISTORY.md",
  "license-md": "LICENSE.md",
  "readme-htm": "source/readme.htm",
  "welcome-htm": "source/welcome/welcome.htm",
};

/** Projected output path of a member (FR-001). In contracts because keyboard-lint needs the rule and may import contracts only. */
export function docMemberPath(member: DocMemberId, keyboardId: string): string {
  return member === "help-php" ? `source/help/${keyboardId}.php` : FIXED_PATHS[member];
}

/** Where a member's content came from, in the FR-005 priority order. */
export type DocSourceTier = "derived" | "inherited" | "authored";

export interface DocMemberState {
  member: DocMemberId;
  path: string;
  /** Highest-priority tier that contributed prose (FR-005 order). */
  tier: DocSourceTier;
  /** The content is still the fallback stub (FR-017 marker). */
  placeholder: boolean;
  /** Step that supplies this member's content. */
  fillStepId: string;
  warnings: string[];
}

// §2 Base documentation profile

/** "unknown" until computed for the focused/selected base (FR-008). */
export type StartDocLevel = "none" | "minimal" | "full" | "unknown";

/** "folder" wins when both exist. */
export type WelcomeConvention = "folder" | "flat" | "absent";

export interface StartDocumentationProfile {
  level: StartDocLevel;
  /** From the base's .kps <Files>. */
  members: DocMemberId[];
  welcomeConvention: WelcomeConvention;
  /** source/-relative. */
  welcomeImages: string[];
  /** FR-009 gate: the base has a usable description per the spec's threshold. */
  hasUsableDescription: boolean;
}

/**
 * A file of a base's `source/welcome/` folder (data-model §6), carried so the projection writes it
 * beside the welcome page (FR-006) and the descriptor lists it (FR-002). `path` is `source/`-relative
 * POSIX; the descriptor's backslash form is derived at write time.
 */
export interface WelcomeFolderImage {
  path: string;
  bytes: Uint8Array;
}

// §3 HISTORY proposal

export type HistoryProposalStatus = "proposed" | "confirmed" | "edited" | "dismissed";

export interface HistoryProposal {
  /** Re-derived on version change. */
  version: string;
  /** Injected date recorded at proposal/confirmation time (determinism, R12). */
  dateIso: string;
  bullets: string[];
}

export interface HistoryEntryState {
  status: HistoryProposalStatus;
  proposal: HistoryProposal;
  /** null until edited. */
  editedBullets: string[] | null;
}

// §4 Layout charts

export type LayoutChartPlatform = "desktop" | "phone" | "tablet";

export interface LayoutChartFile {
  /** "ks-layout-<platform>-<layer>.svg": reserved prefix, collision-free (FR-015). */
  filename: string;
  platform: LayoutChartPlatform;
  layerId: string;
  /** Deterministic SVG text (FR-014). */
  svg: string;
}

export interface LayoutChartInput {
  displayName: string;
  /** Desktop labels when present. */
  kvks: KvksIR | null;
  /** Desktop fallback via rule outputs. */
  ir: KeyboardIR;
  touchLayout: TouchLayoutIR | null;
}

// §5 Chart preference (working-copy slice)

/** Defaults to "keep-base-images" when the base ships images, else "regenerate" (FR-015). */
export type ChartPreference = "keep-base-images" | "regenerate";

/** The author's answer to a documentation-fix proposal (issue #1908, the #504 posture): applied only once accepted, and a decline is recorded too. */
export type DocFixProposalState = "accepted" | "declined";

/** The inherited page whose body a body-parity fix copies to the other (issue #1908). */
export type DocBodySyncSource = "welcome" | "help";

/** Layer C fixes for the inherited welcome/help members (issue #1908); an absent field is not answered yet. */
export interface DocFixProposals {
  /** Criterion 11.7: rewrite the help page's $pagename/$pagetitle to the expected form. */
  pagename?: DocFixProposalState;
  /** Criterion 11.9: sync the welcome/help bodies from the named canonical side, or declined. */
  bodySync?: DocBodySyncSource | "declined";
  /** Criterion 11.8: add an `img { max-width: 100%; }` rule to the shipped kb.css. */
  imageWidth?: DocFixProposalState;
}

// §7 Layer C documentation check input

export interface DocLintCopyrightHolders {
  license?: string;
  kmn?: string;
  kps?: string;
  readme?: string;
  history?: string;
}

export interface DocLintInput {
  keyboardId: string;
  /** From .kmn &VERSION / identity. */
  keyboardVersion: string;
  /** Parsed &TARGETS tokens. */
  targets: string[];
  /** Desktop + touch layer ids (criterion 11.6). */
  layerIds: string[];
  /** For the 11.7 page-name format. */
  displayName: string;
  /** For criterion 4.7. */
  copyrightHolders: DocLintCopyrightHolders;
  members: Partial<Record<DocMemberId, string>>;
  /**
   * Texts of every `.css` under `source/`, for criterion 11.8 (spec 084 Batch 2): a help image's
   * width constraint may live in a CSS class rule. Without it 11.8 judges tag-level constraints only.
   */
  cssTexts?: readonly string[];
  /** For criterion 3.7. */
  deletedFilenames: string[];
  /** For criterion 3.4 (entries present at instantiation). */
  startHistoryMdText?: string;
}
