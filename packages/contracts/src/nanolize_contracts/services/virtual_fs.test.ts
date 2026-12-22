// createVirtualFS (virtualFS.ts): the in-memory VirtualFS that holds a
// keyboard's source files during authoring.
import { describe, expect, it } from "vitest";
import { createVirtualFS } from "../../virtualFS.js";
import type { VirtualFS, VirtualFSEntry } from "../../virtualFS.js";

/** Paths in a fixed order: the order of list() is not part of the interface. */
function sortedPaths(paths: string[]): string[] {
  return [...paths].sort();
}

/** Entries in a fixed order: the order of entries() is not part of the interface. */
function sortedEntries(entries: VirtualFSEntry[]): VirtualFSEntry[] {
  return [...entries].sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
}

function keyboardTree(): VirtualFSEntry[] {
  return [
    { path: "source/tyv.kmn", content: "store(&NAME) 'Tuvan'", isBinary: false },
    { path: "source/tyv.kps", content: "<Package/>", isBinary: false },
    { path: "source/tyv.ico", content: new Uint8Array([0, 0, 1, 0]), isBinary: true },
    { path: "README.md", content: "# Tuvan", isBinary: false },
  ];
}

describe("createVirtualFS — an empty file system", () => {
  it.each([
    { how: "no argument", make: (): VirtualFS => createVirtualFS() },
    { how: "an empty list", make: (): VirtualFS => createVirtualFS([]) },
  ])("holds nothing when made with $how", ({ make }) => {
    const fs = make();

    expect(fs.list()).toEqual([]);
    expect(fs.list("source/")).toEqual([]);
    expect(fs.entries()).toEqual([]);
    expect(fs.entries("source/")).toEqual([]);
    expect(fs.get("source/tyv.kmn")).toBeUndefined();
    expect(fs.delete("source/tyv.kmn")).toBe(false);
  });
});

describe("createVirtualFS — the entries it is given", () => {
  it("returns each given entry by its path", () => {
    const fs = createVirtualFS(keyboardTree());

    expect(fs.get("source/tyv.kmn")).toEqual({
      path: "source/tyv.kmn",
      content: "store(&NAME) 'Tuvan'",
      isBinary: false,
    });
    expect(fs.get("source/tyv.ico")).toEqual({
      path: "source/tyv.ico",
      content: new Uint8Array([0, 0, 1, 0]),
      isBinary: true,
    });
    expect(fs.get("README.md")).toEqual({ path: "README.md", content: "# Tuvan", isBinary: false });
  });

  it("returns undefined for a path it does not hold", () => {
    const fs = createVirtualFS(keyboardTree());

    expect(fs.get("source/missing.kmn")).toBeUndefined();
    // A path is matched whole and exactly: no prefix, no other case.
    expect(fs.get("source/")).toBeUndefined();
    expect(fs.get("source/tyv")).toBeUndefined();
    expect(fs.get("readme.md")).toBeUndefined();
    expect(fs.get("")).toBeUndefined();
  });

  it("lists every path once", () => {
    const fs = createVirtualFS(keyboardTree());

    expect(sortedPaths(fs.list())).toEqual([
      "README.md",
      "source/tyv.ico",
      "source/tyv.kmn",
      "source/tyv.kps",
    ]);
  });

  it("returns every entry from entries()", () => {
    const fs = createVirtualFS(keyboardTree());

    expect(sortedEntries(fs.entries())).toEqual([
      { path: "README.md", content: "# Tuvan", isBinary: false },
      { path: "source/tyv.ico", content: new Uint8Array([0, 0, 1, 0]), isBinary: true },
      { path: "source/tyv.kmn", content: "store(&NAME) 'Tuvan'", isBinary: false },
      { path: "source/tyv.kps", content: "<Package/>", isBinary: false },
    ]);
  });

  it("keeps the last of two given entries with the same path", () => {
    const fs = createVirtualFS([
      { path: "source/a.kmn", content: "first", isBinary: false },
      { path: "source/b.kmn", content: "other", isBinary: false },
      { path: "source/a.kmn", content: "second", isBinary: false },
    ]);

    expect(sortedPaths(fs.list())).toEqual(["source/a.kmn", "source/b.kmn"]);
    expect(fs.get("source/a.kmn")).toEqual({
      path: "source/a.kmn",
      content: "second",
      isBinary: false,
    });
    expect(fs.entries()).toHaveLength(2);
  });

  it("does not follow later changes of the list it was made from", () => {
    const given = keyboardTree();
    const fs = createVirtualFS(given);

    given.push({ path: "HISTORY.md", content: "1.0", isBinary: false });
    given.splice(0, 2);

    expect(fs.get("HISTORY.md")).toBeUndefined();
    expect(fs.list()).toHaveLength(4);
    expect(fs.get("README.md")).toEqual({ path: "README.md", content: "# Tuvan", isBinary: false });
  });
});

describe("createVirtualFS — list and entries by prefix", () => {
  it("lists only the paths that start with the prefix", () => {
    const fs = createVirtualFS(keyboardTree());

    expect(sortedPaths(fs.list("source/"))).toEqual([
      "source/tyv.ico",
      "source/tyv.kmn",
      "source/tyv.kps",
    ]);
    expect(fs.list("README")).toEqual(["README.md"]);
  });

  it("returns only the entries whose path starts with the prefix", () => {
    const fs = createVirtualFS(keyboardTree());

    expect(sortedEntries(fs.entries("source/tyv.k"))).toEqual([
      { path: "source/tyv.kmn", content: "store(&NAME) 'Tuvan'", isBinary: false },
      { path: "source/tyv.kps", content: "<Package/>", isBinary: false },
    ]);
    expect(fs.entries("README")).toEqual([
      { path: "README.md", content: "# Tuvan", isBinary: false },
    ]);
  });

  it("matches a prefix that is a whole path", () => {
    const fs = createVirtualFS(keyboardTree());

    expect(fs.list("source/tyv.kmn")).toEqual(["source/tyv.kmn"]);
    expect(fs.entries("source/tyv.kmn")).toEqual([
      { path: "source/tyv.kmn", content: "store(&NAME) 'Tuvan'", isBinary: false },
    ]);
  });

  it("returns everything for the empty prefix", () => {
    const fs = createVirtualFS(keyboardTree());

    expect(sortedPaths(fs.list(""))).toEqual(sortedPaths(keyboardTree().map((e) => e.path)));
    expect(fs.list("")).toHaveLength(4);
    expect(sortedEntries(fs.entries(""))).toEqual(sortedEntries(keyboardTree()));
    expect(fs.entries("")).toHaveLength(4);
  });

  it("returns nothing for a prefix no path starts with", () => {
    const fs = createVirtualFS(keyboardTree());

    expect(fs.list("build/")).toEqual([]);
    expect(fs.entries("build/")).toEqual([]);
    // Longer than the path it begins like.
    expect(fs.list("README.md.bak")).toEqual([]);
    // A prefix is compared from the start of the path, not found inside it.
    expect(fs.list("tyv")).toEqual([]);
    expect(fs.entries("tyv")).toEqual([]);
    // And case matters.
    expect(fs.list("SOURCE/")).toEqual([]);
  });

  it("compares the prefix as text, not folder by folder", () => {
    const fs = createVirtualFS([
      { path: "source/a.kmn", content: "a", isBinary: false },
      { path: "source/ab.kmn", content: "ab", isBinary: false },
      { path: "source2/a.kmn", content: "a2", isBinary: false },
    ]);

    expect(sortedPaths(fs.list("source"))).toEqual([
      "source/a.kmn",
      "source/ab.kmn",
      "source2/a.kmn",
    ]);
    expect(sortedPaths(fs.list("source/a"))).toEqual(["source/a.kmn", "source/ab.kmn"]);
    expect(sortedPaths(fs.entries("source/a").map((e) => e.path))).toEqual([
      "source/a.kmn",
      "source/ab.kmn",
    ]);
  });
});

describe("createVirtualFS — set", () => {
  it("adds a new entry, returns undefined and stores text as not binary", () => {
    const fs = createVirtualFS();

    const previous = fs.set("source/tyv.kmn", "c Tuvan");

    expect(previous).toBeUndefined();
    expect(fs.get("source/tyv.kmn")).toEqual({
      path: "source/tyv.kmn",
      content: "c Tuvan",
      isBinary: false,
    });
    expect(fs.list()).toEqual(["source/tyv.kmn"]);
    expect(fs.entries()).toEqual([
      { path: "source/tyv.kmn", content: "c Tuvan", isBinary: false },
    ]);
  });

  it("stores the binary flag it is given", () => {
    const fs = createVirtualFS();

    fs.set("source/tyv.ico", new Uint8Array([1, 2, 3]), true);
    fs.set("source/tyv.kvks", "<visualkeyboard/>", false);

    expect(fs.get("source/tyv.ico")).toEqual({
      path: "source/tyv.ico",
      content: new Uint8Array([1, 2, 3]),
      isBinary: true,
    });
    expect(fs.get("source/tyv.kvks")).toEqual({
      path: "source/tyv.kvks",
      content: "<visualkeyboard/>",
      isBinary: false,
    });
  });

  it("does not derive the binary flag from the content", () => {
    const fs = createVirtualFS();

    fs.set("bytes.bin", new Uint8Array([9]));
    fs.set("text.bin", "text", true);

    expect(fs.get("bytes.bin")).toEqual({
      path: "bytes.bin",
      content: new Uint8Array([9]),
      isBinary: false,
    });
    expect(fs.get("text.bin")).toEqual({ path: "text.bin", content: "text", isBinary: true });
  });

  it("overwrites an entry and returns the one that was there", () => {
    const fs = createVirtualFS(keyboardTree());

    const previous = fs.set("README.md", "# Tuvan keyboard");

    expect(previous).toEqual({ path: "README.md", content: "# Tuvan", isBinary: false });
    expect(fs.get("README.md")).toEqual({
      path: "README.md",
      content: "# Tuvan keyboard",
      isBinary: false,
    });
    // Overwriting adds no second path.
    expect(fs.list()).toHaveLength(4);
    expect(fs.list("README")).toEqual(["README.md"]);
  });

  it("returns on each overwrite the entry of the write before", () => {
    const fs = createVirtualFS();

    const first = fs.set("notes.txt", "one");
    const second = fs.set("notes.txt", "two");
    const third = fs.set("notes.txt", new Uint8Array([3]), true);
    const fourth = fs.set("notes.txt", "four");

    expect(first).toBeUndefined();
    expect(second).toEqual({ path: "notes.txt", content: "one", isBinary: false });
    expect(third).toEqual({ path: "notes.txt", content: "two", isBinary: false });
    expect(fourth).toEqual({ path: "notes.txt", content: new Uint8Array([3]), isBinary: true });
    // The flag is the one of the last write, where it was left out.
    expect(fs.get("notes.txt")).toEqual({ path: "notes.txt", content: "four", isBinary: false });
    expect(fs.list()).toEqual(["notes.txt"]);
  });

  it("stores empty content", () => {
    const fs = createVirtualFS();

    fs.set("empty.txt", "");
    fs.set("empty.bin", new Uint8Array(0), true);

    expect(fs.get("empty.txt")).toEqual({ path: "empty.txt", content: "", isBinary: false });
    expect(fs.get("empty.bin")).toEqual({
      path: "empty.bin",
      content: new Uint8Array(0),
      isBinary: true,
    });
    expect(sortedPaths(fs.list())).toEqual(["empty.bin", "empty.txt"]);
  });

  it("shows a new entry in list and entries under its prefix", () => {
    const fs = createVirtualFS(keyboardTree());

    fs.set("source/help/tyv.php", "<?php ?>");

    expect(fs.list("source/help/")).toEqual(["source/help/tyv.php"]);
    expect(fs.entries("source/help/")).toEqual([
      { path: "source/help/tyv.php", content: "<?php ?>", isBinary: false },
    ]);
    expect(fs.list("source/")).toHaveLength(4);
    expect(fs.list()).toHaveLength(5);
  });
});

describe("createVirtualFS — delete", () => {
  it("removes an entry and says whether there was one", () => {
    const fs = createVirtualFS(keyboardTree());

    expect(fs.delete("source/tyv.kps")).toBe(true);

    expect(fs.get("source/tyv.kps")).toBeUndefined();
    expect(sortedPaths(fs.list())).toEqual(["README.md", "source/tyv.ico", "source/tyv.kmn"]);
    expect(sortedPaths(fs.entries().map((e) => e.path))).toEqual([
      "README.md",
      "source/tyv.ico",
      "source/tyv.kmn",
    ]);
    // A second delete of the same path finds nothing.
    expect(fs.delete("source/tyv.kps")).toBe(false);
    expect(fs.list()).toHaveLength(3);
  });

  it("returns false for a path it never held and removes nothing", () => {
    const fs = createVirtualFS(keyboardTree());

    expect(fs.delete("source/missing.kmn")).toBe(false);
    // A prefix of held paths is not a path.
    expect(fs.delete("source/")).toBe(false);

    expect(fs.list()).toHaveLength(4);
  });

  it("treats a path set again after a delete as new", () => {
    const fs = createVirtualFS();

    fs.set("LICENSE.md", "MIT");
    expect(fs.delete("LICENSE.md")).toBe(true);
    const previous = fs.set("LICENSE.md", "MIT, again");

    expect(previous).toBeUndefined();
    expect(fs.get("LICENSE.md")).toEqual({
      path: "LICENSE.md",
      content: "MIT, again",
      isBinary: false,
    });
    expect(fs.list()).toEqual(["LICENSE.md"]);
    expect(fs.delete("LICENSE.md")).toBe(true);
    expect(fs.list()).toEqual([]);
    expect(fs.entries()).toEqual([]);
  });

  it("can be emptied entry by entry", () => {
    const fs = createVirtualFS(keyboardTree());

    const paths = fs.list();
    expect(paths).toHaveLength(4);
    for (const path of paths) {
      expect(fs.delete(path)).toBe(true);
    }

    expect(fs.list()).toEqual([]);
    expect(fs.entries()).toEqual([]);
    expect(fs.get("README.md")).toBeUndefined();
  });
});

describe("createVirtualFS — what callers get back", () => {
  it("is not changed by changes of a returned list", () => {
    const fs = createVirtualFS(keyboardTree());

    const paths = fs.list();
    paths.push("made/up.txt");
    paths.splice(0, 2);
    const entries = fs.entries();
    entries.splice(0);

    expect(fs.list()).toHaveLength(4);
    expect(fs.entries()).toHaveLength(4);
    expect(fs.get("made/up.txt")).toBeUndefined();
  });

  it("returns lists that show the state at the time of the call", () => {
    const fs = createVirtualFS();
    fs.set("a.txt", "a");

    const before = fs.list();
    const entriesBefore = fs.entries();
    fs.set("b.txt", "b");
    fs.delete("a.txt");

    expect(before).toEqual(["a.txt"]);
    expect(entriesBefore).toEqual([{ path: "a.txt", content: "a", isBinary: false }]);
    expect(fs.list()).toEqual(["b.txt"]);
    expect(fs.entries()).toEqual([{ path: "b.txt", content: "b", isBinary: false }]);
  });

  it("keeps two file systems apart", () => {
    const one = createVirtualFS(keyboardTree());
    const two = createVirtualFS(keyboardTree());

    one.set("only/one.txt", "1");
    one.delete("README.md");
    two.set("source/tyv.kmn", "c changed in two");

    expect(one.get("only/one.txt")).toEqual({
      path: "only/one.txt",
      content: "1",
      isBinary: false,
    });
    expect(two.get("only/one.txt")).toBeUndefined();
    expect(one.get("README.md")).toBeUndefined();
    expect(two.get("README.md")).toEqual({ path: "README.md", content: "# Tuvan", isBinary: false });
    expect(one.get("source/tyv.kmn")).toEqual({
      path: "source/tyv.kmn",
      content: "store(&NAME) 'Tuvan'",
      isBinary: false,
    });
    expect(two.get("source/tyv.kmn")).toEqual({
      path: "source/tyv.kmn",
      content: "c changed in two",
      isBinary: false,
    });
  });
});
