// Check 1.9 — KM_LINT_DUPLICATE_SOURCE_FILES (spec 084). Pinned
// (2026-10-13): duplicates iff same basename (case-insensitive) AND
// byte-identical. Either half alone is not flagged.

import type { VirtualFS } from "@keyboard-studio/contracts";
import { baseNameLower, checkFailed, checkPassed, criteriaFinding, type CheckResult } from "./_shared.js";

const textEncoder = new TextEncoder();

// FNV-1a 32-bit (strings UTF-8).
function contentHash(content: string | Uint8Array): string {
  const bytes = typeof content === "string" ? textEncoder.encode(content) : content;
  let hash = 0x811c9dc5;
  for (const b of bytes) hash = Math.imul(hash ^ b, 0x01000193);
  return `${bytes.length}:${(hash >>> 0).toString(16)}`;
}

/** 1.9 */
export function checkDuplicateSourceFiles(fs: VirtualFS): CheckResult {
  let total = 0;
  const groups = new Map<string, string[]>();
  for (const entry of fs.entries()) {
    total += 1;
    const key = `${baseNameLower(entry.path)}|${contentHash(entry.content)}`;
    const list = groups.get(key);
    if (list) list.push(entry.path);
    else groups.set(key, [entry.path]);
  }
  const duplicateGroups = [...groups.values()].filter((p) => p.length >= 2).map((p) => [...p].sort());
  if (duplicateGroups.length === 0)
    return checkPassed("KM_LINT_DUPLICATE_SOURCE_FILES", [
      `Scanned ${total} file(s): no duplicate copies of the same source file.`,
    ]);
  return checkFailed(
    "KM_LINT_DUPLICATE_SOURCE_FILES",
    duplicateGroups.map((sorted) =>
      criteriaFinding({
        code: "KM_LINT_DUPLICATE_SOURCE_FILES",
        file: sorted[0]!,
        message: `Duplicate copies of the same source file in the keyboard folder: ${sorted.join(", ")}.`,
        hint: "Keep one copy of the file and reference it from the single location.",
      }),
    ),
  );
}
