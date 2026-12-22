// Build orchestrator for the per-keyboard facet index (spec 070 T018).
//
// load facet defs -> scanCorpus -> per keyboard: classify (content-derived) or
// fall back (declared-metadata / default-fallback / undetermined) -> assemble
// records + per-keyboard freshness -> build the manifest -> write via
// writeStable.
//
// A `content/keyboard-facets/*.yaml` definition without a registered classifier
// fails the build loud (rather than silently shipping a partial index); see
// `onlyClassifiedFacets` for the explicit opt-out.

import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parse } from "../../packages/engine/src/codec/index.js";
import { scriptSubtagOf, type KeyboardIR } from "@keyboard-studio/contracts";
import { parseKps } from "../../packages/engine/src/start-browser/kps-parser.js";
import { recognizePatterns } from "../../packages/engine/src/recognizer/index.js";
import { loadFacetDefs } from "./load-defs.js";
import { validateCategorization } from "./validate.js";
import { scanCorpus, type ScannedKeyboard } from "./scan.js";
import { computeSourceHashes, planRescan, scannerVersion, unicodeVersion, INDEX_SCHEMA_VERSION } from "./freshness.js";
import { writeStable, writeTextIfChanged } from "./writeStable.js";
import { renderCompanionMd } from "./companion.js";
import { classifyScript } from "./script-classifier.js";
import { classifyStrategyFingerprint, strategyFingerprintFallback } from "./strategy-fingerprint-classifier.js";
import { classifyTargetMix, targetMixFallback } from "./target-mix-classifier.js";
import { classifyCasing, casingFallback } from "./casing-classifier.js";
import { classifyCapsHandling, capsHandlingFallback } from "./caps-handling-classifier.js";
import { classifyDesktopComboMechanism, desktopComboMechanismFallback } from "./desktop-combo-mechanism-classifier.js";
import { classifyEncoding, encodingFallback } from "./encoding-classifier.js";
import { classifyFallbackPosture, fallbackPostureFallback } from "./fallback-posture-classifier.js";
import { classifyMnemonicVsPositional, mnemonicVsPositionalFallback } from "./mnemonic-vs-positional-classifier.js";
import { classifyNormalizationPosture, normalizationPostureFallback } from "./normalization-posture-classifier.js";
import { classifyReorderingRules, reorderingRulesFallback } from "./reordering-rules-classifier.js";
import { classifyRuleStoreCompaction, ruleStoreCompactionFallback } from "./rule-store-compaction-classifier.js";
import { classifyTouchComboMechanism, touchComboMechanismFallback } from "./touch-combo-mechanism-classifier.js";
import { classifyTouchNumberRow, touchNumberRowFallback } from "./touch-number-row-classifier.js";
import { classifyTouchSymbolLayer, touchSymbolLayerFallback } from "./touch-symbol-layer-classifier.js";
import { classifyTouchModifierLayers, touchModifierLayersFallback } from "./touch-modifier-layers-classifier.js";
import { classifyPrimaryStrategy, primaryStrategyFallback } from "./primary-strategy-classifier.js";
import { classifyAddedCharCount, addedCharCountFallback } from "./added-char-count-classifier.js";
import { classifyPlatformCoverage, platformCoverageFallback } from "./platform-coverage-classifier.js";
import { classifyFontDependency, fontDependencyFallback } from "./font-dependency-classifier.js";
import { classifyDiacriticMechanism, diacriticMechanismFallback } from "./diacritic-mechanism-classifier.js";
import { classifyCombiningMarkRepertoire, combiningMarkRepertoireFallback } from "./combining-mark-repertoire-classifier.js";
import { classifySpareKeyBudget, spareKeyBudgetFallback } from "./spare-key-budget-classifier.js";
import { classifyOrthographyCoverageRatio, orthographyCoverageRatioFallback } from "./orthography-coverage-ratio-classifier.js";
import { classifyLicenseForkEligibility, licenseForkEligibilityFallback } from "./license-fork-eligibility-classifier.js";
import { classifyDirectionality, directionalityFallback } from "./directionality-classifier.js";
import { classifyScriptFamily, scriptFamilyFallback } from "./script-family-classifier.js";
import { classifyDeclaredBcp47Tags, declaredBcp47TagsFallback } from "./declared-bcp47-tags-classifier.js";
import { classifyPackageCompleteness, packageCompletenessFallback } from "./package-completeness-classifier.js";
import { classifyHasIcon, hasIconFallback } from "./has-icon-classifier.js";
import { deriveScriptFallback, UNDETERMINED } from "./fallback.js";
import type {
  Categorization,
  FacetDefinition,
  FacetIndex,
  FacetTierCounts,
  KeyboardRecord,
  ReferencePin,
} from "./types.js";

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(HERE, "../..");
/** Default write target: `docs/keyboard-facet-index.json` at the repo root. */
export const DEFAULT_OUT_PATH = resolve(REPO_ROOT, "docs/keyboard-facet-index.json");

/**
 * One facet's derivation pair: `classify` reads the parsed IR (content-derived
 * tier, may return null when there is no evidence); `fallback` derives from
 * declared metadata / defaults when `classify` yields nothing. The build shell
 * is facet-agnostic — it iterates `facetIds` and dispatches through this
 * registry; nothing script-specific lives in the per-keyboard loop (T026).
 */
export interface ClassifierPair {
  // Content-derived tier. Reads the parsed IR and, for touch facets (spec 041),
  // the scanned source set `kb` (the `.keyman-touch-layout` bytes live in
  // `kb.sources`, not the IR — research R1). Desktop/script classifiers ignore
  // `kb`. Additive: existing `(ir, def)` classifiers stay assignable.
  classify: (ir: KeyboardIR, def: FacetDefinition, kb: ScannedKeyboard) => Categorization | null;
  fallback: (kb: ScannedKeyboard, def: FacetDefinition) => Categorization;
}

const pair = (classify: ClassifierPair["classify"], fallback: ClassifierPair["fallback"]): ClassifierPair => ({
  classify,
  fallback,
});

// Script fallback: an explicit script subtag already present in a declared BCP47
// tag (e.g. "Deva" from "hi-Deva"), else null. Deliberately NOT
// `parseKps(...).script` — that field defaults to "Latn" when no tag carries an
// explicit script subtag (a UI-display convenience), which would misreport every
// such keyboard as having a *declared* Latin script instead of falling through
// to the langtags default-fallback tier.
function scriptFallback(kb: ScannedKeyboard, def: FacetDefinition): Categorization {
  const kpsXml = kb.sources.find((s) => s.path === kb.kpsPath)?.bytes.toString("utf8") ?? "";
  const bcp47Tags = parseKps(kpsXml).languages;
  const declaredScript = bcp47Tags.map((tag) => scriptSubtagOf(tag)).find((s) => s !== undefined) ?? null;
  return deriveScriptFallback({ bcp47Tags, declaredScript }, def);
}

/**
 * The shipped classifier registry, keyed by facet `id` (`def.id`) — NOT by
 * `derivation.classifierId`, which is a free-form `<facet>-classifier`
 * freshness/doc label. Exported so tests can compose it with a demo facet to
 * prove the shell is pure-addition extensible without polluting the shipped set.
 */
export const DEFAULT_CLASSIFIERS: Record<string, ClassifierPair> = {
  script: pair(classifyScript, scriptFallback),
  "strategy-fingerprint": pair(classifyStrategyFingerprint, strategyFingerprintFallback),
  "target-mix": pair(classifyTargetMix, targetMixFallback),
  // spec 041 US1 — nine desktop construction facets (rule-structure / script identity).
  casing: pair(classifyCasing, casingFallback),
  "caps-handling": pair(classifyCapsHandling, capsHandlingFallback),
  "desktop-combo-mechanism": pair(classifyDesktopComboMechanism, desktopComboMechanismFallback),
  encoding: pair(classifyEncoding, encodingFallback),
  "fallback-posture": pair(classifyFallbackPosture, fallbackPostureFallback),
  "mnemonic-vs-positional": pair(classifyMnemonicVsPositional, mnemonicVsPositionalFallback),
  "normalization-posture": pair(classifyNormalizationPosture, normalizationPostureFallback),
  "reordering-rules": pair(classifyReorderingRules, reorderingRulesFallback),
  "rule-store-compaction": pair(classifyRuleStoreCompaction, ruleStoreCompactionFallback),
  // spec 041 US2 — four touch-layout construction facets (.keyman-touch-layout).
  "touch-combo-mechanism": pair(classifyTouchComboMechanism, touchComboMechanismFallback),
  "touch-number-row": pair(classifyTouchNumberRow, touchNumberRowFallback),
  "touch-symbol-layer": pair(classifyTouchSymbolLayer, touchSymbolLayerFallback),
  "touch-modifier-layers": pair(classifyTouchModifierLayers, touchModifierLayersFallback),
  // spec 043 US1 — four base-selection / strategy-selector facets.
  "primary-strategy": pair(classifyPrimaryStrategy, primaryStrategyFallback),
  "added-char-count": pair(classifyAddedCharCount, addedCharCountFallback),
  "platform-coverage": pair(classifyPlatformCoverage, platformCoverageFallback),
  "font-dependency": pair(classifyFontDependency, fontDependencyFallback),
  // spec 043 US2 — four writing-system matching facets.
  "diacritic-mechanism": pair(classifyDiacriticMechanism, diacriticMechanismFallback),
  "combining-mark-repertoire": pair(classifyCombiningMarkRepertoire, combiningMarkRepertoireFallback),
  "spare-key-budget": pair(classifySpareKeyBudget, spareKeyBudgetFallback),
  "orthography-coverage-ratio": pair(classifyOrthographyCoverageRatio, orthographyCoverageRatioFallback),
  // spec 043 US3 — five eligibility / enricher facets.
  "license-fork-eligibility": pair(classifyLicenseForkEligibility, licenseForkEligibilityFallback),
  directionality: pair(classifyDirectionality, directionalityFallback),
  "script-family": pair(classifyScriptFamily, scriptFamilyFallback),
  "declared-bcp47-tags": pair(classifyDeclaredBcp47Tags, declaredBcp47TagsFallback),
  "package-completeness": pair(classifyPackageCompleteness, packageCompletenessFallback),
  // Keyboard-icon presence (declared-metadata): &BITMAP header store OR a
  // bundled .ico/.bmp. Broader than package-completeness's icon member.
  "has-icon": pair(classifyHasIcon, hasIconFallback),
};

// Parse failures are distinguished from "no primary .kmn" (kb.kmnText === null):
// only a genuine codec parse failure carries `parseError`, which is surfaced on the
// fallback categorization's `notes`. A missing .kmn is not a failure and gets no note.
function buildKeyboardRecord(
  kb: ScannedKeyboard,
  defs: FacetDefinition[],
  classifiers: Record<string, ClassifierPair>,
): KeyboardRecord {
  let ir: KeyboardIR | undefined;
  let parseError: string | undefined;
  if (kb.kmnText !== null) {
    try {
      ir = parse(kb.kmnText, kb.id).ir;
    } catch (err) {
      parseError = err instanceof Error ? err.message : String(err);
    }
  }
  // Run pattern recognition ONCE, centrally, before the classifier loop. The
  // rule-structure classifier (strategy-fingerprint) reads recognition state off
  // the IR; recognizing here (rather than lazily inside that one classifier)
  // keeps the shared IR's mutation explicit and out of any classifier's body, so
  // no classifier silently mutates state another might read (km-qc review, 037).
  // recognizePatterns is idempotent and origin-blind, so a classifier that also
  // calls it standalone (unit tests) still behaves identically.
  if (ir) recognizePatterns(ir);

  const facets: Record<string, Categorization> = {};
  for (const def of defs) {
    const classifier = classifiers[def.id];
    if (!classifier) {
      throw new Error(
        `facet-index build: no classifier registered for facet id "${def.id}" ` +
          `(content/keyboard-facets/${def.id}.yaml exists but utilities/facet-index/build-index.ts ` +
          `has no DEFAULT_CLASSIFIERS entry for it)`,
      );
    }
    let record = ir ? classifier.classify(ir, def, kb) : null;
    if (!record) {
      record = classifier.fallback(kb, def);
      // Only a genuine codec parse failure gets a note (audit honesty, P1-A) — not
      // "no .kmn at all" or "parsed fine but no content evidence for this facet".
      // Append rather than overwrite: a fallback that derived a real value from a
      // non-.kmn source (e.g. the touch classifiers reading the touch layout)
      // carries its own descriptive notes, which must survive this annotation.
      if (parseError) {
        const note = `parse failure: ${parseError}`;
        record = { ...record, notes: record.notes ? `${record.notes}; ${note}` : note };
      }
    }
    facets[def.id] = record;
  }

  // SC-001 / X3: every keyboard in scope MUST have a record for every defined
  // facet. The loop above guarantees this by construction (throw above), but
  // assert it explicitly so a future refactor that breaks the guarantee fails
  // loud here rather than downstream in the lint.
  if (Object.keys(facets).length !== defs.length) {
    throw new Error(`facet-index build: keyboard "${kb.id}" is missing a facet record (SC-001/X3)`);
  }

  // X1/X2/X4: validate every freshly-produced categorization at the point of
  // production (T025; FR-008). A bad value — a classifier emitting outside its
  // facet's limits, a malformed distribution — fails the build loud rather than
  // being written (US2 acceptance 2). The repo lint (T032) re-checks the
  // committed artifact as a second gate.
  const problems = defs.flatMap((def) => validateCategorization(kb.id, def, facets[def.id]!));
  if (problems.length > 0) {
    throw new Error(`facet-index build: ${problems.length} record-validation failure(s):\n  ` + problems.join("\n  "));
  }
  return {
    freshness: { sourceHashes: computeSourceHashes(kb), analyzedAtScannerVersion: scannerVersion },
    facets,
  };
}

function loadReferencePins(): ReferencePin[] {
  const readJson = (path: string) => (existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) : null);
  const ucd: { files: ReferencePin[] } | null = readJson(resolve(HERE, "data/SOURCES.json"));
  const langtags: { sha256: string } | null = readJson(resolve(REPO_ROOT, "scripts/langtags-version.json"));
  return [
    ...(ucd?.files ?? []).map(({ file, sha256 }) => ({ file, sha256 })),
    ...(langtags ? [{ file: "scripts/langtags-version.json", sha256: langtags.sha256 }] : []),
  ];
}

export function emptyTierCounts(): FacetTierCounts {
  return { content: 0, declared: 0, fallback: 0, undetermined: 0 };
}

export function bumpTierCounts(counts: FacetTierCounts, categorization: Categorization): void {
  const tier = categorization.provenanceTier;
  counts[
    categorization.value === UNDETERMINED
      ? "undetermined"
      : tier === "content-derived"
        ? "content"
        : tier === "declared-metadata"
          ? "declared"
          : "fallback"
  ] += 1;
}

export interface BuildOptions {
  corpusRoot?: string;
  limit?: number | null;
  incremental?: boolean;
  outPath?: string;
  /** Override the facet-definition dir (default `content/keyboard-facets`). Tests only. */
  facetDefsDir?: string;
  /** Override the classifier registry (default `DEFAULT_CLASSIFIERS`). Tests only. */
  classifiers?: Record<string, ClassifierPair>;
  /**
   * Build only the facets that have a registered classifier, silently skipping
   * definition-only YAMLs a later spec has landed ahead of its classifier
   * (e.g. spec 039's construction facets). Off by default: the default build
   * still fails loud on a classifier-less def (the intentional guard). This
   * opt-in produces the shipped artifact scoped to the facets we can actually
   * classify while cross-crew work lands the rest.
   */
  onlyClassifiedFacets?: boolean;
}

/**
 * Build the facet index and return it. Writes to `opts.outPath` (default
 * `docs/keyboard-facet-index.json`) via `writeStable` when a path is set (the
 * default is always set; pass `outPath: ""` from a caller that wants an
 * in-memory-only build for tests). Also writes the `.md` companion alongside it.
 */
export function buildIndex(opts: BuildOptions = {}): FacetIndex {
  const outPath = opts.outPath ?? DEFAULT_OUT_PATH;
  const classifiers = opts.classifiers ?? DEFAULT_CLASSIFIERS;
  const allDefs = loadFacetDefs(opts.facetDefsDir ?? resolve(REPO_ROOT, "content/keyboard-facets"));
  const defs = opts.onlyClassifiedFacets ? allDefs.filter((d) => classifiers[d.id]) : allDefs;
  const scan = scanCorpus({
    limit: opts.limit ?? null,
    ...(opts.corpusRoot !== undefined ? { corpusRoot: opts.corpusRoot } : {}),
  });
  const facetIds = defs.map((d) => d.id).sort();

  // Incremental rescan (US3, T030): read the prior committed index and carry a
  // keyboard's record forward verbatim when its source hashes are unchanged and
  // no version bump forces a full recompute; only the dirty set re-analyzes.
  let prior: FacetIndex | null = null;
  let carried = new Set<string>();
  if (opts.incremental) {
    if (outPath && existsSync(outPath)) {
      try {
        const parsed: FacetIndex = JSON.parse(readFileSync(outPath, "utf8"));
        // A change to the facet SET (a facet added/removed since the prior build)
        // reshapes every record — the prior records would be missing/carrying an
        // extra facet key. Discard the prior so the build falls back to a full
        // rescan rather than carrying forward stale-shaped records (which would
        // trip the X3 coverage assert below with a confusing message).
        if (JSON.stringify([...(parsed.manifest?.facetIds ?? [])].sort()) === JSON.stringify(facetIds)) prior = parsed;
      } catch {}
    }
    const hashed = scan.keyboards.map((kb) => ({ id: kb.id, sourceHashes: computeSourceHashes(kb) }));
    carried = new Set(planRescan(prior, hashed, { scannerVersion, unicodeVersion }).carryForwardIds);
  }

  const keyboards: Record<string, KeyboardRecord> = {};
  for (const kb of scan.keyboards) {
    keyboards[kb.id] = (carried.has(kb.id) && prior?.keyboards[kb.id]) || buildKeyboardRecord(kb, defs, classifiers);
  }

  const facetCoverage: Record<string, FacetTierCounts> = {};
  for (const facetId of facetIds) facetCoverage[facetId] = emptyTierCounts();
  for (const record of Object.values(keyboards)) {
    for (const facetId of facetIds) {
      const categorization = record.facets[facetId];
      if (!categorization) {
        throw new Error(`facet-index build: a keyboard record is missing facet "${facetId}" (SC-001/X3)`);
      }
      bumpTierCounts(facetCoverage[facetId]!, categorization);
    }
  }

  const index: FacetIndex = {
    manifest: {
      schemaVersion: INDEX_SCHEMA_VERSION,
      scannerVersion,
      corpusCommit: scan.corpusCommit,
      corpusScope: scan.corpusScope,
      unicodeVersion,
      referencePins: loadReferencePins(),
      keyboardCount: Object.keys(keyboards).length,
      facetCoverage,
      facetIds,
    },
    keyboards,
  };
  if (outPath) {
    writeStable(outPath, index);
    // Companion audit md alongside the JSON (same stem, `.md`) — FR-007, T034.
    writeTextIfChanged(outPath.replace(/\.json$/, ".md"), renderCompanionMd(index));
  }
  return index;
}
