// Shape of the engine package's public barrel: `src/index.ts` is only comments
// and one `export * from "./<area>/public.js";` line per area. Each area's
// `public.ts` is where its public names are listed, so adding a public name
// edits that file instead of a single shared barrel every feature conflicts on.

import { describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const SRC_DIR = dirname(fileURLToPath(import.meta.url));
const AREA_EXPORT = /^export \* from "\.\/([a-z0-9-]+)\/public\.js";$/;

function codeLines(source: string): string[] {
  // Strip block comments, then drop blank lines and `//` comment lines.
  return source
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line !== "" && !line.startsWith("//"));
}

describe("engine public barrel shape", () => {
  const lines = codeLines(readFileSync(resolve(SRC_DIR, "index.ts"), "utf8"));

  it("index.ts contains only comments and per-area `export * from ./<area>/public.js` lines", () => {
    const offenders = lines.filter((line) => !AREA_EXPORT.test(line));
    expect(offenders).toEqual([]);
  });

  it("every area line points at an existing public.ts, once, in sorted order", () => {
    const areas = lines.map((line) => AREA_EXPORT.exec(line)?.[1] ?? "");
    expect(new Set(areas).size).toBe(areas.length);
    expect(areas).toEqual([...areas].sort());
    for (const area of areas) {
      expect(existsSync(resolve(SRC_DIR, area, "public.ts")), `${area}/public.ts`).toBe(true);
    }
  });
});
