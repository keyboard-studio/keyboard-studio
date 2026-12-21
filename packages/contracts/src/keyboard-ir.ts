import type { Pattern } from "./pattern";
import type { RemovalCapability } from "./removalCapability";

export type IROrigin = "scaffolded" | "imported" | "synthesized";

export interface IRNodeRef {
  kind: "rule" | "store" | "group" | "touchKey" | "kvksKey" | "comment" | "raw";
  nodeId: string;
}

type CharItem = { kind: "char"; value: string };
type DeadkeyItem = { kind: "deadkey"; id: number };
type RawItem = { kind: "raw"; text: string };
type IndexItem = { kind: "index"; storeRef: string; offset: number };

export type StoreItem = CharItem | { kind: "vkey"; name: string } | DeadkeyItem | { kind: "any" } | RawItem;

export type ContextElement =
  | CharItem
  | { kind: "vkey"; name: string; modifiers: string[] }
  | DeadkeyItem
  | { kind: "any"; storeRef: string }
  | { kind: "notany"; storeRef: string }
  | { kind: "context"; offset: number }
  | IndexItem
  | { kind: "baselayout"; value: string }
  | RawItem;

export type OutputElement =
  | CharItem
  | DeadkeyItem
  | { kind: "beep" }
  | IndexItem
  | { kind: "outs"; storeRef: string }
  | { kind: "useGroup"; groupName: string }
  | RawItem;

export interface KeyChord {
  vkey: string;
  modifiers: string[];
}

export type TouchKeyProvenance = "base-derived" | "physical-suggested" | "hand-set";

export interface TouchKeyIR {
  nodeId: string;
  id: string;
  text?: string;
  provenance?: TouchKeyProvenance;
  hint?: string;
  output?: string;
  nextlayer?: string;
  sk?: TouchKeyIR[];
  flick?: Partial<Record<"n" | "s" | "e" | "w" | "ne" | "nw" | "se" | "sw", TouchKeyIR>>;
  multitap?: TouchKeyIR[];
  // Key class; 8 and 10 are spacers.
  sp?: number;
  width?: number;
  pad?: number;
}

export interface RoundTripDiff {
  corpus: string;
  corpusSpec: {
    vkeyCount: number;
    modifierSets: string[][];
    deadkeyDepth: number;
  };
  inputCount: number;
  divergedInputs: Array<{
    input: KeyChord[];
    originalOutput: string;
    reemittedOutput: string;
  }>;
}

export interface IRHeader {
  keyboardId: string;
  name: string;
  bcp47: string[];
  copyright: string;
  version: string;
  targets: string[];
  storeDirectives: string[];
  encoding?: "Unicode" | "ANSI";
}

export type TargetSelector = "keyman" | "keymanweb" | "keymanonly";

export interface IRStore {
  nodeId: string;
  name: string;
  items: StoreItem[];
  isSystem: boolean;
  targetSelector?: TargetSelector;
  sourceLine?: number;
  trailingComment?: string;
}

export interface IRGroup {
  nodeId: string;
  name: string;
  usingKeys: boolean;
  rules: IRRule[];
  readonly: boolean;
  sourceLine?: number;
}

export interface IRRule {
  nodeId: string;
  context: ContextElement[];
  output: OutputElement[];
  trailingComment?: string;
  ownedByPattern?: string;
  matchKind?: "match" | "nomatch";
  targetSelector?: TargetSelector;
  sourceLine?: number;
}

export interface IRComment {
  nodeId: string;
  text: string;
  anchor: "leading" | "trailing" | "freestanding";
  anchorRef?: IRNodeRef;
}

export interface RawKmnFragment {
  nodeId: string;
  origin: "imported";
  sourceText: string;
  reason: string;
  sourceLine?: number;
  groupNodeId?: string;
  producedOutput?: OutputElement[];
}

export interface TouchLayoutIR {
  platforms: Array<{
    id: "phone" | "tablet" | "desktop";
    font?: string;
    layers: Array<{
      id: string;
      rows: Array<{ keys: TouchKeyIR[] }>;
    }>;
  }>;
  // Composite key ("platform:layer:keyId", sub-keys "...:sk:subId") to node reference.
  nodeIds: Array<[string, IRNodeRef]>;
}

export interface KvksIR {
  kvksVersion?: string;
  kbdname?: string;
  fontFamily?: string;
  layers: Array<{
    shift: string;
    keys: Array<{ vkey: string; label: string; chars?: string }>;
  }>;
  usealtgr: boolean;
  nodeIds: Array<[string, IRNodeRef]>;
}

export interface KeyboardIR {
  origin: IROrigin;
  header: IRHeader;
  stores: IRStore[];
  groups: IRGroup[];
  comments: IRComment[];
  raw: RawKmnFragment[];
  touchLayout?: TouchLayoutIR;
  visualKeyboard?: KvksIR;
  recognizedPatterns: Pattern[];
}

export enum ImportStatus {
  Clean = "clean",
  CleanWithOpaque = "clean-with-opaque",
  ParseFailure = "parse-failure",
  RoundTripDivergence = "round-trip-divergence",
}

export interface ImportReport {
  keyboardId: string;
  status: ImportStatus;
  parseErrors: string[];
  opaqueFeatureInventory: Array<{ feature: string; count: number }>;
  recognizedRatio: number;
  roundTripDiff?: RoundTripDiff;
  removalCapabilities?: Array<[string, RemovalCapability]>;
}
