// Public surface of the ir-query area: exactly the names the engine root
// (../index.ts) re-exports from it. Add a new public name here, not in
// ../index.ts.

export { queryIr } from "./irQuery.js";
export type { IrQuery } from "./irQuery.js";
export { findStore, indexStoresByName } from "./stores.js";
export type { StoreLookupOptions, StoreNameMatch, StoreScope, HasStores } from "./stores.js";
export {
  touchKeyOutputs,
  kvksKeyOutputs,
  kvksOutputOfRule,
  leadingCharRunOfRule,
  touchLayerOfRule,
  modifierToShiftCode,
} from "./keyOutputs.js";
export type { TouchKeyLayer, TouchKeyOutputs, KvksKeyOutput, KvksKeyOutputs } from "./keyOutputs.js";
export { buildProducerIndex } from "./producerIndex.js";
export type { ProducerIndex } from "./producerIndex.js";
export { buildProducerRuleIndex } from "./producerRuleIndex.js";
