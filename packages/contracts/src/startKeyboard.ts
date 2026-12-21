// see spec.md section 8 step 1 / section 11 — StartKeyboard data type

import type { StartDocumentationProfile } from "./doc-members";
import { stripUndefined } from "./utils/charUtils";

/**
 * Keyman platform-target identifiers; a closed union so typos fail to compile (#99).
 * @see spec.md §12 (.kps Files block)
 */
export type KeymanPlatformTarget =
  | "windows"
  | "macosx"
  | "linux"
  | "web"
  | "mobile"
  | "tablet";

/**
 * Populated by StartBrowserService (step 1 of the §8 pipeline) and carried into the scaffolder
 * (§11) as the immutable source of truth for identity propagation (name, BCP47 tag, copyright,
 * version reset).
 * @see spec.md §8 step 1
 * @see spec.md §11
 */
export interface StartKeyboard {
  id: string;

  /**
   * POSIX path under release/, except for `origin: "cldr"` entries (issue #2599), whose
   * pseudo-path is `cldr/<platform>/<file>`.
   * @see spec.md §8 step 1
   */
  path: string;

  /** Used by PatternLibraryService.filterFor() and Three-group routing (§9). */
  script: string;

  /** @see spec.md §12 (.kps Files block maps to these) */
  targets: KeymanPlatformTarget[];

  displayName: string;

  /** Identity propagation resets this to "1.0" in the new keyboard (§11). */
  version: string;

  sourceUrl?: string;

  packageId?: string;

  languages?: string[];

  /**
   * The base's documentation completeness, classified by `classifyStartDocumentation` (spec 080
   * FR-008, research R4) and cached here once computed for the focused/selected base.
   * @see spec.md §8 step 1 (spec 080 amendment)
   */
  docProfile?: StartDocumentationProfile;

  /** Absent means the corpus; `"cldr"` is a CLDR 43.1 legacy keyboard (issue #2599). */
  origin?: "corpus" | "cldr";

  /** Source files of an `origin: "cldr"` entry (issue #2599). */
  cldr?: CldrStartSource;
}

/** Bare file names, resolved against the pinned `release-43-1` tag (issue #2599). */
export interface CldrStartSource {
  locale: string;
  /** File-name variant, e.g. `extended`; `""` for the base file. */
  variant: string;
  desktopPlatform?: "windows" | "osx" | "chromeos";
  desktopFile?: string;
  androidFile?: string;
  /** Android 600dpi file (the tablet touch layout). */
  tabletFile?: string;
}

export type StartKeyboardInit = {
  id: string;
  path: string;
  script: string;
  targets: KeymanPlatformTarget[];
  displayName: string;
  version: string;
  sourceUrl?: string;
  packageId?: string;
  languages?: string[];
  origin?: "corpus" | "cldr";
  cldr?: CldrStartSource;
};

/**
 * @see spec.md §8 step 1
 * @see spec.md §11
 */
export function makeStartKeyboard(init: StartKeyboardInit): StartKeyboard {
  const { id, path, script, targets, displayName, version } = init;
  const { sourceUrl, packageId, languages, origin, cldr } = init;
  return {
    id,
    path,
    script,
    targets,
    displayName,
    version,
    ...stripUndefined({ sourceUrl, packageId, languages, origin, cldr }),
  } as StartKeyboard;
}
