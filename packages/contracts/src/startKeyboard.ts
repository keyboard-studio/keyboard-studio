// see spec.md section 8 step 1 / section 11 — StartKeyboard data type

import type { StartDocumentationProfile } from "./doc-members";
import { stripUndefined } from "./utils/charUtils";

/**
 * Keyman platform-target identifiers used in the `.kps` package Files-block targets list and on
 * {@link StartKeyboard.targets}. The union is closed: the studio supports exactly these
 * platforms. The previous bare `string[]` typing on `targets` allowed typos like `"windoze"` to
 * compile (#99); narrowing here catches them at the construction site.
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
 * A keyboard entry from the keymanapp/keyboards release tree. Populated by StartBrowserService (step 1 of the §8 pipeline) and carried into the scaffolder
 * (§11) as the immutable source of truth for identity propagation (name, BCP47 tag, copyright,
 * version reset).
 * @see spec.md §8 step 1
 * @see spec.md §11
 */
export interface StartKeyboard {
  /** Stable, snake_case, globally unique id; matches the folder name under release/ (e.g. "basic_kbdus"). */
  id: string;

  /**
   * POSIX path relative to the root of keymanapp/keyboards, lowercase, always under release/
   * (e.g. "release/b/basic_kbdus") — except CLDR entries (`origin: "cldr"`, issue #2599), whose
   * path is the pseudo-path `cldr/<platform>/<file>` (e.g. `cldr/windows/de-t-k0-windows.xml`):
   * CLDR data is a second pinned source (Unicode License, not the corpus release tree), and the
   * loader resolves it from `cldr`, never from `path`.
   * @see spec.md §8 step 1
   */
  path: string;

  /** BCP47 script subtag (e.g. "Latn", "Deva"). Used by PatternLibraryService.filterFor() and Three-group routing (§9). */
  script: string;

  /** Keyman platform targets the keyboard ships for. @see spec.md §12 (.kps Files block maps to these) */
  targets: KeymanPlatformTarget[];

  /** Human-readable name shown in the base-browser picker. */
  displayName: string;

  /** Semantic version string (e.g. "1.0", "10.0.3"). Identity propagation resets this to "1.0" in the new keyboard (§11). */
  version: string;

  /** GitHub URL to the keyboard source folder in keymanapp/keyboards; absent for offline-fallback entries (US-English bundle). */
  sourceUrl?: string;

  /** Keyman package ID when it differs from `id` (most keyboards set it equal; omit when identical). */
  packageId?: string;

  /**
   * BCP47 tags from the `.kps` `<Languages><Language ID="...">` block (e.g. `["hi", "mai",
   * "lif-Deva"]`). Used by `suggestStarts()` to rank keyboards that already cover the author's
   * target language above ones that only share the script. Absent when the `.kps` has no
   * `<Languages>` block (or for the US-QWERTY offline fallback built without `.kps` data), in
   * which case `suggestStarts()` falls back to script-match ranking.
   */
  languages?: string[];

  /**
   * The base's documentation completeness, classified by `classifyStartDocumentation` (spec 080
   * FR-008, research R4) and cached here once computed for the focused/selected base. Absent —
   * not `level: "unknown"` — until a caller has computed it; classifying the whole gallery is
   * not required.
   * @see spec.md §8 step 1 (spec 080 amendment)
   */
  docProfile?: StartDocumentationProfile;

  /**
   * Where this start comes from. Absent means the corpus (`keymanapp/keyboards` release tree).
   * `"cldr"` is a CLDR 43.1 legacy keyboard (issue #2599): `path` is then the pseudo-path, and
   * `cldr` names the source files the loader must fetch. The loader branches on this field;
   * every other consumer treats a CLDR entry like any other start.
   */
  origin?: "corpus" | "cldr";

  /**
   * Source files of an `origin: "cldr"` entry (issue #2599). The desktop file seeds the rules
   * (windows > osx > chromeos precedence was already applied when the entry was built); the
   * Android files seed the phone / tablet touch layouts. Absent for corpus entries.
   */
  cldr?: CldrStartSource;
}

/**
 * CLDR 43.1 source files behind an `origin: "cldr"` start keyboard (issue #2599). File names are
 * bare (`de-t-k0-windows.xml`); the loader resolves them against the pinned `release-43-1` tag.
 */
export interface CldrStartSource {
  /** BCP47 tag, e.g. `de`, `az-Cyrl`. */
  locale: string;
  /** File-name variant, e.g. `extended`; `""` for the base file. */
  variant: string;
  /** Desktop platform of `desktopFile`, when a desktop file exists. */
  desktopPlatform?: "windows" | "osx" | "chromeos";
  /** Desktop file, e.g. `de-t-k0-windows.xml`. */
  desktopFile?: string;
  /** Android phone file, e.g. `de-t-k0-android.xml`. */
  androidFile?: string;
  /** Android 600dpi file (the tablet touch layout). */
  tabletFile?: string;
}

/** Input shape for {@link makeStartKeyboard}: mirrors StartKeyboard with optional fields genuinely omittable. */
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
 * Construct a {@link StartKeyboard} from a {@link StartKeyboardInit}, stripping undefined-valued
 * optional keys so the result satisfies `exactOptionalPropertyTypes`. Mirrors the `makePattern`
 * factory pattern in pattern.ts.
 *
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
