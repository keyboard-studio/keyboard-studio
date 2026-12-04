/**
 * classifyRemovalCapabilities -- one-shot removal-capability classifier.
 *
 * Runs after recognizePatterns() has annotated rules with ownedByPattern.
 * Returns a Map whose keying contract the studio depends on:
 *
 *   rule.nodeId         -> RemovalCapability  (every rule in every group)
 *   frag.nodeId         -> "not-removable:opaque"  (every RawKmnFragment)
 *   outputStore.nodeId  -> "removable:slot-fill"   (alias for any parallel-index
 *                          fan-out rule -- the S-02 deadkey body AND the bare
 *                          transliteration shape -- so slot tiles keyed by
 *                          "<outputStoreNodeId>#<i>" can resolve by stripping
 *                          the "#<i>" suffix)
 *
 * Classification decision order (first match wins, per km-strategy):
 *   1. not-removable:opaque           -- node is a RawKmnFragment (in ir.raw)
 *  1a. not-removable:opaque           -- rule output holds a set / save / reset /
 *                                        call / return statement (spec 116 typed
 *                                        these; such a rule was a whole-rule
 *                                        fragment before, so it keeps that
 *                                        posture).
 *  1b. not-removable:opaque           -- rule contains a name-carrying deadkey
 *                                        element (#2238 guard, km-lead ruling:
 *                                        named-deadkey rules keep the posture
 *                                        they had as fragments until a separate
 *                                        consumer ruling reclassifies them).
 *                                        MUST precede the alias emission and
 *                                        Decision 2: the alias would otherwise
 *                                        leak "removable:slot-fill" for a named
 *                                        fan-out's output store, and ownership
 *                                        inheritance would override the posture.
 *  1c. S-06 settlement (#2235, queue-2235-ruling.md §2) -- doctrine:
 *                                        capability follows shape. Ownership
 *                                        inheritance is the exception and must
 *                                        be argued per strategy with shape
 *                                        evidence (as S-02's was); it is never
 *                                        the default consequence of being
 *                                        recognized. For S-06-owned rules:
 *                                        Decision 1b YIELDS (scoped exemption —
 *                                        S-06 ownership only; the F3 pin, an
 *                                        S-02-owned named body stays opaque,
 *                                        is preserved), Decision 2 blanket
 *                                        inheritance does NOT apply, and each
 *                                        member takes a per-member shape
 *                                        verdict on the cleaned context over
 *                                        the deadkey-element union: a
 *                                        single-`index` parallel fan-out
 *                                        member -> removable:slot-fill (+ the
 *                                        output-store alias); every other
 *                                        member takes its ordinary unowned
 *                                        shape verdict (arming -> catch-all;
 *                                        edge / notany-fallback / double-press
 *                                        -> context-sensitive). Net effect is
 *                                        exactly the unowned shape table —
 *                                        recognition is non-regressive by
 *                                        construction (gate 2 of #2235).
 *                                        STAMP-SCOPING CONDITION: these
 *                                        verdicts are sound BECAUSE the
 *                                        recognizer issues the
 *                                        `strategyId: "S-06"` stamp only for
 *                                        the two-trigger chain sense (spec
 *                                        007 §7.3 citation forms). Any future
 *                                        rule-6 (family selection) or rule-8
 *                                        (pending-letter) recognizer must
 *                                        re-open this settlement before
 *                                        stamping "S-06".
 *   2. Inherit ownedByPattern         -- rule is co-owned by a recognizer cluster
 *                                        (e.g. S-02 trigger/fallback/escape rules);
 *                                        inherits the cluster's removal story via
 *                                        capabilityForStrategy(strategyId).
 *                                        WHY this precedes context-sensitive: a
 *                                        recognizer-claimed cluster member already has
 *                                        an authoritative removal verdict from the
 *                                        strategy that owns it. Applying the generic
 *                                        context heuristic after the fact would label
 *                                        one co-owned member (e.g. an escape/fallback
 *                                        rule with context.length===2) not-removable
 *                                        while its siblings are removable — a
 *                                        contradictory split within one cluster.
 *   3. removable:slot-fill            -- isBody() true (S-02 body rule with shape
 *                                        [dk(D), any(S)] + index(OUT,2)).
 *                                        Checked BEFORE context-sensitive because the
 *                                        body shape has context.length===2 but is a
 *                                        recognized S-02 form that MUST be slot-fill.
 *                                        Also emits an alias entry for the output-
 *                                        store nodeId (see alias note below).
 *  3b. removable:slot-fill            -- isParallelIndexFanOut() true and !isBody()
 *                                        Handles non-deadkey fan-out rules such as
 *                                        bare-any whole-layout transliteration:
 *                                        [any(K)] > index(U, 1).
 *                                        Checked BEFORE context-sensitive so that
 *                                        bare-any rules (context.length===1, offset===1)
 *                                        are correctly labeled removable:slot-fill
 *                                        rather than falling through to unknown.
 *                                        Also emits an alias entry for the output-store
 *                                        nodeId (see alias note below).
 *   4. not-removable:context-sensitive -- rule has prior context: context.length > 1
 *                                        or a context(N) element on the LHS.
 *                                        Covers S-03 and conservatively S-05/S-07/S-09.
 *   5. removable:simple               -- isS01() true (S-01 direct vkey->char rule).
 *   6. not-removable:unknown          -- catch-all (everything else).
 *
 * Alias note: the outputStore.nodeId -> "removable:slot-fill" alias is emitted
 * whenever isParallelIndexFanOut(rule) is true, regardless of whether the body's
 * label came from ownership (step 2) or the shape checks (steps 3/3b). This keeps
 * the alias contract intact for IRs where recognizePatterns() was not applied.
 * (fanShape is a strict superset of bodyShape, so the alias always fires for S-02
 * bodies too.) Since #2233 the alias ALSO fires for a rule with a single index()
 * output that is owned by an S-02 pattern: the generalised S-02 fan-out shapes
 * (codec `+` separator in the raw context, postfix prefix char) are invisible to
 * the raw-context fanShape check, and ownership is the authoritative signal.
 * Un-owned generalised shapes earn no alias — shape-based admission stays
 * exactly as conservative as before.
 *
 * Scope: walks ir.groups / ir.stores / ir.raw only.
 * Touch-layout (S-13) nodes are not classified and receive no map entry.
 */

import type { IRRule, KeyboardIR, OutputElement, Pattern } from "@keyboard-studio/contracts";
import { ruleContextElements } from "../shared/rule-shape.js";
import type { RemovalCapability } from "@keyboard-studio/contracts";
import { isNamedDeadkeyElement, storeHasOuts, withoutOutsStores } from "@keyboard-studio/contracts";
import { isS01 } from "./rules/s01-simple-swap.js";
import { isBody } from "./rules/s02-deadkey-single-tap.js";
import { isParallelIndexFanOut } from "./rules/parallel-index-fanout.js";

/** An option-store or call/return statement in output position (typed by spec 116). */
function isStatementElement(el: OutputElement): boolean {
  return el.kind === "set" || el.kind === "save" || el.kind === "reset" || el.kind === "call" || el.kind === "return";
}
import { isS06FanOutMember } from "./s06-families.js";
import { findStoreExact } from "../ir-query/index.js";

/** Resolve the RemovalCapability for an owning pattern by strategyId. */
function capabilityForStrategy(strategyId: string | undefined): RemovalCapability {
  if (strategyId === "S-01") return "removable:simple";
  if (strategyId === "S-02") return "removable:slot-fill";
  // S-06 deliberately grants nothing by strategy alone (#2235 settlement,
  // Decision 1c above): S-06-owned rules never reach this function — they
  // take per-member shape verdicts in the rule loop.
  // Other recognized strategies are not yet removable in v1.
  return "not-removable:unknown";
}

/** True if the rule's LHS carries any form of prior context (other than S-02 body). */
function isContextSensitive(rule: IRRule): boolean {
  const context = ruleContextElements(rule);
  if (context.length > 1) return true;
  return context.some((el) => el.kind === "context");
}

/**
 * Classify every rule node in the IR and return a Map of nodeId -> RemovalCapability.
 *
 * @param ir  The KeyboardIR produced by parse() + recognizePatterns().
 * @returns   Classification map (see module-level keying contract above).
 */
export function classifyRemovalCapabilities(source: KeyboardIR): Map<string, RemovalCapability> {
  const result = new Map<string, RemovalCapability>();
  // Stores holding `outs()` were opaque fragments before spec 116 typed them: they carry
  // the opaque label below, and the walk reads the IR without them (as it always has).
  const ir = withoutOutsStores(source);

  // --- Decision 1: opaque fragments ---
  for (const frag of ir.raw) {
    result.set(frag.nodeId, "not-removable:opaque");
  }
  for (const store of source.stores) {
    if (storeHasOuts(store)) result.set(store.nodeId, "not-removable:opaque");
  }

  // Build a lookup: patternId -> Pattern (for ownedByPattern resolution).
  const patternById = new Map<string, Pattern>();
  for (const p of ir.recognizedPatterns) {
    patternById.set(p.id, p);
  }

  // --- Walk all groups ---
  for (const group of ir.groups) {
    for (const rule of group.rules) {
      // Ownership context for this rule, resolved once: the #2235 S-06
      // settlement (Decision 1c) keys both the 1b exemption and the
      // per-member verdicts off the OWNING PATTERN's strategy, consulted
      // via patternById (built above, before the rule loop).
      const owningPattern =
        rule.ownedByPattern !== undefined
          ? patternById.get(rule.ownedByPattern)
          : undefined;
      const ownedByS06 = owningPattern?.strategyId === "S-06";
      const s06FanOut = ownedByS06 && isS06FanOutMember(rule);

      // Decision 1a: an option-store or call/return statement in the output. The
      // codec kept such a rule whole as an opaque fragment (labelled above); typed,
      // it keeps the posture it had.
      if (rule.output.some(isStatementElement)) {
        result.set(rule.nodeId, "not-removable:opaque");
        continue;
      }

      // Decision 1b (#2238 guard): a rule containing a name-carrying deadkey
      // element in context or output keeps the not-removable:opaque posture
      // it had when the codec represented it as a RawKmnFragment. This check
      // is FIRST in the loop — before the alias emission below and before
      // Decision 2 (ownership) — and depends on nothing but the element kind,
      // so no present or future shape predicate can leak a removable verdict
      // for a name-keyed rule.
      // Scoped exemption (#2235 settlement §2.3): the guard YIELDS for a
      // rule owned by an S-06 pattern — those rules take the per-member
      // shape verdicts below. S-06-ownership-scoped only: an S-02-owned
      // named body stays opaque (test F3's pin is preserved).
      if (
        !ownedByS06 &&
        (ruleContextElements(rule).some(isNamedDeadkeyElement) ||
          rule.output.some(isNamedDeadkeyElement))
      ) {
        result.set(rule.nodeId, "not-removable:opaque");
        continue;
      }

      // Compute shape predicates once — used both for alias emission and branching.
      // fanShape is a superset of bodyShape; both are computed early and independently
      // of which branch assigns the final label.
      const bodyShape = isBody(rule);
      const fanShape = isParallelIndexFanOut(rule);

      // Alias: emit outputStore.nodeId -> removable:slot-fill whenever the rule
      // matches the general fan-out shape (fanShape covers both S-02 bodies and
      // bare-any transliteration rules), regardless of which branch below labels
      // the rule.  Gating on fanShape (not bodyShape) ensures the alias is also
      // emitted for output stores referenced by bare-any rules like Bamum's
      // any(defaultK) > index(defaultU, 1).
      //
      // #2233: fanShape reads the RAW context, so it cannot see the S-02
      // generalised fan-out shapes (the codec's `+` separator element and the
      // postfix prefix char both break its raw alignment check).  An S-02
      // Pattern's ownership is the stronger signal: a rule owned by an S-02
      // pattern with a single index() output earns the alias through
      // ownership.  isParallelIndexFanOut itself is NOT widened — it also
      // fires for un-owned rules at Decision 3b, where shape-only admission
      // must stay conservative.
      const ownedByS02 =
        rule.ownedByPattern !== undefined &&
        patternById.get(rule.ownedByPattern)?.strategyId === "S-02";
      // #2235: an S-06-owned fan-out member earns the alias through its
      // cleaned/union shape (s06FanOut) — the raw fanShape check cannot see
      // named deadkeys or a `+`-separated context.
      if (fanShape || ownedByS02 || s06FanOut) {
        const outEl = rule.output[0];
        // fanShape already guarantees a single index() output; this re-check is a
        // type narrow for outEl, not a fresh condition.
        if (outEl !== undefined && outEl.kind === "index") {
          const outStore = findStoreExact(ir, outEl.storeRef);
          if (outStore !== undefined) {
            result.set(outStore.nodeId, "removable:slot-fill");
          }
        }
      }

      // Decision 2: inherit ownedByPattern (ownership is a stronger signal than
      // the generic context heuristic — a recognizer-claimed cluster member inherits
      // the cluster's removal story; avoids labeling one co-owned member not-removable
      // while siblings are removable, e.g. an S-02 escape/fallback rule whose
      // context.length===2 would otherwise trigger the context-sensitive branch).
      //
      // S-06 exception (#2235 settlement, Decision 1c): blanket inheritance
      // does NOT apply. A fan-out member earns slot-fill by shape; every
      // other member falls THROUGH to the ordinary unowned shape decisions
      // below (3/3b/4/5/6) — exactly the verdict it would carry unrecognized.
      if (rule.ownedByPattern !== undefined) {
        if (ownedByS06) {
          if (s06FanOut) {
            result.set(rule.nodeId, "removable:slot-fill");
            continue;
          }
          // Not a fan-out member: no inheritance — fall through.
        } else {
          const inherited = capabilityForStrategy(owningPattern?.strategyId);
          result.set(rule.nodeId, inherited);
          continue;
        }
      }

      // Decision 3: S-02 body rule (un-owned bodies — when the classifier runs on
      // an IR where recognizePatterns() wasn't applied, the body still gets slot-fill).
      if (bodyShape) {
        result.set(rule.nodeId, "removable:slot-fill");
        continue;
      }

      // Decision 3b: general parallel-index fan-out rule that is not an S-02 body
      // (reaching here implies !bodyShape).  Covers bare-any whole-layout
      // transliteration rules such as [any(K)] > index(U, 1) where context.length===1
      // and offset===1.  Placed BEFORE context-sensitive so these single-element-
      // context rules are correctly labeled removable:slot-fill rather than falling
      // through to the unknown catch-all.
      if (fanShape) {
        result.set(rule.nodeId, "removable:slot-fill");
        continue;
      }

      // Decision 4: context-sensitive (rules with prior context, excluding S-02 body,
      // general fan-out, and owned cluster members already handled above)
      if (isContextSensitive(rule)) {
        result.set(rule.nodeId, "not-removable:context-sensitive");
        continue;
      }

      // Decision 5: S-01 simple swap
      if (isS01(rule, group.name)) {
        result.set(rule.nodeId, "removable:simple");
        continue;
      }

      // Decision 6: catch-all
      result.set(rule.nodeId, "not-removable:unknown");
    }
  }

  return result;
}
