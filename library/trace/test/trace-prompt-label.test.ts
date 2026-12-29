/**
 * The label of a round in the Trace panel, from the text that started it: a subagent's task and not
 * the line that names its caller; told apart where several rounds begin alike.
 */
import { describe, expect, it } from "vitest";
import { distinctPromptLabels, promptLabel } from "../src/trace-prompt-label.js";

describe("promptLabel", () => {
  it.each([
    ["Caller agent: default_agent\n\nList the failing tests", "List the failing tests"],
    ["Caller agent: `reviewer-2`. Count the TODOs", "Count the TODOs"],
    ["Caller agent: default_agent。请统计所有未完成的任务", "请统计所有未完成的任务"],
    ["Caller agent: default_agent。请统计所有 TODO", "请统计所有 TODO"],
    [
      "Caller agent: default_agent\nCheck `__init__.py` and *.ts,*.js",
      "Check `__init__.py` and *.ts,*.js",
    ],
    ["Who is the caller agent: me?", "Who is the caller agent: me?"],
    ["Compare\nCaller agent: default_agent", "Compare"],
    ["Caller agent: default_agent", null],
  ])("%j is called %j", (text, label) => {
    expect(promptLabel(text)).toBe(label);
  });
});

describe("distinctPromptLabels", () => {
  it("leads equal labels with the first line where their prompts differ", () => {
    const evaluator = (id: string) => `Caller agent: general\nRun the Case once.\ncase_id: ${id}`;
    expect(distinctPromptLabels([evaluator("A"), evaluator("B"), "Go", null])).toEqual([
      "case_id: A · Run the Case once.",
      "case_id: B · Run the Case once.",
      "Go",
      null,
    ]);
  });
});
