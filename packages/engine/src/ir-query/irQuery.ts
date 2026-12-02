/**
 * IrQuery — one read-only, lazily indexed view over a `KeyboardIR` answering
 * the three questions the engine kept re-deriving:
 *
 *   1. store lookup by name   -> `findStore` (variants explicit, see ./stores.ts)
 *   2. key / layer -> output  -> `touchKeyOutputs`, `kvksKeyOutputs` (./keyOutputs.ts)
 *   3. character -> producers -> `producerCounts` (./producerIndex.ts)
 *
 * The view memoises per instance, so build it once per IR snapshot and drop
 * it when the IR changes; it never mutates the IR and does not observe later
 * mutation. Pure, browser-safe, no I/O.
 */

import type { IRRule, IRStore, KeyboardIR } from "@keyboard-studio/contracts";
import { buildProducerIndex, type ProducerIndex } from "./producerIndex.js";
import { buildProducerRuleIndex } from "./producerRuleIndex.js";
import {
  kvksKeyOutputs,
  touchKeyOutputs,
  type KvksKeyOutputs,
  type TouchKeyOutputs,
} from "./keyOutputs.js";
import { findStore, indexStoresByName, type StoreLookupOptions } from "./stores.js";

export interface IrQuery {
  readonly ir: KeyboardIR;
  /** First store named `name` under the given comparison variant. */
  findStore(name: string, options?: StoreLookupOptions): IRStore | undefined;
  /** Exact-name index, first store wins. Computed once. */
  storesByName(): ReadonlyMap<string, IRStore>;
  /** Touch variant of key -> output per layer. Computed once; do not mutate. */
  touchKeyOutputs(): TouchKeyOutputs;
  /** .kvks variant of key -> output per layer. Computed once; do not mutate. */
  kvksKeyOutputs(): KvksKeyOutputs;
  /** NFC character -> number of distinct places that emit it. Computed once. */
  producerCounts(): ProducerIndex;
  /** NFC character -> candidate producing rules in IR order (a superset; see buildProducerRuleIndex). */
  producerRules(skipRule?: (rule: IRRule) => boolean): ReadonlyMap<string, readonly IRRule[]>;
}

export function queryIr(ir: KeyboardIR): IrQuery {
  let byName: ReadonlyMap<string, IRStore> | undefined;
  let touch: TouchKeyOutputs | undefined;
  let kvks: KvksKeyOutputs | undefined;
  let producers: ProducerIndex | undefined;
  return {
    ir,
    findStore: (name, options) => findStore(ir, name, options),
    storesByName: () => (byName ??= indexStoresByName(ir)),
    touchKeyOutputs: () => (touch ??= touchKeyOutputs(ir)),
    kvksKeyOutputs: () => (kvks ??= kvksKeyOutputs(ir)),
    producerCounts: () => (producers ??= buildProducerIndex(ir)),
    producerRules: (skipRule) => buildProducerRuleIndex(ir, skipRule),
  };
}
