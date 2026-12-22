// classifiers (spec 043 T004).
// a declaration (research Decision 4). This reader surfaces exactly the package
// contents only (FR-004, deterministic — no git history, no network):
import { basename, extname } from "node:path";
import { parseKps, parseKpsFiles, parseKpsFontRefs } from "../../packages/engine/src/start-browser/kps-parser.js";
import type { ScannedKeyboard } from "./scan.js";

export interface KpsPackageInfo {
  present: boolean;
  fileExtensions: Set<string>;
  fileNames: string[];
  languageTags: string[];
  fontFiles: string[];
  oskFonts: string[];
  licenseFilePath: string | null;
  hasLicenseFile: boolean;
  licenseText: string | null;
  hasOsk: boolean;
  hasWelcome: boolean;
  hasModel: boolean;
  hasIcon: boolean;
}

const LICENSE_NAME = /(^|[\\/])(license|copying)(\.[^\\/]*)?$/i;
const lowerBase = (fileName: string): string => basename(fileName.replace(/\\/g, "/")).toLowerCase();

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
