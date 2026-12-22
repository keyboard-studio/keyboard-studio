// Public API shapes of the headless simulate() pipeline.
// @see packages/engine/src/simulator/index.ts

export interface SimKeyInput {
  /** `K_XXXX` (a named Keyman virtual key, e.g. "K_A", "K_QUOTE") or `U_XXXX` (a Unicode virtual key, 4–6 uppercase hex digits, e.g. "U_0041"). */
  vkey: string;
  modifiers: Array<"shift" | "ctrl" | "alt" | "lctrl" | "rctrl" | "lalt" | "ralt">;
  /** Handled apart from `modifiers`: sets the CAPITALFLAG state key, not a modifier bit, which is the correct Keyman Engine treatment of CapsLock. */
  caps?: boolean;
}

export interface DeadkeySnapshot {
  id: number;
  /** Code-point position in the text store where the deadkey is pending. */
  position: number;
}

/**
 * Optional seed for `simulate()`'s starting context: lets a keystroke sequence begin from a
 * non-empty buffer. Omitting it entirely reproduces the earlier empty-buffer behaviour
 * byte-for-byte.
 */
export interface SimulatorContextSeed {
  /** Initial buffer contents. Default `""`. */
  text?: string;
  /** Code-point offset into `text`; default its end. */
  caretPos?: number;
  /** Reuses `DeadkeySnapshot` rather than a new shape. Inserted after the context reset clears deadkey state, at each snapshot's `position`. */
  pendingDeadkeys?: DeadkeySnapshot[];
}

/**
 * The compiled-keyboard rule that fired for a keystroke (spec 082, Track A FR-002); absent when the
 * keystroke fell through to the default output rules (or to the host). `ruleIndex` lets the studio
 * map it back to IR rules. When a rule delegates via `use()` and a rule in the called group also
 * matches, the reported rule is the innermost one: the rule that determined the final match and
 * output.
 */
export interface FiredRule {
  /** Group name in the compiled keyboard (e.g. `"main"`). */
  group: string;
  /** 0-based within the group, in compiled source order. */
  ruleIndex: number;
  /** Text the rule deleted from the left context. Empty string when it consumed no text, e.g. deadkey-only matches, pure insertions, or `> nul` on an empty context. */
  matchedContext?: string;
  /** Text the rule inserted. Empty string when it emitted nothing, e.g. `> nul` blocking rules or beep-only rules. */
  emittedOutput?: string;
}

/** Trace fields required per issue #183: key input, deadkey state, string output. `firedRule` is spec 082. */
export interface SimulationStep {
  input: SimKeyInput;
  /** The whole text store after this keystroke (not just the delta). */
  outputAfter: string;
  /** Deadkeys with `matched === 0` at the time of capture. */
  pendingDeadkeys: DeadkeySnapshot[];
  beep: boolean;
  firedRule?: FiredRule;
}

export interface SimulationResult {
  /** The last step's `outputAfter`, or "" for no keys. */
  finalOutput: string;
  /** One entry per key event. */
  trace: SimulationStep[];
}

/** Outcome of running one TestVector through simulate(). */
export interface TestVectorResult {
  description?: string;
  input: string[];
  expectedOutput: string;
  actualOutput: string;
  /** True when actualOutput === expectedOutput. */
  pass: boolean;
  trace: SimulationStep[];
}

/** Outcome of running all tests in a Pattern against a compiled keyboard. */
export interface PatternTestResult {
  /** True when every TestVector passed. */
  allPass: boolean;
  /** In the order of Pattern.tests. */
  vectors: TestVectorResult[];
}
