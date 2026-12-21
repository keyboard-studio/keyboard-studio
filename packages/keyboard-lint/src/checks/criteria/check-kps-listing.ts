// Checks 8.1b-8.6b / 8.8b-8.11b — .kps-listing twins. Absent .kps never
// reaches here (assembly contextMissing for all ten codes).

import { checkPassed, failOne, mergeResults, type CheckResult, type FindingInput } from "./_shared.js";

const norm = (name: string): string => name.trim().replace(/\\/g, "/").replace(/^\.\//, "").toLowerCase();
const base = (name: string): string => norm(name).split("/").pop() ?? "";

export interface KpsListingFacts {
  fileNames: readonly string[];
  hasTouchLayout: boolean;
  kpsPath: string;
  welcomeHasImages?: boolean;
}

const IMAGE_EXTS = [".bmp", ".png", ".jpg", ".jpeg", ".gif", ".webp"];
const SOURCE_EXTS = [".kmn", ".ico", ".kvks", ".keyman-touch-layout", ".kps"];

function listed(facts: KpsListingFacts, hit: string | undefined, finding: Omit<FindingInput, "file">): CheckResult {
  if (hit !== undefined) return checkPassed(finding.code, [`File: ${facts.kpsPath}`, `Listed: ${hit}`]);
  const suffix = facts.fileNames.length > 0
    ? ` Listed files: ${facts.fileNames.join(", ")}` : " The package lists no files.";
  return failOne({ ...finding, file: facts.kpsPath, message: finding.message + suffix });
}

const forbiddenListed = (
  facts: KpsListingFacts, hit: string | undefined, pass: string, finding: Omit<FindingInput, "file">,
): CheckResult =>
  hit === undefined ? checkPassed(finding.code, [pass]) : failOne({ ...finding, file: facts.kpsPath });

const findExt = (facts: KpsListingFacts, ext: string): string | undefined =>
  facts.fileNames.find((n) => norm(n).endsWith(ext));
const findBase = (facts: KpsListingFacts, name: string): string | undefined =>
  facts.fileNames.find((n) => base(n) === name);

/** 8.1b */
export const checkKpsKmxAbsent = (facts: KpsListingFacts): CheckResult =>
  listed(facts, findExt(facts, ".kmx"), { code: "KM_LINT_KPS_KMX_ABSENT",
    message: "The .kps package does not list a compiled .kmx.",
    hint: "List the built <id>.kmx in the .kps <Files>." });

/** 8.2b */
export const checkKpsKvkAbsent = (facts: KpsListingFacts): CheckResult =>
  listed(facts, findExt(facts, ".kvk"), { code: "KM_LINT_KPS_KVK_ABSENT",
    message: "The .kps package does not list a compiled .kvk.",
    hint: "List the built <id>.kvk in the .kps <Files>." });

/** 8.3b */
export function checkKpsJsAbsent(facts: KpsListingFacts): CheckResult {
  if (!facts.hasTouchLayout) return checkPassed("KM_LINT_KPS_JS_ABSENT", ["No touch layout; no .js required."]);
  return listed(facts, findExt(facts, ".js"), { code: "KM_LINT_KPS_JS_ABSENT",
    message: "The keyboard has a touch layout but the .kps package does not list a compiled .js.",
    hint: "List the built <id>.js in the .kps <Files> so the mobile package includes it." });
}

/** 8.4b */
export const checkKpsLicenseAbsent = (facts: KpsListingFacts): CheckResult =>
  listed(facts, findBase(facts, "license.md"), { code: "KM_LINT_KPS_LICENSE_ABSENT",
    message: "The .kps package does not list LICENSE.md.", hint: "List LICENSE.md in the .kps <Files>." });

/** 8.5b */
export const checkKpsReadmeAbsent = (facts: KpsListingFacts): CheckResult =>
  listed(facts, findBase(facts, "readme.htm"), { code: "KM_LINT_KPS_README_ABSENT",
    message: "The .kps package does not list readme.htm.", hint: "List readme.htm in the .kps <Files>." });

/** 8.6b */
export function checkKpsWelcomeAbsent(facts: KpsListingFacts): CheckResult {
  const names = facts.fileNames.map(norm);
  const isImage = (n: string): boolean => IMAGE_EXTS.some((e) => n.endsWith(e));
  const missing: string[] = [];
  if (!names.some((n) => base(n) === "welcome.htm")) missing.push("welcome.htm");
  if (facts.welcomeHasImages !== false && !names.some(isImage)) missing.push("graphics (no image file listed)");
  if (missing.length === 0) {
    const listedNames = facts.fileNames.filter((n) => base(n) === "welcome.htm" || isImage(norm(n)));
    return checkPassed("KM_LINT_KPS_WELCOME_ABSENT", [`File: ${facts.kpsPath}`, `Listed: ${listedNames.join(", ")}`]);
  }
  return failOne({ code: "KM_LINT_KPS_WELCOME_ABSENT", file: facts.kpsPath,
    message: `The .kps package does not list ${missing.join(" or ")}.`,
    hint: "List welcome.htm and its associated graphics in the .kps <Files>." });
}

/** 8.8b */
export function checkKpsPhpListed(facts: KpsListingFacts): CheckResult {
  const hit = findExt(facts, ".php");
  return forbiddenListed(facts, hit, "No .php file listed.", { code: "KM_LINT_KPS_PHP_LISTED",
    message: `The .kps package lists a .php help file (${hit}).`,
    hint: "Remove the .php from the .kps <Files> — help is served from the built package, not the source." });
}

/** 8.9b */
export function checkKpsHelpListed(facts: KpsListingFacts): CheckResult {
  const hit = facts.fileNames.find((n) => norm(n).split("/").includes("help"));
  return forbiddenListed(facts, hit, "No help/ folder files listed.", { code: "KM_LINT_KPS_HELP_LISTED",
    message: `The .kps package lists a file from the help/ folder (${hit}).`,
    hint: "Remove help/ files from the .kps <Files>." });
}

/** 8.10b */
export function checkKpsSourceListed(facts: KpsListingFacts): CheckResult {
  const hit = facts.fileNames.find((n) => SOURCE_EXTS.some((e) => norm(n).endsWith(e)));
  return forbiddenListed(facts, hit, "No uncompiled sources listed.", { code: "KM_LINT_KPS_SOURCE_LISTED",
    message: `The .kps package lists an uncompiled source (${hit}).`,
    hint: "Remove uncompiled sources (.kmn, .ico, .kvks, .keyman-touch-layout, .kps) " +
      "from the .kps <Files> — only built artifacts ship." });
}

/** 8.11b */
export function checkKpsJsonListed(facts: KpsListingFacts): CheckResult {
  const hit = findExt(facts, ".json");
  return forbiddenListed(facts, hit, "No .json display-map files listed.", { code: "KM_LINT_KPS_JSON_LISTED",
    message: `The .kps package lists a .json file (${hit}) — font display maps do not ship in the package.`,
    hint: "Remove the .json display-map from the .kps <Files>." });
}

export function checkKpsListing(facts: KpsListingFacts): ReturnType<typeof mergeResults> {
  return mergeResults(
    checkKpsKmxAbsent(facts), checkKpsKvkAbsent(facts), checkKpsJsAbsent(facts),
    checkKpsLicenseAbsent(facts), checkKpsReadmeAbsent(facts), checkKpsWelcomeAbsent(facts),
    checkKpsPhpListed(facts), checkKpsHelpListed(facts), checkKpsSourceListed(facts),
    checkKpsJsonListed(facts),
  );
}

export const KPS_LISTING_CODES = [
  "KM_LINT_KPS_KMX_ABSENT", "KM_LINT_KPS_KVK_ABSENT", "KM_LINT_KPS_JS_ABSENT",
  "KM_LINT_KPS_LICENSE_ABSENT", "KM_LINT_KPS_README_ABSENT", "KM_LINT_KPS_WELCOME_ABSENT",
  "KM_LINT_KPS_PHP_LISTED", "KM_LINT_KPS_HELP_LISTED", "KM_LINT_KPS_SOURCE_LISTED",
  "KM_LINT_KPS_JSON_LISTED",
] as const;
