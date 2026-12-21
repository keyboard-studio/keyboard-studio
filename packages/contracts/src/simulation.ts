// Public API shapes of the headless simulate() pipeline.
// @see packages/engine/src/simulator/index.ts

export interface SimKeyInput {
  /** `K_XXXX` (named virtual key) or `U_XXXX` (4–6 uppercase hex digits). */
  vkey: string;
  modifiers: Array<"shift" | "ctrl" | "alt" | "lctrl" | "rctrl" | "lalt" | "ralt">;
  /** Sets the CAPITALFLAG state key, not a modifier bit. */
  caps?: boolean;
}

export interface DeadkeySnapshot {
  id: number;
  /** Code-point position in the text store. */
  position: number;
}

/** Starting context of `simulate()`; omitted, the buffer starts empty. */
export interface SimulatorContextSeed {
  text?: string;
  /** Code-point offset into `text`; default its end. */
  caretPos?: number;
  /** Inserted after the context reset clears deadkey state. */
  pendingDeadkeys?: DeadkeySnapshot[];
}

/**
 * The compiled-keyboard rule that fired for a keystroke (spec 082, Track A FR-002); absent when the
 * keystroke fell through to the default output rules. Through `use()` it is the innermost matching rule.
 */
export interface FiredRule {
  group: string;
  /** 0-based within the group, in compiled source order. */
  ruleIndex: number;
  /** Text the rule deleted from the left context. */
  matchedContext?: string;
  /** Text the rule inserted. */
  emittedOutput?: string;
}

/** Trace fields required per issue #183: key input, deadkey state, string output. `firedRule` is spec 082. */
export interface SimulationStep {
  input: SimKeyInput;
  /** The whole text store after this keystroke. */
  outputAfter: string;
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

export interface TestVectorResult {
  description?: string;
  input: string[];
  expectedOutput: string;
  actualOutput: string;
  pass: boolean;
  trace: SimulationStep[];
}

export interface PatternTestResult {
  allPass: boolean;
  /** In the order of Pattern.tests. */
  vectors: TestVectorResult[];
}
