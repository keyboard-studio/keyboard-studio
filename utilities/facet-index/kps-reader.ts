// Shared `.kps` package reader for the base-selection `source.*` / `env.*` facet
// classifiers (spec 043 T004).
//
// The corpus `.kps` dialect (verified against `bambara.kps`) has NO `<Targets>`
// element — platform reach is derived from the bundled `<Files>` file types, not
// a declaration (research Decision 4). This reader surfaces exactly the package
// signals the five `source.*`/`env.*` facets read, all from in-repo file
// contents only (FR-004, deterministic — no git history, no network):
//
//   - `platform-coverage`      -> `fileExtensions`
//   - `font-dependency`        -> `fontFiles` + `oskFonts` (corroborated against the .kmn IR)
//   - `license-fork-eligibility` (P3) -> `hasLicenseFile` + `licenseFilePath`
//   - `declared-bcp47-tags`    (P3) -> `languageTags`
//   - `package-completeness`   (P3) -> `hasOsk`/`hasWelcome`/`hasModel`/`hasIcon`
//
// A missing or malformed `.kps` yields the empty `KpsPackageInfo` (every set
// empty, every flag false) rather than throwing — the caller falls through to
// the facet's fallback tier (Edge Cases). It reuses the engine's `parseKps` /
// `parseKpsFontRefs` so BCP47 + font extraction has one home (no forked regex).
import { basename, extname } from "node:path";
import { parseKps, parseKpsFiles, parseKpsFontRefs } from "../../packages/engine/src/start-browser/kps-parser.js";
import type { ScannedKeyboard } from "./scan.js";

/** Everything the base-selection package facets read from one keyboard's `.kps`. */
export interface KpsPackageInfo {
  /** Whether a `.kps` was found and read (false => every field below is empty/false). */
  present: boolean;
  /**
   * Lowercased file extensions of every `<Files><File><Name>` entry, e.g.
   * `.kmx`, `.js`, `.kvk`, `.ttf`. Derived from the file name only (the
   * `<FileType>` child is not consulted). The modality source for
   * `platform-coverage`. `.model.ts`/`.model.js` keep their compound extension
   * so predictive-model files are distinguishable from a plain `.ts`/`.js`
   * build output.
   */
  fileExtensions: Set<string>;
  /** Raw file names from the `<Files>` list (forward/back slashes intact). */
  fileNames: string[];
  /** Declared BCP47 language tags from `<Languages><Language ID="...">`. */
  languageTags: string[];
  /** Bundled font-file names (`.ttf`/`.otf`) among `<Files>` (from parseKpsFontRefs). */
  fontFiles: string[];
  /** `<OSKFont>`/`<DisplayFont>` references — the font wired into rendering. */
  oskFonts: string[];
  /** `<LicenseFile>` value, or a `LICENSE`/`COPYING` entry in `<Files>`; else null. */
  licenseFilePath: string | null;
  /** True when a license file is declared or bundled. */
  hasLicenseFile: boolean;
  /**
   * The UTF-8 text of the collected LICENSE/COPYING file (from `kb.sources`, which
   * `scan.ts` populates with the `.kps`-named license), or null when none was
   * collected. Feeds `license-fork-eligibility`'s header-signature match.
   */
  licenseText: string | null;
  /** On-screen-keyboard artifact present (a `.kvks`/`.kvk` among `<Files>`). */
  hasOsk: boolean;
  /** Help/welcome page present (`<WelcomeFile>` or a `welcome.htm` among `<Files>`). */
  hasWelcome: boolean;
  /** Predictive model present (a `.model.ts`/`.model.js`/`.model.kmp` among `<Files>`). */
  hasModel: boolean;
  /** Package icon present (a `.ico` among `<Files>`). */
  hasIcon: boolean;
}

const LICENSE_NAME = /(^|[\\/])(license|copying)(\.[^\\/]*)?$/i;
const lowerBase = (fileName: string): string => basename(fileName.replace(/\\/g, "/")).toLowerCase();

/**
 * Read one keyboard's `.kps` package signals. Never throws: a missing or
 * unparseable `.kps` returns the empty info (present: false).
 */
export function readKpsPackage(kb: ScannedKeyboard): KpsPackageInfo {
  const xml = kb.sources.find((s) => s.path === kb.kpsPath)?.bytes.toString("utf8") ?? "";
  const present = xml.trim().length > 0;
  const element = (tag: string): string | null =>
    new RegExp(`<${tag}\\s*>([^<]*)<\\/${tag}>`, "i").exec(xml)?.[1]!.trim() || null;
  const fileNames = present ? parseKpsFiles(xml).map((f) => f.name) : [];
  const bases = fileNames.map(lowerBase);
  const fileExtensions = new Set(
    bases.map((b) => /\.model\.[tj]s$/.exec(b)?.[0] ?? extname(b)).filter((ext) => ext.length > 0),
  );
  const has = (...exts: string[]): boolean => exts.some((ext) => fileExtensions.has(ext));
  const fonts = present ? parseKpsFontRefs(xml) : { fileFonts: [], oskFonts: [] };
  // License: an explicit <LicenseFile>, else a LICENSE/COPYING entry in <Files>.
  const licenseFilePath = present ? (element("LicenseFile") ?? fileNames.find((_, i) => LICENSE_NAME.test(bases[i]!)) ?? null) : null;
  return {
    present,
    fileExtensions,
    fileNames,
    languageTags: present ? parseKps(xml).languages : [],
    fontFiles: fonts.fileFonts,
    oskFonts: fonts.oskFonts,
    licenseFilePath,
    hasLicenseFile: licenseFilePath !== null,
    licenseText: present ? (kb.sources.find((s) => LICENSE_NAME.test(s.path))?.bytes.toString("utf8") ?? null) : null,
    hasOsk: has(".kvks", ".kvk"),
    hasWelcome: present && (element("WelcomeFile") !== null || bases.includes("welcome.htm")),
    hasModel: has(".model.ts", ".model.js", ".model.kmp"),
    hasIcon: has(".ico"),
  };
}
