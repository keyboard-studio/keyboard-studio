// Target/device-mix classifier (spec 037 US3, T022) — declared-metadata
// archetype. Emits the device-class set {desktop, touch, web} a keyboard
// supports, from declared targets UNIONED with touch-layout artifact presence.
//
// Sources, in ascending fidelity:
//   1. `.kps <Targets>` — enum-validated platform list (windows/macosx/linux/
//      web/mobile/tablet). Absent => default `windows` (desktop), FR-014 AC2.
//   2. `.kmn &TARGETS`   — raw platform list; the `any` sentinel expands to all
//      device classes (research D8), not a literal.
//   3. touch-layout artifact — a `.keyman-touch-layout` sibling. Its PRESENCE
//      adds `touch` even when no declaration names a touch platform. Artifact
//      outranks declaration (FR-014 AC1); the mismatch is flagged in `notes`.
//
// There is no content-derived tier — none of this is in the parsed rule IR — so
// `classifyTargetMix` (the content-tier entry point) always returns null and the
// build routes every keyboard through `targetMixFallback`, which reads the
// scanned source bytes directly. `provenanceTier` is `declared-metadata` when
// any declaration/artifact is present, else `default-fallback` (defaulted to
// desktop), so the defaulting is always auditable.
import type { KeyboardIR } from "@keyboard-studio/contracts";
import { parseKps } from "../../packages/engine/src/start-browser/kps-parser.js";
import { findTouchLayoutSource } from "./touch-layout.js";
import type { Categorization, FacetDefinition } from "./types.js";
import type { ScannedKeyboard } from "./scan.js";

// Map each device class to the Keyman platform targets that imply it.
const DEVICE_CLASS_TARGETS = {
  desktop: ["windows", "macosx", "linux", "desktop"],
  touch: ["mobile", "tablet", "iphone", "ipad", "androidphone", "androidtablet"],
  web: ["web"],
};
const DEVICE_CLASSES = Object.keys(DEVICE_CLASS_TARGETS) as (keyof typeof DEVICE_CLASS_TARGETS)[];

/**
 * Content tier for target-mix is intentionally empty: device targets are
 * declared metadata + artifact presence, none of which lives in the parsed rule
 * IR. Always returns null so the build routes to `targetMixFallback`.
 */
export function classifyTargetMix(ir: KeyboardIR, def: FacetDefinition): Categorization | null {
  void ir;
  void def;
  return null;
}

/**
 * Target/device-mix categorization from declared metadata + artifact presence.
 * Always returns a valid record (never null / never throws): the worst case is
 * the desktop default at the `default-fallback` tier.
 */
export function targetMixFallback(kb: ScannedKeyboard, def: FacetDefinition): Categorization {
  void def;
  const kpsXml = kb.sources.find((s) => s.path === kb.kpsPath)?.bytes.toString("utf8") ?? "";
  // `<Targets>` presence: parseKps defaults an ABSENT <Targets> to ["windows"],
  // so "was it declared?" cannot be read from the parsed list; detect the raw
  // element to keep declared-windows distinct from defaulted-windows.
  //
  // Use the SAME regex parseKps extracts with (kps-parser.ts) so "declared" is
  // exactly "parseKps parsed a non-default value" — a looser detector (e.g.
  // attribute- or case-tolerant) would flag `declared-metadata` while parseKps
  // returned nothing, silently under-reporting device classes (km-keyman review).
  const kpsDeclares = /<Targets\s*>([^<]+)<\/Targets>/.test(kpsXml);
  const kpsTargets: string[] = kpsXml ? parseKps(kpsXml).targets : [];

  // `.kmn &TARGETS`: raw platform list read from the header (before `begin`).
  const kmn = kb.kmnText ?? "";
  const header = kmn.slice(0, /^\s*begin\s/im.exec(kmn)?.index);
  const store = /store\s*\(\s*&TARGETS\s*\)\s*(?:'([^']*)'|"([^"]*)")/i.exec(header);
  const kmnRaw = (store?.[1] ?? store?.[2])?.trim();
  const kmnTargets = kmnRaw?.split(/\s+/).filter(Boolean) ?? [];

  // `any` in &TARGETS expands to every device class (research D8).
  const targets = [...(kpsDeclares ? kpsTargets : []), ...kmnTargets].map((t) => t.toLowerCase());
  const declared = DEVICE_CLASSES.filter(
    (device) =>
      kmnTargets.some((t) => t.toLowerCase() === "any") || targets.some((t) => DEVICE_CLASS_TARGETS[device].includes(t)),
  );
  // Touch-layout artifact presence: a `.keyman-touch-layout` sibling collected by
  // the scanner. Its presence is the highest-fidelity signal for `touch`; artifact
  // outranks declaration. Reuse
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
    analyzedCoverage: 1, // declared metadata is read in full; there is nothing opaque to miss
    analysisOutcome: "fully",
    ...(notes.length > 0 ? { notes: notes.join("; ") } : {}),
  };
}
