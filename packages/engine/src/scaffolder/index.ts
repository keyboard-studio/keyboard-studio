import type {
  ScaffolderService,
  ScaffoldOptions,
  ScaffoldResult,
  RoutingGroup,
} from "@keyboard-studio/contracts";
import type {
  StartKeyboard,
  VirtualFS,
  KeyboardIR,
  TouchLayoutIR,
  Attribution,
  WelcomeConvention,
  WelcomeFolderImage,
} from "@keyboard-studio/contracts";
import {
  createVirtualFS,
  validateScaffolderKeyboardId as contractsValidateKeyboardId,
  renderLicense,
  renderHolderLineNoYear,
  effectiveHolder,
  parseCopyright,
  addHolder,
  orderHolders,
  MIT_BODY,
  DEFAULT_MARKER,
} from "@keyboard-studio/contracts";
import { fetchKeyboardSourceToVfs, type FetchFn } from "../loader/fetchKeyboardSourceToVfs.js";
import { parse } from "../codec/parse.js";
import { emit } from "../codec/emit.js";
import {
  TOUCH_LAYOUT_JSON_INDENT,
  parseTouchLayout,
  emitTouchLayout,
} from "../codec/parse-touch.js";
import { mutateCleanTouchLayout } from "./cleanTouchLayout.js";
import { detectStartLayoutFamily } from "../placement/filters.js";
import { scaffoldIR, sanitizeDisplayName, kmnStringEscape } from "./scaffold-ir.js";
import { assetFileExtensions } from "../shared/siblingAssetStores.js";
// The doc stubs (welcome/readme) own their own escaping now — see
// ../shared/packageDocs.ts, which imports escapeHtml itself. The scaffolder no
// longer references escapeHtml directly, so main's `escapeHtml` import is dropped
// here as dead once the stubs move out.
// No licenseMd here: Track 1's LICENSE.md comes from the accumulated copyright
// block (attributionText -> renderLicense), because a derived keyboard must
// RETAIN the base's holders rather than state a single one (spec 064 US2).
import { welcomeHtm, readmeHtm, helpPhpStub, readmeMd } from "../shared/packageDocs.js";
import { HISTORY_INITIAL_RELEASE_BULLET } from "../shared/renderHistoryMd.js";
import {
  buildKpsContent,
  kpsMemberRef,
  type PackageDescriptorIdentity,
} from "../package-descriptor/index.js";
import { dropUnbackedBitmapStore } from "../compiler/stripDanglingAssetStores.js";
import { pathUtils } from "../compiler/pathUtils.js";

export { scaffoldIR, resetIdentity } from "./scaffold-ir.js";
export type { ScaffoldIROptions, ScaffoldIRIdentity } from "./scaffold-ir.js";
export {
  scaffoldTouchLayout,
  scaffoldTouchLayoutWithDiagnostics,
  buildMinimalPhoneTouchLayout,
} from "./scaffoldTouchLayout.js";
export type { ScaffoldTouchLayoutResult } from "./scaffoldTouchLayout.js";

export interface ScaffolderServiceOptions {
  proxyBase?: string;
  fetchImpl?: FetchFn;
}

/**
 * Id-string fallback for routing-group detection, used before the base IR is
 * parsed and whenever the structural detector cannot determine the layout.
 * The id heuristic alone misses AZERTY keyboards whose id lacks the
 * "azerty"/"fr*" tokens (Belgian kbdbe, African French, basic_kbdfr, …); those
 * are corrected by groupFromLayoutFamily() once the IR is available.
 */
function detectGroup(base: StartKeyboard): RoutingGroup {
  if (base.script !== "Latn") return "non-roman";
  const id = base.id.toLowerCase();
  if (id.includes("azerty") || id.startsWith("fre_") || id.startsWith("french_") || id.startsWith("fr_")) {
    return "azerty";
  }
  return "qwerty-qwertz";
}

/**
 * Map a structurally-detected layout family (from the parsed base IR) to its
 * routing group. Returns null for "other" (structurally undetermined) so the
 * caller falls back to the id-based detectGroup() heuristic.
 */
function groupFromLayoutFamily(
  family: ReturnType<typeof detectStartLayoutFamily>,
): RoutingGroup | null {
  if (family === "AZERTY") return "azerty";
  if (family === "QWERTY" || family === "QWERTZ") return "qwerty-qwertz";
  return null;
}

// Escape regex metacharacters in a literal string so it can be used as a token.
function escapeForRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

// Build a word-boundary-anchored matcher for a literal id token, so a base id
// that is a prefix of another token (e.g. `start_id_extra`) is not over-rewritten.
function buildIdTokenRegex(startId: string): RegExp {
  return new RegExp(`(?<![\\w])${escapeForRegex(startId)}(?![\\w])`, "g");
}

/**
 * The rename context reference rewriting is gated on: the ACTUAL old -> new
 * path set {@link renameFilesInVfs} is about to apply (lowercased old path ->
 * new path), plus the VFS keys that existed before the rename (lowercased ->
 * actual key) for retained-member detection.
 *
 * Reference-rewrite and file-rename must be the SAME SET. The previous
 * implementation rewrote the base-id token inside every path-shaped
 * reference, while only exact `source/<id>.<ext>` siblings were renamed on
 * disk — so a compound or subdirectory asset (`yo-fl.png`,
 * `welcome\yo.pdf`, `acute-ho_latin.png`) had its descriptor reference
 * rewritten to a `bafut-…` name no file ever took, and kmc-package failed
 * the package build with KM04003 ("File '…' does not exist"). Now a
 * reference is rewritten only when it RESOLVES to a file in the renamed
 * set; compound/subdirectory assets keep their base names and their
 * references stay pointing at them (renaming the files instead would break
 * unrewritten referrers — `<img src>`, CSS `url()` — inside those assets).
 */
interface RenameContext {
  startId: string;
  keyboardId: string;
  /** Lowercased old VFS path -> new VFS path, for every file being renamed. */
  renamedByKey: ReadonlyMap<string, string>;
  /** Lowercased pre-rename VFS key -> actual key. */
  existingByKey: ReadonlyMap<string, string>;
  /** Resolved VFS paths of base-named members retained unrenamed. */
  retained: Set<string>;
}

/**
 * Rewrite one path reference iff it resolves to a renamed file, preserving
 * the reference's own spelling (directory part, separator style, extension
 * case, surrounding whitespace) — only the basename's id changes, which is
 * the only part a rename ever changes. `baseDir` is the VFS directory the
 * reference is relative to (`source` for a `.kps`, `""` for a `.kpj`); a
 * root-relative spelling is also tried, since descriptors in the wild (and
 * older fixtures) write `source/<id>.kmn` from inside `source/`.
 *
 * A reference that resolves to an existing file NOT in the renamed set but
 * still carrying the base-id token is a retained base-named member: left
 * untouched, and recorded on the context so the caller can warn.
 *
 * Resolution here (`pathUtils.normalize` against `baseDir`, plus the
 * root-relative spelling) must agree with `resolveFilename` in
 * output/kmpPaths.ts, which is how the `.kmp` build later resolves the
 * same reference — if the two disagreed, a reference rewritten here could
 * still dangle there. The extra root-relative candidate is the one
 * deliberate widening: descriptors that write `source/<id>.kmn` from
 * inside `source/` name the same file either way.
 */
function rewriteResolvedRef(value: string, baseDir: string, ctx: RenameContext): string {
  const match = /^(\s*)(.*?)(\s*)$/s.exec(value);
  if (match === null) return value;
  const [, lead = "", ref = "", trail = ""] = match;
  if (ref === "") return value;

  const candidates = [
    pathUtils.normalize(baseDir === "" ? ref : `${baseDir}/${ref}`),
    pathUtils.normalize(ref),
  ];
  for (const candidate of candidates) {
    const newPath = ctx.renamedByKey.get(candidate.toLowerCase());
    if (newPath === undefined) continue;
    // A case-variant of the renamed file (e.g. `source/BASE_ID.css` where
    // the rename candidate is `source/base_id.css`) is NOT renamed — the
    // rename pass matches exact paths — so rewriting its reference would
    // dangle it exactly like a compound asset. Retain + warn instead.
    const ext = pathUtils.basename(newPath).slice(ctx.keyboardId.length);
    const oldExact = `${newPath.slice(0, newPath.length - pathUtils.basename(newPath).length)}${ctx.startId}${ext}`;
    const actual = ctx.existingByKey.get(candidate.toLowerCase());
    if (actual !== undefined && actual !== oldExact) {
      ctx.retained.add(actual);
      return value;
    }
    const sep = Math.max(ref.lastIndexOf("/"), ref.lastIndexOf("\\"));
    // Extension spelling comes from the renamed file, not the reference:
    // a `BASE_ID.CSS` reference to the renamed `base_id.css` must land on
    // `my_keyboard.css`, the key the file actually takes (VFS lookup is
    // exact-case).
    return `${lead}${ref.slice(0, sep + 1)}${ctx.keyboardId}${ext}${trail}`;
  }

  if (buildIdTokenRegex(ctx.startId).test(ref)) {
    for (const candidate of candidates) {
      const actual = ctx.existingByKey.get(candidate.toLowerCase());
      if (actual !== undefined) {
        ctx.retained.add(actual);
        break;
      }
    }
  }
  return value;
}

/**
 * Rewrite file-path references in .kps XML text: `<Name>` values and the
 * path-bearing `<Options>`/font-selection elements, each gated on resolving
 * to a renamed file (see {@link RenameContext}), plus exact-match `<ID>`
 * values. Free-text fields — <Info><Name>, <Author>, <Copyright>,
 * <Description> — practically never resolve to a renamed file (one that
 * literally spelled a renamed path would be rewritten, which is the
 * correct outcome for a value that is a path in all but element name),
 * so they are preserved verbatim without needing a path-shape heuristic.
 */
function rewriteKpsFilePaths(xml: string, ctx: RenameContext): string {
  const escaped = escapeForRegex(ctx.startId);
  let out = xml.replace(
    /(<Name\b[^>]*>)([^<]*)(<\/Name>)/gi,
    (_m, open: string, value: string, close: string) =>
      `${open}${rewriteResolvedRef(value, "source", ctx)}${close}`
  );
  out = out.replace(
    /(<(GraphicFile|WelcomeFile|ReadMeFile|LicenseFile|OSKFont|DisplayFont)\b[^>]*>)([^<]*)(<\/\2>)/gi,
    (_m, open: string, _tag: string, value: string, close: string) =>
      `${open}${rewriteResolvedRef(value, "source", ctx)}${close}`
  );
  out = out.replace(
    new RegExp(`(<ID\\b[^>]*>)${escaped}(<\\/ID>)`, "gi"),
    `$1${ctx.keyboardId}$2`
  );
  return out;
}

/**
 * Rewrite the <kbdname> element in .kvks XML text.
 * kmc-copy does NOT rewrite .kvks content at all (copySourceFile = generic copy).
 * We scope to <kbdname> only because our generated stubs and the original kvks
 * place the keyboard ID there. Free text in <encoding fontname="...">, layer
 * names, and key contents is preserved.
 */
function rewriteKvksKbdname(xml: string, startId: string, keyboardId: string): string {
  const escaped = escapeForRegex(startId);
  return xml.replace(
    new RegExp(`(<kbdname\\b[^>]*>)${escaped}(<\\/kbdname>)`, "gi"),
    `$1${keyboardId}$2`
  );
}

/**
 * Rewrite a Keyman project file (.kpj) so its per-file <Filename>/<Filepath>
 * references to renamed files point at the new id after a rename, gated on
 * the same renamed set as the `.kps` rewrite (see {@link RenameContext}) —
 * a compound asset (`yo-fl.png`) keeps its name here too. <Filepath> is
 * relative to the project root; <Filename> is a bare basename, matched
 * exactly against the renamed files' basenames — but gated on its sibling
 * <Filepath> when that names an existing retained file: a bare
 * `base_id.css` whose <Filepath> is `source\welcome\base_id.css` is the
 * retained welcome asset, not the renamed sibling, and rewriting it would
 * point the project at a file that does not exist (the KM04003 bug in
 * miniature). A compound/token-bearing bare <Filename> that is not
 * renamed is recorded as retained so it warns like any other retained
 * member. File GUIDs (<ID>id_…</ID>), display <Name>s, and files that do
 * not use the id as their basename (HISTORY.md, LICENSE.md, README.md)
 * are left untouched. The compiler flags the loader/compiler actually
 * read (parseKpjFlags) are content-independent of this; the rewrite
 * exists so the emitted project stays coherent when opened in Keyman
 * Developer.
 */
function rewriteKpjFilePaths(xml: string, ctx: RenameContext): string {
  const renamedBasenames = new Set(
    [...ctx.renamedByKey.keys()].map((p) => pathUtils.basename(p)),
  );

  const rewriteBareFilename = (value: string, siblingFilepath: string | undefined): string => {
    const trimmed = value.trim();
    const siblingResolved =
      siblingFilepath === undefined ? undefined : pathUtils.normalize(siblingFilepath.trim());
    const siblingActual =
      siblingResolved === undefined
        ? undefined
        : ctx.existingByKey.get(siblingResolved.toLowerCase());
    if (renamedBasenames.has(trimmed.toLowerCase())) {
      if (
        siblingResolved !== undefined &&
        siblingActual !== undefined &&
        !ctx.renamedByKey.has(siblingResolved.toLowerCase())
      ) {
        ctx.retained.add(siblingActual);
        return value;
      }
      // Extension from the renamed basename, not the reference's case
      // spelling — the file lands at `<keyboardId><ext>` exact-case.
      const ext = trimmed.toLowerCase().slice(ctx.startId.length);
      return value.replace(trimmed, `${ctx.keyboardId}${ext}`);
    }
    if (buildIdTokenRegex(ctx.startId).test(trimmed)) {
      ctx.retained.add(siblingActual ?? trimmed);
    }
    return value;
  };

  const rewriteElement = (
    open: string,
    tag: string,
    value: string,
    close: string,
    siblingFilepath: string | undefined,
  ): string => {
    if (tag.toLowerCase() === "filename" && !/[/\\]/.test(value.trim())) {
      return `${open}${rewriteBareFilename(value, siblingFilepath)}${close}`;
    }
    return `${open}${rewriteResolvedRef(value, "", ctx)}${close}`;
  };

  // Per-<File> blocks first (so a bare <Filename> can see its sibling
  // <Filepath>); a stray <Filename>/<Filepath> outside any block falls
  // through to the same element rewrite with no sibling.
  return xml.replace(
    /<File\b[^>]*>[\s\S]*?<\/File\s*>|(<(Filename|Filepath)\b[^>]*>)([^<]*)(<\/\2>)/gi,
    (
      m: string,
      open: string | undefined,
      tag: string | undefined,
      value: string | undefined,
      close: string | undefined,
    ) => {
      if (open === undefined || tag === undefined || value === undefined || close === undefined) {
        const siblingFilepath = /<Filepath\b[^>]*>([^<]*)<\/Filepath\s*>/i.exec(m)?.[1];
        return m.replace(
          /(<(Filename|Filepath)\b[^>]*>)([^<]*)(<\/\2>)/gi,
          (_mm: string, o: string, t: string, v: string, c: string) =>
            rewriteElement(o, t, v, c, siblingFilepath),
        );
      }
      return rewriteElement(open, tag, value, close, undefined);
    },
  );
}

/**
 * Rewrite `.kmw-keyboard-<fromId>` — the wrapper class KeymanWeb puts around a
 * keyboard — to `.kmw-keyboard-<toId>`, so a stylesheet written for one id
 * still matches after a rename. After the literal id, require a token boundary
 * that does NOT treat `-` as a boundary (\b does — `r` and `-` are word vs
 * non-word), so compound classes like `.kmw-keyboard-<id>-variant` are not
 * half-rewritten. Still block `from_id_extra` (\w continues with `_`). Escaped
 * `fromId` avoids regex metacharacters in ids.
 */
export function rewriteKmwKeyboardSelectors(css: string, fromId: string, toId: string): string {
  if (fromId === toId) return css;
  const re = new RegExp(`kmw-keyboard-${escapeForRegex(fromId)}(?![\\w-])`, "g");
  return css.replace(re, `kmw-keyboard-${toId}`);
}

/**
 * Rename the base keyboard's id-named files to the new id, rewriting
 * descriptor/project references to exactly the files renamed (see
 * {@link RenameContext}). Returns warnings naming retained base-named
 * package members (compound/subdirectory assets that ship under their
 * base names) so callers can surface them instead of the retention being
 * silent.
 *
 * @internal Exported for unit testing and the studio projection.
 */
export function renameFilesInVfs(vfs: VirtualFS, startId: string, keyboardId: string): string[] {
  // Sibling-file extensions that conventionally use the keyboard id as
  // their basename in keymanapp/keyboards. The rename is gated on the
  // path actually existing at `source/<startId><ext>` so unrelated files
  // in subdirectories (e.g. source/welcome/welcome.htm) are not touched.
  // `.css`, `.htm`, and `.js` mirror the path-bearing system stores
  // (&KMW_EMBEDCSS, &KMW_HELPFILE, &KMW_EMBEDJS) so the renamed file path
  // matches the rewritten store reference. The asset-store extensions
  // (`.kvks`, `.keyman-touch-layout`, `.ico`, `.css`, `.htm`, `.js`) come from
  // the canonical siblingAssetStores table; `.kmn`/`.kps` are the keyboard's
  // own source/project files, not asset-store entries, and stay separate.
  const extensions = [".kmn", ".kps", ...assetFileExtensions()];
  // The .kpj project file lives at the VFS ROOT (`<startId>.kpj`), not under
  // source/, so the extension loop never sees it. compile() looks it up as
  // `<keyboardId>.kpj`; without this rename the file keeps the old id,
  // compile() misses it, and the base keyboard's compiler flags are silently
  // dropped (falls back to defaults).
  const candidates: Array<readonly [string, string]> = [
    ...extensions.map(
      (ext) => [`source/${startId}${ext}`, `source/${keyboardId}${ext}`] as const,
    ),
    [`source/help/${startId}.php`, `source/help/${keyboardId}.php`],
    [`${startId}.kpj`, `${keyboardId}.kpj`],
  ];

  // Compute the renamed set FIRST: reference rewriting is gated on it, so
  // the two can never drift apart again. Files are renamed only when they
  // exist, but the reference set carries every exact-sibling candidate.
  // For an absent candidate the argument differs by extension: `.kmn` /
  // `.kvks` / touch layout / `help/<id>.php` are stub-generated under the
  // new id after the rename, so the rewritten reference lands on a real
  // file; `.css` / `.js` / `.ico` / `.htm` are NOT stub-generated, but a
  // reference to an absent exact sibling is already dangling under the
  // old name, so rewriting it creates no NEW dangling reference — it
  // stays exactly as broken as it was, under the name a later fix would
  // create. Compound/subdirectory names are never candidates.
  const renamed = candidates.filter(([oldPath]) => vfs.get(oldPath) !== undefined);
  const renamedByKey = new Map(candidates.map(([o, n]) => [o.toLowerCase(), n]));
  // Compiled artifacts are renamed by construction — compile() emits them
  // under the new id and buildKmp stages `build/<keyboardId>.*` — even
  // though no `build/<startId>.*` file exists in the VFS at rename time.
  // Without these, `..\build\<startId>.kmx` would keep the base id and
  // dangle exactly like the compound assets did.
  for (const ext of [".kmx", ".kvk", ".js"]) {
    renamedByKey.set(`build/${startId}${ext}`.toLowerCase(), `build/${keyboardId}${ext}`);
  }
  const ctx: RenameContext = {
    startId,
    keyboardId,
    renamedByKey,
    existingByKey: new Map(vfs.list("").map((p) => [p.toLowerCase(), p])),
    retained: new Set(),
  };

  for (const [oldPath, newPath] of renamed) {
    const entry = vfs.get(oldPath);
    if (entry === undefined) continue;
    vfs.delete(oldPath);
    let content = entry.content;
    if (!entry.isBinary && typeof content === "string") {
      if (oldPath.endsWith(".kps")) {
        content = rewriteKpsFilePaths(content, ctx);
      } else if (oldPath.endsWith(".kvks")) {
        content = rewriteKvksKbdname(content, startId, keyboardId);
      } else if (oldPath.endsWith(".kpj")) {
        content = rewriteKpjFilePaths(content, ctx);
      }
    }
    vfs.set(newPath, content, entry.isBinary);
  }

  // Rewrite `.kmw-keyboard-<startId>` selectors in every *.css entry.
  // Iterated AFTER the file-rename pass so the matched *.css files already
  // live at their new <keyboardId>.css paths.
  for (const cssPath of vfs.list("").filter((p) => p.endsWith(".css"))) {
    const cssEntry = vfs.get(cssPath);
    if (cssEntry === undefined || typeof cssEntry.content !== "string") continue;
    const rewritten = rewriteKmwKeyboardSelectors(cssEntry.content, startId, keyboardId);
    if (rewritten !== cssEntry.content) {
      vfs.set(cssPath, rewritten, false);
    }
  }

  return [...ctx.retained]
    .sort()
    .map(
      (path) =>
        `retained base-named package member '${path}' — it ships under its ` +
        `'${startId}' name because only exact '${startId}'-named sibling files are renamed`,
    );
}

/**
 * Rewrite `source/<keyboardId>.kmn` in place to drop a `store(&BITMAP)` whose
 * icon file is absent from `vfs`. Returns the warnings to surface (empty when
 * there was nothing to drop).
 *
 * @see dropUnbackedBitmapStore — why the icon, and only the icon, is dropped
 *      from the shipped source rather than only from the preview compile.
 */
function dropBitmapStoreIfUnbacked(vfs: VirtualFS, keyboardId: string): string[] {
  const kmnPath = `source/${keyboardId}.kmn`;
  const entry = vfs.get(kmnPath);
  if (entry === undefined || typeof entry.content !== "string") return [];

  const { kmn, dropped } = dropUnbackedBitmapStore(entry.content, vfs);
  if (dropped === null) return [];

  vfs.set(kmnPath, kmn, false);
  return [
    `icon '${dropped}' was not available, so the &BITMAP reference was dropped; ` +
      `the keyboard builds without an icon`,
  ];
}

/**
 * Template cleanup of the inherited `.keyman-touch-layout`, as an IR
 * mutation (#313 goal 3): parse → {@link mutateCleanTouchLayout} → emit.
 * The recipe and its semantics live in `./cleanTouchLayout.ts`.
 *
 * Leniency contract (unchanged from the raw-JSON form): a missing file, a
 * non-string entry, or unparseable content leaves the file untouched and
 * never fails the scaffold. One deliberate delta, disclosed in the #313 PR:
 * content that is valid JSON but not an object (e.g. `"null"`) used to
 * abort `scaffold()` with a TypeError from the raw operation; it now takes
 * the same silent no-op path as a syntax error — the parser throws
 * TypeError for it and the catch below treats all parse failures alike.
 */
function applyTouchLayoutCleanup(vfs: VirtualFS, keyboardId: string): void {
  const path = `source/${keyboardId}.keyman-touch-layout`;
  const entry = vfs.get(path);
  if (entry === undefined || typeof entry.content !== "string") return;

  let ir: TouchLayoutIR;
  try {
    ir = parseTouchLayout(entry.content);
  } catch {
    return;
  }
  mutateCleanTouchLayout(ir);
  vfs.set(path, emitTouchLayout(ir));
}

// The scaffolder no longer owns a private `.kps` builder. `buildKpsContent`,
// the `&TARGETS`->`.js` target table it reads, and the `<Languages>` shape all
// live in `package-descriptor/` now (spec 059 FR-005) so the output projection
// can re-derive the descriptor from the AUTHOR's identity on both authoring
// tracks. Behaviour here is unchanged: still generated last, still only when the
// path is absent.

/**
 * Fill in every scaffold stub file that is MISSING from `vfs` — `.kmn`,
 * `.kvks`, touch layout, icon, welcome/readme, help, LICENSE, HISTORY,
 * README, tests, and (last, because it reads the final `.kmn`) the `.kps`
 * package. Existing entries are never overwritten, so calling this on an
 * already-populated VFS only completes the keyboard directory.
 *
 * Exported for the output path: the working copy of a Track 1 (new-from-base)
 * project is instantiated from `fetchKeyboardSourceToVfs`, which deliberately
 * never writes the base's `.kps` into the VFS (it references compiled
 * `../build/*` artifacts). Whether the scaffolded VFS (which does carry a
 * generated `.kps`) ever replaces it in the working-copy store is a race the
 * commit seam intentionally does not re-run (StudioShell's
 * `instantiatedForStartIdRef`), so serialization completes the directory here
 * instead — a downloaded keyboard must be submittable as-is (spec §12).
 */
/**
 * Collapse a multi-holder block onto ONE line for `store(&COPYRIGHT)` and the
 * `.kps <Copyright>`, which are single-valued (spec 064 T038).
 *
 * Uses the convention the corpus already established. 33 shipped keyboards
 * express exactly this, identically in both files — e.g.
 * release/fv/fv_dakelh:
 *
 *   (c) 2008-2024 FirstVoices, SIL International. Portions (c) 2006 Chris Harvey
 *
 * So: a PRIMARY holder, then `. Portions ` and the earlier ones. Semantically
 * "this work is copyright X; parts of it are copyright Y", which is exactly the
 * derivation relationship — the derived keyboard is the new author's work
 * incorporating portions of the base.
 *
 * The primary is the CURRENT session's holder when there is one, otherwise the
 * newest inherited holder. Portions keep the chronological D3 order.
 *
 * NO YEAR (#1545, criterion 4.6): unlike `LICENSE.md` — the authoritative
 * notice (D4), one holder per line, years intact via `renderLicense` — these
 * two fields are metadata mirrors that must not need yearly upkeep. Uses
 * `renderHolderLineNoYear`, not `renderHolderLine`, precisely so an inherited
 * holder's verbatim `raw` line (which almost always carries a year) never
 * leaks a year into this mirror.
 *
 * Note the deliberate consequence: `parseCopyright` reads this back as ONE
 * compound holder rather than several, exactly as it does for fv_dakelh
 * today. That is acceptable because D4 makes `LICENSE.md` the source a fork
 * reads — the `.kmn` is not a lossless fallback for a multi-generation chain.
 */
function singleLineNotice(
  block: readonly import("@keyboard-studio/contracts").CopyrightHolder[],
): string | null {
  if (block.length === 0) return null;
  if (block.length === 1) return renderHolderLineNoYear(block[0]!);

  // Primary: the holder added this session, else the newest inherited one
  // (block is in D3 order, oldest first).
  const primaryIdx = block.findIndex((h) => !h.inherited);
  const primary = block[primaryIdx >= 0 ? primaryIdx : block.length - 1]!;
  const portions = block.filter((h) => h !== primary);

  // Portions drop the leading "Copyright" — the primary clause already carries
  // it, matching the corpus form.
  const portionText = portions
    .map((h) => renderHolderLineNoYear(h).replace(/^Copyright\s+/, ""))
    .join(", ");
  return `${renderHolderLineNoYear(primary)}. Portions ${portionText}`;
}

/**
 * Resolve the copyright holders a derived keyboard INHERITS from its base
 * (spec 064 US2), plus the D5 refusal when the base's notice cannot be read.
 *
 * D4 precedence: `LICENSE.md` is authoritative. It is the notice MIT's own text
 * refers to ("the above copyright notice"), and it is the better-formed source —
 * 918 of 920 shipped license lines carry a year, against 366 of 922 `.kmn`
 * COPYRIGHT values. The two are NEVER merged into separate holders: the 22
 * observed disagreements are the in-progress SIL International -> SIL Global
 * rename applied to one file and not the other, and treating that as two rights
 * holders would fabricate one out of drift.
 *
 * EXPORTED because there are two emission paths and they must not each carry
 * their own copy of this policy. `scaffold()` calls it at instantiation; the
 * studio's download serializer calls it again when it completes missing stub
 * files, since the base's `LICENSE.md` is deliberately never written into the
 * working-copy VFS (fetchKeyboardSourceToVfs FR-011) and so cannot be read back
 * out of it. Two independently-built notices is exactly the drift FR-005 exists
 * to prevent.
 */
export function resolveInheritedHolders(
  startLicenseText: string | undefined,
  startHolderOverride?: string,
): {
  inherited: readonly import("@keyboard-studio/contracts").CopyrightHolder[];
  licenseUnparseable: { reason: string; line: string } | null;
} {
  const holderOverride = startHolderOverride?.trim() ?? "";
  if (holderOverride !== "") {
    // D5 escape hatch: the author told us who held the copyright, so the notice
    // is retained rather than dropped. No year — that is precisely what the
    // unreadable line failed to establish, and inventing one would put a
    // fabricated fact into a legal notice.
    return {
      inherited: [{ name: holderOverride, years: [], marker: DEFAULT_MARKER, inherited: true }],
      licenseUnparseable: null,
    };
  }

  if (startLicenseText === undefined) {
    return { inherited: [], licenseUnparseable: null };
  }

  const parsed = parseCopyright(startLicenseText);
  if (parsed.ok) {
    return { inherited: parsed.block, licenseUnparseable: null };
  }
  if (parsed.reason === "no_copyright_line") {
    // A license file with no notice at all states no holder to retain. Nothing
    // to inherit, and nothing was destroyed.
    return { inherited: [], licenseUnparseable: null };
  }
  // D5: the file HAS a notice we cannot read (an unfilled template, or a year
  // with no holder). Refuse rather than silently drop it — emitting a LICENSE.md
  // whose only holder is the current user would strip a real notice, which is
  // the defect FR-010 exists to prevent.
  return { inherited: [], licenseUnparseable: { reason: parsed.reason, line: parsed.line } };
}

/**
 * The single source of truth for this keyboard's attribution (spec 064 FR-003).
 *
 * LICENSE.md, store(&COPYRIGHT) and .kps <Copyright> all read from HERE, so they
 * cannot drift — 22 shipped keyboards disagree between their LICENSE.md and .kmn
 * precisely because those strings were built independently.
 *
 * ACCUMULATES rather than replaces (spec 064 US2 / FR-007 / FR-008). MIT requires
 * the original copyright notice be retained in a derivative, so a keyboard derived
 * from a base carries the base's holders VERBATIM and appends the new author:
 *
 *   Copyright (c) 2016-2021 Original Author     <- inherited, byte-identical
 *   Copyright (c) 2024 Second Author            <- inherited, byte-identical
 *   Copyright © 2026 New Author                 <- added by this session
 *
 * Ordering is chronological by earliest year with inherited holders first (D3),
 * so the provenance chain reads top to bottom. A holder who derives again has
 * their year range extended rather than a duplicate line added (P8).
 *
 * `line` is null only when there is NOTHING to state — no attribution AND no
 * inherited holders. The scaffolder then omits the notice rather than inventing
 * one; it never names the keyboard's own display name as rights holder.
 */
function attributionText(
  attribution: Attribution | undefined,
  emitYear: number,
  inherited: readonly import("@keyboard-studio/contracts").CopyrightHolder[] = [],
): { line: string | null; license: string; holderCount: number } {
  const holder = attribution !== undefined ? effectiveHolder(attribution) : "";
  const block =
    holder !== ""
      ? addHolder(inherited, holder, emitYear)
      : orderHolders(inherited);

  if (block.length === 0) {
    // MIT body alone — no holder to name.
    return { line: null, license: `${MIT_BODY}\n`, holderCount: 0 };
  }

  return { line: singleLineNotice(block), license: renderLicense(block), holderCount: block.length };
}

/** The `.kps <Info>` copyright and author fields, each omitted when there is nothing to state. */
function attributionDescriptorFields(
  copyrightLine: string | null | undefined,
  attribution: Attribution | undefined,
): Pick<PackageDescriptorIdentity, "copyrightLine" | "authorName" | "authorEmail"> {
  return {
    ...(copyrightLine !== undefined && copyrightLine !== null ? { copyrightLine } : {}),
    ...(attribution !== undefined && attribution.authorName.trim() !== ""
      ? { authorName: attribution.authorName.trim() }
      : {}),
    ...(attribution?.authorEmail !== undefined && attribution.authorEmail !== ""
      ? { authorEmail: attribution.authorEmail }
      : {}),
  };
}

/**
 * The `.kps <Info>` copyright and author fields for a derived keyboard, from
 * the same accumulated holder block {@link generateStubs} writes LICENSE.md
 * from. For the output path's descriptor writer, which generates the `.kps`
 * before `generateStubs` would: without these the package names no author
 * and no copyright (spec 064 FR-003).
 */
export function packageAttributionFields(
  attribution: Attribution | undefined,
  inherited: readonly import("@keyboard-studio/contracts").CopyrightHolder[],
  emitYear: number = new Date().getFullYear(),
): Pick<PackageDescriptorIdentity, "copyrightLine" | "authorName" | "authorEmail"> {
  return attributionDescriptorFields(attributionText(attribution, emitYear, inherited).line, attribution);
}

export function generateStubs(
  vfs: VirtualFS,
  keyboardId: string,
  displayName: string,
  languages: string[],
  version: string,
  /**
   * Attribution for the notices this writes (spec 064). Optional so a caller that
   * genuinely has no attribution to state can omit it — the LICENSE.md is then the
   * MIT body with NO copyright line, never one naming the keyboard itself.
   *
   * Callers with a working copy in hand should always pass it: a stub LICENSE.md
   * with no holder is the thing FR-003 exists to prevent.
   */
  attribution?: Attribution,
  /**
   * The year the notice records (D2 — publication year, not "now"). Defaults to the
   * current year, matching the date stamp this function already derives below.
   * Tests pass it explicitly so they never read the clock.
   */
  emitYear: number = new Date().getFullYear(),
  /**
   * Holders inherited from the base, retained VERBATIM (US2 / FR-007). Resolve them
   * with `resolveInheritedHolders` rather than parsing a license here — see its note
   * on why both emission paths share one implementation.
   */
  inherited: readonly import("@keyboard-studio/contracts").CopyrightHolder[] = [],
  /**
   * The base's packaged fonts and carried stylesheet references, declared by
   * the generated `.kps`.
   */
  packageFonts?: import("@keyboard-studio/contracts").PackageFontSet,
  stylesheets: readonly string[] = [],
  /**
   * The name of the base keyboard this was derived from, for use in the
   * generated README.md. Optional; if omitted, the README will reference
   * "a standard keyboard layout".
   */
  baseKeyboardName?: string,
): void {
  const now = new Date();
  const yyyy = emitYear;
  const mm = String(now.getMonth() + 1).padStart(2, "0");
  const dd = String(now.getDate()).padStart(2, "0");
  // spec 064 US2: the merged block — inherited holders retained verbatim with the
  // new author appended, NOT replaced.
  const { line: copyrightLine, license } = attributionText(attribution, emitYear, inherited);

  const stubs: Array<{ path: string; content: string | Uint8Array; isBinary?: boolean }> = [
    {
      path: `source/${keyboardId}.kmn`,
      // spec 064 FR-003: the stub gains a COPYRIGHT store when attribution is
      // known (922 of 924 shipped keyboards carry one). Same source as
      // LICENSE.md and the .kps, so the three cannot drift.
      content:
        `store(&NAME) '${kmnStringEscape(displayName)}'\n` +
        (copyrightLine !== null ? `store(&COPYRIGHT) '${kmnStringEscape(copyrightLine)}'\n` : "") +
        `store(&VERSION) '14.0'\nstore(&KEYBOARDVERSION) '1.0'\nstore(&TARGETS) 'any'\nbegin Unicode > use(main)\ngroup(main) using keys\n`,
    },
    {
      path: `source/${keyboardId}.kvks`,
      content: `<KeyboardVisualKeyboard/>`,
    },
    {
      path: `source/${keyboardId}.keyman-touch-layout`,
      // Tabulated to match every other `.keyman-touch-layout` in the corpus —
      // this stub is written AFTER applyTouchLayoutCleanup, so nothing else
      // reformats it. See TOUCH_LAYOUT_JSON_INDENT in ../codec/parse-touch.ts.
      content: JSON.stringify(
        { tablet: { layer: [{ id: "default", row: [] }] } },
        null,
        TOUCH_LAYOUT_JSON_INDENT,
      ),
    },
    // No `source/<id>.ico` stub. Spec §12 lists the icon in the emitted layout,
    // but only a REAL icon belongs there: the base's own `.ico` is carried over
    // by the loader and renamed by renameFilesInVfs above, so a base that has an
    // icon already has its file here and this stub list would skip it anyway.
    // A base with no icon has no `store(&BITMAP)` either, so there is nothing to
    // satisfy — and a fabricated zero-byte placeholder was actively harmful:
    // kmcmplib reports "Cannot open the bitmap or icon file for reading" and then
    // emits ZERO artifacts, so an empty file paired with any surviving &BITMAP
    // reference silently compiled to nothing (silently because our own severity
    // fallback labels that diagnostic a warning — see
    // ../compiler/stripDanglingAssetStores.ts). Worse, it defeated
    // stripDanglingAssetStores, which spares a reference whose target file is
    // present — and the empty stub made it look present.
    //
    // TODO: an author still has no way to give the keyboard an icon of its own —
    // it either inherits the base's or has none. An in-studio icon editor is
    // tracked as a separate feature; it would write a real `source/<id>.ico` here
    // and re-add the &BITMAP reference.
    {
      // spec 080 FR-002: the folder convention, never the flat `source/welcome.htm`.
      // renameFilesInVfs skips subdirectory files, so this path survives the
      // id-rename pass untouched (as it must — the descriptor names it verbatim).
      path: `source/welcome/welcome.htm`,
      // Shared with the adapt track's output-time stubs — see
      // ../shared/packageDocs.ts. The descriptor lists both files, so both
      // tracks must produce them or the .kmp build fails on a missing member.
      content: welcomeHtm(displayName),
    },
    {
      path: `source/readme.htm`,
      content: readmeHtm(displayName),
    },
    {
      path: `source/help/${keyboardId}.php`,
      // spec 080 FR-003: standard help-site header + the placeholder comment,
      // from the same helper helpDocsRender's fallback uses (one copy of the rule).
      content: helpPhpStub(displayName),
    },
    {
      path: `LICENSE.md`,
      // spec 064 FR-004: previously `licenseMd(displayName, yyyy)`, which named
      // the KEYBOARD as its own rights holder. Now rendered from the accumulated
      // copyright block; with no attribution the notice is omitted rather than
      // invented, and attributionMissing surfaces that.
      content: license,
    },
    {
      // Track-1 HISTORY.md stub (new-from-base). The output projection rewrites
      // this on every production through renderHistoryMd (spec 080 US5), which
      // owns the entry format; this stub only has to exist and share its
      // bullet text so an early download reads the same as a rendered one.
      path: `HISTORY.md`,
      content: `## 1.0 (${yyyy}-${mm}-${dd})\n* ${HISTORY_INITIAL_RELEASE_BULLET}\n`,
    },
    {
      path: `README.md`,
      content: readmeMd(displayName, keyboardId, languages, baseKeyboardName),
    },
    {
      path: `tests/${keyboardId}_tests.kmn`,
      content: `c ${displayName} tests\n`,
    },
  ];

  for (const stub of stubs) {
    if (vfs.get(stub.path) === undefined) {
      vfs.set(stub.path, stub.content, stub.isBinary ?? false);
    }
  }

  // Generate the package last: it reads the final `.kmn` (base-derived or the
  // stub just written above) to decide which build artifacts to list.
  //
  // The base's languages are what this stage knows — the author has not answered
  // the identity questions yet at scaffold time. The output projection's step 3.6
  // replaces this block with the author's own tag before anything ships (spec 059
  // FR-001), so declaring the base's tags here is a placeholder, not the final
  // word. `languages[0]` because the descriptor declares exactly ONE language;
  // `undefined` (no base tag) degrades to the writer's `und` placeholder.
  const kpsPath = `source/${keyboardId}.kps`;
  if (vfs.get(kpsPath) === undefined) {
    const kmnEntry = vfs.get(`source/${keyboardId}.kmn`);
    const kmnText =
      kmnEntry !== undefined && typeof kmnEntry.content === "string" ? kmnEntry.content : "";
    // spec 064 FR-003: the copyright line and author ride the SAME identity the
    // descriptor already carries, and come from the accumulated block that wrote
    // LICENSE.md and store(&COPYRIGHT) — one source, so the three cannot drift.
    // Each is omitted when absent rather than emitted with a fabricated holder.
    const identity: PackageDescriptorIdentity = {
      displayName,
      ...(languages[0] !== undefined ? { languageTag: languages[0] } : {}),
      ...attributionDescriptorFields(copyrightLine, attribution),
    };
    vfs.set(
      kpsPath,
      buildKpsContent(keyboardId, identity, kmnText, version, [], packageFonts, stylesheets),
      false,
    );
  }
}

export function createScaffolderService(opts?: ScaffolderServiceOptions): ScaffolderService {
  const proxyBase = opts?.proxyBase;
  const fetchImpl = opts?.fetchImpl;

  return {
    validateKeyboardId(id: string): string | null {
      return contractsValidateKeyboardId(id);
    },

    async scaffold(
      base: StartKeyboard,
      keyboardId: string,
      displayName: string,
      scaffoldOpts?: ScaffoldOptions
    ): Promise<ScaffoldResult> {
      const idError = contractsValidateKeyboardId(keyboardId);
      if (idError !== null) {
        return Promise.reject(new Error(`invalid keyboardId: ${idError}`));
      }

      displayName = sanitizeDisplayName(displayName);
      // Initial group: explicit override, else the id-string fallback. When a
      // base IR becomes available below, structural layout detection refines
      // this (it reliably identifies AZERTY that the id heuristic misses).
      let group: RoutingGroup = scaffoldOpts?.group ?? detectGroup(base);
      const refineGroupFromIR = (ir: KeyboardIR): void => {
        if (scaffoldOpts?.group !== undefined || base.script !== "Latn") return;
        group = groupFromLayoutFamily(detectStartLayoutFamily(ir)) ?? group;
      };
      const vfs = createVirtualFS();
      const warnings: string[] = [];
      let startLicenseText: string | undefined;
      let startHelpPhpTextForExtraction: string | undefined;
      let startWelcomeImages: WelcomeFolderImage[] | undefined;
      let startWelcomeConvention: WelcomeConvention | undefined;
      const attribution = scaffoldOpts?.attribution;
      // spec 064 D2: the year records when the work was PUBLISHED, and is
      // injectable so tests never read the clock.
      const emitYear = scaffoldOpts?.emitYear ?? new Date().getFullYear();
      // Shared IR-apply path for both the base-fetched .kmn and the caller-supplied
      // pre-parsed IR branches below: refine group, scaffold identity/group into
      // the IR, then emit the .kmn text back into the VFS.
      const applyIrAndEmit = (ir: KeyboardIR, targetStartId: string): void => {
        refineGroupFromIR(ir);
        scaffoldIR(ir, {
          identity: {
            keyboardId,
            displayName,
            // spec 064 T010: WITHOUT this, resetIdentity fabricates
            // `Copyright © <year> <displayName>` and OVERWRITES the copyright
            // parse() read from the base — stripping the original author's notice
            // from the emitted .kmn. Passing the confirmed line is the fix, and
            // keeps the .kmn store identical to LICENSE.md and the .kps (FR-003).
            ...(copyrightLine !== null ? { copyright: copyrightLine } : {}),
          },
          group,
        });
        vfs.set(`source/${targetStartId}.kmn`, emit(ir));
      };

      let loaderFonts: import("@keyboard-studio/contracts").KpsFontEntry[] = [];
      let packageFonts: import("@keyboard-studio/contracts").PackageFontSet | undefined;
      let loaderStylesheets: import("@keyboard-studio/contracts").KpsStylesheetEntry[] = [];
      try {
        const loaderOpts = {
          ...(proxyBase !== undefined ? { proxyBase } : {}),
          ...(fetchImpl !== undefined ? { fetchImpl } : {}),
        };
        const loaderResult = await fetchKeyboardSourceToVfs(base, vfs, loaderOpts);
        loaderFonts = loaderResult.fonts;
        packageFonts = loaderResult.packageFonts;
        loaderStylesheets = loaderResult.stylesheets;
        warnings.push(...loaderResult.warnings);
        startLicenseText = loaderResult.startLicenseText;
        // spec 080 R9: a Track 1 copy inherits the base's welcome IMAGES (and
        // nothing of its prose — startWelcomeHtmText/startHelpPhpText are
        // deliberately not surfaced from here, FR-007).
        startWelcomeImages = loaderResult.startWelcomeImages;
        // Issue #2206 (Matthew's 2026-10-17 FR-007 carve-out ruling): the
        // base's help text IS surfaced, but only as extraction input for
        // troubleshooting suggestions — a separate result field with its
        // own name, never the prose fields above, so no render path can
        // pick it up by accident.
        startHelpPhpTextForExtraction = loaderResult.startHelpPhpText;
        startWelcomeConvention = loaderResult.startWelcomeConvention;
      } catch (err) {
        // fetchKeyboardSourceToVfs throws when the required .kmn is unreachable
        // (network error, 404, or offline). Fall through to stub-only output and
        // surface the failure so callers can inform the user.
        warnings.push(
          `base keyboard source unavailable — stub-only output (${err instanceof Error ? err.message : String(err)})`
        );
      }

      // spec 064 US2: resolve the INHERITED copyright holders now that the base
      // has been fetched, then merge the new author on top. See
      // resolveInheritedHolders for the D4/D5 policy.
      const { inherited: inheritedHolders, licenseUnparseable } = resolveInheritedHolders(
        startLicenseText,
        scaffoldOpts?.startHolderOverride,
      );

      // Only the line is needed here: `inheritedHolderCount` in the result comes
      // from inheritedHolders directly, and generateStubs re-derives the notice
      // itself from the same three inputs.
      const { line: copyrightLine } = attributionText(attribution, emitYear, inheritedHolders);

      // Signalled via ScaffoldResult.attributionMissing rather than a warning:
      // `warnings` means "fell back to stub-only output", and overloading it
      // would make every un-attributed scaffold look like a fetch failure.
      const attributionMissing = copyrightLine === null;

      const kmnVfsPath = vfs.list("source/").find((p) => p.endsWith(".kmn"));
      const actualStartId = kmnVfsPath != null
        ? kmnVfsPath.replace(/^source\//, "").replace(/\.kmn$/, "")
        : base.id;

      const kmnEntry = vfs.get(`source/${actualStartId}.kmn`);
      if (kmnEntry !== undefined && typeof kmnEntry.content === "string") {
        const ir = scaffoldOpts?.ir ?? parse(kmnEntry.content, actualStartId).ir;
        applyIrAndEmit(ir, actualStartId);
      } else if (scaffoldOpts?.ir !== undefined) {
        // No base .kmn was fetched but caller supplied a pre-parsed IR — use it.
        applyIrAndEmit(scaffoldOpts.ir, actualStartId);
      }

      warnings.push(...renameFilesInVfs(vfs, actualStartId, keyboardId));
      applyTouchLayoutCleanup(vfs, keyboardId);
      const kpsStylesheets = loaderStylesheets
        .filter((sheet) => !/^source\/(welcome|help)\//i.test(sheet.vfsPath))
        .map((sheet) => {
          const ref = kpsMemberRef(sheet.cssRelPath, base.path);
          return ref === `${actualStartId}.css` ? `${keyboardId}.css` : ref;
        });
      generateStubs(
        vfs,
        keyboardId,
        displayName,
        base.languages ?? [],
        base.version ?? "1.0",
        attribution,
        emitYear,
        inheritedHolders,
        packageFonts,
        kpsStylesheets,
        base.displayName,
      );

      // The base's icon came across with the rest of source/ (loader) and was
      // renamed alongside its &BITMAP reference (renameFilesInVfs + scaffoldIR).
      // If it did NOT — an optional sibling the loader could not fetch — the
      // reference now names a file nobody has, and kmcmplib answers that by
      // emitting zero artifacts while the diagnostic reaches us under our own
      // "warning" severity fallback (see stripDanglingAssetStores.ts). Drop the
      // reference so "no icon" stays a cosmetic loss instead of a keyboard that
      // won't build.
      warnings.push(...dropBitmapStoreIfUnbacked(vfs, keyboardId));

      return {
        vfs,
        warnings,
        fonts: loaderFonts,
        // Handed back so the working copy keeps it — the output
        // projection re-declares these fonts if a descriptor lacks them.
        ...(packageFonts !== undefined ? { packageFonts } : {}),
        stylesheets: loaderStylesheets,
        attributionMissing,
        inheritedHolderCount: inheritedHolders.length,
        ...(licenseUnparseable !== null ? { licenseUnparseable } : {}),
        // Handed back so the working copy can keep it — the download path needs it
        // to retain these same holders when it completes a missing LICENSE.md.
        ...(startLicenseText !== undefined ? { startLicenseText } : {}),
        // spec 080 FR-006/R9: the base's welcome images, for the copy's own
        // welcome folder. Handed back rather than written: the projection writes
        // them beside the RENDERED page at output (fetch-don't-write).
        ...(startWelcomeImages !== undefined && startWelcomeImages.length > 0
          ? { startWelcomeImages }
          : {}),
        ...(startWelcomeConvention !== undefined ? { startWelcomeConvention } : {}),
        // Issue #2206: extraction-only (see the loader-result assignment
        // above and the contracts doc) — never rendered, never spliced.
        ...(startHelpPhpTextForExtraction !== undefined
          ? { baseHelpPhpTextForExtraction: startHelpPhpTextForExtraction }
          : {}),
      };
    },

    async listTemplates(): Promise<string[]> {
      return ["qwerty-qwertz", "azerty", "non-roman"];
    },
  };
}
