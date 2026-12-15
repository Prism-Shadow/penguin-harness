/**
 * The round navigator's label: the first line the user opened a round with, marker blocks and
 * attachment lines skipped, and a subagent prompt's caller line skipped so the delegated task
 * names the round.
 */
import { describe, expect, it } from "vitest";
import { promptLabel } from "../src/trace-prompt-label.js";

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
});
