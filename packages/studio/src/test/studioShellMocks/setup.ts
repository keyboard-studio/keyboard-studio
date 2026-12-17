// Shared vi.mock setup for the StudioShell.*.test.tsx suites (issue #2943).
//
// Wired as a setupFiles entry for the "studio-shell" vitest project in
// vitest.config.ts, so it applies to those suites only — every other studio
// test keeps the real modules. The shallow stubs themselves live beside this
// file; this is the ONE list registering them. Adding or swapping a stubbed
// screen is one entry here, not an edit to every shell suite.
//
// A suite that needs a different stub for one module keeps its own vi.mock
// for that module: a file-level vi.mock overrides the setup registration
// (e.g. the idle useKeyboardArtifact stub in the charmap suite, the custom
// StartResolution panel in previewCommitGating).

import { vi } from "vitest";

vi.mock("../../survey/FlowStepHost.tsx", () => import("./FlowStepHost.tsx"));
vi.mock("../../survey/index.ts", () => import("./surveyIndex.tsx"));
// CharactersStep imports Prefill/PhaseB by file since spec 090 T021 (not via
// the barrel), so the shallow stubs must be registered for the files too.
vi.mock("../../survey/Prefill.tsx", () => import("./surveyIndex.tsx"));
vi.mock("../../survey/PhaseB.tsx", () => import("./surveyIndex.tsx"));
vi.mock("../../editors/panels/StartResolution.tsx", () => import("./StartResolution.tsx"));
vi.mock("../../editors/carve/CarveGalleryV2.tsx", () => import("./CarveGalleryV2.tsx"));
vi.mock("../../editors/adapters/deadkeyAdapter.tsx", () => import("./deadkeyAdapter.tsx"));
vi.mock("../../editors/assignLoop/MechanismGallery.tsx", () => import("./MechanismGallery.tsx"));
vi.mock("../../editors/assignLoop/TouchGallery.tsx", () => import("./TouchGallery.tsx"));
vi.mock("../../editors/adapters/fallbackPolicyAdapter.tsx", () => import("./FallbackPolicyAdapter.tsx"));
vi.mock("../../editors/adapters/oskAdapter.tsx", () => import("./OskEditorAdapter.tsx"));
vi.mock("../../editors/assignLoop/CssEditor.tsx", () => import("./CssEditor.tsx"));
vi.mock("../../editors/assignLoop/HtmlEditor.tsx", () => import("./HtmlEditor.tsx"));
vi.mock("../../editors/assignLoop/IconEditor.tsx", () => import("./IconEditor.tsx"));
vi.mock("../../editors/assignLoop/TrialStep.tsx", () => import("./TrialStep.tsx"));
vi.mock("../../editors/assignLoop/PublishStep.tsx", () => import("./PublishStep.tsx"));
vi.mock("../../survey/languageList/LanguageListHost.tsx", () => import("./LanguageListHost.tsx"));
vi.mock("../../survey/openWalk/MissingLettersHost.tsx", () => import("./OpenWalkHosts.tsx").then((m) => ({ MissingLettersHost: m.MissingLettersHost })));
vi.mock("../../survey/openWalk/UpgradesHost.tsx", () => import("./OpenWalkHosts.tsx").then((m) => ({ UpgradesHost: m.UpgradesHost })));
vi.mock("../../survey/touchSeedSource/TouchSeedSourceHost.tsx", () => import("./TouchSeedSourceHost.tsx"));
vi.mock("../../components/UnsupportedScriptStub.tsx", () => import("./UnsupportedScriptStub.tsx"));
vi.mock("../../components/OSKFrame.tsx", () => import("./OSKFrame.tsx"));
vi.mock("../../components/OskModeToggle.tsx", () => import("./OskModeToggle.tsx"));
vi.mock("../../components/CompareScreen.tsx", () => import("./CompareScreen.tsx"));
vi.mock("../../components/OutputRedirect.tsx", () => import("./OutputRedirect.tsx"));
vi.mock("../../components/WelcomeScreen.tsx", () => import("./WelcomeScreen.tsx"));
vi.mock("../../dashboard/DashboardView.tsx", () => import("./DashboardView.tsx"));
// Controllable: static idle by default; a suite that settles the compile
// pipeline drives it through `artifactHoisted` (see useKeyboardArtifact.ts).
vi.mock("../../hooks/useKeyboardArtifact.ts", () => import("./useKeyboardArtifact.ts"));
vi.mock("../../hooks/useWorkingCopyTransform.ts", () => import("./useWorkingCopyTransform.ts"));
vi.mock("../../lib/confirmRebase.ts", () => import("./confirmRebase.ts"));
// Echoes the assignments into the JSON, so tests never call real engine code.
vi.mock("../../lib/buildTouchLayoutJson.ts", () => import("./buildTouchLayoutJson.ts"));
// Spy on navigateTo so routing tests can assert it was called without
// actually mutating window.location.
vi.mock("../../lib/navigate.ts", () => import("./navigate.ts"));
