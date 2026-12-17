// useMergedFindings (issue #2943): the merge behind SurveyView's findings
// source list — order, the all-empty base-identity shortcut, and merged
// identity stability while the inputs are unchanged.

import { describe, it, expect } from "vitest";
import { renderHook } from "@testing-library/react";
import type { LintFinding } from "@keyboard-studio/contracts";
import { useMergedFindings } from "./useMergedFindings.ts";

function finding(code: LintFinding["code"]): LintFinding {
  return { code, severity: "warning", layer: "C", message: code };
}

const EMPTY: LintFinding[] = [];

describe("useMergedFindings", () => {
  it("concatenates base then each source in list order, skipping empties", () => {
    const base = [finding("KM_WARN_BASE")];
    const first = [finding("KM_WARN_FIRST")];
    const second = [finding("KM_WARN_SECOND_A"), finding("KM_WARN_SECOND_B")];
    const { result } = renderHook(() =>
      useMergedFindings(base, [first, EMPTY, second]),
    );
    expect(result.current.map((f) => f.code)).toEqual([
      "KM_WARN_BASE",
      "KM_WARN_FIRST",
      "KM_WARN_SECOND_A",
      "KM_WARN_SECOND_B",
    ]);
  });

  it("returns the base array itself when every source is empty", () => {
    const base = [finding("KM_WARN_BASE")];
    const { result } = renderHook(() => useMergedFindings(base, [EMPTY, EMPTY]));
    expect(result.current).toBe(base);
  });

  it("keeps the merged identity while inputs are unchanged, recomputes on change", () => {
    const base = [finding("KM_WARN_BASE")];
    const first = [finding("KM_WARN_FIRST")];
    const { result, rerender } = renderHook(
      ({ sources }: { sources: LintFinding[][] }) =>
        useMergedFindings(base, sources),
      { initialProps: { sources: [first] } },
    );
    const merged = result.current;
    // A fresh list literal holding the same source arrays is not a change.
    rerender({ sources: [first] });
    expect(result.current).toBe(merged);
    rerender({ sources: [[finding("KM_WARN_OTHER")]] });
    expect(result.current).not.toBe(merged);
    expect(result.current.map((f) => f.code)).toEqual(["KM_WARN_BASE", "KM_WARN_OTHER"]);
  });
});
