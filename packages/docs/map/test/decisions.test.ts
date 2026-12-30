import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { checkDecisions, PRINCIPLE_GROUP } from "../src/decisions";
import type { MapNode, Walk } from "../src/types";

const text = (value: string) => ({ zh: value, en: value });
const principle = (title: string) =>
  ({ id: title, parent: PRINCIPLE_GROUP, title: text(title) }) as MapNode;
const scenario = (walk?: Partial<Walk>) =>
  ({
    id: "scenarios/app",
    kind: "scenario",
    title: text("An app"),
    walk: walk && { goal: text("Done"), steps: [], ...walk },
  }) as MapNode;
/** One step is still missing, so no test has to show the whole. */
const partly = { steps: [{ node: "chat", do: text("Ask"), missing: text("An answer") }] };

describe("what an Agent decides by", () => {
  let repo: string;
  beforeEach(() => {
    repo = fs.mkdtempSync(path.join(os.tmpdir(), "harness-map-"));
    const write = (skill: string, content: string) => {
      const folder = path.join(repo, ".agents/skills", skill);
      fs.mkdirSync(folder, { recursive: true });
      fs.writeFileSync(path.join(folder, "SKILL.md"), content);
    };
    write(
      "design-principles",
      "# P\n\n### Not one\n\n## Principles\n\n### Files are the truth\n\nWhy.\n\n### Less is more\n\n## When unsure\n\n### Ask\n",
    );
    write(
      "project-goals",
      "## Scenarios\n\n### An app\n\nIt works.\n\n## Components\n\n| Component | Success |\n| --- | --- |\n| `chat` | It answers |\n| `cost` | It adds up |\n",
    );
  });
  afterEach(() => fs.rmSync(repo, { recursive: true, force: true }));

  const check = (principles: string[], goals: string[], walk?: Partial<Walk>) => {
    const errors: string[] = [];
    const prints = goals.map((id) => [`capabilities/${id}`, { goal: text("Good") }]);
    const nodes = [...principles.map(principle), scenario(walk), { id: "chat" } as MapNode];
    checkDecisions(repo, nodes, Object.fromEntries(prints), errors);
    return errors;
  };

  it("is the same on the map and in the Skills", () => {
    expect(check(["Less is more", "Files are the truth"], ["chat", "cost"], partly)).toEqual([]);
  });

  it("is refused when one has what the other has not", () => {
    expect(check(["Files are the truth", "More is more"], ["chat", "world"], partly)).toEqual([
      expect.stringMatching(/design-principles.*"Less is more" is not on the map$/),
      expect.stringMatching(/^the map:.*"More is more" is not in/),
      expect.stringMatching(/project-goals.*"cost" is not on the map$/),
      expect.stringMatching(/^the map:.*"world" is not in/),
    ]);
  });

  it("wants each scenario walked step by step, and a test where all of it works", () => {
    const walked = (walk?: Partial<Walk>) =>
      check(["Less is more", "Files are the truth"], ["chat", "cost"], walk);
    const steps = [{ node: "chat", do: text("Ask") }];
    expect(walked()).toEqual(["scenarios/app: `walk` is missing"]);
    expect(walked({ steps })).toEqual(["scenarios/app: every step works, and no test shows it"]);
    const tested = steps.map((step) => ({ ...step, tested: true as const }));
    expect(walked({ steps: tested, test: "e2e/gone.spec.mjs" })).toEqual([
      "scenarios/app: there is no test e2e/gone.spec.mjs",
    ]);
    const test = ".agents/skills/project-goals/SKILL.md";
    expect(walked({ steps: tested, test })).toEqual([]);
    const pair = "scenarios/app: name the test and mark the steps it walks, or neither";
    expect(walked({ ...partly, test })).toEqual([pair]);
    expect(walked({ steps: [...tested, ...partly.steps] })).toEqual([pair]);
    expect(walked({ steps: [{ ...partly.steps[0]!, tested: true }], test })).toEqual([
      "scenarios/app: a step cannot be missing and tested",
    ]);
    expect(
      walked({ steps: [{ ...partly.steps[0]!, node: "gone", do: text("x".repeat(25)) }] }),
    ).toEqual([
      "scenarios/app: a step happens at gone, which is not on the map",
      expect.stringContaining("takes 25 columns"),
      expect.stringContaining("takes 25 columns"),
    ]);
  });
});
