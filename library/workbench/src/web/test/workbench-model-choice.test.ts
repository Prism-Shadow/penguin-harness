import { expect, it } from "vitest";
import { modelMarkData } from "@prismshadow/penguin-web/internal-hub";
import { choiceOf } from "../workbenches/workbench-model-picker";

const row = (provider: string, modelId: string) =>
  ({ provider, modelId }) as Parameters<typeof choiceOf>[0];

it("names a page's chosen model with its mark in the ink of the page's text", () => {
  // Qwen has a colour of its own, which the picker's list draws.
  const listed = modelMarkData("openrouter", "qwen3-max", "qwen3-max")!;
  expect(listed.color).not.toBeNull();
  expect(choiceOf(row("openrouter", "qwen3-max")).mark).toEqual({ path: listed.path, color: null });
  // The neutral mark for a maker without one; the page draws PenguinHarness's own group itself.
  expect(choiceOf(row("openrouter", "Grok 5")).mark).toBeNull();
  expect(choiceOf(row("penguin-go", "Space Bunny"))).not.toHaveProperty("mark");
});
