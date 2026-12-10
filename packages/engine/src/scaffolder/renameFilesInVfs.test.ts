import { describe, it, expect } from "vitest";
import { createVirtualFS } from "@keyboard-studio/contracts";
import { renameFilesInVfs } from "./index.js";
import { parseKpjFlags } from "../compiler/parseKpjFlags.js";
import { findMissingKpsMembers } from "../output/kmpPaths.js";

// These tests pin the scoped-rewrite behavior of renameFilesInVfs against the
// over-rewrite risk in the previous blanket-replaceAll implementation. They
// mirror kmc-copy's copyKpsSourceFile / copySourceFile semantics from
// ../keyman/developer/src/kmc-copy/src/KeymanProjectCopier.ts — only file-path
// positions and exact-match ID tokens are rewritten; free-text fields and
// human-readable display names are preserved verbatim.

describe("renameFilesInVfs — scoped content rewriting", () => {
  describe(".kps free-text fields are preserved", () => {
    it("does NOT rewrite baseId inside <Info><Name> (display name)", () => {
      const vfs = createVirtualFS();
      vfs.set(
        "source/base_id.kps",
        `<Package><Info><Name>base_id Keyboard</Name><Author>Author of base_id</Author><Copyright>(c) 2024 base_id Project</Copyright></Info><Files/></Package>`
      );

      renameFilesInVfs(vfs, "base_id", "my_keyboard");

      const out = vfs.get("source/my_keyboard.kps")!.content as string;
      expect(out).toContain("<Name>base_id Keyboard</Name>");
      expect(out).toContain("<Author>Author of base_id</Author>");
      expect(out).toContain("(c) 2024 base_id Project");
    });

    it("DOES rewrite baseId inside <File><Name> when value looks like a path", () => {
      const vfs = createVirtualFS();
      vfs.set(
        "source/base_id.kps",
        `<Package><Info><Name>My Keyboard</Name></Info><Files><File><Name>source/base_id.kmn</Name></File><File><Name>source/base_id.kvks</Name></File></Files></Package>`
      );

      renameFilesInVfs(vfs, "base_id", "my_keyboard");

      const out = vfs.get("source/my_keyboard.kps")!.content as string;
      expect(out).toContain("source/my_keyboard.kmn");
      expect(out).toContain("source/my_keyboard.kvks");
      expect(out).toContain("<Name>My Keyboard</Name>");
    });

    it("DOES rewrite <Keyboard><ID> exact-match value", () => {
      const vfs = createVirtualFS();
      vfs.set(
        "source/base_id.kps",
        `<Package><Keyboards><Keyboard><Name>My Keyboard</Name><ID>base_id</ID></Keyboard></Keyboards></Package>`
      );

      renameFilesInVfs(vfs, "base_id", "my_keyboard");

      const out = vfs.get("source/my_keyboard.kps")!.content as string;
      expect(out).toContain("<ID>my_keyboard</ID>");
    });
  });

  describe(".kvks scoped to <kbdname>", () => {
    it("rewrites <kbdname> exact-match value", () => {
      const vfs = createVirtualFS();
      vfs.set(
        "source/base_id.kvks",
        `<?xml version="1.0"?><visualkeyboard><header><kbdname>base_id</kbdname></header><encoding name="unicode" fontname="Andika Afr"></encoding></visualkeyboard>`
      );

      renameFilesInVfs(vfs, "base_id", "my_keyboard");

      const out = vfs.get("source/my_keyboard.kvks")!.content as string;
      expect(out).toContain("<kbdname>my_keyboard</kbdname>");
      expect(out).toContain('fontname="Andika Afr"');
    });

    it("does NOT rewrite baseId substrings outside <kbdname>", () => {
      const vfs = createVirtualFS();
      vfs.set(
        "source/base_id.kvks",
        `<?xml version="1.0"?><visualkeyboard><header><kbdname>base_id</kbdname></header><layer shift="default"><key vkey="K_A">base_id</key></layer></visualkeyboard>`
      );

      renameFilesInVfs(vfs, "base_id", "my_keyboard");

      const out = vfs.get("source/my_keyboard.kvks")!.content as string;
      expect(out).toContain("<kbdname>my_keyboard</kbdname>");
      // Key content (free text) is preserved
      expect(out).toContain("<key vkey=\"K_A\">base_id</key>");
    });
  });

  describe("word-boundary protection prevents partial-token rewrites", () => {
    it("does NOT rewrite baseId substrings that share a prefix with longer tokens", () => {
      const vfs = createVirtualFS();
      vfs.set(
        "source/base_id.kps",
        `<Package><Files><File><Name>source/base_id_extra.kmn</Name></File></Files></Package>`
      );

      renameFilesInVfs(vfs, "base_id", "my_keyboard");

      const out = vfs.get("source/my_keyboard.kps")!.content as string;
      // start_id_extra is a different token; must not be rewritten to my_keyboard_extra
      expect(out).toContain("source/base_id_extra.kmn");
    });
  });

  describe("sibling-file renames (.css, .htm, .js)", () => {
    it("renames source/<baseId>.css to source/<keyboardId>.css and rewrites selectors", () => {
      const vfs = createVirtualFS();
      vfs.set(
        "source/base_id.css",
        ".kmw-keyboard-base_id { color: red; }",
      );
      renameFilesInVfs(vfs, "base_id", "my_keyboard");
      expect(vfs.get("source/base_id.css")).toBeUndefined();
      const renamed = vfs.get("source/my_keyboard.css");
      expect(renamed).not.toBeUndefined();
      expect(renamed!.content).toBe(
        ".kmw-keyboard-my_keyboard { color: red; }",
      );
    });

    it("renames source/<baseId>.htm and source/<baseId>.js when present", () => {
      const vfs = createVirtualFS();
      vfs.set("source/base_id.htm", "<html>help</html>");
      vfs.set("source/base_id.js", "var x = 1;");
      renameFilesInVfs(vfs, "base_id", "my_keyboard");
      const renamedHtm = vfs.get("source/my_keyboard.htm");
      expect(renamedHtm).not.toBeUndefined();
      expect(renamedHtm?.content).toBe("<html>help</html>");
      const renamedJs = vfs.get("source/my_keyboard.js");
      expect(renamedJs).not.toBeUndefined();
      expect(renamedJs?.content).toBe("var x = 1;");
      expect(vfs.get("source/base_id.htm")).toBeUndefined();
      expect(vfs.get("source/base_id.js")).toBeUndefined();
    });

    it("leaves non-id-named htm/js/css in subdirs untouched", () => {
      const vfs = createVirtualFS();
      vfs.set("source/welcome/welcome.htm", "<html>welcome</html>");
      vfs.set("source/help/kb.css", ".help { padding: 4px; }");
      renameFilesInVfs(vfs, "base_id", "my_keyboard");
      // Untouched: paths that don't match `source/<startId>.<ext>`.
      const welcomeHtm = vfs.get("source/welcome/welcome.htm");
      expect(welcomeHtm).not.toBeUndefined();
      expect(welcomeHtm?.content).toBe("<html>welcome</html>");
      const kbCss = vfs.get("source/help/kb.css");
      expect(kbCss).not.toBeUndefined();
      expect(kbCss?.content).toBe(".help { padding: 4px; }");
    });
  });

  describe("root-level .kpj rename (compiler-flags survival)", () => {
    // A .kpj lives at the VFS root as `<startId>.kpj`, not under source/.
    // compile() reads it as `<keyboardId>.kpj`; if it isn't renamed the flags
    // are silently dropped to defaults. These pin the rename + scoped rewrite.
    const KPJ = (id: string) =>
      `<?xml version="1.0" encoding="utf-8"?>
<KeymanDeveloperProject>
  <Options>
    <CompilerWarningsAsErrors>True</CompilerWarningsAsErrors>
    <WarnDeprecatedCode>False</WarnDeprecatedCode>
  </Options>
  <Files>
    <File>
      <ID>id_182ce1ceca069ede255f63119b64f2a5</ID>
      <Filename>${id}.kmn</Filename>
      <Filepath>source\\${id}.kmn</Filepath>
      <Details><Name>Display ${id} Name</Name></Details>
    </File>
    <File>
      <ID>id_ede98e4633e239f933cbfd1f4e1b766c</ID>
      <Filename>README.md</Filename>
      <Filepath>README.md</Filepath>
    </File>
  </Files>
</KeymanDeveloperProject>`;

    it("renames root <baseId>.kpj to <keyboardId>.kpj", () => {
      const vfs = createVirtualFS();
      vfs.set("base_id.kpj", KPJ("base_id"));
      renameFilesInVfs(vfs, "base_id", "my_keyboard");
      expect(vfs.get("base_id.kpj")).toBeUndefined();
      const renamed = vfs.get("my_keyboard.kpj");
      expect(renamed).not.toBeUndefined();
      // Verify that the file content is preserved (not just existence)
      expect(renamed!.content).toContain("<KeymanDeveloperProject>");
      expect(renamed!.content).toContain("<CompilerWarningsAsErrors>True</CompilerWarningsAsErrors>");
    });

    it("keeps the base keyboard's compiler flags at the new path (not defaults)", () => {
      const vfs = createVirtualFS();
      vfs.set("base_id.kpj", KPJ("base_id"));
      renameFilesInVfs(vfs, "base_id", "my_keyboard");
      // This is exactly what compile() does: read `<keyboardId>.kpj` and parse.
      const flags = parseKpjFlags(vfs.get("my_keyboard.kpj")!.content as string);
      expect(flags).toEqual({
        compilerWarningsAsErrors: true, // non-default — proves the file survived
        warnDeprecatedCode: false, // non-default — proves it wasn't lost to defaults
      });
    });

    it("rewrites <Filename>/<Filepath> id-basename references to the new id", () => {
      const vfs = createVirtualFS();
      vfs.set("base_id.kpj", KPJ("base_id"));
      renameFilesInVfs(vfs, "base_id", "my_keyboard");
      const out = vfs.get("my_keyboard.kpj")!.content as string;
      expect(out).toContain("<Filename>my_keyboard.kmn</Filename>");
      expect(out).toContain("<Filepath>source\\my_keyboard.kmn</Filepath>");
    });

    it("leaves file GUIDs, display names, and non-id files untouched", () => {
      const vfs = createVirtualFS();
      vfs.set("base_id.kpj", KPJ("base_id"));
      renameFilesInVfs(vfs, "base_id", "my_keyboard");
      const out = vfs.get("my_keyboard.kpj")!.content as string;
      // GUID hashes never contain the base id token, but assert explicitly.
      expect(out).toContain("<ID>id_182ce1ceca069ede255f63119b64f2a5</ID>");
      // Display <Name> free text is preserved verbatim.
      expect(out).toContain("<Name>Display base_id Name</Name>");
      // Files that don't use the id as basename are untouched.
      expect(out).toContain("<Filename>README.md</Filename>");
    });

    it("does not over-rewrite a base id that is a prefix of another token", () => {
      const vfs = createVirtualFS();
      vfs.set(
        "base_id.kpj",
        `<KeymanDeveloperProject><Files><File><Filename>base_id.kmn</Filename><Filepath>source\\base_id_extra.kmn</Filepath></File></Files></KeymanDeveloperProject>`,
      );
      renameFilesInVfs(vfs, "base_id", "my_keyboard");
      const out = vfs.get("my_keyboard.kpj")!.content as string;
      expect(out).toContain("<Filename>my_keyboard.kmn</Filename>");
      // `start_id_extra` must NOT become `my_keyboard_extra` (word-boundary).
      expect(out).toContain("<Filepath>source\\base_id_extra.kmn</Filepath>");
    });

    it("does nothing when no root .kpj is present", () => {
      const vfs = createVirtualFS();
      vfs.set("source/base_id.kmn", "store(&VERSION) '1.0'");
      expect(() => renameFilesInVfs(vfs, "base_id", "my_keyboard")).not.toThrow();
      expect(vfs.get("my_keyboard.kpj")).toBeUndefined();
    });
  });

  describe("root-level .kpj project file (#1035)", () => {
    const KPJ = [
      `<?xml version="1.0" encoding="utf-8"?>`,
      `<KeymanDeveloperProject><Options>`,
      `<CompilerWarningsAsErrors>True</CompilerWarningsAsErrors>`,
      `<WarnDeprecatedCode>False</WarnDeprecatedCode>`,
      `</Options></KeymanDeveloperProject>`,
    ].join("");

    it("renames root-level <baseId>.kpj to <keyboardId>.kpj so compile() still finds its flags", () => {
      const vfs = createVirtualFS();
      vfs.set("base_id.kpj", KPJ);

      renameFilesInVfs(vfs, "base_id", "my_keyboard");

      expect(vfs.get("base_id.kpj")).toBeUndefined();
      const renamed = vfs.get("my_keyboard.kpj");
      expect(renamed).not.toBeUndefined();
      // Content is carried over verbatim — the modern .kpj is <Options>-only, so
      // the base id lives in the filename, not the body: nothing to rewrite.
      expect(renamed!.content).toBe(KPJ);
    });

    it("does not fabricate a .kpj when the base had none", () => {
      const vfs = createVirtualFS();
      vfs.set("source/base_id.kmn", "store(&NAME) 'x'");
      renameFilesInVfs(vfs, "base_id", "my_keyboard");
      expect(vfs.get("my_keyboard.kpj")).toBeUndefined();
      expect(vfs.get("base_id.kpj")).toBeUndefined();
    });

    it("only renames the root-level id-named .kpj, not a same-named file in source/", () => {
      const vfs = createVirtualFS();
      vfs.set("base_id.kpj", KPJ);
      // A .kpj nested under source/ does not use the compile lookup path and
      // must be left where it is (defensive: the rename is root-anchored).
      vfs.set("source/base_id.kpj", KPJ);
      renameFilesInVfs(vfs, "base_id", "my_keyboard");
      expect(vfs.get("my_keyboard.kpj")).not.toBeUndefined();
      expect(vfs.get("source/base_id.kpj")).not.toBeUndefined();
    });
  });

  // KM04003 bucket: reference-rewrite scope must equal file-rename scope.
  // Compound/subdirectory assets are not renamed, so their descriptor
  // references must not be rewritten either — the old token rewrite turned
  // `yo-fl.png` into `bafut-fl.png`, a file nobody staged.
  describe("compound/subdirectory assets keep their names AND references", () => {
    const KPS = [
      `<Package>`,
      `<Options><WelcomeFile>welcome\\welcome.htm</WelcomeFile><ReadMeFile>base_id-readme.htm</ReadMeFile><GraphicFile>base_id.ico</GraphicFile></Options>`,
      `<Files>`,
      `<File><Name>..\\build\\base_id.kmx</Name></File>`,
      `<File><Name>base_id.css</Name></File>`,
      `<File><Name>base_id-fl.png</Name></File>`,
      `<File><Name>welcome\\base_id.pdf</Name></File>`,
      `<File><Name>welcome\\acute-base_id.png</Name></File>`,
      `<File><Name>help\\base_id-keyboard_keyman.pdf</Name></File>`,
      `<File><Name>..\\..\\..\\shared\\fonts\\sil\\andika\\Andika-Regular.ttf</Name></File>`,
      `<File><Name>..\\LICENSE.md</Name></File>`,
      `</Files>`,
      `<Keyboards><Keyboard><ID>base_id</ID></Keyboard></Keyboards>`,
      `</Package>`,
    ].join("");

    function fixture() {
      const vfs = createVirtualFS();
      vfs.set("source/base_id.kps", KPS);
      vfs.set("source/base_id.kmn", "store(&NAME) 'x'");
      vfs.set("source/base_id.css", ".kmw-keyboard-base_id {}");
      vfs.set("source/base_id.ico", new Uint8Array([7]), true);
      vfs.set("source/base_id-fl.png", new Uint8Array([1]), true);
      vfs.set("source/welcome/base_id.pdf", new Uint8Array([2]), true);
      vfs.set("source/welcome/acute-base_id.png", new Uint8Array([3]), true);
      vfs.set("source/help/base_id-keyboard_keyman.pdf", new Uint8Array([4]), true);
      vfs.set("source/welcome/welcome.htm", "<html>welcome</html>");
      vfs.set("source/base_id-readme.htm", "<html>readme</html>");
      vfs.set("shared/fonts/sil/andika/Andika-Regular.ttf", new Uint8Array([5]), true);
      vfs.set("LICENSE.md", "MIT");
      // Staged by buildKmp under the new id, as compile() produces it.
      return vfs;
    }

    it("rewrites only references that resolve to a renamed file", () => {
      const vfs = fixture();
      renameFilesInVfs(vfs, "base_id", "my_keyboard");
      const out = vfs.get("source/my_keyboard.kps")!.content as string;
      // Renamed by construction / exact sibling: rewritten, spelling kept.
      expect(out).toContain("..\\build\\my_keyboard.kmx");
      expect(out).toContain("<Name>my_keyboard.css</Name>");
      expect(out).toContain("<ID>my_keyboard</ID>");
      // Retained assets: reference and file both keep the base name.
      expect(out).toContain("<Name>base_id-fl.png</Name>");
      expect(out).toContain("<Name>welcome\\base_id.pdf</Name>");
      expect(out).toContain("<Name>welcome\\acute-base_id.png</Name>");
      expect(out).toContain("<Name>help\\base_id-keyboard_keyman.pdf</Name>");
      expect(out).not.toContain("my_keyboard-fl");
      expect(out).not.toContain("acute-my_keyboard");
      expect(vfs.get("source/base_id-fl.png")).not.toBeUndefined();
      expect(vfs.get("source/welcome/base_id.pdf")).not.toBeUndefined();
      expect(vfs.get("source/welcome/acute-base_id.png")).not.toBeUndefined();
      expect(vfs.get("source/help/base_id-keyboard_keyman.pdf")).not.toBeUndefined();
      // Path-bearing <Options>: compound readme retained, welcome untouched,
      // exact-sibling GraphicFile rewritten with its file.
      expect(out).toContain("<ReadMeFile>base_id-readme.htm</ReadMeFile>");
      expect(out).toContain("<WelcomeFile>welcome\\welcome.htm</WelcomeFile>");
      expect(out).toContain("<GraphicFile>my_keyboard.ico</GraphicFile>");
      expect(vfs.get("source/my_keyboard.ico")).not.toBeUndefined();
    });

    it("invariant: every <Files><Name> resolves to a VFS entry after rename", () => {
      const vfs = fixture();
      renameFilesInVfs(vfs, "base_id", "my_keyboard");
      vfs.set("build/my_keyboard.kmx", new Uint8Array([6]), true);
      const out = vfs.get("source/my_keyboard.kps")!.content as string;
      // The production preflight resolver, not a test-local reimplementation.
      expect(
        findMissingKpsMembers(out, "source/my_keyboard.kps", (key) => vfs.get(key) !== undefined),
      ).toEqual([]);
    });

    it("rewrites references to absent exact siblings (already dangling, no new dangling)", () => {
      const vfs = createVirtualFS();
      vfs.set(
        "source/base_id.kps",
        `<Package><Files><File><Name>base_id.css</Name></File><File><Name>base_id.htm</Name></File></Files></Package>`,
      );
      const warnings = renameFilesInVfs(vfs, "base_id", "my_keyboard");
      const out = vfs.get("source/my_keyboard.kps")!.content as string;
      expect(out).toContain("<Name>my_keyboard.css</Name>");
      expect(out).toContain("<Name>my_keyboard.htm</Name>");
      expect(warnings).toEqual([]);
    });

    it("case-variant reference lands on the renamed file's exact-case key", () => {
      const vfs = createVirtualFS();
      vfs.set(
        "source/base_id.kps",
        `<Package><Files><File><Name>BASE_ID.CSS</Name></File></Files></Package>`,
      );
      vfs.set("source/base_id.css", ".kmw-keyboard-base_id {}");
      renameFilesInVfs(vfs, "base_id", "my_keyboard");
      const out = vfs.get("source/my_keyboard.kps")!.content as string;
      expect(out).toContain("<Name>my_keyboard.css</Name>");
      expect(vfs.get("source/my_keyboard.css")).not.toBeUndefined();
    });

    it("case-variant file is retained, not renamed, and its reference stays", () => {
      const vfs = createVirtualFS();
      vfs.set(
        "source/base_id.kps",
        `<Package><Files><File><Name>BASE_ID.css</Name></File></Files></Package>`,
      );
      vfs.set("source/BASE_ID.css", ".kmw-keyboard-base_id {}");
      const warnings = renameFilesInVfs(vfs, "base_id", "my_keyboard");
      const out = vfs.get("source/my_keyboard.kps")!.content as string;
      expect(out).toContain("<Name>BASE_ID.css</Name>");
      expect(vfs.get("source/BASE_ID.css")).not.toBeUndefined();
      expect(warnings.some((w) => w.includes("source/BASE_ID.css"))).toBe(true);
    });

    it("warns about each retained base-named member", () => {
      const vfs = fixture();
      const warnings = renameFilesInVfs(vfs, "base_id", "my_keyboard");
      for (const path of [
        "source/base_id-fl.png",
        "source/welcome/base_id.pdf",
        "source/welcome/acute-base_id.png",
        "source/help/base_id-keyboard_keyman.pdf",
        "source/base_id-readme.htm",
      ]) {
        expect(warnings.some((w) => w.includes(path)), path).toBe(true);
      }
      // Renamed files and non-id members produce no retained warning.
      expect(warnings.some((w) => w.includes("base_id.css"))).toBe(false);
      expect(warnings.some((w) => w.includes("Andika"))).toBe(false);
    });

    it("leaves compound <Filename>/<Filepath> in the .kpj untouched", () => {
      const vfs = createVirtualFS();
      vfs.set("source/base_id.kmn", "store(&NAME) 'x'");
      vfs.set("source/base_id-fl.png", new Uint8Array([1]), true);
      vfs.set(
        "base_id.kpj",
        `<KeymanDeveloperProject><Files>` +
          `<File><Filename>base_id.kmn</Filename><Filepath>source\\base_id.kmn</Filepath></File>` +
          `<File><Filename>base_id-fl.png</Filename><Filepath>source\\base_id-fl.png</Filepath></File>` +
          `<File><Filename>base_id.pdf</Filename><Filepath>source\\welcome\\base_id.pdf</Filepath></File>` +
          `</Files></KeymanDeveloperProject>`,
      );
      renameFilesInVfs(vfs, "base_id", "my_keyboard");
      const out = vfs.get("my_keyboard.kpj")!.content as string;
      expect(out).toContain("<Filename>my_keyboard.kmn</Filename>");
      expect(out).toContain("<Filepath>source\\my_keyboard.kmn</Filepath>");
      expect(out).toContain("<Filename>base_id-fl.png</Filename>");
      expect(out).toContain("<Filepath>source\\base_id-fl.png</Filepath>");
      expect(out).toContain("<Filename>base_id.pdf</Filename>");
      expect(out).toContain("<Filepath>source\\welcome\\base_id.pdf</Filepath>");
    });

    it("gates bare <Filename> on its sibling <Filepath> naming a retained file", () => {
      const vfs = createVirtualFS();
      // No source/base_id.css sibling — the only base_id.css is the
      // retained welcome asset, so neither element may be rewritten.
      vfs.set("source/welcome/base_id.css", ".x {}");
      vfs.set(
        "base_id.kpj",
        `<KeymanDeveloperProject><Files>` +
          `<File><Filename>base_id.css</Filename><Filepath>source\\welcome\\base_id.css</Filepath></File>` +
          `</Files></KeymanDeveloperProject>`,
      );
      const warnings = renameFilesInVfs(vfs, "base_id", "my_keyboard");
      const out = vfs.get("my_keyboard.kpj")!.content as string;
      expect(out).toContain("<Filename>base_id.css</Filename>");
      expect(out).toContain("<Filepath>source\\welcome\\base_id.css</Filepath>");
      expect(warnings.some((w) => w.includes("source/welcome/base_id.css"))).toBe(true);
    });

    it("warns about a compound bare <Filename> with no sibling <Filepath>", () => {
      const vfs = createVirtualFS();
      vfs.set("source/base_id-fl.png", new Uint8Array([1]), true);
      vfs.set(
        "base_id.kpj",
        `<KeymanDeveloperProject><Files>` +
          `<File><Filename>base_id-fl.png</Filename></File>` +
          `</Files></KeymanDeveloperProject>`,
      );
      const warnings = renameFilesInVfs(vfs, "base_id", "my_keyboard");
      const out = vfs.get("my_keyboard.kpj")!.content as string;
      expect(out).toContain("<Filename>base_id-fl.png</Filename>");
      expect(warnings.some((w) => w.includes("base_id-fl.png"))).toBe(true);
    });
  });
});
