// The REACHABILITY-AWARE producibility view (spec 063 FR-008…FR-010). `buildProducedSet`
// credits a rule keyed on an id that no key anywhere carries; its semantics are FROZEN. This
// sibling answers "what can a user actually reach?" and hands back the delta. It is a separate
// function, not an option, because the orphan list is the deliverable and an option invites a
// default flip that would move the committed `docs/keyboard-facet-index.json` and the §18.6
// denominator.
//
// Adopter list — NORMATIVE (contract §4.4). Repeated in producedSet.ts.
//
// | Consumer | View | Why |
// |---|---|---|
// | Layer C inventory-coverage check | **this one** | Runs whenever a surface deliberately supplies an inventory, on any IR with no opaque fragments (spec 084 Batch 4 deleted the origin guard — see check-18-6's header). An orphan `T_` rule credits nothing here: output nobody can type is not coverage. Corpus fallout is nil by construction — no corpus surface supplies an inventory, so the check never runs there. |
// | The orphan-rule Layer C check | **this one** | It is the reporting surface. |
// | Studio inventory diff | **neither — EXTEND** | Switching would move characters from "already produced" into "letters to add" for the ~205 corpus bases with orphan rules, silently increasing author workload and moving the §18.6 denominator. It gains a third `producedButUnreachable` array instead. |
// | Facet-transform propose / verify | plain | "Did my transform change what the rules emit" is a rules-only question; reachability would make a no-regression assertion flaky whenever the layout is edited in the same session. |
// | All `utilities/facet-index` classifiers | plain | Committed artifact + corpus-calibrated tests. |
// | `producedGlyphs`, char-contributor attribution, character-discovery, mechanism gallery, character-map tinting, convenience-chars gate, carve nodes, desktop-modification derivation | plain | None asks a reachability question; several run before any touch layout exists. |
//
// "Reachable" means layout-reachable only: neither `use()` group reachability nor whether a
// layer's modifier state satisfies the rule's context is checked.

import type { IRStore, KeyboardIR, TouchKeyIR, TouchLayoutIR } from "../keyboard-ir.js";
import { ruleContextElements } from "../rule-shape.js";
import { buildProducedSet, collectFromElements } from "./producedSet.js";
import type { BuildProducedSetOptions } from "./producedSet.js";
import { reachableTouchLayers, touchSubKeys } from "../touch-layer-walk.js";
import {
  buildTouchKeyRuleIndex,
  normalizeTouchKeyId,
} from "../touch-key-rule-join.js";
import type { TouchKeyRuleBinding, TouchKeyRuleIndex } from "../touch-key-rule-join.js";

export interface ReachableProducedSetResult {
  /** Produced by a rule whose struck key is reachable, or by a rule that is not key-bound. */
  readonly reachable: Set<string>;
  /** Produced only by unreachable-key rules; always disjoint from `reachable`. */
  readonly orphaned: Set<string>;
  /** Every binding whose struck key is unreachable. */
  readonly orphanBindings: readonly TouchKeyRuleBinding[];
}

export type TouchKeyUnreachableReason =
  /** The id is on no key of any layer of any platform. */
  | "absent"
  /** Present, but only on a layer the `default` BFS never reaches. */
  | "unreachable-layer";

type TouchLayer = TouchLayoutIR["platforms"][number]["layers"][number];

function addKeyIds(layers: readonly TouchLayer[], ids: Set<string>): void {
  const visit = (key: TouchKeyIR): void => {
    if (key.id.length > 0) ids.add(normalizeTouchKeyId(key.id));
    touchSubKeys(key).forEach(visit);
  };
  for (const layer of layers) for (const row of layer.rows) row.keys.forEach(visit);
}

/**
 * Normalized key ids carried on a reachable layer, and those carried anywhere, unioned across
 * platforms (a key reachable on one platform is reachable).
 */
export function collectReachableTouchKeyIds(layout: TouchLayoutIR): {
  reachableIds: ReadonlySet<string>;
  allIds: ReadonlySet<string>;
} {
  const reachableIds = new Set<string>();
  const allIds = new Set<string>();
  for (const platform of layout.platforms) {
    addKeyIds(platform.layers, allIds);
    addKeyIds(reachableTouchLayers(platform), reachableIds);
  }
  return { reachableIds, allIds };
}

/** `K_` ids are always reachable (a physical key exists); `T_`/`U_` ids must be on a reachable layer. */
export function isStruckKeyReachable(
  keyId: string,
  reachableIds: ReadonlySet<string>,
): boolean {
  const id = normalizeTouchKeyId(keyId);
  return id.startsWith("K_") || reachableIds.has(id);
}

export function classifyUnreachableReason(
  keyId: string,
  allIds: ReadonlySet<string>,
): TouchKeyUnreachableReason {
  return allIds.has(normalizeTouchKeyId(keyId)) ? "unreachable-layer" : "absent";
}

/**
 * Splits what the rules emit into what a user can reach and what only unreachable-key rules
 * produce. Without a touch layout everything is reachable: `reachable` equals
 * `buildProducedSet(ir, options)` and nothing is orphaned.
 */
export function buildReachableProducedSet(
  ir: KeyboardIR,
  options?: BuildProducedSetOptions,
): ReachableProducedSetResult {
  const layout = ir.touchLayout;
  if (layout === undefined) {
    return { reachable: buildProducedSet(ir, options), orphaned: new Set(), orphanBindings: [] };
  }
  const includeSpace = options?.includeSpace === true;
  const { reachableIds } = collectReachableTouchKeyIds(layout);
  const index = buildTouchKeyRuleIndex(ir, includeSpace ? { includeSpace } : {});

  const reachable = new Set<string>();
  const unreachable = new Set<string>();
  const orphanBindings: TouchKeyRuleBinding[] = [];
  const indexedRules = new Set<string>();
  for (const [id, bindings] of index.byId) {
    const keyReachable = isStruckKeyReachable(id, reachableIds);
    for (const binding of bindings) {
      indexedRules.add(binding.ruleNodeId);
      if (!keyReachable) orphanBindings.push(binding);
      for (const ch of binding.produced) (keyReachable ? reachable : unreachable).add(ch);
    }
  }

  // Rules the join does not index and opaque fragments are not layout-dependent, so they count
  // exactly as in `buildProducedSet`.
  const storeMap = new Map<string, IRStore>(ir.stores.map((store) => [store.name, store]));
  for (const group of ir.groups) {
    for (const rule of group.rules) {
      if (indexedRules.has(rule.nodeId)) continue;
      if (
        options?.excludeBackspaceCorrections === true &&
        ruleContextElements(rule).some(
          (el) => el.kind === "vkey" && normalizeTouchKeyId(el.name) === "K_BKSP",
        )
      ) {
        continue;
      }
      collectFromElements(rule.output, storeMap, reachable, includeSpace);
    }
  }
  for (const fragment of ir.raw) {
    if (fragment.producedOutput !== undefined) {
      collectFromElements(fragment.producedOutput, storeMap, reachable, includeSpace);
    }
  }

  const orphaned = new Set([...unreachable].filter((ch) => !reachable.has(ch)));
  return { reachable, orphaned, orphanBindings };
}

/** Each orphan binding with the reason its key is unreachable; `[]` without a touch layout. */
export function collectTouchRuleOrphans(
  ir: KeyboardIR,
  index?: TouchKeyRuleIndex,
): readonly {
  readonly binding: TouchKeyRuleBinding;
  readonly reason: TouchKeyUnreachableReason;
}[] {
  if (ir.touchLayout === undefined) return [];
  const { reachableIds, allIds } = collectReachableTouchKeyIds(ir.touchLayout);
  const orphans: { binding: TouchKeyRuleBinding; reason: TouchKeyUnreachableReason }[] = [];
  for (const [id, bindings] of (index ?? buildTouchKeyRuleIndex(ir)).byId) {
    if (isStruckKeyReachable(id, reachableIds)) continue;
    const reason = classifyUnreachableReason(id, allIds);
    for (const binding of bindings) orphans.push({ binding, reason });
  }
  return orphans;
}
