// Regression (#2974/#2975): loadVfs classified binary members with a regex
// that missed .otf, so fv_hailzaqvla's shared font was UTF-8-decoded,
// corrupted, and kmc-package threw KM_FATAL_KMP_THROWN on it. The staged
// font entry must be byte-identical to the corpus file.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  announceSc004Skip,
  CORPUS,
  loadVfs,
  sc004GatesEnabled,
} from "./sc004Harness.ts";

announceSc004Skip("sc004Harness font staging", (name) =>
  it.skip(name, () => {}),
);

const FONT_KEY = "shared/fonts/noto/Latn/heiltsuk/NotoHeiltsukSans-Regular.otf";

describe("loadVfs — fv_hailzaqvla shared .otf font", () => {
  it.skipIf(!sc004GatesEnabled)(
    "stages the font byte-identical, flagged binary",
    () => {
      const vfs = loadVfs({ id: "fv_hailzaqvla", group: "fv" });
      const entry = vfs.get(FONT_KEY);
      expect(entry, `font staged at ${FONT_KEY}`).toBeDefined();
      expect(entry!.isBinary).toBe(true);
      expect(entry!.content).toBeInstanceOf(Uint8Array);
      expect(
        Buffer.from(entry!.content as Uint8Array).equals(
          readFileSync(join(CORPUS, FONT_KEY)),
        ),
      ).toBe(true);
    },
  );
});
