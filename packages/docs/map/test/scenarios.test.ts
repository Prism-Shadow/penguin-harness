import { describe, expect, it } from "vitest";
import { checkScenarios, withResults } from "../src/scenarios";
import type { MapNode, ScenarioResults, Walk } from "../src/types";

const text = (value: string) => ({ zh: value, en: value });
const chat = { id: "capabilities/chat", kind: "capability" } as MapNode;
/** Stands for any file that exists: the repository is this folder. */
const TEST = "scenarios.test.ts";
const scenario = (walk?: Partial<Walk>): MapNode =>
  ({
    id: "scenarios/app",
    kind: "scenario",
    ...(walk && {
      walk: { path: text("Ask."), route: [chat.id], prompt: text("Do it."), ...walk },
    }),
  }) as MapNode;

const check = (node: MapNode) => {
  const errors: string[] = [];
  checkScenarios(import.meta.dirname, [chat, node], errors);
  return errors;
};

describe("a scenario", () => {
  it("is either shown by a test or says what is missing", () => {
    expect(check(scenario({ test: TEST }))).toEqual([]);
    expect(check(scenario({ missing: text("A voice") }))).toEqual([]);
    expect(check(scenario({}))).toEqual([
      "scenarios/app: it says that all of it works, and no test shows it",
    ]);
    expect(check(scenario({ test: "gone.mjs" }))).toEqual([
      "scenarios/app: there is no test gone.mjs",
    ]);
  });

  it("is refused without a way, with a stop that is no component, and with long texts", () => {
    expect(check(scenario())).toEqual(["scenarios/app: `walk` is missing"]);
    const test = TEST;
    expect(check(scenario({ test, route: [] }))).toEqual([
      "scenarios/app: its `route` passes no component",
    ]);
    expect(check(scenario({ test, route: ["scenarios/app"] }))).toEqual([
      "scenarios/app: its `route` passes scenarios/app, which is no component on the map",
    ]);
    expect(
      check(
        scenario({
          path: { zh: "长".repeat(111), en: "Ask." },
          prompt: { zh: "做。", en: " " },
          missing: { zh: "缺".repeat(21), en: "A voice" },
        }),
      ),
    ).toEqual([
      "scenarios/app: the zh path has 111 characters, not 1 to 110",
      "scenarios/app: what is missing takes 42 columns in zh, not 1 to 40",
      "scenarios/app: the en prompt is empty",
    ]);
  });
});

describe("the measured numbers", () => {
  const now = { usd: 0.1, seconds: 9, right: 2, runs: 3 };
  const results = (scenarios: ScenarioResults["scenarios"]): ScenarioResults => ({
    date: "2026-12-30",
    model: "a-model",
    now: "abcdef0",
    before: "1234567",
    scenarios,
  });
  const attach = (given: ScenarioResults | undefined) => {
    const errors: string[] = [];
    const nodes = withResults([chat, scenario({ test: TEST })], given, errors);
    return { walk: nodes[1]!.walk!, errors };
  };

  it("belong to the scenario they name; one that is not named was not measured", () => {
    expect(attach(results({ app: { now } }))).toMatchObject({
      walk: { path: text("Ask."), measured: { now } },
      errors: [],
    });
    expect(attach(results({})).walk).not.toHaveProperty("measured");
    expect(attach(undefined)).toMatchObject({ errors: [] });
  });

  it("are refused when they cannot be those of any runs, or name no scenario", () => {
    expect(attach(results({ app: { now: { ...now, right: 4 } }, gone: { now } })).errors).toEqual([
      "scenario-results.json: the numbers of app are not those of any runs",
      "scenario-results.json: gone is no scenario on the map",
    ]);
    expect(attach({ ...results({}), date: "today", now: "main" }).errors).toEqual([
      "scenario-results.json: today is no day",
      "scenario-results.json: main is no commit",
    ]);
  });
});
