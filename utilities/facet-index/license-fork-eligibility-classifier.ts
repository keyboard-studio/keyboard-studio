/**
 * License-fork-eligibility classifier (spec 043 US3, T048) — declared-metadata
 * archetype.
 *
 * Whether the base's license permits forking-and-adapting: {permissive, copyleft,
 * proprietary-restricted, unspecified} (FR-030). Derived by matching the base's
 * LICENSE file text (collected into `kb.sources` by scan.ts via the `.kps`
 * `<LicenseFile>`) against the pinned `data/known-licenses.json` header-signature
 * table. No match — or no readable license — yields the honest `unspecified`
 * sentinel: license identity is NEVER inferred from author/copyright/vendor
 * (research Decision 7, SC-004).
 *
 * Like `font-dependency`, the deciding signal is package metadata (a file), not
 * rule IR, so `classify` returns null and the build routes every base through
 * `licenseForkEligibilityFallback`.
 */

import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { KeyboardIR } from "@keyboard-studio/contracts";
import { readKpsPackage } from "./kps-reader.js";
import type { Categorization, FacetDefinition } from "./types.js";
import type { ScannedKeyboard } from "./scan.js";

// data/known-licenses.json: a license matches when its text contains one of `match`, ignoring case.
let licenses: { id: string; category: string; match: string[] }[] | undefined;

/** Content tier is intentionally empty — the deciding signal is a package file. */
export function classifyLicenseForkEligibility(ir: KeyboardIR, def: FacetDefinition): Categorization | null {
  void ir;
  void def;
  return null;
}

/**
 * License categorization. Always returns a valid record (never null / never
 * throws): a base whose LICENSE text matches a known signature reads its category
 * at the `declared-metadata` tier; an unreadable/unrecognized license reads
 * `unspecified` — at `declared-metadata` when a `.kps` was present (the absence of
 * a recognizable license is a real reading), else `default-fallback`.
 */
export function licenseForkEligibilityFallback(kb: ScannedKeyboard, def: FacetDefinition): Categorization {
  void def;
  const { present, licenseText, hasLicenseFile } = readKpsPackage(kb);
  const upper = licenseText?.toUpperCase();
  if (upper) {
    licenses ??= JSON.parse(
      readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), "data/known-licenses.json"), "utf8"),
    ).licenses;
  }
  const matched = upper ? licenses!.find((entry) => entry.match.some((sig) => upper.includes(sig.toUpperCase()))) : undefined;
  return {
    value: matched ? matched.category : "unspecified",
    confidence: null,
    confidenceClass: matched ? "confident" : "undetermined",
    provenanceTier: present ? "declared-metadata" : "default-fallback",
    evidenceSize: matched ? 1 : 0,
    analyzedCoverage: 1,
    analysisOutcome: present ? "fully" : "fallback-only",
    notes: matched
      ? `LICENSE matches ${matched.id} → ${matched.category}`
      : licenseText
        ? "LICENSE present but matches no known signature; unspecified (never inferred)"
        : hasLicenseFile
          ? "a license file is declared but its text was not collected; unspecified"
          : present
            ? "no license file; unspecified (never inferred from author/copyright)"
            : "no readable .kps; unspecified",
  };
}
