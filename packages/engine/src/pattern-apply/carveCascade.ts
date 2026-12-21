// carveCascade — resolves which leaf IR nodeIds a carve deletion set actually
// touches, per the shared deletion semantics (spec §8/§12 "re-projected
// layers"):
//   - IRGroup nodes: the entire group is dropped — the group's own rules AND
//     its group-owned RawKmnFragment nodes (tracked via `groupNodeId`) are
//     cascaded into the leaf sets without needing to be separately listed in
//     the input deletedNodeIds. The fragment half matters: a group-owned
//     opaque line left standing after its group header is deleted would be
//     re-attributed by kmcmplib to whichever group() header precedes it in
//     the file — or rejected outright if none does.
//   - IRRule nodes: the specific rule is dropped from its parent group.
//   - IRStore nodes: the store is dropped — subject to the outs() ruling
//     below when a surviving node still expands it.
//   - RawKmnFragment nodes: the raw fragment is dropped.
//   - IRComment nodes: not individually deleteable via carve, but a comment
//     ANCHORED to a deleted node (leading or trailing, via `anchorRef`)
//     follows its node out — author prose documenting a deleted rule must not
//     survive to misdescribe whatever line physically follows it. Comments
//     with no anchorRef (freestanding) always survive.
//
// Whole-node store deletion vs outs() references (lead ruling, mirroring the
// slot-level precedent in applyStoreSlotRemovals): deleting a store that a
// surviving composite expands (`store(charlower) outs(alphalower)
// outs(digitlower)`) or a surviving rule emits (`> outs(digitlower)`) must
// never leave a dangling reference (KMCMP "Store referenced does not
// exist"), and warn-only is not enough — a warned-about dangling reference
// still does not compile. So, per reference shape:
//   - Composite with no positional consumption (unused, or only any()-
//     matched): the `outs(deleted)` item is stripped from the composite and
//     reported in `notices`. Shrinking the match set is exactly what
//     deleting the constituent means. A composite emptied by stripping is
//     removed in turn, with every rule referencing it, each step noticed.
//   - Composite consumed positionally (index() pair-set, context index(),
//     rule-output outs(), notany(), or named inside an opaque fragment):
//     stripping would shift the composite's expansion out of alignment with
//     its paired store and compile WRONG, which is worse than failing loud.
//     The store deletion is BLOCKED — the store survives — and reported in
//     `warnings` as a visible conflict naming the composite. The author
//     resolves it by deleting the composite (or its consumer) in the same
//     carve. Whole-node deletion is not a back door around the slot-level
//     `outs-reference-unanalyzed` block.
//   - Rule emitting `outs(deleted)`: the rule is removed and noticed (the
//     emptied-store cleanup precedent), never element-stripped — stripping
//     silently changes the rule's output and can empty it. Such a rule
//     parses as an opaque outs-expansion fragment; its producedOutput
//     sketch is what identifies it for removal. A suppression-owned rule
//     is never cascade-removed (the filter shields it), so its outs()
//     reference blocks the store deletion instead.
//   - Opaque fragment naming the deleted store directly: raw text cannot be
//     stripped safely (the name may sit in a rule, a string, or a comment),
//     so the deletion blocks, fail-closed like the fragment scan in
//     analyzeStores. Deleting the fragment in the same carve unblocks it.
// References from nodes deleted in the same carve never block or strip:
// only SURVIVING references count. (any()/index()/notany() references to an
// author-deleted store remain the pre-existing whole-node semantics — only
// outs() references, and references to a composite this cascade itself
// emptied, are resolved here.)
//
// Factored out of carveFilterIr so both the IR-filtering path (carveFilterIr,
// emit()-based) and the text-splice path (carveViaSplice) resolve "what's
// actually gone" identically — the two can never semantically drift apart.

import type { IRStore, KeyboardIR } from "@keyboard-studio/contracts";
import { analyzeStores, positionalStoreConsumerNames } from "./applyStoreSlotRemovals.js";
import {
  canonicalStoreName,
  compositeConstituents,
  fragmentNamedIdentifiers,
  storeBodyIsEmpty,
  stripStoreBodyOutsRefs,
} from "./storeOutsRefs.js";
import { ruleContextElements } from "../shared/rule-shape.js";

/** The leaf-level nodeIds a deletion set resolves to, per node kind. */
export interface ResolvedCarveCascade {
  /**
   * Stores actually dropped: author-deleted stores minus any whose deletion
   * the outs() ruling blocked, plus composites emptied by stripping.
   */
  deletedStoreIds: ReadonlySet<string>;
  deletedGroupIds: ReadonlySet<string>;
  /**
   * Includes rules cascaded from a deleted group's own rules[], rules that
   * emitted outs() of a deleted store, and rules referencing a composite
   * emptied by stripping.
   */
  deletedRuleIds: ReadonlySet<string>;
  /** Includes fragments cascaded from their owning group (groupNodeId). */
  deletedRawIds: ReadonlySet<string>;
  /** Comments whose anchorRef points at any deleted node above. */
  deletedCommentIds: ReadonlySet<string>;
  /**
   * Surviving composite nodeId -> canonical names of deleted stores whose
   * `outs()` item must be stripped from that composite's body. The IR path
   * rewrites the store; the splice path replaces its line.
   */
  strippedOutsRefs: ReadonlyMap<string, ReadonlySet<string>>;
  /** Visible conflicts: store deletions the outs() ruling blocked. */
  warnings: string[];
  /** Informational cascade steps: strips, emptied composites, removed rules. */
  notices: string[];
}

interface OutsCascadeResult {
  cascadeDeletedStoreIds: Set<string>;
  cascadeDeletedRuleIds: Set<string>;
  /** Opaque rule fragments (rule-output outs() parses opaque) removed with the store. */
  cascadeDeletedRawIds: Set<string>;
  strippedOutsRefs: Map<string, Set<string>>;
  notices: string[];
  /** Store nodeId -> warning, for deletions this pass found blocked. */
  blocks: Map<string, string>;
}

/**
 * Resolve `deletedNodeIds` against `startIr` into the leaf-level id sets the
 * deletion actually touches, applying the group→rules, group→fragments,
 * node→anchored-comments, and outs()-reference cascades.
 *
 * @param startIr         Source-of-truth IR (never mutated, never read after return).
 * @param deletedNodeIds Set of whole-node nodeIds the author marked for deletion.
 */
export function resolveCarveCascade(
  startIr: KeyboardIR,
  deletedNodeIds: ReadonlySet<string>,
): ResolvedCarveCascade {
  const deletedGroupIds = new Set<string>();
  const authorDeletedRuleIds = new Set<string>();

  for (const g of startIr.groups) {
    if (deletedNodeIds.has(g.nodeId)) {
      deletedGroupIds.add(g.nodeId);
      for (const r of g.rules) authorDeletedRuleIds.add(r.nodeId);
      continue;
    }
    for (const r of g.rules) {
      if (deletedNodeIds.has(r.nodeId)) authorDeletedRuleIds.add(r.nodeId);
    }
  }

  const authorDeletedStores = startIr.stores.filter((s) => deletedNodeIds.has(s.nodeId));
  const deletedRawIds = new Set<string>(
    startIr.raw
      .filter(
        (f) =>
          deletedNodeIds.has(f.nodeId) ||
          (f.groupNodeId !== undefined && deletedGroupIds.has(f.groupNodeId)),
      )
      .map((f) => f.nodeId),
  );

  // Outs() resolution, recomputed from scratch whenever a new block lands:
  // a blocked store survives, so strips/rule removals recorded on its behalf
  // in the same pass must be undone, not patched over. Each recompute either
  // blocks at least one more author-deleted store or is final.
  const blockedStoreIds = new Set<string>();
  const blockWarnings = new Map<string, string>();
  let outs: OutsCascadeResult = {
    cascadeDeletedStoreIds: new Set(),
    cascadeDeletedRuleIds: new Set(),
    cascadeDeletedRawIds: new Set(),
    strippedOutsRefs: new Map(),
    notices: [],
    blocks: new Map(),
  };
  for (;;) {
    outs = resolveOutsCascade(startIr, {
      deletedGroupIds,
      authorDeletedRuleIds,
      deletedRawIds,
      authorDeletedStores: authorDeletedStores.filter((s) => !blockedStoreIds.has(s.nodeId)),
    });
    const newBlocks = [...outs.blocks].filter(([id]) => !blockedStoreIds.has(id));
    if (newBlocks.length === 0) break;
    for (const [id, warning] of newBlocks) {
      blockedStoreIds.add(id);
      blockWarnings.set(id, warning);
    }
  }

  const deletedStoreIds = new Set<string>([
    ...authorDeletedStores.filter((s) => !blockedStoreIds.has(s.nodeId)).map((s) => s.nodeId),
    ...outs.cascadeDeletedStoreIds,
  ]);
  const deletedRuleIds = new Set<string>([
    ...authorDeletedRuleIds,
    ...outs.cascadeDeletedRuleIds,
  ]);
  for (const id of outs.cascadeDeletedRawIds) deletedRawIds.add(id);

  const deletedLeafIds = new Set<string>([
    ...deletedGroupIds,
    ...deletedRuleIds,
    ...deletedStoreIds,
    ...deletedRawIds,
  ]);
  const deletedCommentIds = new Set<string>(
    startIr.comments
      .filter((c) => c.anchorRef !== undefined && deletedLeafIds.has(c.anchorRef.nodeId))
      .map((c) => c.nodeId),
  );

  return {
    deletedStoreIds,
    deletedGroupIds,
    deletedRuleIds,
    deletedRawIds,
    deletedCommentIds,
    strippedOutsRefs: outs.strippedOutsRefs,
    // Author order, so the conflict list reads in the order stores appear.
    warnings: authorDeletedStores
      .map((s) => blockWarnings.get(s.nodeId))
      .filter((w): w is string => w !== undefined),
    notices: outs.notices,
  };
}

/**
 * One outs()-cascade pass over the stores the author deleted (minus any
 * already known blocked). Returns either the blocks it found — the caller
 * recomputes with those stores surviving — or the final cascade.
 */
function resolveOutsCascade(
  startIr: KeyboardIR,
  input: {
    deletedGroupIds: ReadonlySet<string>;
    authorDeletedRuleIds: ReadonlySet<string>;
    deletedRawIds: ReadonlySet<string>;
    authorDeletedStores: IRStore[];
  },
): OutsCascadeResult {
  const empty: OutsCascadeResult = {
    cascadeDeletedStoreIds: new Set(),
    cascadeDeletedRuleIds: new Set(),
    cascadeDeletedRawIds: new Set(),
    strippedOutsRefs: new Map(),
    notices: [],
    blocks: new Map(),
  };
  if (input.authorDeletedStores.length === 0) return empty;

  const canon = canonicalStoreName(startIr);
  const constituentsOf = compositeConstituents(startIr, canon);
  const authorDeletedNames = new Set(input.authorDeletedStores.map((s) => s.name));
  const storeByName = new Map(startIr.stores.map((s) => [s.name, s]));

  // Suppression-owned rules count as surviving even when named in the
  // deletion set: carveFilterIr shields them in surviving groups (FR-021),
  // and naming the owned rule is the normal shape — resolving references
  // as if it were gone would delete the store under a rule that stays.
  const survivingGroups = startIr.groups
    .filter((g) => !input.deletedGroupIds.has(g.nodeId))
    .map((g) => ({
      ...g,
      rules: g.rules.filter(
        (r) => !input.authorDeletedRuleIds.has(r.nodeId) || r.ownedByBehaviour !== undefined,
      ),
    }));
  const survivingRaw = startIr.raw.filter((f) => !input.deletedRawIds.has(f.nodeId));
  // A rule emitting outs() parses as an opaque outs-expansion fragment, not
  // a typed rule; its producedOutput sketch carries the outs() reference.
  // Such a fragment is cascade-removed with the store (the rule-removal
  // ruling), so it must not also count as an opaque fragment naming the
  // store directly. Any OTHER fragment naming a deleted store blocks.
  const fragmentOutsDeletedStore = (f: (typeof survivingRaw)[number]): boolean =>
    (f.producedOutput ?? []).some(
      (el) => el.kind === "outs" && authorDeletedNames.has(canon(el.storeRef)),
    );
  const fragmentNames = fragmentNamedIdentifiers({
    raw: survivingRaw.filter((f) => !fragmentOutsDeletedStore(f)),
  });

  // Positional consumption is judged on the SURVIVING keyboard: a consumer
  // deleted in the same carve no longer consumes. Stores all stay present
  // for the analysis (the deleted constituent's own shape is what the
  // composite expands); cascade-removed rules only ever reduce consumption,
  // so judging before the cascade fixpoint can over-block, never under-block.
  const analysis = analyzeStores({ ...startIr, groups: survivingGroups, raw: survivingRaw });
  // The positional seed list lives in analyzeStores (single copy); names
  // are canonical, so a case-variant consumer still blocks.
  const positionalNames = positionalStoreConsumerNames(analysis);
  const isPositionalComposite = (name: string): boolean => positionalNames.has(name);

  const survivingRules = survivingGroups.flatMap((g) =>
    g.rules.map((rule) => ({ group: g, rule })),
  );
  const ruleStoreRefs = (rule: (typeof survivingRules)[number]["rule"]): string[] => {
    const names: string[] = [];
    for (const el of [...ruleContextElements(rule), ...rule.output]) {
      if ("storeRef" in el) names.push(canon(el.storeRef));
    }
    return names;
  };

  // --- Block phase ---------------------------------------------------------
  const blocks = new Map<string, string>();
  const block = (store: IRStore, reason: string) => {
    if (!blocks.has(store.nodeId)) {
      blocks.set(
        store.nodeId,
        `[carve] store "${store.name}" was not deleted: ${reason} ` +
          `Delete the referencing node in the same carve to proceed.`,
      );
    }
  };

  for (const store of input.authorDeletedStores) {
    if (fragmentNames.has(store.name.toLowerCase())) {
      block(
        store,
        `an opaque fragment names "${store.name}" directly, and raw fragment text cannot be ` +
          `rewritten safely to remove the reference.`,
      );
      continue;
    }
    for (const [composite, constituents] of constituentsOf) {
      if (!constituents.includes(store.name)) continue;
      if (authorDeletedNames.has(composite)) continue;
      if (isPositionalComposite(composite)) {
        block(
          store,
          `composite store "${composite}" expands it via outs(${store.name}) and is consumed ` +
            `positionally, so stripping the reference would misalign "${composite}" with its ` +
            `paired store.`,
        );
        break;
      }
    }
    if (blocks.has(store.nodeId)) continue;
    for (const { rule } of survivingRules) {
      if (rule.ownedByBehaviour === undefined) continue;
      if (rule.output.some((el) => el.kind === "outs" && canon(el.storeRef) === store.name)) {
        block(
          store,
          `a suppression-owned rule emits outs(${store.name}), and owned rules are never ` +
            `cascade-removed.`,
        );
        break;
      }
    }
  }
  // A composite emptied by stripping takes its referencing rules with it —
  // unless one is suppression-owned, which the filter shields. Simulate the
  // strip-empty fixpoint (nested composites included) and block the author
  // deletions feeding any emptied composite an owned rule still references.
  if (blocks.size === 0) {
    const emptiedNames = new Set<string>();
    let grew = true;
    while (grew) {
      grew = false;
      const doomedNames = new Set([...authorDeletedNames, ...emptiedNames]);
      for (const store of startIr.stores) {
        if (doomedNames.has(store.name)) continue;
        const { store: stripped, strippedRefs } = stripStoreBodyOutsRefs(
          store,
          doomedNames,
          canon,
        );
        if (strippedRefs.length > 0 && storeBodyIsEmpty(stripped)) {
          emptiedNames.add(store.name);
          grew = true;
        }
      }
    }
    for (const composite of emptiedNames) {
      const ownedConsumer = survivingRules.some(
        ({ rule }) =>
          rule.ownedByBehaviour !== undefined && ruleStoreRefs(rule).includes(composite),
      );
      if (!ownedConsumer) continue;
      // Block every author-deleted transitive constituent of the composite:
      // each one feeds the emptying, and the conflict must name a store the
      // author can choose not to delete.
      const seen = new Set<string>([composite]);
      const queue = [composite];
      while (queue.length > 0) {
        const name = queue.pop()!;
        for (const constituent of constituentsOf.get(name) ?? []) {
          if (seen.has(constituent)) continue;
          seen.add(constituent);
          queue.push(constituent);
          if (!authorDeletedNames.has(constituent)) continue;
          const store = storeByName.get(constituent);
          if (store !== undefined) {
            block(
              store,
              `stripping outs(${constituent}) would empty composite store "${composite}", ` +
                `which a suppression-owned rule still references.`,
            );
          }
        }
      }
    }
  }
  if (blocks.size > 0) return { ...empty, blocks };

  // --- Cascade phase -------------------------------------------------------
  const cascadeDeletedNames = new Set<string>();
  const cascadeDeletedRuleIds = new Set<string>();
  const cascadeDeletedRawIds = new Set<string>();
  const strippedOutsRefs = new Map<string, Set<string>>();
  const stripNotices: string[] = [];
  const emptiedNotices: string[] = [];
  const removedRuleNotices: string[] = [];

  let changed = true;
  while (changed) {
    changed = false;
    const doomedNames = new Set([...authorDeletedNames, ...cascadeDeletedNames]);

    // Strip outs(doomed) from surviving composites; one emptied by the
    // stripping is cascade-deleted in turn.
    for (const store of startIr.stores) {
      if (doomedNames.has(store.name)) continue;
      const { store: stripped, strippedRefs } = stripStoreBodyOutsRefs(store, doomedNames, canon);
      if (strippedRefs.length === 0) continue;
      let recorded = strippedOutsRefs.get(store.nodeId);
      if (recorded === undefined) {
        recorded = new Set();
        strippedOutsRefs.set(store.nodeId, recorded);
      }
      for (const ref of strippedRefs) {
        if (recorded.has(canon(ref))) continue;
        recorded.add(canon(ref));
        stripNotices.push(
          `[carve] removed dangling store-expansion reference outs(${ref}) from ` +
            `"${store.name}" because "${canon(ref)}" was deleted.`,
        );
        changed = true;
      }
      if (storeBodyIsEmpty(stripped) && !cascadeDeletedNames.has(store.name)) {
        cascadeDeletedNames.add(store.name);
        emptiedNotices.push(
          `[carve] removed composite store "${store.name}" because stripping its ` +
            `outs() reference(s) left it empty.`,
        );
        changed = true;
      }
    }

    // Rules emitting outs(author-deleted), and rules referencing a composite
    // this cascade emptied, are removed — never element-stripped.
    for (const { group, rule } of survivingRules) {
      if (cascadeDeletedRuleIds.has(rule.nodeId)) continue;
      const outsDoomed = rule.output.some(
        (el) => el.kind === "outs" && authorDeletedNames.has(canon(el.storeRef)),
      );
      const refsCascadeDeleted = ruleStoreRefs(rule).some((n) => cascadeDeletedNames.has(n));
      if (!outsDoomed && !refsCascadeDeleted) continue;
      cascadeDeletedRuleIds.add(rule.nodeId);
      removedRuleNotices.push(
        `[carve] removed rule ${rule.nodeId} in group "${group.name}" because it referenced ` +
          `a deleted store.`,
      );
      changed = true;
    }

    // Opaque rule fragments emitting outs(author-deleted), or referencing a
    // composite this cascade emptied, are removed the same way.
    for (const frag of survivingRaw) {
      if (cascadeDeletedRawIds.has(frag.nodeId)) continue;
      const refs = (frag.producedOutput ?? [])
        .filter((el) => "storeRef" in el)
        .map((el) => canon((el as { storeRef: string }).storeRef));
      const outsDoomed = (frag.producedOutput ?? []).some(
        (el) => el.kind === "outs" && authorDeletedNames.has(canon(el.storeRef)),
      );
      if (!outsDoomed && !refs.some((n) => cascadeDeletedNames.has(n))) continue;
      cascadeDeletedRawIds.add(frag.nodeId);
      removedRuleNotices.push(
        `[carve] removed rule ${frag.nodeId} because it referenced a deleted store.`,
      );
      changed = true;
    }
  }

  return {
    cascadeDeletedStoreIds: new Set(
      [...cascadeDeletedNames]
        .map((name) => storeByName.get(name)?.nodeId)
        .filter((id): id is string => id !== undefined),
    ),
    cascadeDeletedRuleIds,
    cascadeDeletedRawIds,
    strippedOutsRefs,
    notices: [...stripNotices, ...emptiedNotices, ...removedRuleNotices],
    blocks,
  };
}
