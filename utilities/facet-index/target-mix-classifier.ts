// Target/device-mix classifier (spec 037 US3, T022) — declared-metadata
// web/mobile/tablet). Absent ⇒ default `windows` (desktop), FR-014 AC2.
// device classes (research D8), not a literal.
// outranks declaration (FR-014 AC1); the mismatch is flagged in `notes`.
import type { KeyboardIR } from "@keyboard-studio/contracts";
import { parseKps } from "../../packages/engine/src/start-browser/kps-parser.js";
import { findTouchLayoutSource } from "./touch-layout.js";
import type { Categorization, FacetDefinition } from "./types.js";
import type { ScannedKeyboard } from "./scan.js";

const DEVICE_CLASS_TARGETS = {
  desktop: ["windows", "macosx", "linux", "desktop"],
  touch: ["mobile", "tablet", "iphone", "ipad", "androidphone", "androidtablet"],
  web: ["web"],
};
const DEVICE_CLASSES = Object.keys(DEVICE_CLASS_TARGETS) as (keyof typeof DEVICE_CLASS_TARGETS)[];

export function classifyTargetMix(ir: KeyboardIR, def: FacetDefinition): Categorization | null {
  void ir;
  void def;
  return null;
}

export function targetMixFallback(kb: ScannedKeyboard, def: FacetDefinition): Categorization {
  void def;
  const kpsXml = kb.sources.find((s) => s.path === kb.kpsPath)?.bytes.toString("utf8") ?? "";
  const kpsDeclares = /<Targets\s*>([^<]+)<\/Targets>/.test(kpsXml);
  const kpsTargets: string[] = kpsXml ? parseKps(kpsXml).targets : [];

  const kmn = kb.kmnText ?? "";
  const header = kmn.slice(0, /^\s*begin\s/im.exec(kmn)?.index);
  const store = /store\s*\(\s*&TARGETS\s*\)\s*(?:'([^']*)'|"([^"]*)")/i.exec(header);
  const kmnRaw = (store?.[1] ?? store?.[2])?.trim();
  const kmnTargets = kmnRaw?.split(/\s+/).filter(Boolean) ?? [];

  const targets = [...(kpsDeclares ? kpsTargets : []), ...kmnTargets].map((t) => t.toLowerCase());
  const declared = DEVICE_CLASSES.filter(
    (device) =>
      kmnTargets.some((t) => t.toLowerCase() === "any") || targets.some((t) => DEVICE_CLASS_TARGETS[device].includes(t)),
  );
  // the shared detector so the sibling-path regex has one home (spec 041).
  const touchArtifact = findTouchLayoutSource(kb) !== null;
  const mismatch = touchArtifact && !declared.includes("touch");
  // Default: no declaration and no artifact ⇒ desktop (windows), FR-014 AC2.
  const defaulted = declared.length === 0 && !touchArtifact;
  const value = [...declared, ...(mismatch ? ["touch"] : []), ...(defaulted ? ["desktop"] : [])].sort();

  // Declaration/artifact mismatch flag (FR-014 AC1).
  const notes = [
    ...(mismatch ? ["touch-layout artifact present but touch not declared (artifact outranks declaration)"] : []),
    ...(defaulted ? ["no <Targets>/&TARGETS declaration; defaulted to desktop (windows)"] : []),
  ];
  const sources = [
    ...(kpsDeclares ? [`kps:[${kpsTargets.join(",")}]`] : []),
    ...(kmnRaw !== undefined ? [`kmn:[${kmnRaw}]`] : []),
    ...(touchArtifact ? ["artifact:touch-layout"] : []),
  ];
  if (sources.length > 0) notes.push(`sources: ${sources.join(" ")}`);
  return {
    value,
    confidence: null,
    confidenceClass: mismatch ? "mixed" : "confident",
    provenanceTier: defaulted ? "default-fallback" : "declared-metadata",
    evidenceSize: value.length,
    analyzedCoverage: 1,
    analysisOutcome: "fully",
    ...(notes.length > 0 ? { notes: notes.join("; ") } : {}),
  };
}
