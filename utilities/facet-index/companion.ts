// Human-readable companion renderer (spec 070 T034; FR-007). Emits an audit-trail
// markdown view of the machine-readable index — build inputs, per-facet coverage,
// and a deterministic sample of records — so a human can eyeball what the build
// produced without parsing the JSON.
//
// Deterministic by construction (no timestamps; keyboards sampled in sorted id
// order) so a no-op rebuild produces no git diff, matching the JSON artifact.
import type { FacetIndex } from "./types.js";

// How many sample rows per facet to show in the companion.
const SAMPLE_ROWS = 12;

export function renderCompanionMd(index: FacetIndex): string {
  const { manifest, keyboards } = index;
  const sampleIds = Object.keys(keyboards).sort().slice(0, SAMPLE_ROWS);
  const lines = [
    "# Keyboard facet index — audit companion",
    "",
    "Generated — do not edit. The machine-readable artifact is [`keyboard-facet-index.json`](keyboard-facet-index.json); rebuild both with `npx tsx utilities/facet-index/cli.ts`.",
    "",
    "## Build inputs",
    "",
    `- **keyboards**: ${manifest.keyboardCount}`,
    `- **facets**: ${manifest.facetIds.join(", ") || "(none)"}`,
    `- **scannerVersion**: \`${manifest.scannerVersion}\``,
    `- **unicodeVersion**: ${manifest.unicodeVersion}`,
    `- **corpusScope**: \`${manifest.corpusScope}\``,
    `- **corpusCommit**: \`${manifest.corpusCommit}\``,
    `- **referencePins**: ${manifest.referencePins.length}`,
    "",
    "## Coverage by facet (provenance tier)",
    "",
    "| facet | content-derived | declared-metadata | fallback | undetermined |",
    "| --- | ---: | ---: | ---: | ---: |",
  ];
  for (const facetId of manifest.facetIds) {
    const c = manifest.facetCoverage[facetId];
    if (c) lines.push(`| \`${facetId}\` | ${c.content} | ${c.declared} | ${c.fallback} | ${c.undetermined} |`);
  }
  lines.push("");
  for (const facetId of manifest.facetIds) {
    lines.push(
      `## Sample records — \`${facetId}\` (first ${SAMPLE_ROWS} by id)`,
      "",
      "| keyboard | value | tier | outcome | evidence |",
      "| --- | --- | --- | --- | ---: |",
    );
    for (const id of sampleIds) {
      const cat = keyboards[id]?.facets[facetId];
      if (!cat) continue;
      const value = cat.value === undefined ? "—" : Array.isArray(cat.value) ? cat.value.join("+") : String(cat.value);
      lines.push(`| \`${id}\` | ${value} | ${cat.provenanceTier} | ${cat.analysisOutcome} | ${cat.evidenceSize} |`);
    }
    lines.push("");
  }
  return lines.join("\n") + "\n";
}
