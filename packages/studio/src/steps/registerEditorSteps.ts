// registerEditorSteps — adapt P4a editor adapters into EditorStep descriptors.
//
// T023 (P4b foundation). Each gallery and wizard panel adapter from
// editors/adapters/ becomes an EditorStep with a declared id, title,
// inputs, and writes. The manifest (manifest.ts) sources the actual
// ordered Steps from this list.
//
// Boundary: steps/ -> editors/ is allowed by the steps-layer depcruise rule.
// steps/ -> stores/ and steps/ -> lib/ are forbidden — this file imports neither.
//
// inputs/writes: galleries and panels are rich-editor surfaces that drive
// the working copy directly (carve deletions, mechanism assignments, touch
// assignments). The IRPath declarations here are the authoritative static
// declarations for the completeness graph; the actual writes happen in the
// store at runtime.
//
// Pool ↔ manifest reconciliation:
//   - scaffoldStep was declared here but never placed in the manifest. The
//     copy-track scaffold parameters (keyboardId, displayName) are collected
//     by ProjectNameStepFactoryComponent and passed through its onComplete result —
//     no separate scaffold step needed. scaffoldStep removed from the pool.

import { irPath } from "@keyboard-studio/contracts";
import type { EditorStep } from "./types.ts";
import { CARVE_WRITES, ADD_GALLERY_WRITES, TOUCH_WRITES, DEADKEY_WRITES } from "./editorMutate.ts";
import { CarveAdapter } from "../editors/adapters/carveAdapter.tsx";
import { DeadkeyAdapter } from "../editors/adapters/deadkeyAdapter.tsx";
import { AddPhysicalAdapter } from "../editors/adapters/addPhysicalAdapter.tsx";
import { AddTouchAdapter } from "../editors/adapters/addTouchAdapter.tsx";
import { TouchSeedSourceHost } from "../survey/touchSeedSource/TouchSeedSourceHost.tsx";
import { OskEditorAdapter } from "../editors/adapters/oskAdapter.tsx";
import { FallbackPolicyAdapter } from "../editors/adapters/fallbackPolicyAdapter.tsx";
import { CssEditor } from "../editors/assignLoop/CssEditor.tsx";
import { HtmlEditor } from "../editors/assignLoop/HtmlEditor.tsx";
import { LanguageListHost } from "../survey/languageList/LanguageListHost.tsx";
import { MissingLettersHost } from "../survey/openWalk/MissingLettersHost.tsx";
import { UpgradesHost } from "../survey/openWalk/UpgradesHost.tsx";
import { IconEditor } from "../editors/assignLoop/IconEditor.tsx";
import { TrialStep } from "../editors/assignLoop/TrialStep.tsx";
import { PublishStep } from "../editors/assignLoop/PublishStep.tsx";
import {
  StartResolutionAdapter,
  IdentityLiteAdapter,
} from "../editors/adapters/panelAdapters.tsx";
import {
  AttributionStepFactoryComponent,
  ProjectNameStepFactoryComponent,
  PhaseFStepFactoryComponent,
} from "../editors/adapters/flowStepOptions.tsx";
import { LayoutStepHost } from "../survey/layout/LayoutStepHost.tsx";
import { PhaseFGate } from "../editors/adapters/PhaseFGate.tsx";
import { rulesStep } from "./rulesStep.ts";

/** Re-exported for the manifest (spec 082 Track A). */
export { rulesStep };

// ---------------------------------------------------------------------------
// Helper for common step structure
// ---------------------------------------------------------------------------

/** Creates an EditorStep with common defaults, reducing boilerplate. */
function step(
  base: Pick<EditorStep, "id" | "title" | "component" | "persistence"> &
    Partial<Omit<EditorStep, "kind" | "id" | "title" | "component" | "persistence">>,
): EditorStep {
  return {
    kind: "editor-step",
    inputs: [],
    writes: [],
    ...base,
  };
}

// ---------------------------------------------------------------------------
// Panel steps (wizard panels — non-gallery)
// ---------------------------------------------------------------------------

/**
 * Identity step: IdentityLiteAdapter (continuous identity editor).
 * No back affordance — entry-point panel.
 * T011 (spec 028 Stage 5): real IdentityLiteAdapter replaces the
 * TrackOneIdentityPanelAdapter placeholder.
 */
export const identityStep: EditorStep = step({
  id: "identity",
  title: "Keyboard Identity",
  component: IdentityLiteAdapter,
  rightPane: "none",
  specRef: ["§8", "specs/030-langtags-identity-autocomplete"],
  persistence: "answer-store",
});

/**
 * Layout step (spec 076 A4): the community-layout question, right after
 * Identity. Proposes a Windows layout from the identity language tag; the
 * author confirms or searches all layouts. The pick is the `windows-layout`
 * decision (spec 090 T011): LayoutStepHost renders the gallery module's
 * renderer through the gallery host; no IR writes.
 */
export const layoutStep: EditorStep = step({
  id: "layout",
  title: "Keyboard Layout",
  component: LayoutStepHost,
  rightPane: "none",
  specRef: ["specs/076-rule-behaviours"],
  persistence: "answer-store",
});

/**
 * Choose-base step: StartResolution (keyboard base picker ONLY).
 * There is no track step anymore: the start screen records the track
 * (New = copy, Open = adapt), and a walk that reaches the base choice
 * without one defaults to copy when the base is confirmed.
 *
 * spec 080: this step also surfaces the documentation-completeness badge on
 * suggestion cards / MetadataCard (FR-008) — a DISPLAY-ONLY addition; it adds
 * no new writes to the step's own completion path.
 */
export const chooseStartStep: EditorStep = step({
  id: "choose_base",
  title: "Choose Base Keyboard",
  component: StartResolutionAdapter,
  specRef: ["§8", "specs/080-documentation-completeness"],
  persistence: "working-copy",
});

/**
 * Attribution step: author name / email / copyright holder (#1901).
 * Asked AFTER the base choice, on both tracks — what the questions
 * propose is track-shaped (profile confirmation on copy; the base's
 * copyright holder seeded by the extraction pass on update). The
 * questions were the identity step's tail until #1901; their decisions
 * (author-name / author-email / copyright-holder) and the attribution
 * apply are unchanged — only the placement moved. No IR leaf is written
 * by the step itself: the attribution lands via the recorded decisions
 * (il_copyright_holder's apply, StepHost's applyDecisionEffects).
 */
export const attributionStep: EditorStep = step({
  id: "attribution",
  title: "Author & Copyright",
  component: AttributionStepFactoryComponent,
  specRef: ["§8", "specs/064-keyboard-attribution"],
  persistence: "answer-store",
});

/**
 * Project name step: ProjectNameStepFactoryComponent (copy-track only).
 * Its declared screen gate (registry.ts) makes it a side trail: copy
 * takes it, adapt bypasses it, and both rejoin at the next ungated step.
 * Collects scaffold params displayName + keyboardId — no separate scaffold step.
 * FR-004: header.script is intentionally NOT declared (does not exist in KeyboardIR).
 */
export const projectNameStep: EditorStep = step({
  id: "project_name",
  title: "Project Name",
  component: ProjectNameStepFactoryComponent,
  inputs: [irPath("header", "bcp47")],
  writes: [irPath("header", "name"), irPath("header", "keyboardId")],
  specRef: "§8",
  persistence: "answer-store",
});

// ---------------------------------------------------------------------------
// Gallery steps (carve + add galleries)
// ---------------------------------------------------------------------------

/**
 * Carve step: CarveGalleryV2 via CarveAdapter (remove-mode, distinct from add galleries).
 * Self-read: reads and rewrites groups[]/stores[]/raw[] without upstream producer.
 * inputs stays [] to avoid C2 data cycle with mechanisms/touch (FR-002).
 * CARVE_WRITES: groups[] / stores[] / raw[] (editorMutate.ts).
 */
export const carveStep: EditorStep = step({
  id: "carve",
  title: "Carve Keys",
  // Full-screen chrome: a gallery editor that takes the full working area.
  layout: "full",
  component: CarveAdapter,
  writes: [...CARVE_WRITES],
  specRef: ["§8", "specs/051-carve-orthography-trim"],
  persistence: "working-copy",
});

/**
 * Deadkeys step: DeadkeySurface via DeadkeyAdapter (spec 083 — define,
 * inventory, rename/retarget/delete for deadkey lifecycle, placed beside
 * carve as the trim track's deadkey companion).
 * Self-read: reads and rewrites groups[]/stores[] without upstream producer.
 * inputs stays [] to avoid C2 data cycle with mechanisms/touch (FR-002).
 * DEADKEY_WRITES: groups[] / stores[] (editorMutate.ts).
 * Layout "full": like the carve gallery, the surface is a three-tab editor
 * (inventory / define / detail) that needs the full working area, and it
 * renders its own Back/Continue navigation.
 */
export const deadkeysStep: EditorStep = step({
  id: "deadkeys",
  title: "Deadkeys",
  // Full-screen chrome: three-tab editor (inventory / define / detail) with its own Back/Continue nav.
  layout: "full",
  component: DeadkeyAdapter,
  writes: [...DEADKEY_WRITES],
  specRef: ["§8", "specs/083-deadkey-lifecycle"],
  persistence: "working-copy",
});

/**
 * Mechanisms step: MechanismGallery (physical key assignment — Phase C).
 * On completion AddPhysicalAdapter records the physical-layout decision
 * and fires the lock + re-propagation effects (lib/assignLoopCompletion
 * .ts; the reducer's former hook for this retired at spec 090 T041 — D-090-38).
 * Self-read: assigns onto groups[]/stores[] without upstream producer.
 * inputs stays [] to avoid C2 data cycle (FR-002).
 * ADD_GALLERY_WRITES: groups[] / stores[] (editorMutate.ts).
 * S-03 sequences build inline in MechanismGallery's method chooser (the
 * right-hand preview pane swaps for a one-character sequence builder while
 * that method is selected) — there is no separate "sequences" step; this is
 * the only step directly before the touch_seed_source fork.
 */
export const mechanismsStep: EditorStep = step({
  id: "mechanisms",
  title: "Assign Mechanisms",
  lock: "physical",
  // Full-screen chrome: a gallery editor that takes the full working area.
  layout: "full",
  component: AddPhysicalAdapter,
  surface: "physical",
  writes: [...ADD_GALLERY_WRITES],
  specRef: ["§8", "specs/007-strategy-selection"],
  persistence: "working-copy",
});

/**
 * Fallback policy step (issue #2539): keys the template keyboard does not define
 * may fall through to the typist's computer layout or be blocked — asked after
 * Assign Mechanisms, before the OSK step.
 */
export const fallbackPolicyStep: EditorStep = step({
  id: "fallback_policy",
  title: "Fallback policy",
  // Full-screen chrome: a full-width editor surface.
  layout: "full",
  component: FallbackPolicyAdapter,
  specRef: ["specs/076-rule-behaviours", "specs/109-base-keyboard-fallback"],
  persistence: "working-copy",
});

/**
 * OSK step: OskEditor (on-screen keyboard customization).
 * Runs after the Mechanical gallery (mechanisms): the underlying OSK is
 * generated from the physical layout (generateKvksFromIR), and this step
 * lets the author customize key labels (free text), blank keys, and toggle
 * display-underlying / 102nd-key.
 * Matthew's rulings 2026-11-03: empty label + output = error (blocked);
 * deadkey labels are free text, never raw dk(...).
 */
export const oskStep: EditorStep = step({
  id: "osk",
  title: "OnScreen Keyboard Label Editors",
  // Full-screen chrome: a full-width editor surface.
  layout: "full",
  component: OskEditorAdapter,
  specRef: ["specs/osk-editor"],
  persistence: "working-copy",
});

/**
 * Open: the keyboard's editable language list (spec 111). Gated to Open by the
 * declared screen gate in registry.ts; rejoins at characters.
 */
export const languageListStep: EditorStep = step({
  id: "open_languages",
  title: "Languages",
  layout: "pane",
  component: LanguageListHost,
  specRef: "specs/111-open-existing-keyboard",
  persistence: "working-copy",
});

/**
 * Open: the Missing letters page (spec 111 FR-033). Gated to Open, and to a
 * baseline that found missing letters, by the declared screen gate in registry.ts.
 */
export const missingLettersStep: EditorStep = step({
  id: "open_missing_letters",
  title: "Letters",
  layout: "pane",
  component: MissingLettersHost,
  specRef: "specs/111-open-existing-keyboard",
  persistence: "working-copy",
});

/**
 * Open: the Upgrades page (spec 111 FR-034). Gated to Open, and to a baseline
 * with a failing upgrade criterion, by the declared screen gate in registry.ts.
 */
export const upgradesStep: EditorStep = step({
  id: "open_upgrades",
  title: "Upgrades",
  layout: "pane",
  component: UpgradesHost,
  specRef: "specs/111-open-existing-keyboard",
  persistence: "working-copy",
});

/**
 * Touch seed source step: side-trail fork for choosing touch surface seed.
 * Gated side trail (declared screen gate, registry.ts); rejoins at the touch carve+add step (FR-013).
 * Renders TouchSeedSourceHost (T014, spec 035 contracts/seed-source-fork.md;
 * the gallery host wrapper since spec 090 T012) — a bespoke chooser panel,
 * NOT the surface-parameterized carve/add shell, so
 * `surface` is omitted (that field only describes the AddPhysicalAdapter /
 * AddTouchAdapter shell pattern the touch step below still uses).
 *
 * layout:"full" (P0 fix, spec 035 R4b follow-up): the panel now renders its
 * own inline live OSK preview (OSKFrame, forced touch mode) beside the seed
 * choices. Without layout:"full" this was an ordinary "pane" step, so
 * StudioShell's two-pane shell ALSO mounted the app's persistent right-pane
 * OSKFrame (showing the working copy's DESKTOP preview) at the same time —
 * two live KMW iframes on screen, with the outer one showing the wrong
 * (desktop) preview. Declaring layout:"full" makes StepHost/StudioShell
 * early-return the panel alone (same mechanism as carve/mechanisms/touch),
 * so the panel's single inline mobile OSK is the only OSK mounted here.
 */
export const touchSeedSourceStep: EditorStep = step({
  id: "touch_seed_source",
  title: "Touch Seed Source",
  // Full-screen chrome: the panel has its own inline live OSK; a persistent right-pane OSKFrame would mount a second, wrong (desktop) preview.
  layout: "full",
  component: TouchSeedSourceHost,
  specRef: "specs/035-mobile-touch-derivation",
  persistence: "working-copy",
});

/**
 * Touch step: TouchGallery (touch key assignment — Phase E).
 * On completion AddTouchAdapter records the touch-layout decision and
 * fires the build effects (lib/assignLoopCompletion.ts; the reducer's
 * former hook for this retired at spec 090 T042 — D-090-38).
 * Seeds from locked physical layout; inputs stays [] to avoid C2 cycle (FR-002).
 * TOUCH_WRITES: touchLayout...keys[] + touchLayout.nodeIds[] (editorMutate.ts).
 */
export const touchStep: EditorStep = step({
  id: "touch",
  title: "Touch Layout",
  lock: "touch",
  // Full-screen chrome: a gallery editor that takes the full working area.
  layout: "full",
  component: AddTouchAdapter,
  surface: "touch",
  writes: [...TOUCH_WRITES],
  specRef: ["specs/035-mobile-touch-derivation"],
  persistence: "working-copy",
});

// ---------------------------------------------------------------------------
// CSS editor step (optional, after Touch)
// ---------------------------------------------------------------------------

/**
 * CSS editor step: custom stylesheet for the keyboard (`&KMW_EMBEDCSS`).
 * Optional — the user can skip it. If CSS is provided, it's written to
 * `source/<keyboardId>.css` in the VFS; if empty, no file is written.
 * Includes a live preview showing the CSS applied to both the touch layout
 * and the desktop OSK (CSS affects mostly touch, but possibly desktop too).
 */
export const cssStep: EditorStep = step({
  id: "css",
  title: "Custom CSS",
  // Full-screen chrome: the editor carries its own live touch + OSK preview.
  layout: "full",
  component: CssEditor,
  specRef: ["specs/css-editor"],
  persistence: "working-copy",
});

// ---------------------------------------------------------------------------
// Help step (Phase F)
// ---------------------------------------------------------------------------

/**
 * Help step: Phase F question phase (Help & Tips).
 * Spine descriptor; content resolves through PhaseF survey runner (T028).
 * spec 029: PhaseFStepFactoryComponent matches mounted component (SC-005).
 * Wrapped in PhaseFGate — the hard "every character implemented" gate (the Phase F hard gate)
 * layered on top of PhaseFStepFactoryComponent; see PhaseFGate.tsx.
 *
 * spec 080: this step supplies the content of every documentation member the
 * Output route's documentation checklist reports (FR-017/FR-021), hosts the
 * adaptive description proposal (FR-009) and the HISTORY proposal
 * (`pf_history_entry`, FR-010..012), and is where every placeholder row's
 * "Go to" lands. The Output screen is a route, not a manifest step, so the
 * checklist and its layout-chart preference control are declared here — on
 * the step that owns the answers they display and link back to.
 */
export const helpStep: EditorStep = step({
  id: "help",
  title: "Help & Tips",
  component: PhaseFGate,
  specRef: ["§8", "specs/061-help-docs-generation", "specs/080-documentation-completeness"],
  persistence: "answer-store",
});

// ---------------------------------------------------------------------------
// HTML/Markdown editor step (after Help, before Package)
// ---------------------------------------------------------------------------

/**
 * HTML/Markdown editor step: edits the keyboard's documentation files
 * (welcome.htm, readme.htm, README.md, and the help .php — all HTML except
 * README.md, which is Markdown). This is the full user manual; author edits
 * override the generated renders downstream (specs/html-editor).
 */
export const htmlStep: EditorStep = step({
  id: "html",
  title: "Documentation",
  // Full-screen chrome: a full-width editor surface.
  layout: "full",
  component: HtmlEditor,
  specRef: ["specs/html-editor"],
  persistence: "working-copy",
});

/**
 * Icon editor step: design the keyboard's icon (after Documentation).
 *
 * A modern reimagining of TIKE's bitmap editor (not a port): import-first
 * (SVG/PNG/ICO), pixel editing at 256×256, low-res-friendly text tool,
 * live 16/32/48px previews, hand-rolled ICO codec.
 *
 * Unskippable per Matthew's ruling (2026-11-03): the author must pass
 * through, but changing nothing keeps the template keyboard's icon, which
 * is loaded as the starting point from the base VFS snapshot.
 */
export const iconStep: EditorStep = step({
  id: "icon",
  title: "Keyboard icon",
  // Full-screen chrome: a full-width editor surface.
  layout: "full",
  component: IconEditor,
  specRef: ["specs/icon-editor"],
  persistence: "working-copy",
});

/**
 * Trial step (spec 113, #2540): try the keyboard and get it to testers.
 * Takes over the test-build, tester-report and revise-and-return parts of
 * spec 094 that used to sit inside the Output screen. Optional — Continue
 * to Publish is always available; with no test builds the step shows a
 * nudge, never a gate. On Continue passes `{ buildsAtCompletion }` via
 * onComplete (recorded in the decision audit; the builds themselves live
 * in the testingStore slice of the draft envelope).
 */
export const trialStep: EditorStep = step({
  id: "trial",
  title: "Trial",
  // Full-screen chrome: hosts the Output screen's test-build panels, which need its full width.
  layout: "full",
  component: TrialStep,
  specRef: ["specs/113-trial-and-publish-steps"],
  persistence: "working-copy",
});

/**
 * Publish step (spec 113, #2540): get the finished keyboard out. Takes
 * over the release checks, final downloads (.kmp / source .zip / LDML)
 * and the managed GitHub PR that used to sit inside the Output screen.
 * On Finish passes `{ submitted }` via onComplete (whether the project
 * was submitted, i.e. testingStore `frozen`, at completion).
 */
export const publishStep: EditorStep = step({
  id: "publish",
  title: "Publish",
  // Full-screen chrome: hosts the Output screen's download + submit panels, which need its full width.
  layout: "full",
  component: PublishStep,
  specRef: ["specs/113-trial-and-publish-steps"],
  persistence: "working-copy",
});

/**
 * Package step: reserved / out-of-scope for v1.
 * Spine placeholder for completeness; stub component never advances (FR-012).
 */
export const packageStep: EditorStep = step({
  id: "package",
  title: "Package (reserved)",
  component: PhaseFStepFactoryComponent,
  specRef: "§16",
  persistence: {
    exempt:
      "Output screen: records no decision; its only state is the chosen download, re-derived on entry.",
  },
});

// ---------------------------------------------------------------------------
// Editor step descriptors. The manifest picks entries by id and assembles
// them in the derived step order (see stepOrder.ts). scaffoldStep was removed
// because scaffold params are collected by projectNameStep's adapter — no
// separate step.
// ---------------------------------------------------------------------------
