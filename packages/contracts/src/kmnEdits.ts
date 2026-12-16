// The `kmn-edits` decision value (spec 117, contracts/layout-ops.md and contracts/code-edits.md).
// Entries replay in order and later entries win: a Layout-tab edit is one entry, a Code-tab Apply
// one `CodeEdit` (a structural IR diff), and `ReviewKept` records a kept overridden change.
import type {
  IRComment,
  IRGroup,
  IRHeader,
  IRRule,
  IRStore,
  RawKmnFragment,
} from "./keyboard-ir";
import type { LayoutOperation } from "./layoutOps";

/** A node inside a group or the global fragment list. */
export type IRNode = IRRule | IRComment | RawKmnFragment;

export type StoreValue = Omit<IRStore, "nodeId" | "sourceLine">;

/** The `begin` statement as the emitter writes it. */
export interface IRBegin {
  encoding: "Unicode" | "ANSI";
  main: string;
}

/** The header fields that are part of the source text. */
export type IRHeaderPatch = Partial<
  Pick<IRHeader, "name" | "bcp47" | "copyright" | "version" | "targets" | "storeDirectives">
>;

/** Where a change lands, found by content, never by node id (FR-065). */
export interface ContentAnchor {
  /** Whose emitted item sequence is searched. */
  container: { kind: "group"; name: string; usingKeys: boolean } | { kind: "raw" };
  /** The item's canonical emitted text; "" for an insert at the start of the container. */
  text: string;
  /** Canonical text of the previous / next sibling. */
  prev?: string;
  next?: string;
  /**
   * The key a single-key rule answers (ruling 10), set at Apply when an Assign-tab assignment
   * claims that key, so the change still finds its rule after the assignment rewrites the text.
   */
  keystroke?: { vkey: string; modifiers: string[] };
}

export type IRChange =
  /** After the item `at`. */
  | { change: "insert"; at: ContentAnchor; node: IRNode }
  /** `old` makes the change invertible. */
  | { change: "remove"; at: ContentAnchor; old: IRNode }
  | { change: "replace"; at: ContentAnchor; old: IRNode; node: IRNode }
  /** By name; no `previous` means the store was added; `after` is the store it follows. */
  | { change: "set-store"; name: string; value: StoreValue; previous?: StoreValue; after?: string }
  | { change: "remove-store"; name: string; previous: StoreValue; after?: string }
  /** `group.rules` is empty: the items travel as separate insert / remove changes. */
  | { change: "add-group"; group: IRGroup; after?: string }
  | { change: "remove-group"; previous: IRGroup; after?: string }
  | { change: "set-begin"; begin: IRBegin; previous: IRBegin }
  | { change: "set-header"; header: IRHeaderPatch; previous: IRHeaderPatch };

/** FR-062: who produced a node the change overrides. */
export interface OwnerRef {
  /** Index into the entry's `changes`. */
  change: number;
  owner: "deadkeys" | "rules-step" | "layout-tab" | "code-tab" | "identity" | "assign-tab" | "another-step";
  /** With "another-step": the build step that generated the rule (named in the review list). */
  step?: "mark-guards" | "context-tolerance" | "caps" | "touch-form";
}

export interface CodeEdit {
  seq: number;
  at: number;
  op: "code-apply";
  changes: IRChange[];
  overrides: OwnerRef[];
}

/** The author kept the overridden change of the `CodeEdit` with seq `target`. */
export interface ReviewKept {
  seq: number;
  at: number;
  op: "review-kept";
  target: number;
}

export type KmnEdit = LayoutOperation | CodeEdit | ReviewKept;

export interface KmnEditsValue {
  entries: KmnEdit[];
}

export function isLayoutOperation(entry: KmnEdit): entry is LayoutOperation {
  return entry.op !== "code-apply" && entry.op !== "review-kept";
}
