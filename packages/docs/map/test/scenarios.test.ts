import { describe, expect, it } from "vitest";
import { checkScenarios, withResults } from "../src/scenarios";
import type { MapNode, ScenarioResults, Walk } from "../src/types";
import { walkPrompt } from "../src/walk-prompt";

const text = (value: string) => ({ zh: value, en: value });
const chat = { id: "capabilities/chat", kind: "capability" } as MapNode;
const step = { do: text("Click Send."), see: text("An answer.") };
const walk: Walk = {
  steps: [step, step, step],
  cleanUp: text("Delete the conversation."),
  route: [chat.id],
  // Stands for any file that exists: the repository is this folder.
  test: "scenarios.test.ts",
};
const scenario = (changed: Partial<Walk> = {}): MapNode =>
  ({ id: "scenarios/app", kind: "scenario", walk: { ...walk, ...changed } }) as MapNode;

const check = (node: MapNode) => {
  const errors: string[] = [];
  checkScenarios(import.meta.dirname, [chat, node], errors);
  return errors;
};

describe("a scenario", () => {
  it("is refused without a walk, a component on its way, or a test that walks it", () => {
    expect(check(scenario())).toEqual([]);
    expect(check({ ...scenario(), walk: undefined } as unknown as MapNode)).toEqual([
      "scenarios/app: `walk` is missing",
    ]);
    expect(check(scenario({ route: [] }))).toEqual([
      "scenarios/app: its `route` passes no component",
    ]);
    expect(check(scenario({ route: ["scenarios/app"], test: "gone.mjs" }))).toEqual([
      "scenarios/app: its `route` passes scenarios/app, which is no component on the map",
      "scenarios/app: there is no test gone.mjs",
    ]);
  });

  it("is refused when a step does not say what to do and see, or says too much", () => {
    const steps = [step, { do: text("Click."), see: text(" ") }];
    expect(check(scenario({ steps, needs: { zh: "长".repeat(101), en: "A key." } }))).toEqual([
      "scenarios/app: it has 2 steps, not 3 to 10",
      "scenarios/app: step 2, `see` has 0 characters in zh, not 1 to 60",
      "scenarios/app: step 2, `see` has 0 characters in en, not 1 to 140",
      "scenarios/app: `needs` has 101 characters in zh, not 1 to 100",
    ]);
  });

  it("becomes a prompt with every step, what to see, what it needs and the clean-up", () => {
    const prompt = walkPrompt(text("An app"), { ...walk, needs: text("A key.") }, "en");
    expect(prompt).toContain('Walk "An app" on the screen');
    expect(prompt).toContain(
      "\nBefore you start: A key.\n1. Click Send. You should see: An answer.",
    );
    expect(prompt).toContain("\nClean up: Delete the conversation.\n");
    expect(prompt).toContain("how many of the 3 steps worked");
  });
});

describe("the measured numbers", () => {
  const run = (steps: number, usd: number, seconds: number) => ({ steps, usd, seconds });
  const results = (
    scenarios: ScenarioResults["scenarios"],
    more: Partial<ScenarioResults> = {},
  ): ScenarioResults => ({
    model: "a-model",
    versions: [
      { name: "1.0", commit: "1234567", date: "2026-12-01" },
      { name: "1.1", commit: "abcdef0", date: "2026-12-30" },
    ],
    scenarios,
    ...more,
  });
  const attach = (given: ScenarioResults | undefined) => {
    const errors: string[] = [];
    const nodes = withResults([chat, scenario()], given, errors);
    return { measured: nodes[1]!.walk!.measured, errors };
  };

  it("are the share of steps that worked and the middle run, a point for each version", () => {
    const { measured, errors } = attach(
      results({
        app: {
          "1.1": { of: 4, runs: [run(4, 0.3, 30), run(4, 0.1, 10), run(4, 0.2, 50)] },
          "1.0": { of: 4, runs: [run(4, 0.4, 40), run(2, 0.2, 20)] },
        },
      }),
    );
    expect(errors).toEqual([]);
    expect(measured).toMatchObject([
      { version: "1.0", date: "2026-12-01", quality: 0.75, seconds: 30, of: 4 },
      { version: "1.1", date: "2026-12-30", quality: 1, usd: 0.2, seconds: 30 },
    ]);
    expect(measured![0]!.usd).toBeCloseTo(0.3);
  });

  it("have no point for a version that could not walk it, and none at all without runs", () => {
    const runs = [run(4, 0.1, 10)];
    expect(
      attach(results({ app: { "1.0": { skipped: "No such app yet" }, "1.1": { of: 4, runs } } }))
        .measured,
    ).toHaveLength(1);
    expect(attach(results({ app: { "1.0": { skipped: "No such app yet" } } })).measured).toBe(
      undefined,
    );
    expect(attach(undefined)).toEqual({ measured: undefined, errors: [] });
  });

  it("are refused when they cannot be those of any runs, or name what is not there", () => {
    expect(
      attach(
        results({
          app: { "1.0": { of: 4, runs: [run(5, 0.1, 10)] }, "0.9": { skipped: "Too old" } },
          gone: {},
        }),
      ).errors,
    ).toEqual([
      "scenario-results.json: app: 0.9 is not among the versions",
      "scenario-results.json: the numbers of app in 1.0 are not those of any runs",
      "scenario-results.json: gone is no scenario on the map",
    ]);
    expect(
      attach(results({}, { versions: [{ name: "1.0", commit: "main", date: "today" }] })).errors,
    ).toEqual([
      "scenario-results.json: 1.0: today is no day",
      "scenario-results.json: 1.0: main is no commit",
    ]);
  });
});
