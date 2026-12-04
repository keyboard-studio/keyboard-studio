// Public surface of the ir-query area: exactly the names the engine root
// (../index.ts) re-exports from it. Only what the studio imports is public;
// engine-internal callers use the internal barrel (./index.ts).

export { buildProducerIndex } from "./producerIndex.js";
export type { ProducerIndex } from "./producerIndex.js";
export { buildProducerRuleIndex } from "./producerRuleIndex.js";
