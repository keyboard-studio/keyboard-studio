// patch — write the author's identity into the package descriptor, GENERATING the
// descriptor when there is none (spec 059 T004, contracts/package-descriptor.md).
//
// WHY PATCH-OR-GENERATE, AND NOT TWO FUNCTIONS
//
// The two authoring tracks arrive here in different states. The copy track has a
// descriptor already — the scaffolder wrote one at instantiation, declaring the
// BASE keyboard's language. The adapt track has none at all: the loader
// deliberately refuses to fetch the base's raw `.kps` because it references
// compiled `../build/*.kmx` artifacts this build does not produce. Two entry
// points would let the tracks drift again, which is the whole defect (FR-005), so
// there is one: it patches what it finds and generates what it does not.
//
// NEVER THROWS
//
// An absent or unreadable descriptor reports through `warnings` and returns. The
// pre-057 adapt path had a `<Version>` regex patch that silently no-opped when
// the file was missing, and "silently" is what made the missing descriptor
// invisible for as long as it was (FR-006, contrast E-6). A failure that names
// itself is the requirement; an exception that aborts the projection is not the
// alternative being asked for.
//
// THE ONE SANCTIONED `<Options>` / `<Files>` WRITE: THE WELCOME-PATH MIGRATION
//
// This module otherwise leaves `<Options>`, `<Files>`, `<System>` and `<Version>`
// exactly as it finds them. The single exception is spec 080 FR-002: a produced
// package MUST ship its welcome page at `source/welcome/welcome.htm` and MUST NOT
// ship a flat `source/welcome.htm`, so a pre-080 descriptor (the copy track's
// scaffolded stub, or an imported one) that still references the flat name is
// migrated here — `<WelcomeFile>` and the `<File><Name>` are rewritten to the
// folder form, and the welcome-folder files the projection writes beside the
// page (inherited images, generated charts) are appended when missing. Every
// rewrite is reported through `warnings`, never done silently. Nothing else in
// those blocks is touched; do not widen this exception without a spec decision.
//
// THE SECOND SANCTIONED WRITE: THE STARTING KEYBOARD'S FONTS
//
// Ruled 2026-10-20 (criteria 8/9/10): the produced package re-declares the fonts
// the starting keyboard packaged — every font file and its companions in
// `<Files>`, and the OSK/display selections on the first `<Keyboard>`. A
// descriptor missing any of them (a copy scaffolded before the fix, or any
// patched descriptor) has the missing entries APPENDED and the missing
// selections ADDED, each reported through `warnings`. Existing entries and an
// existing selection are never rewritten or removed — with one exception: a
// preserved reference in the over-climbing `release/shared/…` spelling
// (nrc_makah) is canonicalised to the `shared/…` spelling that resolves
// against the VFS, and a duplicate that canonicalisation creates is
// removed, each reported. Left alone, that spelling dangles (the loader
// stages fonts under `shared/…`) and kmc-package fails with KM04003, while
// literal-key dedupe appended a second, correct entry beside the broken
// one instead of recognising them as the same member.

import type { PackageFontSet, VirtualFS } from "@keyboard-studio/contracts";
import {
  buildFontSelectionLines,
  buildKpsContent,
  buildLanguageElement,
  buildLanguagesBlock,
  canonicalKpsMemberKey,
  canonicalKpsMemberRef,
  effectiveDescription,
  effectiveDisplayName,
  isKpsFontEntries,
  normaliseKpsFontEntries,
  normaliseWelcomeFolderFiles,
  packageFontKpsRef,
  welcomeFolderKpsRef,
  WELCOME_PAGE_KPS_REF,
  type KpsFontDescriptorEntry,
  type PackageDescriptorIdentity,
} from "./build.js";
import { escapeHtml } from "../shared/escapeHtml.js";
import { kpsRefToPosix } from "../start-browser/kps-parser.js";

/** One `<Language ID="tag">name</Language>` entry of the author's language list. */
export interface KpsLanguageEntry {
  tag: string;
  /** Display text; an existing entry for the same tag keeps its own markup, a new one falls back to the tag. */
  name?: string;
}

/**
 * Open mode (spec 111): a keyboard opened for update keeps its own descriptor.
 * Presence of this object selects the in-place branch of the writer:
 *   - `<Name>` elements are rewritten only when `nameEdited`;
 *   - `<Description>` is kept unless `description` is given (the author edited it);
 *   - `<Languages>` is written from `languages` (the author's list) and left
 *     byte-identical when that list matches the descriptor's own;
 *   - `<WebSite>` is written only from `websiteUrl`, and the welcome-path migration and font
 *     re-declaration (Copy-track writes) do not run.
 */
export interface OpenKpsOptions {
  nameEdited: boolean;
  description?: string;
  languages?: readonly KpsLanguageEntry[];
  /**
   * The project link for `<Info><WebSite>`. A blank value removes the element
   * (a descriptor with no link carries none, as most shipped packages do); an
   * absent field leaves the element as it is.
   */
  websiteUrl?: string;
  /** The single-line copyright notice for `<Info><Copyright>`; absent leaves the element as it is. */
  copyright?: string;
}

export interface ApplyIdentityToKpsResult {
  /**
   * Operator-facing diagnostics, bracketed and emoji-free (house convention).
   * Empty when the descriptor was patched cleanly.
   */
  warnings: string[];
  /** True when no descriptor existed and one was built from scratch. */
  generated: boolean;
}

/**
 * The first `<Keyboards> … <Keyboard> … </Keyboard>` element.
 *
 * Anchored on `<Keyboards>` for the same reason `serializeWorkingCopy`'s
 * `<Version>` patch is: a `.kps` can carry a `<Name>` under `<Info>` and a
 * `<Version>` under `<System>`, and an unanchored pattern would reach the wrong
 * one. Only the FIRST `<Keyboard>` is touched — a multi-keyboard package is not
 * something this feature authors, and rewriting every entry's language would be
 * a guess about keyboards the author never named.
 */
const KEYBOARD_ELEMENT_RE = /(<Keyboards>[\s\S]*?<Keyboard>)([\s\S]*?)(<\/Keyboard>)/;

/** The `<Info>` block, whose `<Name>` / `<Description>` carry attributes. */
const INFO_ELEMENT_RE = /(<Info>)([\s\S]*?)(<\/Info>)/;

/**
 * Write the author's identity into `source/<keyboardId>.kps`.
 *
 * Mutates `vfs` in place. Writes the identity elements named in the contract
 * (§2) plus `<WebSite>` (spec 061 FR-012) and touches nothing else: `<Files>`,
 * `<System>`, `<Options>`, and `<Version>` are left as they stand — with the
 * ONE exception of the welcome-path migration (spec 080 FR-002; see the module
 * header), which rewrites a flat `welcome.htm` reference to the folder form
 * and appends missing welcome-folder entries, reporting each rewrite. The
 * `<Version>` element stays owned by the adapt path's existing bump patch and
 * by `<FollowKeyboardVersion/>`, so FR-008's agreement between descriptor and
 * source is not disturbed here.
 *
 * @param kmnText the emitted `.kmn`, read only when GENERATING (the `<Files>` list
 *   must mirror what this build produces, so it is derived from the final source).
 * @param welcomeFolderFiles the files the projection ships in `source/welcome/`
 *   beside the page, as bare names (see `buildKpsContent`). Listed on generate;
 *   appended when missing on patch.
 * @param reportKeyboardId the id warnings name the descriptor by. The projection
 *   calls this under the PRE-rename id and renames the file afterwards, so it
 *   passes the author's id here: a warning naming `source/<base id>.kps` reads
 *   as the base's identity leaking into the output (spec 059 FR-003).
 * @param fonts the starting keyboard's packaged fonts. Declared
 *   on generate; their missing entries and selections added on patch.
 *
 * Generating a missing descriptor is not reported. On the adapt track it is the
 * designed path, not a fault (FR-006 asks only that a FAILURE be named);
 * `generated` in the result says it happened.
 */
export function applyIdentityToKps(
  vfs: VirtualFS,
  keyboardId: string,
  identity: PackageDescriptorIdentity,
  kmnText: string,
  version?: string,
  welcomeFolderFiles: readonly string[] = [],
  reportKeyboardId: string = keyboardId,
  fonts?: PackageFontSet | readonly KpsFontDescriptorEntry[],
  stylesheets: readonly string[] = [],
  open?: OpenKpsOptions,
): ApplyIdentityToKpsResult {
  const path = `source/${keyboardId}.kps`;
  const reportPath = `source/${reportKeyboardId}.kps`;
  const warnings: string[] = [];

  let entry: ReturnType<VirtualFS["get"]>;
  try {
    entry = vfs.get(path);
  } catch (err: unknown) {
    warnings.push(`[package-descriptor] could not write identity into ${reportPath}: ${reasonOf(err)}`);
    return { warnings, generated: false };
  }

  // No descriptor at all — the adapt track (research D-09). Generate rather than
  // fetch: the `<Files>` list then derives from what THIS build emits, the same
  // guarantee the copy track has.
  if (entry === undefined) {
    try {
      vfs.set(
        path,
        buildKpsContent(keyboardId, identity, kmnText, version, welcomeFolderFiles, fonts, stylesheets),
        false,
      );
    } catch (err: unknown) {
      warnings.push(`[package-descriptor] could not write identity into ${reportPath}: ${reasonOf(err)}`);
      return { warnings, generated: false };
    }
    return { warnings, generated: true };
  }

  // Present but not text. The VirtualFS contract ties `isBinary` to content shape;
  // this does not trust that at a distance, and either way there is no XML to
  // patch. Reported, not overwritten — clobbering an entry this module cannot read
  // would destroy whatever it actually holds.
  if (typeof entry.content !== "string") {
    warnings.push(
      `[package-descriptor] could not write identity into ${reportPath}: descriptor is not text`,
    );
    return { warnings, generated: false };
  }

  const result = patchKpsIdentity(entry.content, identity, keyboardId, open);
  if (result.unwritable.length > 0) {
    warnings.push(
      `[package-descriptor] could not write identity into ${reportPath}: ${result.unwritable.join("; ")}`,
    );
  }
  if (open !== undefined) {
    // Open: the descriptor is the author's own. No welcome-path migration and
    // no font re-declaration; those are Copy-track writes.
    if (result.text !== entry.content) {
      try {
        vfs.set(path, result.text, false);
      } catch (err: unknown) {
        warnings.push(`[package-descriptor] could not write identity into ${reportPath}: ${reasonOf(err)}`);
      }
    }
    return { warnings, generated: false };
  }
  // spec 080 FR-002: the welcome-path migration — the module's one sanctioned
  // write into <Options> / <Files>. Reported rewrite by rewrite.
  const migrated = migrateWelcomePaths(result.text, welcomeFolderFiles);
  for (const rewrite of migrated.rewrites) {
    warnings.push(`[package-descriptor] migrated welcome path in ${reportPath}: ${rewrite}`);
  }
  if (migrated.unlisted.length > 0) {
    warnings.push(
      `[package-descriptor] could not list welcome-folder files in ${reportPath} (no <Files> block): ${migrated.unlisted.join(", ")}`,
    );
  }
  // The second sanctioned write — the starting keyboard's fonts.
  const withFonts = ensurePackageFonts(migrated.text, fonts);
  for (const rewrite of withFonts.rewrites) {
    warnings.push(`[package-descriptor] declared font in ${reportPath}: ${rewrite}`);
  }
  if (withFonts.unlisted.length > 0) {
    warnings.push(
      `[package-descriptor] could not list fonts in ${reportPath} (no <Files> block): ${withFonts.unlisted.join(", ")}`,
    );
  }
  const text = withFonts.text;
  if (text !== entry.content) {
    try {
      vfs.set(path, text, false);
    } catch (err: unknown) {
      warnings.push(`[package-descriptor] could not write identity into ${reportPath}: ${reasonOf(err)}`);
    }
  }
  return { warnings, generated: false };
}

/**
 * A `.kps` member reference as a lowercase POSIX path, for comparison only.
 *
 * Boundary vs `canonicalKpsMemberKey` (build.ts): this is the LITERAL
 * spelling, normalised only for separators/case — it does not resolve `..`
 * or drop an over-climbing `release/` prefix. That is what the
 * welcome-path migration wants (it matches the flat `welcome.htm` /
 * `welcome/…` spellings as written). Font-member identity, where the
 * `release/shared/…` and `shared/…` spellings are the same member, must
 * use `canonicalKpsMemberKey` instead; do not unify the two.
 */
function memberKey(name: string): string {
  return kpsRefToPosix(name).toLowerCase();
}

const WELCOME_PAGE_KEY = memberKey(WELCOME_PAGE_KPS_REF);

/**
 * The welcome-path migration (spec 080 FR-002). Pure.
 *
 *   - `<Options><WelcomeFile>` naming anything outside the `welcome\` folder —
 *     including a blank element — is rewritten to `welcome\welcome.htm`.
 *   - A `<Files><File><Name>` of the flat `welcome.htm` is rewritten likewise.
 *   - Each `welcomeFolderFiles` name not already listed is appended as
 *     `welcome\<name>` — the projection writes those files, and a `.kmp` only
 *     carries what the descriptor lists.
 *
 * Returns the (possibly unchanged) text, one human-readable line per rewrite,
 * and the names it could not list because the descriptor has no `<Files>`
 * block to append to (inventing one would be a bigger guess than reporting).
 */
function migrateWelcomePaths(
  text: string,
  welcomeFolderFiles: readonly string[],
): { text: string; rewrites: string[]; unlisted: string[] } {
  const rewrites: string[] = [];
  let out = text;

  out = out.replace(
    /(<WelcomeFile(?:\s[^>]*)?>)([^<]*)(<\/WelcomeFile\s*>)/i,
    (m, open: string, value: string, close: string) => {
      const key = memberKey(value);
      if (key.startsWith("welcome/")) return m;
      // A BLANK <WelcomeFile></WelcomeFile> is rewritten too: the projection
      // ships the page unconditionally, so leaving the element empty would
      // orphan it (declared nowhere, installed nowhere).
      rewrites.push(`<WelcomeFile> ${value.trim() === "" ? "(blank)" : value.trim()} -> ${WELCOME_PAGE_KPS_REF}`);
      return `${open}${WELCOME_PAGE_KPS_REF}${close}`;
    },
  );

  const wanted = normaliseWelcomeFolderFiles(welcomeFolderFiles);
  const filesRe = /(<Files(?:\s[^>]*)?>)([\s\S]*?)(<\/Files\s*>)/i;
  if (!filesRe.test(out)) {
    return { text: out, rewrites, unlisted: wanted };
  }

  out = out.replace(filesRe, (_m, open: string, body: string, close: string) => {
    const listed = new Set<string>();
    let patched = body.replace(/<File(?:\s[^>]*)?>[\s\S]*?<\/File\s*>/gi, (block) => {
      const nameMatch = /(<Name(?:\s[^>]*)?>)([^<]*)(<\/Name\s*>)/i.exec(block);
      if (nameMatch === null) return block;
      const key = memberKey(nameMatch[2] ?? "");
      if (key === "welcome.htm") {
        rewrites.push(`<File> ${(nameMatch[2] ?? "").trim()} -> ${WELCOME_PAGE_KPS_REF}`);
        listed.add(WELCOME_PAGE_KEY);
        return block.replace(nameMatch[0], `${nameMatch[1]}${WELCOME_PAGE_KPS_REF}${nameMatch[3]}`);
      }
      if (key.startsWith("welcome/")) listed.add(key);
      return block;
    });

    // Only the flat page reference is REWRITTEN; a descriptor that lists no
    // welcome page at all is left that way (its author chose not to package
    // one, and inventing the entry would be a bigger guess than this module
    // makes anywhere else). Folder files are appended regardless — they are
    // written next to the page by the projection, and an unlisted file is
    // silently dropped from the `.kmp`.
    const additions: string[] = [];
    for (const name of wanted) {
      const ref = welcomeFolderKpsRef(name);
      if (listed.has(memberKey(ref))) continue;
      additions.push(ref);
    }
    if (additions.length === 0) return `${open}${patched}${close}`;

    const entries = additions.map((ref) => {
      rewrites.push(`appended <File> ${ref}`);
      const dot = ref.lastIndexOf(".");
      const ext = dot >= 0 ? ref.slice(dot).toLowerCase() : "";
      return `    <File>\n      <Name>${escapeHtml(ref)}</Name>\n      <FileType>${escapeHtml(ext)}</FileType>\n    </File>`;
    });
    // Same entry shape and indentation `buildKpsContent` emits, appended after
    // the last existing entry and before the block's own closing indentation.
    patched = `${patched.replace(/\s*$/, "\n")}${entries.join("\n")}\n  `;
    return `${open}${patched}${close}`;
  });

  return { text: out, rewrites, unlisted: [] };
}

/**
 * The font declaration (see the module header). Pure.
 *
 *   - Preserved `<File>` / `<OSKFont>` / `<DisplayFont>` references in the
 *     over-climbing `release/shared/…` spelling are canonicalised to the
 *     `shared/…` spelling that resolves against the VFS, and duplicates
 *     that creates are removed. This runs even when `fonts` is undefined —
 *     it needs no font set, and a caller passing none still ships the
 *     preserved descriptor.
 *   - Each font-set file not already in `<Files>` (by canonical member
 *     key, so either spelling counts as listed) is appended, with the same
 *     entry shape the welcome migration and `buildKpsContent` use.
 *   - A missing `<OSKFont>` / `<DisplayFont>` on the first `<Keyboard>` is added
 *     after its `<Version>` (where the corpus puts it). A selection the
 *     descriptor already makes is kept as it stands (canonicalised above).
 *
 * Returns the text, one line per rewrite/addition, and the files it could
 * not list because the descriptor has no `<Files>` block.
 */
function ensurePackageFonts(
  text: string,
  fonts: PackageFontSet | readonly KpsFontDescriptorEntry[] | undefined,
): { text: string; rewrites: string[]; unlisted: string[] } {
  const rewrites: string[] = [];
  // No early return on `fonts === undefined`: canonicalising preserved
  // over-climbing references needs no font set, and callers that pass none
  // (the sweep/projection path, where `input.packageFonts` can be
  // undefined) still ship the preserved descriptor — nrc_makah's
  // `release/shared/…` refs dangled exactly there. With no fonts, `refs`
  // is empty and the selection-adding step below finds nothing to add, so
  // only the canonicalisation runs.
  const descriptorFonts = isKpsFontEntries(fonts) ? normaliseKpsFontEntries(fonts) : undefined;
  const packageFonts = isKpsFontEntries(fonts) ? undefined : fonts;
  const refs = descriptorFonts !== undefined
    ? descriptorFonts.map((font) => font.ref.replace(/\//g, "\\"))
    : packageFonts?.files.map(packageFontKpsRef) ?? [];
  let out = text;
  let unlisted: string[] = [];

  // Canonicalise preserved font selections first, so the missing-selection
  // check below sees the spelling that resolves against the VFS.
  out = out.replace(
    /(<(OSKFont|DisplayFont)\b[^>]*>)([^<]*)(<\/\2>)/gi,
    (m, open: string, tag: string, value: string, close: string) => {
      const canonical = canonicalKpsMemberRef(value.trim());
      if (canonical === value.trim()) return m;
      rewrites.push(`canonicalised <${tag}> ${value.trim()} -> ${canonical}`);
      return `${open}${escapeHtml(canonical)}${close}`;
    },
  );

  const filesRe = /(<Files(?:\s[^>]*)?>)([\s\S]*?)(<\/Files\s*>)/i;
  if (refs.length > 0 && !filesRe.test(out)) {
    unlisted = refs;
  } else if (filesRe.test(out)) {
    out = out.replace(filesRe, (_m, open: string, body: string, close: string) => {
      const listed = new Set<string>();
      const canonicalised = new Set<string>();
      const patched = body.replace(/<File(?:\s[^>]*)?>[\s\S]*?<\/File\s*>/gi, (block) => {
        const nameMatch = /(<Name(?:\s[^>]*)?>)([^<]*)(<\/Name\s*>)/i.exec(block);
        if (nameMatch === null) return block;
        const name = (nameMatch[2] ?? "").trim();
        const canonical = canonicalKpsMemberRef(name);
        const key = canonicalKpsMemberKey(name);
        const wasCanonicalised = canonical !== name;
        if (listed.has(key) && (wasCanonicalised || canonicalised.has(key))) {
          rewrites.push(`removed duplicate <File> ${name} (same member as ${canonical})`);
          return "";
        }
        listed.add(key);
        if (!wasCanonicalised) return block;
        canonicalised.add(key);
        rewrites.push(`canonicalised <File> ${name} -> ${canonical}`);
        return block.replace(
          nameMatch[0],
          `${nameMatch[1]}${escapeHtml(canonical)}${nameMatch[3]}`,
        );
      });
      const additions: string[] = [];
      for (const ref of refs) {
        const key = canonicalKpsMemberKey(ref);
        if (listed.has(key)) continue;
        listed.add(key);
        additions.push(ref);
      }
      if (additions.length === 0) return `${open}${patched}${close}`;
      const entries = additions.map((ref) => {
        rewrites.push(`appended <File> ${ref}`);
        const dot = ref.lastIndexOf(".");
        const ext = dot >= 0 ? ref.slice(dot).toLowerCase() : "";
        return `    <File>\n      <Name>${escapeHtml(ref)}</Name>\n      <FileType>${escapeHtml(ext)}</FileType>\n    </File>`;
      });
      return `${open}${patched.replace(/\s*$/, "\n")}${entries.join("\n")}\n  ${close}`;
    });
  }

  if (KEYBOARD_ELEMENT_RE.test(out)) {
    out = out.replace(KEYBOARD_ELEMENT_RE, (_m, open: string, body: string, close: string) => {
      if (descriptorFonts !== undefined) {
        const osk = descriptorFonts.find((font) => font.isOskFont);
        const lines: string[] = [];
        if (osk !== undefined && !/<OSKFont\b/i.test(body)) {
          lines.push(`<OSKFont>${escapeHtml(osk.ref.replace(/\//g, "\\"))}</OSKFont>`);
        }
        if (osk !== undefined && !/<DisplayFont\b/i.test(body)) {
          lines.push(`<DisplayFont>${escapeHtml(osk.ref.replace(/\//g, "\\"))}</DisplayFont>`);
        }
        if (lines.length === 0) return `${open}${body}${close}`;
        if (lines.some((line) => line.startsWith("<OSKFont>"))) {
          rewrites.push(`added <OSKFont> ${osk!.ref.replace(/\//g, "\\")}`);
        }
        if (lines.some((line) => line.startsWith("<DisplayFont>"))) {
          rewrites.push(`added <DisplayFont> ${osk!.ref.replace(/\//g, "\\")}`);
        }
        const indent = /\n([ \t]*)<Version\b/.exec(body)?.[1] ?? "      ";
        const elements = lines.map((line) => `${indent}${line}\n`).join("");
        const afterVersion = /<\/Version\s*>[^\S\n]*\n?/;
        const patched = afterVersion.test(body)
          ? body.replace(afterVersion, (m) => `${m.endsWith("\n") ? m : `${m}\n`}${elements}`)
          : `${body.replace(/\s*$/, "\n")}${elements}    `;
        return `${open}${patched}${close}`;
      }
      const missing: PackageFontSet = { files: [] };
      if (packageFonts?.oskFont !== undefined && !/<OSKFont\b/i.test(body)) {
        missing.oskFont = packageFonts.oskFont;
      }
      if (packageFonts?.displayFont !== undefined && !/<DisplayFont\b/i.test(body)) {
        missing.displayFont = packageFonts.displayFont;
      }
      if (missing.oskFont === undefined && missing.displayFont === undefined) return `${open}${body}${close}`;
      const indent = /\n([ \t]*)<Version\b/.exec(body)?.[1] ?? "      ";
      const lines = buildFontSelectionLines(missing, indent);
      if (missing.oskFont !== undefined) rewrites.push(`added <OSKFont> ${packageFontKpsRef(missing.oskFont)}`);
      if (missing.displayFont !== undefined) {
        rewrites.push(`added <DisplayFont> ${packageFontKpsRef(missing.displayFont)}`);
      }
      const afterVersion = /<\/Version\s*>[^\S\n]*\n?/;
      const patched = afterVersion.test(body)
        ? body.replace(afterVersion, (m) => `${m.endsWith("\n") ? m : `${m}\n`}${lines}`)
        : `${body.replace(/\s*$/, "\n")}${lines}    `;
      return `${open}${patched}${close}`;
    });
  }

  return { text: out, rewrites, unlisted };
}

/**
 * Rewrite an existing descriptor's identity elements.
 *
 * Pure: returns new text plus the list of elements it could not reach. A
 * descriptor missing an anchor is reported rather than reshaped — inventing a
 * `<Keyboards>` block inside someone else's package layout is a bigger guess than
 * saying the write did not happen.
 */
function patchKpsIdentity(
  text: string,
  identity: PackageDescriptorIdentity,
  keyboardId: string,
  openOpts?: OpenKpsOptions,
): { text: string; unwritable: string[] } {
  const unwritable: string[] = [];
  // The SAME fallback the generate path applies. Skipping the write for a blank name
  // would leave the scaffolded stub's name in place — which on the copy track is the
  // BASE keyboard's name, shipped silently. That is the defect this feature closes,
  // just for the display name instead of the language tag (FR-003).
  const displayName = effectiveDisplayName(identity, keyboardId);
  const escapedName = escapeHtml(displayName);
  const escapedDescription = escapeHtml(effectiveDescription(identity, displayName));

  let out = text;

  // <Info><Name URL="…">, <Info><Description URL="…"> — attributes on the open
  // tag are preserved; only the element text is replaced (FR-003).
  if (INFO_ELEMENT_RE.test(out)) {
    out = out.replace(INFO_ELEMENT_RE, (_m, openTag: string, body: string, close: string) => {
      let patched = body;
      if (openOpts === undefined) {
        patched = replaceElementText(patched, "Name", escapedName);
        patched = replaceElementText(patched, "Description", escapedDescription);
        patched = patchWebSite(patched, identity.websiteUrl);
      } else {
        if (openOpts.nameEdited) patched = replaceElementText(patched, "Name", escapedName);
        if (openOpts.description !== undefined) {
          patched = replaceElementText(patched, "Description", escapeHtml(openOpts.description));
        }
        if (openOpts.websiteUrl !== undefined) patched = patchOpenWebSite(patched, openOpts.websiteUrl);
        if (openOpts.copyright !== undefined) patched = patchOpenCopyright(patched, openOpts.copyright);
      }
      return `${openTag}${patched}${close}`;
    });
  } else {
    unwritable.push("no <Info> block");
  }

  // <Keyboards><Keyboard>: the keyboard's own <Name> (FR-003) and the <Languages>
  // block (FR-001/FR-002). The language block is replaced TOTALLY, never appended
  // to: a descriptor that declared the base's `fr` must not end up declaring both
  // that and the author's tag (SC-002).
  if (KEYBOARD_ELEMENT_RE.test(out)) {
    out = out.replace(KEYBOARD_ELEMENT_RE, (_m, openTag: string, body: string, close: string) => {
      if (openOpts !== undefined) {
        let patchedOpen = body;
        if (openOpts.nameEdited) patchedOpen = replaceElementText(patchedOpen, "Name", escapedName);
        if (openOpts.languages !== undefined) patchedOpen = patchOpenLanguages(patchedOpen, openOpts.languages);
        return `${openTag}${patchedOpen}${close}`;
      }
      let patched = replaceElementText(body, "Name", escapedName);
      const languageElement = buildLanguageElement(identity);
      if (/<Languages(?:\s[^>]*)?>[\s\S]*?<\/Languages\s*>/.test(patched)) {
        patched = patched.replace(
          /(<Languages(?:\s[^>]*)?>)([\s\S]*?)(<\/Languages\s*>)/,
          (_lm, lOpen: string, inner: string, lClose: string) =>
            `${lOpen}${indentOfFirstChild(inner)}${languageElement}${trailingWhitespaceOf(inner)}${lClose}`,
        );
      } else if (/<Languages\s*\/>/.test(patched)) {
        // Self-closing empty block — an imported descriptor that declares no
        // language at all. Expand it rather than leaving the author's tag out.
        patched = patched.replace(/<Languages\s*\/>/, `<Languages>${languageElement}</Languages>`);
      } else {
        // No language block at all: append one before </Keyboard>.
        patched = `${patched.replace(/\s*$/, "\n")}${buildLanguagesBlock(identity)}    `;
      }
      return `${openTag}${patched}${close}`;
    });
  } else {
    unwritable.push("no <Keyboards><Keyboard> block");
  }

  return { text: out, unwritable };
}

/**
 * What a live write into an opened keyboard's own descriptor can change. Each
 * field present is written; an absent field leaves its elements untouched.
 * Further fields (the website link, the copyright line) join here without a
 * signature change.
 */
export interface OpenKpsInfoPatch {
  /** The author's language list, in order (see `OpenKpsOptions.languages`). */
  languages?: readonly KpsLanguageEntry[];
  /** The project link; blank removes `<WebSite>` (see `OpenKpsOptions.websiteUrl`). */
  websiteUrl?: string;
  /** The copyright notice line for `<Copyright>` (see `OpenKpsOptions.copyright`). */
  copyright?: string;
}

/**
 * Open mode (spec 111 FR-041/FR-012): patch an opened keyboard's `.kps` text in
 * place with only the fields given. Everything else in the descriptor stays
 * byte-for-byte as it was, and the text is returned unchanged when the given
 * fields already match. `unwritable` names anchors the descriptor lacks.
 */
export function patchOpenKpsInfo(
  text: string,
  patch: OpenKpsInfoPatch,
): { text: string; unwritable: string[] } {
  const openOpts: OpenKpsOptions = {
    nameEdited: false,
    ...(patch.languages !== undefined ? { languages: patch.languages } : {}),
    ...(patch.websiteUrl !== undefined ? { websiteUrl: patch.websiteUrl } : {}),
    ...(patch.copyright !== undefined ? { copyright: patch.copyright } : {}),
  };
  // The dummy identity and the empty id are safe: with `openOpts` set, the Open
  // branch of `patchKpsIdentity` reads neither. `<Name>` is rewritten only when
  // `nameEdited` (false here), `<Description>` only when `description` is given
  // (never here), `<WebSite>` only from `openOpts.websiteUrl` (never `identity`), and
  // `keyboardId` feeds only the Copy-track display-name fallback.
  return patchKpsIdentity(text, { displayName: "" }, "", openOpts);
}

/** The `<Options>` elements that name a package member the installer shows. */
export type OpenKpsOptionTag = "WelcomeFile" | "ReadMeFile";

/** A package member to list in an opened keyboard's `.kps` (spec 111 FR-041). */
export interface OpenKpsFileEntry {
  /** The member reference as the descriptor spells it, relative to the `.kps` (e.g. `welcome\\welcome.htm`, `readme.htm`). */
  name: string;
  /** Also declare it as this `<Options>` element (filled when absent or blank, never overriding another file). */
  declareAs?: OpenKpsOptionTag;
}

/** Where each `<Options>` element sits among its neighbours (the corpus order). */
const OPTION_PLACEMENT: Record<OpenKpsOptionTag, { after: readonly string[]; before: readonly string[] }> = {
  WelcomeFile: { after: ["LicenseFile", "ReadMeFile"], before: ["MSIFileName"] },
  ReadMeFile: { after: ["ExecuteProgram"], before: ["LicenseFile", "WelcomeFile", "MSIFileName"] },
};

/**
 * Open mode (spec 111 FR-041): list a package member in an opened keyboard's
 * `.kps` in place, and optionally declare it as `<WelcomeFile>` / `<ReadMeFile>`.
 * Everything else stays byte-for-byte as it was: the new `<File>` takes the file's
 * own line ending and indentation and goes after the last existing entry (its
 * Description is `File <basename>`, as Keyman Developer writes it), and a BOM is
 * left where it is. The text is returned unchanged when the member is already
 * listed (case-insensitive, either slash) and the declaration already holds.
 * `unwritable` names what the descriptor has no place for: no `<Files>` block
 * (nothing is invented), no `<Options>` block for the declaration, or an element
 * that already names another file (left as the author has it).
 */
export function addOpenKpsFile(
  text: string,
  entry: OpenKpsFileEntry,
): { text: string; unwritable: string[] } {
  const unwritable: string[] = [];
  const eol = text.includes("\r\n") ? "\r\n" : "\n";
  const wanted = memberKey(entry.name);
  let out = text;

  const filesRe = /<Files(?:\s[^>]*)?>[\s\S]*?<\/Files\s*>/i;
  const filesBlock = filesRe.exec(out);
  if (filesBlock === null && !/<Files\s*\/>/i.test(out)) {
    unwritable.push("no <Files> block");
  } else {
    const listed = [...(filesBlock?.[0] ?? "").matchAll(/<File(?:\s[^>]*)?>[\s\S]*?<\/File\s*>/gi)].some((m) => {
      const name = /<Name(?:\s[^>]*)?>([^<]*)<\/Name\s*>/i.exec(m[0])?.[1];
      return name !== undefined && memberKey(name) === wanted;
    });
    if (!listed) {
      const dot = entry.name.lastIndexOf(".");
      const ext = dot >= 0 ? entry.name.slice(dot).toLowerCase() : "";
      const base = entry.name.slice(Math.max(entry.name.lastIndexOf("\\"), entry.name.lastIndexOf("/")) + 1);
      const firstFile = /^([ \t]*)<File(?:\s[^>]*)?>/im.exec(out);
      const closeLine = /^([ \t]*)<\/Files\s*>/im.exec(out);
      const fileIndent = firstFile?.[1] ?? `${closeLine?.[1] ?? "  "}  `;
      const inner = /^([ \t]*)<Name\b/im.exec(firstFile === null ? "" : out.slice(firstFile.index))?.[1] ?? `${fileIndent}  `;
      const block = [
        `${fileIndent}<File>`,
        `${inner}<Name>${escapeHtml(entry.name)}</Name>`,
        `${inner}<Description>${escapeHtml(`File ${base}`)}</Description>`,
        `${inner}<CopyLocation>0</CopyLocation>`,
        `${inner}<FileType>${escapeHtml(ext)}</FileType>`,
        `${fileIndent}</File>`,
      ].join(eol);
      if (filesBlock === null) {
        out = out.replace(/<Files\s*\/>/i, () => `<Files>${eol}${block}${eol}${closeLine?.[1] ?? "  "}</Files>`);
      } else if (closeLine !== null) {
        // `</Files>` starts its line: the entry goes on the line before it.
        out = `${out.slice(0, closeLine.index)}${block}${eol}${out.slice(closeLine.index)}`;
      } else {
        const at = out.search(/<\/Files\s*>/i);
        out = `${out.slice(0, at)}${eol}${block}${eol}${out.slice(at)}`;
      }
    }
  }

  if (entry.declareAs !== undefined) {
    const tag = entry.declareAs;
    const optionRe = new RegExp(`<${tag}\\b[^>]*?(?:/>|>([^<]*)</${tag}\\s*>)`, "i");
    const found = optionRe.exec(out);
    const ref = escapeHtml(entry.name);
    if (found !== null) {
      const current = unescapeText(found[1] ?? "").trim();
      if (current === "") {
        out = out.replace(optionRe, () => `<${tag}>${ref}</${tag}>`);
      } else if (memberKey(current) !== wanted) {
        unwritable.push(`<${tag}> already names ${current}`);
      }
    } else {
      const optionsMatch = /<Options(?:\s[^>]*)?>([\s\S]*?)<\/Options\s*>/i.exec(out);
      if (optionsMatch === null) {
        unwritable.push("no <Options> block");
      } else {
        const bodyStart = optionsMatch.index + optionsMatch[0].indexOf(">") + 1;
        const bodyEnd = bodyStart + (optionsMatch[1] ?? "").length;
        const body = optionsMatch[1] ?? "";
        const indent = /\n([ \t]*)<[A-Za-z]/.exec(body)?.[1] ?? "    ";
        const element = `<${tag}>${ref}</${tag}>`;
        const placement = OPTION_PLACEMENT[tag];
        let result: string | null = null;
        for (const neighbour of placement.after) {
          const hit = new RegExp(`</${neighbour}\\s*>|<${neighbour}\\s*/>`, "i").exec(body);
          if (hit !== null) {
            const at = bodyStart + hit.index + hit[0].length;
            result = `${out.slice(0, at)}${eol}${indent}${element}${out.slice(at)}`;
            break;
          }
        }
        if (result === null) {
          for (const neighbour of placement.before) {
            const hit = new RegExp(`^([ \\t]*)<${neighbour}\\b`, "im").exec(body);
            if (hit !== null) {
              const at = bodyStart + hit.index;
              result = `${out.slice(0, at)}${hit[1] ?? ""}${element}${eol}${out.slice(at)}`;
              break;
            }
          }
        }
        if (result === null) {
          const trailing = /[ \t\r\n]*$/.exec(body)?.[0] ?? "";
          const at = bodyEnd - trailing.length;
          result = `${out.slice(0, at)}${eol}${indent}${element}${out.slice(at)}`;
        }
        out = result;
      }
    }
  }

  return { text: out, unwritable };
}

/**
 * Open mode: write the author's language list into the first `<Languages>`
 * block, preserving each kept entry's own markup. When the tags already match,
 * in order, the block is returned untouched (byte-identical round trip, spec
 * 111 FR-010). Otherwise the block is rebuilt in the author's order, reusing
 * an existing entry verbatim where its tag is kept and adding
 * `<Language ID="tag">name</Language>` for a new one.
 */
function patchOpenLanguages(keyboardBody: string, languages: readonly KpsLanguageEntry[]): string {
  const block = /(<Languages(?:\s[^>]*)?>)([\s\S]*?)(<\/Languages\s*>)/.exec(keyboardBody);
  // BCP 47 tags are case-insensitive: entries match on the lower-cased tag, and a
  // matched entry keeps the file's own spelling (it is reused verbatim).
  const existing = new Map<string, string>();
  const existingOrder: string[] = [];
  if (block !== null) {
    for (const m of (block[2] ?? "").matchAll(/<Language\b[^>]*\bID="([^"]*)"[^>]*>[^<]*<\/Language\s*>/g)) {
      const tag = (m[1] ?? "").toLowerCase();
      if (!existing.has(tag)) existingOrder.push(tag);
      existing.set(tag, m[0]);
    }
    if (
      existingOrder.length === languages.length &&
      existingOrder.every((tag, i) => tag === languages[i]?.tag.toLowerCase())
    ) {
      return keyboardBody;
    }
  }
  const elements = languages.map((lang) => {
    const kept = existing.get(lang.tag.toLowerCase());
    if (kept !== undefined) return kept;
    const name = lang.name?.trim() ?? "";
    return `<Language ID="${escapeHtml(lang.tag)}">${escapeHtml(name !== "" ? name : lang.tag)}</Language>`;
  });
  if (block === null) {
    return `${keyboardBody.replace(/\s*$/, "\n")}      <Languages>\n${elements.map((e) => `        ${e}\n`).join("")}      </Languages>\n    `;
  }
  const inner = block[2] ?? "";
  const indent = indentOfFirstChild(inner);
  const trail = trailingWhitespaceOf(inner);
  const rebuilt = `${block[1]}${indent}${elements.join(indent)}${trail}${block[3]}`;
  return keyboardBody.replace(block[0], () => rebuilt);
}

/**
 * `<Info>`'s `<WebSite>` element (spec 061 FR-012), inserted immediately after
 * `<Description>` — the same placement `buildKpsContent`'s generate path
 * uses. A blank/absent `websiteUrl` REMOVES any existing element rather than
 * leaving a stale one: clearing the Phase F answer must not leave a dead link
 * in a package the author re-produces (FR-010/SC-004).
 */
function patchWebSite(body: string, websiteUrl: string | undefined): string {
  const existing = /<WebSite\b[^>]*>[\s\S]*?<\/WebSite\s*>/i;
  const url = websiteUrl?.trim() ?? "";

  if (url === "") {
    return body.replace(existing, "");
  }

  const escapedUrl = escapeHtml(url);
  const element = `<WebSite URL="${escapedUrl}">${escapedUrl}</WebSite>`;
  if (existing.test(body)) {
    return body.replace(existing, element);
  }
  if (/<\/Description\s*>/i.test(body)) {
    return body.replace(/<\/Description\s*>/i, (m) => `${m}\n    ${element}`);
  }
  // No <Description> anchor either (unusual) — append rather than drop it.
  return `${body}\n    ${element}`;
}

// ---------------------------------------------------------------------------
// Open-mode <Info> element writes (<WebSite>, <Copyright>). Unlike the Copy
// helpers above these keep the file's own line ending and indentation, remove
// an element together with its line, and return the text untouched when the
// element already says what is asked.
// ---------------------------------------------------------------------------

function infoEol(body: string): string {
  return body.includes("\r\n") ? "\r\n" : "\n";
}

function infoIndent(body: string): string {
  return /(?:^|\n)([ \t]*)<[A-Za-z]/.exec(body)?.[1] ?? "    ";
}

/** Insert `element` on its own line after the match of `anchor`, or after the last child. */
function insertInfoElement(body: string, element: string, anchor: RegExp): string {
  const eol = infoEol(body);
  const line = `${eol}${infoIndent(body)}${element}`;
  const hit = anchor.exec(body);
  if (hit !== null) return `${body.slice(0, hit.index + hit[0].length)}${line}${body.slice(hit.index + hit[0].length)}`;
  const trailing = /[ \t\r\n]*$/.exec(body)?.[0] ?? "";
  return `${body.slice(0, body.length - trailing.length)}${line}${trailing === "" ? eol : trailing}`;
}

/** The `<tag ...>text</tag>` or `<tag .../>` element, with its own line when it has one to itself. */
function infoElementRe(tag: string): RegExp {
  return new RegExp(`(?:^|(?<=\\n))[ \\t]*<${tag}\\b[^>]*?(?:/>|>[^<]*</${tag}\\s*>)[ \\t]*(?:\\r?\\n)?|<${tag}\\b[^>]*?(?:/>|>[^<]*</${tag}\\s*>)`, "i");
}

function unescapeText(s: string): string {
  return s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&amp;/g, "&");
}

function patchOpenWebSite(body: string, websiteUrl: string): string {
  const url = websiteUrl.trim();
  const re = infoElementRe("WebSite");
  const found = re.exec(body);
  if (url === "") return found === null ? body : body.replace(re, "");
  const element = `<WebSite URL="${escapeHtml(url)}">${escapeHtml(url)}</WebSite>`;
  if (found !== null) {
    const text = />([^<]*)</.exec(found[0])?.[1];
    if (text !== undefined && unescapeText(text.trim()) === url) return body;
    return body.replace(/<WebSite\b[^>]*?(?:\/>|>[^<]*<\/WebSite\s*>)/i, () => element);
  }
  return insertInfoElement(body, element, /<\/Description\s*>/i);
}

function patchOpenCopyright(body: string, copyright: string): string {
  const line = copyright.trim();
  if (line === "") return body;
  const re = /<Copyright\b[^>]*?(?:\/>|>[^<]*<\/Copyright\s*>)/i;
  const found = re.exec(body);
  if (found !== null) {
    const text = />([^<]*)</.exec(found[0])?.[1];
    if (text !== undefined && unescapeText(text) === line) return body;
    const open = /^<Copyright\b[^>]*?(?=\/?>)/i.exec(found[0])?.[0] ?? "<Copyright";
    return body.replace(re, () => `${open}>${escapeHtml(line)}</Copyright>`);
  }
  return insertInfoElement(body, `<Copyright URL="">${escapeHtml(line)}</Copyright>`, /<\/Name\s*>/i);
}

/**
 * Replace the text of the FIRST `<tag …>text</tag>` in `body`, preserving the
 * open tag's attributes. A self-closing or absent element is left alone: this
 * helper rewrites what is there and never conjures an element into existence.
 */
function replaceElementText(body: string, tag: string, escapedText: string): string {
  const re = new RegExp(`(<${tag}(?:\\s[^>]*)?>)([^<]*)(<\\/${tag}\\s*>)`);
  return body.replace(re, (_m, open: string, _old: string, close: string) => `${open}${escapedText}${close}`);
}

/**
 * The leading whitespace before the original block's first child, so a patched
 * descriptor keeps the indentation style of the file it came from rather than
 * adopting this module's.
 */
function indentOfFirstChild(inner: string): string {
  const match = /^[ \t\r\n]*/.exec(inner);
  return match !== null && match[0] !== "" ? match[0] : "\n        ";
}

/** The original block's trailing whitespace, preserved for the same reason. */
function trailingWhitespaceOf(inner: string): string {
  const match = /[ \t\r\n]*$/.exec(inner);
  return match !== null && match[0] !== "" ? match[0] : "\n      ";
}

function reasonOf(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}
