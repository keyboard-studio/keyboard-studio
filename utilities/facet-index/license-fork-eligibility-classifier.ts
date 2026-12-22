// License-fork-eligibility classifier (spec 043 US3, T048) — declared-metadata
// proprietary-restricted, unspecified} (FR-030). Derived by matching the base's
// (research Decision 7, SC-004).
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { KeyboardIR } from "@keyboard-studio/contracts";
import { readKpsPackage } from "./kps-reader.js";
import type { Categorization, FacetDefinition } from "./types.js";
import type { ScannedKeyboard } from "./scan.js";

// data/known-licenses.json: a license matches when its text contains one of `match`, ignoring case.
let licenses: { id: string; category: string; match: string[] }[] | undefined;

export function classifyLicenseForkEligibility(ir: KeyboardIR, def: FacetDefinition): Categorization | null {
  void ir;
  void def;
  return null;
}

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
