/**
 * applyKeyEditsToLayout -- the IR form of the key-level touch layout edit (spec 063
 * FR-031...FR-034, spec 065), and `replayKeyEditOverlay`, which replays a committed
 * overlay with it.
 *
 * There is ONE implementation of key editing: `applyKeyEditsToRawJson`, which edits the
 * `.keyman-touch-layout` document in place and is the one the download runs (spec 035
 * R9: the shipped JSON stays verbatim outside the edited keys). This is that operation
 * over the emitted layout, parsed back, so the preview and the output cannot disagree.
 * What the wire cannot carry is carried across by hand: each key's node id and its
 * keycap-authored flag (found by address, or by position when an edit changed the id),
 * and the platform order. A new key gets a fresh node id. The `nodeIds` address index is
 * rebuilt for the result.
 *
 * The operation kinds, their address resolution and field semantics live in
 * `keyEditOps.ts`; the document walk is in `applyKeyEditsToRawJson.ts`.
 */

import type { TouchKeyIR, TouchLayoutIR } from "@keyboard-studio/contracts";
import { emitTouchLayout, parseTouchLayout } from "../codec/parse-touch.js";
import { touchNodeIndex } from "../touch-layout/touchNodeIndex.js";
import { touchKeyAddress } from "./touchKeyAddress.js";
import { applyKeyEditsToRawJson } from "./applyKeyEditsToRawJson.js";
import type { KeyEditOperation, KeyEditOverlay } from "./keyEditOps.js";
import { createKeyOccurrenceCounter } from "@keyboard-studio/contracts";

// ---------------------------------------------------------------------------
// Public types
// ---------------------------------------------------------------------------

export interface ApplyKeyEditsToLayoutResult {
  /** Updated layout (structurally shared with the input where unchanged). */
  layout: TouchLayoutIR;
  /**
   * Operations whose address did not resolve against the CURRENT layout
   * state (an unknown platform/layer/key id, or — for `setSubKey`/
   * `removeSubKey` — an unknown sub-entry). A first-class outcome, never an
   * exception (contract §8): the caller (overlay replay, T048) decides how
   * to surface an orphan.
   */
  orphaned: KeyEditOperation[];
  /** One diagnostic per orphaned operation, plus any other apply-time note. */
  warnings: string[];
}

// ---------------------------------------------------------------------------
// The IR form is the raw-document operation, parsed
// ---------------------------------------------------------------------------

/** What an IR key holds that the wire cannot: its node id and the keycap-authored flag. */
type IrKey = TouchKeyIR;

/** Every sub-entry of a key: longpress, multitap and flick. */
function childrenOf(key: IrKey): IrKey[] {
  return [...(key.sk ?? []), ...(key.multitap ?? []), ...Object.values(key.flick ?? {}).filter((v): v is IrKey => v !== undefined)];
}

/** Every main key of `layout` by its address (occurrence-aware, as a parse indexes them). */
function keysByAddress(layout: TouchLayoutIR): Map<string, IrKey> {
  const out = new Map<string, IrKey>();
  for (const platform of layout.platforms) {
    for (const layer of platform.layers) {
      const nextOccurrence = createKeyOccurrenceCounter();
      for (const row of layer.rows) {
        for (const key of row.keys) out.set(touchKeyAddress(platform.id, layer.id, key.id, nextOccurrence(key.id)), key);
      }
    }
  }
  return out;
}

/** Whether a layer has the same rows with the same number of keys in each. */
function sameShape(a: TouchLayoutIR["platforms"][number]["layers"][number], b: typeof a): boolean {
  return a.rows.length === b.rows.length && a.rows.every((row, i) => row.keys.length === b.rows[i]!.keys.length);
}

/**
 * Give the parsed result the IR-only state of the layout it was derived from: each key's node
 * id and keycap-authored flag (the wire carries neither). A key that is still there keeps
 * them, found by address, or, when an edit changed its id, by position in a layer that kept
 * its shape. A key that is new gets a fresh id, past every id in use.
 */
function carryIrOnly(before: TouchLayoutIR, after: TouchLayoutIR): TouchLayoutIR {
  const oldByAddress = keysByAddress(before);
  const newAddresses = new Set(keysByAddress(after).keys());
  let next = 0;
  const bump = (key: IrKey): void => {
    for (const k of [key, ...childrenOf(key)]) {
      const n = /^touchKey#(\d+)$/.exec(k.nodeId);
      if (n) next = Math.max(next, Number(n[1]) + 1);
    }
  };
  for (const key of oldByAddress.values()) bump(key);

  const carry = (key: IrKey, from: IrKey | undefined): IrKey => {
    const { keycapAuthored: _drop, ...rest } = key;
    return {
      ...rest,
      nodeId: from?.nodeId ?? `touchKey#${next++}`,
      ...(from?.keycapAuthored !== undefined ? { keycapAuthored: from.keycapAuthored } : {}),
    };
  };
  const carryChildren = (key: IrKey, from: IrKey | undefined): IrKey => {
    const pick = (list: IrKey[] | undefined, child: IrKey, i: number, size: number): IrKey | undefined =>
      list?.find((c) => c.id === child.id) ?? (list?.length === size ? list[i] : undefined);
    const out = carry(key, from);
    if (key.sk !== undefined) out.sk = key.sk.map((c, i) => carry(c, pick(from?.sk, c, i, key.sk!.length)));
    if (key.multitap !== undefined) out.multitap = key.multitap.map((c, i) => carry(c, pick(from?.multitap, c, i, key.multitap!.length)));
    if (key.flick !== undefined) {
      out.flick = Object.fromEntries(
        Object.entries(key.flick).map(([dir, c]) => [dir, c === undefined ? c : carry(c, from?.flick?.[dir as keyof typeof key.flick])]),
      ) as NonNullable<IrKey["flick"]>;
    }
    return out;
  };

  // A parse reads platforms in a fixed order; keep the order the layout had, since callers
  // address a key by platform index.
  const order = (id: string): number => {
    const i = before.platforms.findIndex((p) => p.id === id);
    return i === -1 ? before.platforms.length : i;
  };
  const platforms = [...after.platforms]
    .sort((x, y) => order(x.id) - order(y.id))
    .map((platform) => {
      const beforePlatform = before.platforms.find((p) => p.id === platform.id);
      return {
        ...platform,
        layers: platform.layers.map((layer, layerIndex) => {
          const beforeLayer = beforePlatform?.layers[layerIndex];
          const positional = beforeLayer !== undefined && beforeLayer.id === layer.id && sameShape(beforeLayer, layer);
          const nextOccurrence = createKeyOccurrenceCounter();
          return {
            ...layer,
            rows: layer.rows.map((row, r) => ({
              ...row,
              keys: row.keys.map((key, k) => {
                const address = touchKeyAddress(platform.id, layer.id, key.id, nextOccurrence(key.id));
                let from = oldByAddress.get(address);
                if (from === undefined && positional) {
                  const candidate = beforeLayer.rows[r]!.keys[k]!;
                  // The key at this position, if its own address no longer exists: it was renamed.
                  const candidateAddress = [...oldByAddress].find(([, v]) => v === candidate)?.[0];
                  if (candidateAddress !== undefined && !newAddresses.has(candidateAddress)) from = candidate;
                }
                return carryChildren(key, from);
              }),
            })),
          };
        }),
      };
    });
  return { platforms, nodeIds: touchNodeIndex(platforms) };
}

/**
 * Apply `ops`, in order, to a layout: the raw-document operation over the emitted layout,
 * parsed back. One implementation of key editing (spec 035 R9 and spec 063); this is its IR
 * view, which keeps the node ids and keycap-authored flags the wire does not carry. An
 * empty list, or one that changes nothing, returns the layout itself.
 */
export function applyKeyEditsToLayout(
  layout: TouchLayoutIR,
  ops: readonly KeyEditOperation[],
): ApplyKeyEditsToLayoutResult {
  if (ops.length === 0) return { layout, orphaned: [], warnings: [] };
  const text = emitTouchLayout(layout);
  const result = applyKeyEditsToRawJson(text, ops);
  if (result.json === text) return { layout, orphaned: result.orphaned, warnings: result.warnings };
  return {
    layout: carryIrOnly(layout, parseTouchLayout(result.json)),
    orphaned: result.orphaned,
    warnings: result.warnings,
  };
}

/**
 * Same shape `applyKeyEditsToLayout` already returns (contract §8): a
 * resolution failure is a first-class outcome, never an exception.
 */
export type ReplayKeyEditOverlayResult = ApplyKeyEditsToLayoutResult;

/**
 * Replay `overlay.ops` against `layout`, in commit order (`seq` ascending —
 * `seq` IS the commit order, so this is resilient to an overlay whose `ops`
 * array was reconstructed out of that order, e.g. after undo splices an entry
 * out and back). Each operation's address resolves against the layout state
 * every prior operation in this replay produced, not against the layout the
 * overlay was originally authored against — the apply loop above already
 * provides exactly that live-view resolution, so replay does no traversal of
 * its own.
 *
 * Total and pure: never throws (an unresolved address lands in `orphaned`,
 * not an exception), and never mutates `layout` — a fixed `overlay` replayed
 * against a fixed `layout` always produces the same result.
 *
 * Hosted here rather than beside `KeyEditOverlay` in `keyEditOps.ts` because
 * the reverse direction would make the two modules circular, which
 * `depcruise`'s `no-circular` rule blocks.
 */
export function replayKeyEditOverlay(
  layout: TouchLayoutIR,
  overlay: KeyEditOverlay,
): ReplayKeyEditOverlayResult {
  const orderedOps = [...overlay.ops].sort((a, b) => a.seq - b.seq);
  return applyKeyEditsToLayout(layout, orderedOps);
}
