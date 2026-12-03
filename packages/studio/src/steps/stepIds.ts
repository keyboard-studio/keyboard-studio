// stepIds — the one declaration of the step-id vocabulary, plus the
// step-id constants for steps that carry completion side effects (keyed
// constants — never inline strings).
//
// STEP_IDS lists every manifest step id (kept in walk order for reading;
// only membership is checked — order is derived, never declared). It is the
// single place the id union is spelled out; advance.ts, phases.ts, the
// session store and the test harnesses import the types below instead of
// keeping their own copies. validateManifestShape() (manifest.ts) checks
// this list against the ids the manifest actually derives, so a step added
// to the registry but not listed here (or the reverse) fails at load.
//
// A leaf module (imports nothing) on purpose: the galleries read
// these ids, and since spec 090 the gallery decision modules' renderers
// import the galleries — a gallery → steps/reducer.ts import closes a
// cycle (reducer.ts imports the question registry, which imports the
// modules), which left a module undefined at registry construction
// (found at T042; the constants lived in reducer.ts until then).
// reducer.ts re-exports these so existing imports keep working.

/** Step id for the Mechanisms (physical assignment) step. (Its R1 completion
 * effects re-homed to lib/assignLoopCompletion.ts at spec 090 T041.) */
export const MECHANISMS_STEP_ID = "mechanisms" as const;

/** Step id for the Touch (Phase E) step. (Its R2 completion effects re-homed
 * to lib/assignLoopCompletion.ts at spec 090 T042; the TouchCompleteResult
 * payload type moved with them.) */
export const TOUCH_STEP_ID = "touch" as const;

/** Step id for the choose-base step — fires the copy/adapt instantiation on complete. */
export const CHOOSE_START_STEP_ID = "choose_base" as const;

/** Every manifest step id, in derived walk order (terminal "package" last). */
export const STEP_IDS = [
  "identity",
  "layout",
  "choose_base",
  "attribution",
  "project_name",
  "open_languages",
  "open_missing_letters",
  "open_upgrades",
  "characters",
  "marks",
  "punctuation",
  "invisibles",
  "convenience",
  "carve",
  "deadkeys",
  "rules",
  "mechanisms",
  "fallback_policy",
  "osk",
  "touch_seed_source",
  "touch",
  "css",
  "help",
  "html",
  "icon",
  "trial",
  "publish",
  "package",
] as const;

/** A manifest step id. */
export type StepId = (typeof STEP_IDS)[number];

/**
 * What the runtime advances through: every manifest step id except the
 * reserved terminal "package" (advance() turns reaching it into "done"),
 * plus the two terminal states that are not manifest steps.
 */
export type ActiveStepId = Exclude<StepId, "package"> | "done" | "unsupported";
