// see spec.md section 11 — project scaffolder (template-cleanup pipeline)

import type { VirtualFS } from "./virtualFS";
import type { StartKeyboard } from "./startKeyboard";
import type { KeyboardIR } from "./keyboard-ir";
import type { KpsFontEntry, KpsStylesheetEntry, PackageFontSet } from "./fontEntry";
import type { Attribution } from "./attribution";
import type { WelcomeConvention, WelcomeFolderImage } from "./doc-members";

/**
 * Three-group routing identifier per spec §9. AZERTY gets the full `&CasedKeys` block per §14
 * Decision 2; non-Roman omits it by default.
 * @see spec.md §9 (Three-group routing)
 */
export type RoutingGroup = "qwerty-qwertz" | "azerty" | "non-roman";

export interface ScaffoldOptions {
  /**
   * User-confirmed Three-group routing (§9).
   * @see spec.md §9
   */
  group?: RoutingGroup;

  /**
   * When supplied, the scaffolder runs the IR-native template-cleanup + identity-propagation
   * pipeline (§8 step 3) directly on this IR instead of re-parsing the fetched base .kmn. Used by
   * callers that already hold an IR — the imported `release/` path and the carve gallery — so a
   * single IR is the source of truth across the session (decision D9).
   * @see spec.md §8 step 3
   */
  ir?: KeyboardIR;

  /**
   * Who to attribute the keyboard to (spec 064 US1). Naming the keyboard's own display name as the
   * rights holder — the behaviour before spec 064 — is a false attribution, and a missing notice
   * that lint flags is strictly better than a wrong one.
   */
  attribution?: Attribution;

  /**
   * Injectable because a copyright notice records when the work was PUBLISHED (spec 064 D2), and
   * because tests must not read the clock.
   */
  emitYear?: number;

  /**
   * The original copyright holder, supplied BY THE AUTHOR when the base's own `LICENSE.md` carries
   * a notice this tool cannot read (spec 064 D5).
   * This is the escape hatch that makes the D5 block acceptable rather than a dead end.
   */
  startHolderOverride?: string;
}

/** `warnings` is non-empty when the scaffolder fell back to stub-only output. */
export interface ScaffoldResult {
  vfs: VirtualFS;
  warnings: string[];
  /** OSK font entries forwarded from fetchKeyboardSourceToVfs — same shape, see PR #405. */
  fonts: KpsFontEntry[];
  packageFonts?: PackageFontSet;
  /** Per-keyboard CSS forwarded from fetchKeyboardSourceToVfs — same shape, see PR #405. */
  stylesheets: KpsStylesheetEntry[];
  /**
   * True when no attribution was supplied, so the emitted package carries NO copyright notice
   * (spec 064 US1).
   */
  attributionMissing: boolean;
  /** How many copyright holders were INHERITED from the base's `LICENSE.md` (spec 064 US2). */
  inheritedHolderCount: number;
  /**
   * Set when the base HAS a copyright notice that could not be read (spec 064 D5) — an unfilled
   * `Copyright (c) YYYY ____` template, or a year with no holder.
   * Callers MUST block publish/download on this rather than proceed: emitting a `LICENSE.md` whose
   * only holder is the current user would strip a real notice, which is the defect FR-010 exists
   * to prevent.
   */
  licenseUnparseable?: { reason: string; line: string };
  /**
   * The base keyboard's `LICENSE.md` VERBATIM, or undefined when it has none (spec 064 FR-011).
   * Raw text rather than the parsed block: parsing is `resolveInheritedHolders`' job, and one
   * parser shared by both paths is the point of FR-005.
   */
  startLicenseText?: string;
  /**
   * The base's `source/welcome/` image files, verbatim (spec 080 FR-006, research R9). Surfaced so
   * a Track 1 copy can carry the images — and only the images — into its own welcome folder: the
   * base's PROSE (welcome/help text) is deliberately NOT surfaced here, because a copy with a new
   * identity must never inherit another keyboard's description (FR-007).
   */
  startWelcomeImages?: WelcomeFolderImage[];
  /** Which welcome-page convention the base used (data-model §6). */
  startWelcomeConvention?: WelcomeConvention;
  /**
   * The base keyboard's own `source/help/<id>.php`, verbatim, surfaced for EXTRACTION ONLY (issue
   * #2206): Matthew's 2026-10-17 ruling on #2206 grants a narrow carve-out to FR-007 / spec 102
   * FR-032 under which symptom/fix lines from the base help's Troubleshooting section may be
   * OFFERED as editable suggestions for the new keyboard's troubleshooting question.
   */
  baseHelpPhpTextForExtraction?: string;
}

/** Characters disallowed in a keyboard identifier (§10 Layer A check #1). */
export const KEYBOARD_ID_INVALID_CHARS = /[-\s(),[\]]/;

/**
 * Validate that `id` satisfies §10 Layer A check #1 (identifier rules: 1-255 chars, no spaces /
 * parens / brackets / commas / control chars).
 * @see spec.md §10 Layer A check #1
 */
export function validateScaffolderKeyboardId(id: string): string | null {
  if (!id) return "keyboard id cannot be empty";
  if (id.length > 255) return "keyboard id is longer than 255 characters";
  return KEYBOARD_ID_INVALID_CHARS.test(id)
    ? "keyboard id contains a disallowed character (spaces, parens, brackets, commas, control chars are not allowed)"
    : null;
}

/**
 * Service contract for the project scaffolder: duplicates a base keyboard into a fresh virtual FS
 * and applies the template-cleanup pipeline, including &CasedKeys insertion per Three-group
 * routing and Decision 2 (§14).
 * The output virtual FS is clean-by-construction before the user touches anything: band-1
 * (scaffolder-bake) criteria from §14 Decision 4 are made structurally impossible by the
 * template-cleanup pipeline, so they cannot exist in the returned VirtualFS. Band-2
 * (layer-c-enforce) criteria are the lint engine's concern and enforced at phase exit or on
 * explicit submit (spec §14 Decision 4).
 * @see spec.md §11
 * @see spec.md §8 step 2 (scaffolding is pipeline step 2)
 */
export interface ScaffolderService {
  /**
   * Validate that `id` satisfies §10 Layer A check #1 (identifier rules: 1-255 chars, no spaces /
   * parens / brackets / commas / control chars).
   * @see spec.md §10 Layer A check #1
   */
  validateKeyboardId(id: string): string | null;

  /**
   * The returned FS contains the complete source tree layout (§12).
   * Pass `opts.group` when the Phase A user-confirmation step explicitly chose a routing different
   * from the auto-detected one (e.g. user picks AZERTY when base.script suggests QWERTY/QWERTZ —
   * spec §9).
   * @returns A {@link ScaffoldResult} containing the scaffolded VFS (with all band-1
   * §14 Decision 4 criteria satisfied by construction) and any non-fatal warnings.
   * @see spec.md §11
   * @see spec.md §8 step 2
   * @see spec.md §9 (Three-group routing)
   * @see spec.md §14 Decision 4 (band-1 vs band-2 enforcement split)
   */
  scaffold(
    base: StartKeyboard,
    keyboardId: string,
    displayName: string,
    opts?: ScaffoldOptions
  ): Promise<ScaffoldResult>;

  /**
   * Template names are the base-layout families used by the Three-group routing (§9) to select
   * the cleanup pipeline variant.
   * @see spec.md §9 (Three-group routing)
   * @see spec.md §11
   */
  listTemplates(): Promise<string[]>;
}
