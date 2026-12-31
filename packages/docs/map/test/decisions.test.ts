import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { checkDecisions, PRINCIPLE_GROUP } from "../src/decisions";
import type { MapNode } from "../src/types";

const text = (value: string) => ({ zh: value, en: value });
const principle = (title: string) =>
  ({ id: title, parent: PRINCIPLE_GROUP, title: text(title) }) as MapNode;
const scenario = (title: string) =>
  ({ id: title, kind: "scenario", title: text(title) }) as MapNode;

describe("what an Agent decides by", () => {
  let repo: string;
  beforeEach(() => {
    repo = fs.mkdtempSync(path.join(os.tmpdir(), "harness-map-"));
    const folder = path.join(repo, ".agents/skills/penguin-harness-dev/reference");
    fs.mkdirSync(folder, { recursive: true });
    fs.writeFileSync(
      path.join(folder, "principles.md"),
      "# P\n\n### Not one\n\n## Principles\n\n### Files are the truth\n\nWhy.\n\n### Less is more\n\n## Components\n\n| Component | Principle |\n| --- | --- |\n| `chat` | One at a time |\n| `cost` | It adds up |\n\n### Ask\n",
    );
    fs.writeFileSync(
      path.join(folder, "scenarios.md"),
      "## Scenarios\n\n### An app\n\nIt works.\n",
    );
  });
  afterEach(() => fs.rmSync(repo, { recursive: true, force: true }));

  const check = (principles: string[], rules: Record<string, string>, scenarios = ["An app"]) => {
    const errors: string[] = [];
    const prints = Object.entries(rules).map(([id, rule]) => [
      `capabilities/${id}`,
      { principle: text(rule) },
    ]);
    checkDecisions(
      repo,
      [...principles.map(principle), ...scenarios.map(scenario)],
      { "capabilities/files": {}, ...Object.fromEntries(prints) },
      errors,
    );
    return errors;
  };
  const both = ["Less is more", "Files are the truth"];

  it("is the same on the map and in the Skill", () => {
    expect(check(both, { chat: "One", cost: "Sum" })).toEqual([]);
  });

  it("is refused when one has what the other has not", () => {
    const errors = check(["Files are the truth", "More is more"], { chat: "A", world: "B" }, [
      "A robot",
    ]);
    expect(errors).toEqual([
      expect.stringMatching(/principles\.md: the principle "Less is more" is not on the map$/),
      expect.stringMatching(/^the map: the principle "More is more" is not in/),
      expect.stringMatching(/principles\.md: the principle of "cost" is not on the map$/),
      expect.stringMatching(/^the map: the principle of "world" is not in/),
      expect.stringMatching(/scenarios\.md: the scenario "An app" is not on the map$/),
      expect.stringMatching(/^the map: the scenario "A robot" is not in/),
    ]);
  });

  it("keeps the rule of a component to one line", () => {
    expect(check(both, { chat: "长".repeat(21), cost: "" })).toEqual([
      "capabilities/chat: its principle takes 42 columns in zh, not 1 to 40",
      "capabilities/cost: its principle takes 0 columns in zh, not 1 to 40",
      "capabilities/cost: its principle takes 0 columns in en, not 1 to 60",
    ]);
  });
});
