/** What the default Agent's system prompt is said to take, against the prompt core puts together. */
import { expect, it } from "vitest";
import { assembleSystemPrompt } from "../../../core/src/state/agent-state";
import { defaultSystemConfig } from "../../../core/src/state/default-config";
import { measureSystemPrompt } from "../src/system-prompt";
import { countTokens } from "../src/tokens";

it("adds up to the prompt of a new Agent, but for the values of its environment", () => {
  const skills = [
    { name: "draw", description: "Draws.", version: "" },
    { name: "write", description: "Writes.", version: "" },
  ];
  const prompt = assembleSystemPrompt(
    { systemConfig: defaultSystemConfig(), agentsMd: "" },
    undefined,
    [],
    skills as Parameters<typeof assembleSystemPrompt>[3],
    {
      userIndex: "",
      workspace: { index: "", dir: "" },
    } as unknown as Parameters<typeof assembleSystemPrompt>[4],
    [],
  );
  const always = skills.map(({ name, description }) => ({
    name,
    always: countTokens(`- \`${name}\` — ${description}\n`),
  }));
  const measured = measureSystemPrompt(always).reduce((all, { size }) => all + size, 0);
  // What is left are the empty lines between the parts, and a token that spans a joint.
  expect(Math.abs(countTokens(prompt) - measured)).toBeLessThan(10);
});
