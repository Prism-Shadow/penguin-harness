/**
 * The round navigator's label: the first line the user opened a round with, marker blocks and
 * attachment lines skipped, and a subagent prompt's caller line skipped so the delegated task
 * names the round.
 */
import { describe, expect, it } from "vitest";
import { distinctPromptLabels, promptLabel } from "../src/trace-prompt-label.js";

describe("promptLabel", () => {
  it("takes the first non-empty line, whitespace collapsed", () => {
    expect(promptLabel("\n  Fix   the login test \nand more")).toBe("Fix the login test");
  });

  it("skips the harness's marker blocks", () => {
    expect(promptLabel("[use_skills]\npdf\n[/use_skills]\nSummarise the report")).toBe(
      "Summarise the report",
    );
  });

  it("skips a subagent prompt's caller line", () => {
    expect(promptLabel("Caller agent: default_agent\n\nList the failing tests in core")).toBe(
      "List the failing tests in core",
    );
    expect(promptLabel("caller agent: reviewer-2\nRead src/a.ts")).toBe("Read src/a.ts");
  });

  it("keeps the task when it follows the caller id on the same line", () => {
    expect(promptLabel("Caller agent: default_agent. Count the TODOs in src")).toBe(
      "Count the TODOs in src",
    );
  });

  it("is null when only a caller line is left", () => {
    expect(promptLabel("Caller agent: default_agent")).toBeNull();
  });

  it("keeps a line that only mentions a caller agent", () => {
    expect(promptLabel("Who is the caller agent: me?")).toBe("Who is the caller agent: me?");
  });

  it("reads inline Markdown as text", () => {
    expect(promptLabel("Use the `x` Skill")).toBe("Use the x Skill");
    expect(promptLabel("**Fix** the _flaky_ [login test](https://x.test/a) now")).toBe(
      "Fix the flaky login test now",
    );
    expect(promptLabel("## Read `my_var_name` and `**kwargs`")).toBe(
      "Read my_var_name and **kwargs",
    );
    expect(promptLabel("Rename snake_case_id")).toBe("Rename snake_case_id");
  });
});

describe("distinctPromptLabels", () => {
  const evaluator = (id: string) =>
    `Caller agent: general\n\nUse the \`agent-evaluation\` Skill. Run the Case once.\nprotocol_version: 1\ncase_id: ${id}\nrun: 1`;

  it("leads equal labels with the first line where their prompts differ", () => {
    expect(distinctPromptLabels([evaluator("A"), evaluator("A"), "Summarise the report"])).toEqual([
      "Use the agent-evaluation Skill. Run the Case once.",
      "Use the agent-evaluation Skill. Run the Case once.",
      "Summarise the report",
    ]);
    const labels = distinctPromptLabels([evaluator("CASE-001"), evaluator("CASE-002"), "Go", null]);
    expect(labels).toEqual([
      "case_id: CASE-001 · Use the agent-evaluation Skill. Run the Case once.",
      "case_id: CASE-002 · Use the agent-evaluation Skill. Run the Case once.",
      "Go",
      null,
    ]);
  });

  it("keeps a lone label as promptLabel gives it", () => {
    expect(distinctPromptLabels(["Use the `x` Skill\nmore"])).toEqual(["Use the x Skill"]);
  });
});
