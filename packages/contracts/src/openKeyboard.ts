// Open-an-existing-keyboard shared types (spec 111).

export interface SourceRef {
  readonly owner: "keymanapp" | "keyboard-studio";
  readonly repo: "keyboards";
  readonly commit: string;
  readonly path: string;
  /** Set when the other repository's copy differed. */
  readonly alternative: {
    readonly owner: "keymanapp" | "keyboard-studio";
    readonly commit: string;
    readonly newer: boolean;
  } | null;
}

/** `"${lintRuleId}:${file}"`. */
export type FindingKey = `${string}:${string}`;

export interface ReviewNote {
  readonly key: FindingKey;
  readonly criterionId: string;
  /** Non-empty after trim. */
  readonly text: string;
  /** ISO time. */
  readonly writtenAt: string;
}
