export interface SimKeyInput {
  vkey: string;
  modifiers: Array<"shift" | "ctrl" | "alt" | "lctrl" | "rctrl" | "lalt" | "ralt">;
  caps?: boolean;
}

export interface DeadkeySnapshot {
  id: number;
  position: number;
}

export interface SimulationStep {
  input: SimKeyInput;
  outputAfter: string;
  pendingDeadkeys: DeadkeySnapshot[];
  beep: boolean;
}

export interface SimulationResult {
  finalOutput: string;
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
  vectors: TestVectorResult[];
}
