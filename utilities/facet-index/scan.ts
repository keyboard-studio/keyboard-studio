/**
 * Corpus scanner for the per-keyboard facet index (spec 070 T009).
 *
 * Enumerates every keyboard in a `keymanapp/keyboards` `release/` checkout and
 * reads the source bytes each classifier + the freshness plumbing need. Scope
 * is `release/**` only (research D6), and the keyboard `id` is the directory
 * name — matched by the shared corpus-scope helper below.
 *
 * SCOPE NOTE. The `release/<vendor>/<id>/[source/]<id>.kps` scope
 * regexes are shared with base-browser.ts (which matches the same path shape
 * against the GitHub *recursive-tree* API rather than a local checkout) via
 * `@keyboard-studio/engine`'s `corpus-scope` module, so the two consumers
 * cannot diverge again the way they once did (base-browser had not yet
 * been reconciled with the corpus's move to the `source/` layout).
 *
 * Modelled on utilities/supportability-scanner/scan.ts: a standalone tsx tool
 * that imports engine SOURCE directly (parseKmnHeaderStores) and walks the
 * sibling checkout. NOT a packages/* member.
 */

import { readFileSync, readdirSync, existsSync, type Dirent } from "node:fs";
import { execSync } from "node:child_process";
import { join, dirname, basename, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseKmnHeaderStores } from "../../packages/engine/src/compiler/parseKmnHeaderStores.js";
import {
  dedupeKpsPathsById,
  matchKeyboardScopePath,
} from "../../packages/engine/src/start-browser/corpus-scope.js";

/** Default sibling corpus root — the keymanapp/keyboards checkout. */
export const DEFAULT_CORPUS_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../../../keyboards");

const SKIPPED_DIRS = [".git", "node_modules", "build"];
const DEFAULT_LICENSE_FILES = ["..\\LICENSE.md", "LICENSE.md", "..\\LICENSE", "LICENSE"];

/** Normalize Windows path separators to forward slashes for stable ids. */
const toPosix = (p: string): string => p.replace(/\\/g, "/");
/** Matches either scoped layout, returning the captured `<id>` or null. */
const scopeId = (relPath: string): string | null => matchKeyboardScopePath(relPath)?.id ?? null;

/** One discovered source file: its corpus-relative path and raw bytes. */
export interface ScannedSource {
  /** Path relative to the corpus root (forward slashes), e.g. `release/a/x/source/x.kmn`. */
  path: string;
  bytes: Buffer;
}

/** One keyboard in scope, with the source bytes its records derive from. */
export interface ScannedKeyboard {
  /** Keyboard id = the `<id>` directory name (unique within `release/`). */
  id: string;
  /** Corpus-relative path of the `.kps` package (always present — it defines scope). */
  kpsPath: string;
  /** Corpus-relative path of the primary `.kmn`, or null (e.g. LDML/model keyboards). */
  kmnPath: string | null;
  /** UTF-8 text of the primary `.kmn`, or null when there is none. */
  kmnText: string | null;
  /**
   * Every discovered source file (the `.kps`, the `.kmn` if present, and the
   * `.kmn` header-store siblings that exist), keyed by corpus-relative path.
   */
  // This is the exact file set freshness hashes over (FR-005).
  sources: ScannedSource[];
}

export interface ScanOptions {
  /** Corpus root (contains `release/`). Defaults to the sibling checkout. */
  corpusRoot?: string;
  /** Dev cap: scan only the first N keyboards (by sorted id). */
  limit?: number | null;
}

export interface ScanResult {
  corpusRoot: string;
  /** `release/**` — recorded into the manifest `corpusScope`. */
  corpusScope: string;
  /** Provenance string `keymanapp/keyboards@<sha>` (or `@unknown`). */
  corpusCommit: string;
  /** Keyboards in scope, sorted by id (determinism). */
  keyboards: ScannedKeyboard[];
}

/** Recursively collect corpus-relative paths of files matching `matchKeyboardScopePath`. */
function findScopedKps(corpusRoot: string): string[] {
  const found: string[] = [];
  const walk = (dir: string): void => {
    let entries: Dirent[] = [];
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch {}
    for (const entry of entries) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) {
        if (!SKIPPED_DIRS.includes(entry.name)) walk(full);
      } else if (entry.isFile() && entry.name.toLowerCase().endsWith(".kps")) {
        const relPath = toPosix(relative(corpusRoot, full));
        if (scopeId(relPath) !== null) found.push(relPath);
      }
    }
  };
  walk(join(corpusRoot, "release"));
  // Collapse transitional-duplicate ids (present under both the
  // source/ and legacy flat-root layouts at once) to a single kps path,
  // preferring source/ — see corpus-scope.ts's dedupeKpsPathsById doc.
  return dedupeKpsPathsById(found).sort();
}

/** Read a corpus-relative file's bytes, or null if it cannot be read. */
function readBytes(corpusRoot: string, relPath: string): Buffer | null {
  try {
    return readFileSync(join(corpusRoot, relPath));
  } catch {
    return null;
  }
}

/**
 * Normalize a git remote URL (SSH or HTTPS github.com form) to an
 * `<org>/<repo>` label. Returns null if the URL doesn't match a recognized
 * github.com remote shape. Mirrors supportability-scanner's normalizer.
 */
export function normalizeGithubRemote(remoteUrl: string): string | null {
  const m = /^(?:(?:https?:\/\/)?github\.com\/|git@github\.com:)([^/]+)\/([^/]+?)(?:\.git)?\/?$/.exec(remoteUrl.trim());
  return m ? `${m[1]}/${m[2]}` : null;
}

/**
 * Resolve the git SHA and org/repo label of the corpus checkout for
 * provenance (FR-005). The label is derived from the checkout's actual
 * `origin` remote (not hardcoded) so the field reflects whichever corpus
 * fork was actually scanned. Returns `<org>/<repo>@<sha>`, falling back to
 * `unknown/unknown@<sha>` when the remote can't be resolved/normalized, and
 * to `@unknown` when the SHA itself can't be determined. Mirrors
 * supportability-scanner's provenance helper.
 */
export function resolveCorpusCommit(corpusRoot: string): string {
  const git = (args: string): string => {
    try {
      return execSync(`git ${args}`, { cwd: corpusRoot, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
    } catch {
      return "";
    }
  };
  const sha = git("rev-parse HEAD") || "unknown";
  return `${normalizeGithubRemote(git("remote get-url origin")) ?? "unknown/unknown"}@${sha}`;
}

/**
 * Build the source-file set for one keyboard: the `.kps`, the primary `.kmn`,
 * and the `.kmn` header-store siblings (touch layout, visual keyboard, etc.)
 * that actually exist on disk. Paths are corpus-relative and de-duplicated.
 */
function collectSources(corpusRoot: string, kpsPath: string, kmnPath: string | null, kmnText: string | null): ScannedSource[] {
  const relPaths = new Set([kpsPath]);
  // Adds a file named relative to the keyboard's source dir when it exists inside the corpus.
  const addExisting = (ref: string): boolean => {
    const rel = toPosix(relative(corpusRoot, resolve(corpusRoot, toPosix(dirname(kpsPath)), ref)));
    const found = !rel.startsWith("..") && existsSync(join(corpusRoot, rel));
    if (found) relPaths.add(rel);
    return found;
  };
  if (kmnPath) relPaths.add(kmnPath);
  // Header-store paths are relative to source/; files outside the corpus or
  // missing on disk are ignored.
  if (kmnText) for (const store of parseKmnHeaderStores(kmnText)) addExisting(store.path);

  // The LICENSE file the .kps names (or the keymanapp-convention parent-dir
  // LICENSE.md), so license-fork-eligibility (spec 043 US3) can read its text
  // (research Decision 8: the license is reachable from ScannedKeyboard). Kept
  // in the source set so it participates in freshness hashing like any other.
  const kpsXml = readBytes(corpusRoot, kpsPath)?.toString("utf8");
  if (kpsXml !== undefined) {
    const declared = /<LicenseFile>\s*([^<]+?)\s*<\/LicenseFile>/i.exec(kpsXml)?.[1];
    (declared ? [declared] : DEFAULT_LICENSE_FILES).some((candidate) => addExisting(toPosix(candidate)));
  }

  return [...relPaths].sort().flatMap((path) => {
    const bytes = readBytes(corpusRoot, path);
    return bytes ? [{ path, bytes }] : [];
  });
}

/**
 * Scan the corpus. Fails loud (throws) if the `release/` tree is absent — the
 * caller (cli.ts) reports it and exits non-zero (Edge Case: no corpus checkout).
 */
export function scanCorpus(opts: ScanOptions = {}): ScanResult {
  const corpusRoot = opts.corpusRoot ?? DEFAULT_CORPUS_ROOT;
  const releaseDir = join(corpusRoot, "release");
  if (!existsSync(releaseDir)) {
    throw new Error(
      `corpus release/ tree not found: ${toPosix(releaseDir)}\n` +
        "  Clone keymanapp/keyboards next to this repo (see docs/keyboard-index.md),\n" +
        "  or pass an explicit corpusRoot.",
    );
  }
  let kpsPaths = findScopedKps(corpusRoot);
  if (opts.limit != null) kpsPaths = kpsPaths.slice(0, opts.limit);
  const keyboards = kpsPaths.map((kpsPath): ScannedKeyboard => {
    const id = scopeId(kpsPath) ?? basename(kpsPath, ".kps");
    // Primary .kmn is the sibling source/<id>.kmn (may be absent for LDML/model keyboards).
    const kmnRel = toPosix(join(dirname(kpsPath), `${id}.kmn`));
    const kmnPath = existsSync(join(corpusRoot, kmnRel)) ? kmnRel : null;
    const kmnText = kmnPath === null ? null : (readBytes(corpusRoot, kmnPath)?.toString("utf8") ?? null);
    return { id, kpsPath, kmnPath, kmnText, sources: collectSources(corpusRoot, kpsPath, kmnPath, kmnText) };
  });
  // Sort by id for deterministic output (the scoped-kps walk is path-sorted,
  // which is vendor-then-id; re-sort purely by id to match the artifact order).
  keyboards.sort((a, b) => a.id.localeCompare(b.id));
  return { corpusRoot, corpusScope: "release/**", corpusCommit: resolveCorpusCommit(corpusRoot), keyboards };
}
