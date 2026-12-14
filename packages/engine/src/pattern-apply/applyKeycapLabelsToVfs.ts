// Keycap labels for mechanism assignments: updates `.kvks` and
// `.keyman-touch-layout` VFS entries so the OSK preview shows the correct
// characters on the keycaps after S-01 (direct-key swap) and S-08
// (AltGr/RightAlt) mechanism assignments.
//
// The VirtualFS is mutated in-place; the studio never writes to host disk
// during authoring (spec §11).
//
// The two halves take different routes, deliberately:
//   - The `.kvks` half goes through the ADR 0005 single producer
//     (kvksProjection.ts): the assignment-decided cells are merged into
//     the parsed base file and re-emitted through the kvks codec, so
//     header flags, font, bitmaps, untouched keys and their hand-set
//     labels are preserved. This replaced the regex text patcher once
//     the codec reached byte fidelity across the shipped corpus — the
//     revisit trigger the old Case B ruling named.
//   - The touch half stays a raw splice (Case B): it runs at
//     VFS-projection time with no live TouchLayoutIR handed to it, and
//     splicing the parsed tree keeps every member the touch parser does
//     not model intact, where a parse → emit round trip would drop that
//     unmodelled surface (the enumerated list is in
//     applyTouchAssignmentsToRawJson.ts's header).
//
// Mapping of strategy → layer ids (GATE-confirmed):
//   S-01 unshifted        → kvks shift="" / touch layer "default"
//   S-01 shift            → kvks shift="S" / touch layer "shift"
//   S-08 (modifier_as_layer_switch, arbitrary combo up to 4 tokens) → see
//     modifierCombos.ts's comboToKvksShiftToken / comboToTouchLayerId. RALT
//     alone and SHIFT+RALT ("RA"/"SRA", "rightalt"/"rightalt-shift") are the
//     two combos previously hard-coded here; any other combo now routes
//     through the same lookup. Combos containing CAPS/NCAPS have no kvks
//     token (comboToKvksShiftToken returns null — `.kvks` has no caps-lock
//     layer) and are skipped for THAT surface only; they still get a real
//     `.keyman-touch-layout` layer (comboToTouchLayerId never returns null —
//     touch has its own genuine caps-lock-state layers) — never an error,
//     and never silently folded into another layer.
//
// S-01's `kmnRules` slot value may hold MULTIPLE newline-separated rule
// lines (e.g. a CAPS-handling case-pair quad — see shiftRules.ts's
// buildCasePairRuleLines). Each line is parsed independently: its modifiers
// decide whether it targets the base or shift keycap, and CAPS-state lines
// (modifiers containing `CAPS`, as opposed to `NCAPS`) are skipped entirely
// since they describe the caps-lock-on view, not a distinct OSK keycap.

import type { MechanismAssignment, VirtualFS } from "@keyboard-studio/contracts";
import { readVfsText, resolveOskAssetPaths } from "./oskAssetShared.js";
import { projectKvksText, type KvksAssignmentCell } from "./kvksProjection.js";
import {
  comboToKvksShiftToken,
  comboToTouchLayerId,
  parseKeySpec,
  type ModifierToken,
} from "./modifierCombos.js";
import { serializeTouchLayoutDocument, tryParseTouchLayoutDocument } from "../touch-layout/touchLayoutDocument.js";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

/** A single keycap label substitution to apply across both asset files. */
interface KeycapTarget {
  /** Virtual key identifier, e.g. "K_A". */
  vkey: string;
  /** The new character to display on the keycap. */
  char: string;
  /**
   * `.kvks` shift attribute value, e.g. "" | "S" | "RA" | "SRA" | "C" | ...
   * `null` when the combo carries CAPS/NCAPS — no distinct kvks layer exists
   * for a caps-lock state, so this surface is skipped for that target.
   */
  kvksLayer: string | null;
  /**
   * `.keyman-touch-layout` layer id, e.g. "default" | "shift" | "rightalt" | ...
   * In practice this is never actually `null` for any target this module
   * constructs — `parseS01RuleLine` only ever sets `"shift"`/`"default"`
   * literals, and `comboToTouchLayerId` (S-08 path) no longer returns `null`
   * for any combo, including CAPS/NCAPS-bearing ones (real shipped
   * `.keyman-touch-layout` files ship genuine `caps`/`rightalt-caps` layers —
   * touch has its own caps-lock-state layer, unlike `.kvks`). The field stays
   * `string | null` defensively since `comboToTouchLayerId`'s own return type
   * is still `string | null`.
   */
  touchLayer: string | null;
  /**
   * The S-08 combo tokens, present only for modifier_as_layer_switch
   * targets. Drives (a) whether a missing kvks layer may be synthesized —
   * S-01 targets (undefined here) never synthesize, matching pre-existing
   * behavior — and (b) whether the synthesized layer needs `<usealtgr/>`
   * (only combos containing RALT need it).
   */
  combo?: readonly ModifierToken[];
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Patch `.kvks` and `.keyman-touch-layout` VFS entries so the OSK preview
 * shows swapped characters on keycaps for S-01 and S-08 mechanism assignments.
 *
 * For S-01 assignments each `kmnRules` line routes to its own keycap — base
 * or shift, per that line's modifiers (a CAPS-handling case-pair quad
 * therefore patches both the base and shift keycaps from a single
 * assignment); for S-08 (AltGr/RightAlt) assignments the AltGr layer is
 * patched. Only `modality === "physical"` entries are processed —
 * touch-layout and kvks are both driven from the physical side.
 *
 * @param vfs         The in-memory virtual filesystem for the keyboard project.
 * @param keyboardId  The keyboard identifier (used to derive default asset paths).
 * @param assignments Flat list of mechanism assignments (all modalities/scopes).
 * @returns `{ warnings }` — diagnostic messages for any non-fatal issues.
 */
export function applyKeycapLabelsToVfs(
  vfs: VirtualFS,
  keyboardId: string,
  assignments: ReadonlyArray<MechanismAssignment>,
): { warnings: string[] } {
  const warnings: string[] = [];

  // -------------------------------------------------------------------------
  // Step 1 — collect swap-keycap targets from physical assignments.
  // -------------------------------------------------------------------------
  const targets: KeycapTarget[] = [];

  for (const assignment of assignments) {
    if (assignment.modality !== "physical") continue;

    const char = assignment.target;
    if (!char) continue;

    for (const mechanism of assignment.mechanisms) {
      const { strategyId, slotValues } = mechanism;

      if (strategyId === "S-01") {
        // kmnRules slot may hold multiple newline-separated rule lines, e.g.
        // a CAPS-handling case-pair quad:
        //   "+ [NCAPS K_E] > U+03B8\n+ [NCAPS SHIFT K_E] > U+0398\n
        //    + [CAPS K_E] > U+0398\n+ [CAPS SHIFT K_E] > U+03B8"
        // Parse each line independently so a base assignment and its
        // shift-layer companion land on distinct keycaps instead of the
        // companion's target overwriting the base keycap.
        const kmnRules = slotValues?.["kmnRules"] ?? "";
        for (const line of kmnRules.split("\n")) {
          const target = parseS01RuleLine(line, char);
          if (target) targets.push(target);
        }
      } else if (strategyId === "S-08") {
        // altgrKeyList slot example: "[RALT K_A]", "[SHIFT RALT K_A]", or any
        // other combo of up to 4 tokens per modifierCombos.ts's exclusion
        // matrix (e.g. "[CTRL ALT K_A]").
        const altgrKeyList = slotValues?.["altgrKeyList"] ?? "";
        const parsed = parseKeySpec(altgrKeyList);
        if (parsed && parsed.vkey) {
          targets.push({
            vkey: parsed.vkey,
            char,
            kvksLayer: comboToKvksShiftToken(parsed.tokens),
            touchLayer: comboToTouchLayerId(parsed.tokens),
            combo: parsed.tokens,
          });
        }
      }
    }
  }

  // De-duplicate targets that collapse to the same (vkey, kvksLayer, char) —
  // cheap guard against redundant writes if rule-line parsing ever produces
  // overlapping entries (e.g. a base-only line alongside an NCAPS base line
  // with identical output, which buildStartRuleLines never actually emits
  // together, but the guard costs nothing).
  const seen = new Set<string>();
  const dedupedTargets = targets.filter((t) => {
    const key = JSON.stringify([t.vkey, t.kvksLayer, t.char]);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });

  // Nothing to patch — return immediately.
  if (dedupedTargets.length === 0) {
    return { warnings };
  }

  // -------------------------------------------------------------------------
  // Step 2 — locate asset paths from the .kmn header stores (with fallback).
  // -------------------------------------------------------------------------
  const { kvksPath, touchPath } = resolveOskAssetPaths(vfs, keyboardId);

  // -------------------------------------------------------------------------
  // Step 3 — project .kvks through the single producer (kvksProjection).
  // -------------------------------------------------------------------------
  patchKvks(vfs, kvksPath, keyboardId, dedupedTargets, warnings);

  // -------------------------------------------------------------------------
  // Step 4 — patch .keyman-touch-layout (JSON round-trip).
  // -------------------------------------------------------------------------
  patchTouchLayout(vfs, touchPath, dedupedTargets);

  return { warnings };
}

// ---------------------------------------------------------------------------
// Internal helpers
// ---------------------------------------------------------------------------

/**
 * Parse a single S-01 `.kmn` rule line — `+ [<modifiers> VKEY] > <rhs>` —
 * into a {@link KeycapTarget}, or `undefined` when the line should not
 * produce a keycap (no bracket, or an explicit-CAPS-state modifier).
 *
 * - Lines whose modifiers include `CAPS` (the caps-lock-ON state, distinct
 *   from `NCAPS`) are skipped: the OSK keycap always shows the caps-off
 *   view, so a `[CAPS K_X]` line describes a state with no keycap of its
 *   own.
 * - Modifiers including `SHIFT` route to the shift keycap (`kvksLayer: "S"`,
 *   `touchLayer: "shift"`); otherwise the base keycap (`kvksLayer: ""`,
 *   `touchLayer: "default"`).
 * - The display char is decoded from the RHS (`U+XXXX` codepoint tokens,
 *   concatenated; a quoted literal is used as-is) so a companion's shifted
 *   output doesn't require the caller to have passed the right `char` in —
 *   `fallbackChar` (the assignment's `target`) is only used when the RHS
 *   can't be decoded, for backward compatibility with pre-existing simple
 *   single-rule callers.
 */
function parseS01RuleLine(line: string, fallbackChar: string): KeycapTarget | undefined {
  const bracketMatch = /\[([^\]]+)\]/.exec(line);
  if (!bracketMatch) return undefined;

  const tokens = (bracketMatch[1] ?? "").trim().split(/\s+/);
  const vkey = tokens[tokens.length - 1] ?? "";
  if (!vkey) return undefined;

  const modifiers = tokens.slice(0, -1);
  // Explicit caps-lock-ON state — not a distinct OSK keycap. NCAPS is fine.
  if (modifiers.includes("CAPS")) return undefined;

  const isShift = modifiers.includes("SHIFT");

  const rhs = line.split(">")[1]?.trim() ?? "";
  const char = decodeRhsChar(rhs) ?? fallbackChar;
  if (!char) return undefined;

  return isShift
    ? { vkey, char, kvksLayer: "S", touchLayer: "shift" }
    : { vkey, char, kvksLayer: "", touchLayer: "default" };
}

/**
 * Decode a `.kmn` rule RHS into its display string.
 *
 * Handles one or more whitespace-separated `U+XXXX` codepoint tokens
 * (concatenated — this is how a multi-codepoint grapheme is expressed) and
 * single-quoted literals (`'x'`). Returns `undefined` when the RHS matches
 * neither shape, so the caller can fall back to the assignment's `target`.
 */
function decodeRhsChar(rhs: string): string | undefined {
  if (rhs === "") return undefined;

  const quoted = /^'(.*)'$/.exec(rhs);
  if (quoted) return quoted[1] ?? "";

  const cpTokens = rhs.trim().split(/\s+/);
  let decoded = "";
  for (const token of cpTokens) {
    const cpMatch = /^U\+([0-9A-Fa-f]+)$/.exec(token);
    if (!cpMatch) return undefined;
    decoded += String.fromCodePoint(parseInt(cpMatch[1] ?? "0", 16));
  }
  return decoded || undefined;
}

/**
 * Project the assignment-decided cells into the `.kvks` file in the VFS,
 * through the ADR 0005 single producer (kvksProjection.ts): parse the
 * base file, merge the decided cells, emit. Everything the assignments
 * do not decide — flags, font, bitmaps, untouched keys and hand-set
 * labels — is preserved by the codec round trip.
 */
function patchKvks(
  vfs: VirtualFS,
  kvksPath: string,
  keyboardId: string,
  targets: KeycapTarget[],
  warnings: string[],
): void {
  const entry = vfs.get(kvksPath);
  if (entry === undefined) {
    warnings.push(
      `[applyKeycapLabels] no .kvks found for ${keyboardId}, desktop keycap labels not updated`,
    );
    return;
  }
  if (entry.isBinary) {
    warnings.push(
      `[applyKeycapLabels] .kvks at "${kvksPath}" is marked binary — cannot project keycap labels`,
    );
    return;
  }

  const xml =
    typeof entry.content === "string"
      ? entry.content
      : new TextDecoder().decode(entry.content as Uint8Array);

  const cells: KvksAssignmentCell[] = [];
  for (const { vkey, char, kvksLayer, combo } of targets) {
    // CAPS/NCAPS combos have no kvks layer at all — skip this surface, not an error.
    if (kvksLayer === null) continue;
    cells.push({
      vkey,
      label: char,
      shift: kvksLayer,
      // Only modifier-layer (S-08) targets synthesize a missing layer;
      // S-01 base/shift layers are assumed to already exist.
      synthesizeLayer: combo !== undefined,
      useAltGr: combo?.includes("RALT") ?? false,
    });
  }
  if (cells.length === 0) return;

  const result = projectKvksText(xml, cells);
  warnings.push(...result.warnings);
  // Write back only when a cell actually changed the file — an
  // unconditional set would churn the VFS (and any downstream
  // mtime/dirty tracking) even when every label already matched.
  if (result.changed) {
    vfs.set(kvksPath, result.text, false);
  }
}

/**
 * Patch the `.keyman-touch-layout` JSON file in the VFS for all keycap targets.
 *
 * Walks `platforms → layers → rows → keys` and sets `key.text` for any key
 * whose `id` matches the target vkey on the target layer.  Missing keys are
 * silently skipped (they may not exist in every touch layout).
 */
function patchTouchLayout(
  vfs: VirtualFS,
  touchPath: string,
  targets: KeycapTarget[],
): void {
  // Touch layout is optional — skip silently when absent or binary.
  const raw = readVfsText(vfs, touchPath);
  if (raw === undefined) return;

  // Malformed JSON (or not an object) — skip silently.
  const data = tryParseTouchLayoutDocument(raw);
  if (data === undefined) return;

  // Build a lookup: touchLayer → vkey → char
  // touchLayer is never actually null for a target this module constructs
  // (see KeycapTarget.touchLayer's doc — touch has its own caps-lock-state
  // layer, unlike .kvks) — this guard is kept purely defensively since the
  // field's declared type is still `string | null`.
  const patchMap = new Map<string, Map<string, string>>();
  for (const { vkey, char, touchLayer } of targets) {
    if (touchLayer === null) continue;
    if (!patchMap.has(touchLayer)) patchMap.set(touchLayer, new Map());
    patchMap.get(touchLayer)!.set(vkey, char);
  }

  // Touch layout shape: { platforms: { <platform>: { layer: [...] } } }
  // `platforms` may be the top-level object itself or nested under a key.
  const topObj = data as Record<string, unknown>;

  // Collect all objects that have a `layer` array — these are platform objects.
  const platformObjects: Record<string, unknown>[] = [];

  for (const val of Object.values(topObj)) {
    if (val && typeof val === "object" && !Array.isArray(val)) {
      const maybeP = val as Record<string, unknown>;
      if (Array.isArray(maybeP["layer"])) {
        platformObjects.push(maybeP);
      }
    }
  }

  if (platformObjects.length === 0) {
    // Try the top-level object itself in case the file IS the platform object.
    if (Array.isArray(topObj["layer"])) {
      platformObjects.push(topObj);
    }
  }

  let changed = false;
  for (const platform of platformObjects) {
    const layers = platform["layer"] as unknown[];
    for (const layer of layers) {
      if (!layer || typeof layer !== "object") continue;
      const layerObj = layer as Record<string, unknown>;
      const layerId = layerObj["id"];
      if (typeof layerId !== "string") continue;

      const vkeyMap = patchMap.get(layerId);
      if (!vkeyMap) continue;

      const rows = layerObj["row"];
      if (!Array.isArray(rows)) continue;

      for (const row of rows) {
        if (!row || typeof row !== "object") continue;
        const rowObj = row as Record<string, unknown>;
        const keys = rowObj["key"];
        if (!Array.isArray(keys)) continue;

        for (const key of keys) {
          if (!key || typeof key !== "object") continue;
          const keyObj = key as Record<string, unknown>;
          const keyId = keyObj["id"];
          if (typeof keyId !== "string") continue;

          const newChar = vkeyMap.get(keyId);
          if (newChar !== undefined && keyObj["text"] !== newChar) {
            keyObj["text"] = newChar;
            changed = true;
          }
        }
      }
    }
  }

  // Write back only when a keycap text actually changed — mirrors patchKvks and
  // applyCarveKeycapRemovalsToVfs. A no-op re-serialize would also needlessly
  // reformat the JSON (2-space) even when nothing matched.
  if (changed) {
    vfs.set(touchPath, serializeTouchLayoutDocument(data), false);
  }
}
