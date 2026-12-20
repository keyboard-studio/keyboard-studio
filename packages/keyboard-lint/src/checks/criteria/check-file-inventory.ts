// File-inventory twins (1.7b-6.3b) + required-file existence (1.14 / 4.0
// / 5.0 / 8.0 / 18.0 / 7.0): absence is a finding (2026-11-02 ruling),
// dependents nest via contextMissing. Pure VFS-path functions.

import { checkPassed, failOne, mergeResults, type CheckResult, type FindingInput } from "./_shared.js";

type Paths = readonly string[];

const required = (hit: string | undefined, finding: FindingInput): CheckResult =>
  hit !== undefined ? checkPassed(finding.code, [`File: ${hit}`, `Found: ${hit}`]) : failOne(finding);

const forbidden = (hit: string | undefined, pass: string, finding: Omit<FindingInput, "file">): CheckResult =>
  hit === undefined ? checkPassed(finding.code, [pass]) : failOne({ ...finding, file: hit });

const segmentsOf = (p: string): string[] => p.toLowerCase().split("/");
const rootFile = (paths: Paths, names: string[]): string | undefined =>
  paths.find((p) => segmentsOf(p).length === 1 && names.includes(segmentsOf(p)[0]!));
const bySuffix = (paths: Paths, suffix: string): string | undefined =>
  paths.find((p) => p.toLowerCase().endsWith(suffix));

/** 1.7b */
export const checkKeyboardInfoPresent = (paths: Paths): CheckResult =>
  forbidden(
    paths.find((p) => (p.split("/").pop() ?? "").toLowerCase() === "keyboard.info"),
    "No keyboard.info file present.",
    { code: "KM_LINT_KEYBOARD_INFO_PRESENT",
      message: "A `keyboard.info` file is present in the keyboard folder.",
      hint: "Remove `keyboard.info` — it is a legacy artifact the scaffolder never emits." },
  );

/** 1.8b */
export function checkDuplicateDocsSubfolder(paths: Paths): CheckResult {
  const isDocs = (s: string): boolean => /^(docs?|documentation)$/.test(s);
  if (!paths.some((p) => segmentsOf(p).some(isDocs)))
    return checkPassed("KM_LINT_DOCS_SUBFOLDER_DUPLICATES", ["No docs/ folder to check."]);
  const dups = paths.filter((p) => {
    const segments = segmentsOf(p);
    const dirIdx = segments.findIndex(isDocs); // docs-like folder, not at the root
    return dirIdx >= 0 && dirIdx < segments.length - 1 &&
      /^(history|readme|install)/.test(segments[segments.length - 1] ?? "");
  });
  if (dups.length === 0)
    return checkPassed("KM_LINT_DOCS_SUBFOLDER_DUPLICATES", ["No duplicate documentation subfolders found."]);
  return failOne({ code: "KM_LINT_DOCS_SUBFOLDER_DUPLICATES", file: dups[0]!,
    message: `A docs subfolder contains duplicate documentation files: ${dups.join(", ")}.`,
    hint: "Keep a single HISTORY.md / README.md at the keyboard root; remove the docs/ duplicates." });
}

/** 1.11b */
export const checkKpjUserPresent = (paths: Paths): CheckResult =>
  forbidden(bySuffix(paths, ".kpj.user"), "No .kpj.user file committed.", {
    code: "KM_LINT_KPJ_USER_PRESENT", message: "A `.kpj.user` file is committed.",
    hint: "Remove the `.kpj.user` file — it holds per-user IDE state and must not be committed." });

/** 1.12b */
export function checkBuildFolderPresent(paths: Paths): CheckResult {
  const hits = paths.filter((p) => segmentsOf(p).includes("build"));
  if (hits.length === 0)
    return checkPassed("KM_LINT_BUILD_FOLDER_PRESENT", ["No build/ folder contents committed."]);
  return failOne({ code: "KM_LINT_BUILD_FOLDER_PRESENT", file: hits[0]!,
    message: `Committed build output found (${hits.length} file(s) under build/).`,
    hint: "Remove the build/ folder contents — compiled artifacts are built by CI, never committed." });
}

/** 3.1b */
export const checkHistoryMdAbsent = (paths: Paths): CheckResult =>
  required(rootFile(paths, ["history.md", "history.txt"]), {
    code: "KM_LINT_HISTORY_MD_ABSENT", file: "HISTORY.md",
    message: "No HISTORY.md at the keyboard root.",
    hint: "Add a HISTORY.md change log at the keyboard root." });

/** 6.1b */
export const checkReadmeHtmAbsent = (paths: Paths): CheckResult =>
  required(paths.find((p) => p.toLowerCase() === "source/readme.htm"), {
    code: "KM_LINT_README_HTM_ABSENT", file: "source/readme.htm",
    message: "No readme.htm in source/.", hint: "Add source/readme.htm — the package's read-me page." });

/** 6.3b */
export function checkWelcomeHtmAbsent(paths: Paths): CheckResult {
  const lowered = new Map(paths.map((p) => [p.toLowerCase(), p]));
  const hit = lowered.get("source/welcome.htm") ?? lowered.get("source/welcome/welcome.htm");
  return required(hit, { code: "KM_LINT_WELCOME_HTM_ABSENT", file: "source/welcome.htm",
    message: "No welcome.htm in source/ (flat or source/welcome/ folder).",
    hint: "Add source/welcome.htm — the package's welcome page." });
}

/** 1.14 */
export const checkKpjAbsent = (paths: Paths): CheckResult =>
  required(bySuffix(paths, ".kpj"), { code: "KM_LINT_KPJ_ABSENT", file: "<keyboard-id>.kpj",
    message: "No .kpj project file at the keyboard root.",
    hint: "Add the <keyboard-id>.kpj Keyman Developer project file." });

/** 4.0 */
export const checkLicenseMdAbsent = (paths: Paths): CheckResult =>
  required(rootFile(paths, ["license.md"]), { code: "KM_LINT_LICENSE_MD_ABSENT", file: "LICENSE.md",
    message: "No LICENSE.md at the keyboard root.",
    hint: "Add a LICENSE.md with the copyright statement at the keyboard root." });

/** 5.0 */
export const checkReadmeMdAbsent = (paths: Paths): CheckResult =>
  required(rootFile(paths, ["readme.md"]), { code: "KM_LINT_README_MD_ABSENT", file: "README.md",
    message: "No README.md at the keyboard root.",
    hint: "Add a README.md describing the keyboard at the keyboard root." });

/** 8.0 */
export const checkKpsAbsent = (paths: Paths): CheckResult =>
  required(bySuffix(paths, ".kps"), { code: "KM_LINT_KPS_ABSENT", file: "source/<keyboard-id>.kps",
    message: "No .kps package file in source/.",
    hint: "Add the source/<keyboard-id>.kps Keyman package source file." });

/** 18.0 */
export const checkTouchLayoutAbsent = (paths: Paths): CheckResult =>
  required(bySuffix(paths, ".keyman-touch-layout"), {
    code: "KM_LINT_TOUCH_LAYOUT_ABSENT", file: "source/<keyboard-id>.keyman-touch-layout",
    message: "No .keyman-touch-layout touch layout file in source/.",
    hint: "Add the source/<keyboard-id>.keyman-touch-layout touch layout file." });

/** 7.0 (kvks) */
export const checkKvksAbsent = (paths: Paths): CheckResult =>
  required(bySuffix(paths, ".kvks"), { code: "KM_LINT_KVKS_ABSENT", file: "source/<keyboard-id>.kvks",
    message: "No .kvks on-screen keyboard file in source/.",
    hint: "Add the source/<keyboard-id>.kvks visual keyboard file." });

/** 7.0 (ico) */
export const checkIcoAbsent = (paths: Paths): CheckResult =>
  required(bySuffix(paths, ".ico"), { code: "KM_LINT_ICO_ABSENT", file: "source/<keyboard-id>.ico",
    message: "No .ico icon file for the keyboard.",
    hint: "Add the keyboard's .ico icon file (referenced by store(&BITMAP))." });

export function checkFileInventory(paths: Paths): ReturnType<typeof mergeResults> {
  return mergeResults(
    checkKeyboardInfoPresent(paths), checkDuplicateDocsSubfolder(paths), checkKpjUserPresent(paths),
    checkBuildFolderPresent(paths), checkHistoryMdAbsent(paths), checkReadmeHtmAbsent(paths),
    checkWelcomeHtmAbsent(paths), checkKpjAbsent(paths), checkLicenseMdAbsent(paths),
    checkReadmeMdAbsent(paths), checkKpsAbsent(paths), checkTouchLayoutAbsent(paths),
    checkKvksAbsent(paths), checkIcoAbsent(paths),
  );
}
