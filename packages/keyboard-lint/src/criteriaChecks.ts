// runCriteriaChecks — spec 084 criteria checks as one gated group (runs only
// when the caller assembled a CriteriaLintInput; the locked lint() never
// sets it). IR/VFS scans live here (contracts-level inputs); .kvks/.kps facts
// arrive pre-parsed (their parsers are engine-side, unimportable here).
// Not here: 11.2/11.8 (doc checks), 1.1 (precertified / unsettleable — no
// KM_LINT_FILES_OUTSIDE_FOLDER anywhere), 7.6/7.21 (resolver-mapped).

import {
  isMnemonicLayout, type CriteriaLintInput, type KeyboardIR, type LintFinding, type VirtualFS,
} from "@keyboard-studio/contracts";
import { parseTouchLayout, touchLayoutPath } from "./parsers/parseTouchLayout.js";
import {
  checkIso6395Collective, checkNumericRegionContrastive, checkNumericRegionTag, checkRegion001,
} from "./checks/criteria/check-bcp47.js";
import { checkMandatedCurrencyChars } from "./checks/criteria/check-currency.js";
import { checkKpsFontMissing } from "./checks/criteria/check-kps-fonts.js";
import { checkBitmapPlaceholder } from "./checks/criteria/check-bitmap.js";
import { checkDuplicateSourceFiles } from "./checks/criteria/check-duplicate-files.js";
import { checkDisplayNameUnderscore, checkIdContainsKeyboard } from "./checks/criteria/check-identity.js";
import { checkKpsTargetsMatch } from "./checks/criteria/check-kps-targets.js";
import { checkKvksBlank, checkRaltMissingUsealtgr } from "./checks/criteria/check-kvks.js";
import { checkModifierNamesConsistent } from "./checks/criteria/check-modifiers.js";
import { checkIndustryFonts, checkWoffInPackage } from "./checks/criteria/check-package-fonts.js";
import {
  checkMathLatinLookalikes, checkPuaFontDisplayMap, checkPuaNotInExperimental, checkPuaPlacement,
  scanProducedRanges,
} from "./checks/criteria/check-produced-set.js";
import { checkRedundantTouchLayouts } from "./checks/criteria/check-touch-layouts.js";
import { checkStrayScratchFiles } from "./checks/criteria/check-scratch-files.js";
import { checkStoreSyntax } from "./checks/criteria/check-store-syntax.js";
import { checkDeprecatedNumericFormats } from "./checks/criteria/check-numeric-formats.js";
import { checkCapsNcapsConsistent } from "./checks/criteria/check-caps-ncaps.js";
import { checkCasedKeysDeclared } from "./checks/criteria/check-cased-keys.js";
import { checkRawCtrl } from "./checks/criteria/check-raw-ctrl.js";
import { checkSidedCtrlAdvisory } from "./checks/criteria/check-sided-ctrl-advisory.js";
import { checkDeprecatedHeaders } from "./checks/criteria/check-deprecated-headers.js";
import { checkTouchRequiredKeys } from "./checks/criteria/check-touch-required-keys.js";
import { checkTouchCapsLayer } from "./checks/criteria/check-touch-caps-layer.js";
import { checkTouchModifierKeys } from "./checks/criteria/check-touch-modifier-keys.js";
import { checkTouchSymbolsLayer } from "./checks/criteria/check-touch-symbols-layer.js";
import { checkFilenameConvention } from "./checks/criteria/check-filename-convention.js";
import { checkTargetsAnyAlone, checkTargetsMobileWithoutTouch } from "./checks/criteria/check-targets.js";
import { checkTouchLayoutFontMismatch } from "./checks/criteria/check-touch-font.js";
import {
  checkSpuriousVersionBump, checkVersionBumpRequired, checkVersionFormat, checkVersionLeadingZero,
  checkVersionNotIncremented, checkVersionVPrefix,
} from "./checks/criteria/check-version.js";
import { checkDeprecatedKpsLinkage } from "./checks/criteria/check-deprecated-kps.js";
import { checkFontGlyphCoverage } from "./checks/criteria/check-font-glyph-coverage.js";
import { checkKpjFormatOutdated, checkKpjVersionBumped } from "./checks/criteria/check-kpj.js";
import { checkFileInventory } from "./checks/criteria/check-file-inventory.js";
import { checkKpsListing } from "./checks/criteria/check-kps-listing.js";
import { checkKpsMetadata } from "./checks/criteria/check-kps-metadata.js";
import { checkTextContent, type TextContentFacts } from "./checks/criteria/check-text-content.js";
import { checkAttribution, checkRepoContext } from "./checks/criteria/check-repo-context.js";
import { kmnPath, type CheckResult } from "./checks/criteria/_shared.js";

const readText = (fs: VirtualFS, path: string): string | undefined => {
  const content = fs.get(path)?.content;
  return typeof content === "string" ? content : undefined;
};
const findPath = (filePaths: readonly string[], wanted: string): string | undefined =>
  filePaths.find((p) => p.toLowerCase() === wanted.toLowerCase());
const welcomePathOf = (filePaths: readonly string[]) =>
  findPath(filePaths, "source/welcome.htm") ?? findPath(filePaths, "source/welcome/welcome.htm");

/** 8.6b input; omitted when welcome is unreadable (check then keeps requiring graphics). */
function welcomeImageFact(fs: VirtualFS, filePaths: readonly string[]): { welcomeHasImages?: boolean } {
  const path = welcomePathOf(filePaths);
  const text = path === undefined ? undefined : readText(fs, path);
  return text === undefined ? {} : { welcomeHasImages: /<img\b/i.test(text) };
}

/** Group A2 text-content twin inputs: doc texts, help .php, primary BCP47 tag. */
function resolveTextFacts(
  fs: VirtualFS, filePaths: readonly string[], keyboardId: string,
  keyboardIR: KeyboardIR | undefined, input: CriteriaLintInput,
): TextContentFacts {
  // Spread-only-defined below satisfies exactOptionalPropertyTypes.
  const textAt = (path: string | undefined) => (path === undefined ? undefined : readText(fs, path));
  const licenseMd = textAt(findPath(filePaths, "LICENSE.md"));
  const kmn = textAt(kmnPath(keyboardId));
  const readmeMd = textAt(findPath(filePaths, "README.md"));
  const readmeHtm = textAt(findPath(filePaths, "source/readme.htm"));
  const welcomePath = welcomePathOf(filePaths);
  const welcomeHtm = textAt(welcomePath);
  const phpPath = filePaths.find((p) => p.toLowerCase().endsWith(".php"));
  const php = textAt(phpPath);
  const primaryBcp47 = keyboardIR?.header.bcp47[0] ?? input.kpsLanguages[0];
  return {
    keyboardId,
    ...(licenseMd !== undefined ? { licenseMd } : {}),
    ...(kmn !== undefined ? { kmn } : {}),
    ...(input.kpsText !== undefined ? { kps: input.kpsText } : {}),
    ...(readmeMd !== undefined ? { readmeMd } : {}),
    ...(readmeHtm !== undefined ? { readmeHtm } : {}),
    ...(welcomeHtm !== undefined && welcomePath !== undefined ? { welcomeHtm, welcomePath } : {}),
    ...(php !== undefined && phpPath !== undefined ? { php, phpPath } : {}),
    ...(primaryBcp47 !== undefined ? { primaryBcp47 } : {}),
  };
}

/**
 * Run the criteria checks over one judged keyboard. Without a parsed IR the
 * IR-driven checks skip — the assembly names the missing IR in
 * contextMissing, so those rows resolve Not yet checkable, never a pass.
 */
export function runCriteriaChecks(
  fs: VirtualFS, keyboardId: string, keyboardIR: KeyboardIR | undefined, input: CriteriaLintInput,
): { findings: LintFinding[]; verifiedByCode: Map<string, string[]> } {
  const findings: LintFinding[] = [];
  const verifiedByCode = new Map<string, string[]>();
  const collect = (r: CheckResult | { findings: LintFinding[]; verifiedByCode: Map<string, string[]> }) => {
    findings.push(...r.findings);
    if ("code" in r) {
      if (r.verified.length > 0) verifiedByCode.set(r.code, r.verified);
    } else {
      for (const [code, lines] of r.verifiedByCode) verifiedByCode.set(code, lines);
    }
  };
  const filePaths = fs.list();
  const kpsPath = filePaths.find((p) => p.toLowerCase().endsWith(".kps")) ?? "";
  const touchLayout = parseTouchLayout(fs, keyboardId);
  const hasTouchLayout = touchLayout !== undefined || keyboardIR?.touchLayout !== undefined;
  const tlPath = touchLayoutPath(keyboardId);

  if (input.scratchScan) collect(checkStrayScratchFiles(filePaths)); // 1.13 foreign arm
  collect(checkDuplicateSourceFiles(fs)); // 1.9
  collect(checkFilenameConvention(filePaths)); // 1.15 (kmc KM0400F)

  const kmnText = readText(fs, kmnPath(keyboardId)); // 7.10 raw scan, IR or not
  if (kmnText !== undefined) {
    collect(checkStoreSyntax(kmnText, kmnPath(keyboardId)));
    collect(checkDeprecatedNumericFormats(kmnText, kmnPath(keyboardId))); // 7.25
    collect(checkDeprecatedHeaders(kmnText, keyboardIR, keyboardId)); // 7.27
  }

  // 7.16 — present-but-empty .kvks (absent is assembly contextMissing).
  if (input.kvksPath !== undefined) collect(checkKvksBlank(input.kvks, input.kvksPath));

  if (touchLayout !== undefined) {
    collect(checkTouchLayoutFontMismatch(touchLayout, tlPath)); // 7.20
    collect(checkRedundantTouchLayouts(touchLayout, tlPath)); // 7.19
    collect(checkTouchRequiredKeys(touchLayout, tlPath)); // 18.14
    collect(checkTouchCapsLayer(touchLayout, tlPath, { // 18.16
      mnemonic: keyboardIR !== undefined && isMnemonicLayout(keyboardIR),
      ...(input.kpsLanguages[0] !== undefined ? { bcp47: input.kpsLanguages[0] } : {}),
    }));
    collect(checkTouchModifierKeys(touchLayout, tlPath)); // 18.17
    collect(checkTouchSymbolsLayer(touchLayout, tlPath)); // 18.18
  }

  collect(checkIndustryFonts({ // 8.12/9.6
    kpsFileNames: input.kpsFileNames, kpsFontRefs: input.kpsFontRefs, kpsPath,
  }));
  collect(checkWoffInPackage(filePaths, input.kpsFileNames, kpsPath));

  // 18.13 packaged-font glyph coverage (#2593); IR-only, else contextMissing.
  if (keyboardIR !== undefined) {
    collect(checkFontGlyphCoverage({ ir: keyboardIR, coverage: input.kpsFontCoverage, kmnPath: kmnPath(keyboardId) }));
  }

  collect(checkDeprecatedKpsLinkage(input.kpsText, input.deprecationInPlay, kpsPath)); // 15.3

  // 1.10b/2.7 KPJ pair vs 1.10's pinned format (2.0); absent .kpj is contextMissing.
  if (input.kpjPath !== undefined) {
    const kpjFacts = { ...(input.kpjText !== undefined ? { kpjText: input.kpjText } : {}), kpjPath: input.kpjPath };
    collect(checkKpjFormatOutdated(kpjFacts));
    collect(checkKpjVersionBumped(kpjFacts));
  }

  collect(checkFileInventory(filePaths)); // 1.7b/1.8b/1.11b/1.12b/3.1b/6.1b/6.3b twins

  // 8.1b–8.6b/8.8b–8.11b listing + 10.1b–10.9b metadata twins; absent .kps
  // never reaches here (assembly contextMissing for all codes).
  if (kpsPath !== "") {
    collect(checkKpsListing({
      fileNames: input.kpsFileNames, hasTouchLayout, kpsPath, ...welcomeImageFact(fs, filePaths),
    }));
    const normNames = input.kpsFileNames.map((n) => n.trim().replace(/\\/g, "/").toLowerCase());
    collect(checkKpsMetadata({
      kpsPath,
      fontSelected: input.kpsFontSelected,
      fontsInFiles: normNames.some((n) => n.endsWith(".ttf") || n.endsWith(".otf")),
      languages: input.kpsLanguages,
      detailsReadme: input.kpsDetailsReadme,
      detailsWelcome: input.kpsDetailsWelcome,
      detailsLicense: input.kpsDetailsLicense,
      followKeyboardVersion: input.kpsFollowKeyboardVersion,
      description: input.kpsDescription,
    }));
  }

  // 4.1b/4.5b/4.6b/5.2b/5.3b/5.5b/5.6b/6.6b/7.11b/11.1b/11.3b/11.4b text twins.
  collect(checkTextContent(resolveTextFacts(fs, filePaths, keyboardId, keyboardIR, input)));

  // 1.2b/1.3b/1.4b/19.1b/19.2b + Group C repo-context (/review only).
  if (input.reviewContext !== undefined) {
    const repoFacts = { keyboardId, review: input.reviewContext };
    collect(checkRepoContext(repoFacts));
    collect(checkAttribution(repoFacts));
  }

  if (keyboardIR !== undefined) {
    const ir = keyboardIR;
    const tags = [...ir.header.bcp47, ...input.kpsLanguages];
    for (const check of [checkVersionFormat, checkVersionLeadingZero, checkVersionVPrefix]) collect(check(ir));
    // 2.1/2.2/2.6 foreign-only PR-vs-base (authored host judges from instantiation).
    for (const check of [checkVersionNotIncremented, checkVersionBumpRequired, checkSpuriousVersionBump]) {
      collect(check(ir, input.reviewContext, input.kpsFileNames));
    }
    collect(checkIdContainsKeyboard(ir, input.kpsDisplayName));
    collect(checkDisplayNameUnderscore(ir, input.kpsDisplayName));
    collect(checkTargetsAnyAlone(ir));
    collect(checkTargetsMobileWithoutTouch(ir, hasTouchLayout));
    collect(checkRaltMissingUsealtgr(ir, input.kvks, input.kvksPath)); // 7.5
    collect(checkBitmapPlaceholder(ir, filePaths)); // 7.9
    collect(checkRegion001(tags, keyboardId)); // 12.4
    collect(checkNumericRegionTag(tags, keyboardId)); // 10.6 M.49
    collect(checkIso6395Collective(tags, keyboardId)); // 12.2
    collect(checkNumericRegionContrastive(tags, keyboardId, input.contrastiveRegionAttested)); // 12.3
    collect(checkKpsFontMissing({ // 8.7
      ...(input.kvks !== undefined ? { kvks: input.kvks } : {}),
      ...(touchLayout !== undefined ? { touchLayout } : {}),
      bundledFamilies: input.kpsFontFamilies,
      keyboardId,
    }));
    collect(checkMandatedCurrencyChars(ir, tags, keyboardId)); // 18.7
    collect(checkModifierNamesConsistent({ // 7.4
      ir,
      ...(input.kvks !== undefined ? { kvks: input.kvks } : {}),
      ...(touchLayout !== undefined ? { touchLayout } : {}),
    }));
    collect(checkCapsNcapsConsistent(ir, keyboardId)); // 7.26
    collect(checkCasedKeysDeclared(ir, keyboardId, input.kpsLanguages[0])); // 7.28
    collect(checkRawCtrl(ir, keyboardId)); // 7.29 (spec 114)
    collect(checkSidedCtrlAdvisory(ir, keyboardId)); // 7.30
    // 8.13 targets match; undeclared <Targets> arrives as [] and skips only
    // the declared-set comparison — undeclared is not a disagreement.
    collect(checkKpsTargetsMatch({ ir, kpsTargets: input.kpsTargets, kpsFileNames: input.kpsFileNames, kpsPath }));
    const ranges = scanProducedRanges(ir); // 13.1/13.4/7.12/7.14, one scan
    collect(checkPuaPlacement(ir, input.placement, ranges));
    collect(checkMathLatinLookalikes(ir, ranges));
    collect(checkPuaNotInExperimental(ir, input.placement, ranges));
    const hasBundledFont = input.kpsFontRefs.length > 0 || filePaths.some((p) => /\.(ttf|otf)$/i.test(p));
    collect(checkPuaFontDisplayMap(ir, { hasBundledFont }, ranges));
  }

  return { findings, verifiedByCode };
}
