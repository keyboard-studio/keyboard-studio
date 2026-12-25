// Facet-definition loader + validator (spec 070 T024; US2 acceptance 3).
//
// Reads every `content/keyboard-facets/*.yaml` definition and validates each
// against contracts/facet-definition.schema.md before the build reads it, so a
// malformed definition fails the build loud rather than shipping a broken shape.
//
// Checks implemented here (the definition-shape gate the build depends on):
// - shape: the JSON-Schema required fields + types + `id` pattern.
// - C1 id↔path:   `id` matches the filename stem.
// - C2 uniqueness: no duplicate `id` across the directory.
// - C3 limits↔valueType: enum/set/histogram ⇒ `limits.values` present + non-empty;
//                        scalar ⇒ `limits.domain` present.
//
// C4 (feedsSessionFacets resolve to real content/facets ids) and C5 (self-check)
// are the repo-lint's job (T032) — they cross-reference the wider catalog and are
// reimplemented there in the `facet-lint` JS style. This module is the build-time
// subset the orchestrator needs to load defs safely.

import { existsSync, readFileSync, readdirSync } from "node:fs";
import { basename, join } from "node:path";
import { parse as parseYaml } from "yaml";
import type { FacetDefinition } from "./types.js";

// Shape vocab from contracts/facet-definition.schema.md.
const VALUE_TYPES = ["enum", "set", "scalar", "histogram"];
const ARCHETYPES = ["character-content", "rule-structure", "declared-metadata"];

const isMapping = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === "object" && !Array.isArray(v);
const isText = (v: unknown): boolean => typeof v === "string" && v.trim().length > 0;
const isList = (v: unknown, type: string, min: number): boolean =>
  Array.isArray(v) && v.length >= min && v.every((x) => typeof x === type);

/**
 * Validate one parsed definition's shape (JSON-Schema required fields/types +
 * C3 limits↔valueType). Returns an array of human-readable problem strings;
 * empty means the definition is shape-valid. C1/C2 are path/cross-file checks
 * done by the loader, not here.
 */
export function validateFacetDefinition(rec: unknown): string[] {
  if (!isMapping(rec)) return ["definition is not a YAML mapping"];
  const problems: string[] = [];
  const need = (field: string, ok: boolean, why: string): void => {
    if (!ok) problems.push(`${field}: ${why}`);
  };
  const text = (field: string, v: unknown) => need(field, isText(v), "required non-empty string");
  const { limits, derivation, valueType } = rec;

  need("id", typeof rec.id === "string" && /^[a-z][a-z0-9-]*$/.test(rec.id), "must match ^[a-z][a-z0-9-]*$");
  text("title", rec.title);
  text("description", rec.description);
  need("valueType", VALUE_TYPES.includes(valueType as string), `must be one of ${VALUE_TYPES.join("|")}`);

  // limits shape + C3 limits↔valueType.
  if (!isMapping(limits)) {
    need("limits", false, "required mapping");
  } else {
    const { values, domain, open } = limits;
    const isPair = Array.isArray(domain) && domain.length === 2;
    if (values !== undefined) need("limits.values", isList(values, "string", 1), "must be a non-empty array of strings");
    if (domain !== undefined) need("limits.domain", isPair && isList(domain, "number", 2), "must be a [min, max] number pair");
    if (open !== undefined) need("limits.open", typeof open === "boolean", "must be a boolean");
    // C3: the value domain a facet's type demands must actually be stated.
    if (valueType === "scalar") {
      need("limits.domain", isPair, "is required when valueType is scalar (C3)");
    } else if (VALUE_TYPES.includes(valueType as string)) {
      need("limits.values", Array.isArray(values) && values.length >= 1, `is required (non-empty) when valueType is ${valueType} (C3)`);
    }
  }

  text("likelihoodSemantics", rec.likelihoodSemantics);
  if (!isMapping(derivation)) {
    need("derivation", false, "required mapping");
  } else {
    need("derivation.archetype", ARCHETYPES.includes(derivation.archetype as string), `must be one of ${ARCHETYPES.join("|")}`);
    text("derivation.classifierId", derivation.classifierId);
    need("derivation.fallbackChain", isList(derivation.fallbackChain, "string", 1), "must be a non-empty array of strings");
  }
  need("feedsSessionFacets", isList(rec.feedsSessionFacets, "string", 0), "must be an array of strings");
  need("schemaVersion", Number.isInteger(rec.schemaVersion) && (rec.schemaVersion as number) >= 1, "must be an integer >= 1");
  return problems;
}

/**
 * Load + validate every `content/keyboard-facets/*.yaml`, sorted by id. Throws
 * (fail loud, US2 acceptance 3) on any shape/C1/C2/C3 violation, aggregating all
 * problems into one message so a caller sees every fault at once. Returns [] when
 * the directory does not exist (no facets defined yet).
 */
export function loadFacetDefs(dir: string): FacetDefinition[] {
  if (!existsSync(dir)) return [];
  const problems: string[] = [];
  const fileOfId = new Map<string, string>();
  const defs: FacetDefinition[] = [];
  for (const file of readdirSync(dir).filter((f) => f.endsWith(".yaml")).sort()) {
    const stem = basename(file, ".yaml");
    let rec: unknown;
    try {
      rec = parseYaml(readFileSync(join(dir, file), "utf8"));
    } catch (err) {
      problems.push(`${file}: YAML parse error: ${err instanceof Error ? err.message : String(err)}`);
      continue;
    }
    problems.push(...validateFacetDefinition(rec).map((p) => `${file}: ${p}`));
    const id = (rec as { id?: unknown })?.id;
    if (typeof id !== "string") continue;
    // C1 id↔path.
    if (id !== stem) problems.push(`${file}: id '${id}' does not match filename stem '${stem}' (C1)`);
    // C2 uniqueness.
    if (fileOfId.has(id)) problems.push(`${file}: duplicate facet id '${id}' (also in ${fileOfId.get(id)}) (C2)`);
    else fileOfId.set(id, file);
    defs.push(rec as FacetDefinition);
  }
  if (problems.length > 0) {
    throw new Error(`facet-index build: ${problems.length} facet-definition problem(s) in ${dir}:\n  ` + problems.join("\n  "));
  }
  return defs.sort((a, b) => a.id.localeCompare(b.id));
}
