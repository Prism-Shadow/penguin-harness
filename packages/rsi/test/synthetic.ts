/**
 * The deterministic synthetic harness the suites share: a two-case benchmark, a rollout that
 * answers with the candidate's own AGENTS.md, and a rubric the evaluator owns alone. No LLM,
 * no clock, no randomness beyond the seed under test — the same environment the frozen
 * cross-SDK vectors describe.
 */
import type {
  EvaluatorPort,
  JudgeInput,
  MutationPort,
  ReflectorPort,
  RolloutInput,
  RolloutPort,
  Benchmark,
} from "../src/index.js";

export const syntheticBenchmark: Benchmark = {
  id: "synthetic-report",
  status: "published",
  cases: [
    { id: "CASE-001", prompt: "Write the alpha report." },
    { id: "CASE-002", prompt: "Write the beta report." },
  ],
};

/** The rubric text — it must never reach a mutation or a rollout. */
export const RUBRIC =
  "RSI-GOOD-A scores CASE-001 100; RSI-GOOD-B scores CASE-002 100; RSI-OK scores 50; else 0.";

export function syntheticEvaluator(): EvaluatorPort & { inputs: JudgeInput[] } {
  const inputs: JudgeInput[] = [];
  return {
    inputs,
    async judge(input) {
      inputs.push(input);
      const good = input.case_id === "CASE-001" ? "RSI-GOOD-A" : "RSI-GOOD-B";
      const score = input.output.includes(good) ? 100 : input.output.includes("RSI-OK") ? 50 : 0;
      return { score };
    },
  };
}

export function syntheticRollout(): RolloutPort & { inputs: RolloutInput[] } {
  const inputs: RolloutInput[] = [];
  return {
    inputs,
    async run(input) {
      inputs.push(input);
      const output = input.files["AGENTS.md"] ?? "";
      return {
        output,
        cost_usd: 0.001 * output.length,
        duration_ms: 10,
        tokens: { input: 100, output: 20 },
      };
    },
  };
}

/** A mutation that answers from a fixed script: one AGENTS.md per round per proposal. */
export function scriptedMutation(script: readonly (readonly string[])[]): MutationPort {
  let call = 0;
  return {
    async propose(input) {
      const round = script[input.round - 1] ?? [];
      const content = round[call % Math.max(1, round.length)] ?? "";
      call += 1;
      return { "AGENTS.md": content };
    },
  };
}

/** The lesson the synthetic reflector banks; the marker mutation below reads it. */
export const SYNTHETIC_LESSON = "Add RSI-GOOD-A and RSI-GOOD-B to AGENTS.md.";

export function syntheticReflector(): ReflectorPort {
  return {
    async reflect() {
      return SYNTHETIC_LESSON;
    },
  };
}

/** A mutation that adds both good markers once a lesson names them. */
export function lessonMutation(): MutationPort & { seenLessons: string[][] } {
  const seenLessons: string[][] = [];
  return {
    seenLessons,
    async propose(input) {
      seenLessons.push(input.lessons.map((lesson) => lesson.text));
      const base = input.parent.files["AGENTS.md"] ?? "";
      const knows = input.lessons.some((lesson) => lesson.text.includes("RSI-GOOD-A"));
      const content =
        knows && !base.includes("RSI-GOOD-A") ? `${base} RSI-GOOD-A RSI-GOOD-B` : base;
      return { "AGENTS.md": content };
    },
  };
}
