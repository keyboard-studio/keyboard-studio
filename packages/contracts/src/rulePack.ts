// Rule pack contract: spec 082 Track B (rule builder), FR-005..FR-010.
// A RulePack is a curated, script-keyed set of Behaviour records plus demo pairs and provenance.
// Packs are Behaviour records, never raw `.kmn` snippets (FR-005): `parameters` is structured data,
// and the compiled rule texts are kept for auditability only.
// `ownedByBehaviour` on the KeyboardIR is stamped by rule-pack install per 082 FR-015; the pack
// keeps its own versioned JSON schema because it is the portable artifact. The kind set is closed:
// no new kind without a spec amendment.
// Versioning: bump `packVersion` (and add a migration) on an incompatible schema change; readers
// reject unknown versions.

import { z } from "zod";
import type { AssignableTo, DeepStripUndefined, Expect } from "./utils/schemaGuards";

export const PACK_VERSION = "1.0" as const;

/** Closed set of behaviour kinds (spec 076's 7 kinds + `authored`). */
export const BehaviourKinds = [
  "swallowUndefined",
  "markOnNonBase",
  "block",
  "replace",
  "canonicalOrder",
  "reorderTable",
  "contextOutput",
  "authored",
] as const;

export const BehaviourKindSchema = z.enum(BehaviourKinds);

export type BehaviourKind = z.infer<typeof BehaviourKindSchema>;

/** A canned before/after demo pair (spec 082 FR-007, FR-010); the pack gallery runs every pair green before "accept" enables. */
export interface DemoPair {
  /** Prose a non-programmer can read, not keystroke codes. */
  input: string;
  /** Code points as text. */
  expectedOutput: string;
  note?: string;
  /** Recorded from the Track A demo pane, hence proven. Absent ("1.0" packs before the flag) means unverified. */
  verified?: boolean;
}

export const DemoPairSchema = z.object({
  input: z.string().min(1, "demo pair input description must not be empty"),
  expectedOutput: z.string().min(1, "demo pair expected output must not be empty"),
  note: z.string().optional(),
  verified: z.boolean().optional(),
});

/** Per-idiom provenance (spec 082 FR-006), wired to the facet index's `license-fork-eligibility` at install time. */
export interface BehaviourProvenance {
  sourceKeyboardId: string;
  /** The `&NAME` store. */
  sourceKeyboardName: string;
  /** The `&COPYRIGHT` store. */
  copyright: string;
  /** e.g. "MIT"; say so explicitly when it cannot be confirmed. */
  license: string;
  corpusCommit?: string;
  /** The `&KEYBOARDVERSION` store. */
  sourceKeyboardVersion?: string;
}

function required(message: string) {
  return z.string().min(1, message);
}

export const BehaviourProvenanceSchema = z.object({
  sourceKeyboardId: required("provenance.sourceKeyboardId is required (FR-006)"),
  sourceKeyboardName: required("provenance.sourceKeyboardName is required (FR-006)"),
  copyright: required("provenance.copyright is required (FR-006)"),
  license: required("provenance.license is required (FR-006)"),
  corpusCommit: z.string().optional(),
  sourceKeyboardVersion: z.string().optional(),
});

// Lowercased parameter keys that hold a raw KMN snippet, which FR-005 forbids.
const RAW_KMN_PARAMETER_KEYS = new Set(["kmn", "kmntext", "rawkmn", "rawtext", "snippet", "kmnsnippet"]);

/**
 * Reserved, optional parameter keys of family-aware exporters (spec 082 FR-018): the source rule
 * family's id and name. Inert plain data to readers that predate families.
 */
export const FAMILY_ID_PARAMETER_KEY = "familyId";
export const FAMILY_NAME_PARAMETER_KEY = "familyName";

export interface BehaviourRecord {
  kind: BehaviourKind;
  id: string;
  /** Non-empty structured data, never a raw KMN snippet under a text key (FR-005). May carry the family keys (spec 082 FR-018). */
  parameters: Record<string, unknown>;
  /** Per-idiom provenance (FR-006). */
  provenance: BehaviourProvenance;
  /** Compiled KMN rule texts, for auditability only. */
  rules: string[];
  /** At least one (FR-007, FR-010). */
  demoPairs: DemoPair[];
}

export const BehaviourRecordSchema = z.object({
  kind: BehaviourKindSchema,
  id: required("behaviour id must not be empty").regex(
    /^[a-z0-9][a-z0-9_]*$/,
    "behaviour id must be stable snake_case (lowercase letters, digits, underscores)",
  ),
  parameters: z
    .record(z.string(), z.unknown())
    .refine(
      (parameters) => Object.keys(parameters).length > 0,
      "parameters must carry structured data, not just KMN text (FR-005): object is empty",
    )
    .superRefine((parameters, ctx) => {
      for (const key of Object.keys(parameters))
        if (RAW_KMN_PARAMETER_KEYS.has(key.toLowerCase()))
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: `parameters must be structured data, not raw KMN text (FR-005): key "${key}" is not allowed`,
          });
    }),
  provenance: BehaviourProvenanceSchema,
  rules: z
    .array(required("rule text must not be empty"))
    .min(1, "behaviour must carry at least one compiled rule text"),
  demoPairs: z
    .array(DemoPairSchema)
    .min(1, "behaviour must carry at least one canned demo pair (FR-007)"),
});

/** The export product of the rule builder (spec 082 FR-007). */
export interface RulePack {
  packVersion: typeof PACK_VERSION;
  id: string;
  name: string;
  description: string;
  scriptKey: string;
  behaviours: BehaviourRecord[];
}

export const RulePackSchema = z.object({
  packVersion: z.literal(PACK_VERSION, `packVersion must be "${PACK_VERSION}"`),
  id: required("pack id must not be empty").regex(
    /^[a-z0-9][a-z0-9-]*$/,
    "pack id must be stable kebab-case (lowercase letters, digits, hyphens)",
  ),
  name: required("pack name must not be empty"),
  description: required("pack description must not be empty"),
  scriptKey: required("pack scriptKey must not be empty"),
  behaviours: z.array(BehaviourRecordSchema).min(1, "pack must contain at least one behaviour"),
});

export interface RulePackIssue {
  /** Dotted, e.g. "behaviours.0.provenance.license"; "" for the root. */
  path: string;
  message: string;
  code: string;
}

export type ValidateRulePackResult =
  | { ok: true; pack: RulePack }
  | { ok: false; issues: RulePackIssue[] };

// Value-level twin of DeepStripUndefined: bridges zod's `.optional()` to `?:` on the parsed data,
// so the validated pack satisfies the interfaces without a cast.
function dropUndefinedDeep<T>(value: T): DeepStripUndefined<T> {
  let out: unknown = value;
  if (Array.isArray(value)) out = value.map((item) => dropUndefinedDeep(item));
  else if (typeof value === "object" && value !== null)
    out = Object.fromEntries(
      Object.entries(value)
        .filter(([, entry]) => entry !== undefined)
        .map(([key, entry]) => [key, dropUndefinedDeep(entry)]),
    );
  return out as DeepStripUndefined<T>;
}

/** Never throws: the zod-normalised pack (unknown keys and undefineds dropped), or one issue per failed constraint. */
export function validateRulePack(data: unknown): ValidateRulePackResult {
  const parsed = RulePackSchema.safeParse(data);
  if (parsed.success) return { ok: true, pack: dropUndefinedDeep(parsed.data) };
  const issues = parsed.error.issues.map(({ path, message, code }) => ({
    path: path.map(String).join("."),
    message,
    code: String(code),
  }));
  return { ok: false, issues };
}

// Compile-time drift guards: each schema's inferred type must stay assignable to the hand-written
// interface it mirrors (same pattern as schemas.ts). A field added, removed or retyped on one side
// only resolves the alias to Expect<false> and fails the build. The declaration is the assertion.
type _PackGuard = Expect<AssignableTo<z.infer<typeof RulePackSchema>, RulePack>>;
type _BehaviourGuard = Expect<AssignableTo<z.infer<typeof BehaviourRecordSchema>, BehaviourRecord>>;
type _ProvenanceGuard = Expect<AssignableTo<z.infer<typeof BehaviourProvenanceSchema>, BehaviourProvenance>>;
type _DemoPairGuard = Expect<AssignableTo<z.infer<typeof DemoPairSchema>, DemoPair>>;
