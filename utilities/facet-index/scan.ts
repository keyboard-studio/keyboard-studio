// Corpus scanner for the per-keyboard facet index (spec 070 T009).
// is `release/**` only (research D6), and the keyboard `id` is the directory
import { readFileSync, readdirSync, existsSync, type Dirent } from "node:fs";
import { execSync } from "node:child_process";
import { join, dirname, basename, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseKmnHeaderStores } from "../../packages/engine/src/compiler/parseKmnHeaderStores.js";
import {
  dedupeKpsPathsById,
  matchKeyboardScopePath,
} from "../../packages/engine/src/start-browser/corpus-scope.js";

export const DEFAULT_CORPUS_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../../../keyboards");

const SKIPPED_DIRS = [".git", "node_modules", "build"];
const DEFAULT_LICENSE_FILES = ["..\\LICENSE.md", "LICENSE.md", "..\\LICENSE", "LICENSE"];

const toPosix = (p: string): string => p.replace(/\\/g, "/");
const scopeId = (relPath: string): string | null => matchKeyboardScopePath(relPath)?.id ?? null;

export interface ScannedSource {
  path: string;
  bytes: Buffer;
}

export interface ScannedKeyboard {
  id: string;
  kpsPath: string;
  kmnPath: string | null;
  kmnText: string | null;
  // This is the exact file set freshness hashes over (FR-005).
  sources: ScannedSource[];
}

export interface ScanOptions {
  corpusRoot?: string;
  limit?: number | null;
}

export interface ScanResult {
  corpusRoot: string;
  corpusScope: string;
  corpusCommit: string;
  keyboards: ScannedKeyboard[];
}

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
  return dedupeKpsPathsById(found).sort();
}

function readBytes(corpusRoot: string, relPath: string): Buffer | null {
  try {
    return readFileSync(join(corpusRoot, relPath));
  } catch {
    return null;
  }
}

export function normalizeGithubRemote(remoteUrl: string): string | null {
  const m = /^(?:(?:https?:\/\/)?github\.com\/|git@github\.com:)([^/]+)\/([^/]+?)(?:\.git)?\/?$/.exec(remoteUrl.trim());
  return m ? `${m[1]}/${m[2]}` : null;
}

// provenance (FR-005). The label is derived from the checkout's actual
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
  if (kmnText) for (const store of parseKmnHeaderStores(kmnText)) addExisting(store.path);

  // LICENSE.md), so license-fork-eligibility (spec 043 US3) can read its text
  // (research Decision 8: the license is reachable from ScannedKeyboard). Kept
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
    const kmnRel = toPosix(join(dirname(kpsPath), `${id}.kmn`));
    const kmnPath = existsSync(join(corpusRoot, kmnRel)) ? kmnRel : null;
    const kmnText = kmnPath === null ? null : (readBytes(corpusRoot, kmnPath)?.toString("utf8") ?? null);
    return { id, kpsPath, kmnPath, kmnText, sources: collectSources(corpusRoot, kpsPath, kmnPath, kmnText) };
  });
  keyboards.sort((a, b) => a.id.localeCompare(b.id));
  return { corpusRoot, corpusScope: "release/**", corpusCommit: resolveCorpusCommit(corpusRoot), keyboards };
}
