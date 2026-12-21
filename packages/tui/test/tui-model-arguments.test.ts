import { describe, expect, it } from "vitest";
import { buildTuiSlashCommands } from "../src/commands.js";
import { getTuiCopy } from "../src/copy.js";
import { PenguinAutocompleteProvider } from "../src/screen/autocomplete.js";
import type { ModelChoice, ScreenLocale, ScreenSlashCommand } from "../src/screen/types.js";

const commandsFor = (models: readonly ModelChoice[], locale: ScreenLocale = "en") =>
  buildTuiSlashCommands({ copy: getTuiCopy(locale), getModels: () => models });

const complete = async (cmds: readonly ScreenSlashCommand[], name: string, prefix: string) =>
  (await cmds.find((c) => c.name === name)?.getArgumentCompletions?.(prefix)) ?? null;

const values = async (cmds: readonly ScreenSlashCommand[], name: string, prefix: string) =>
  (await complete(cmds, name, prefix))?.map((o) => o.value) ?? null;

describe("TUI model argument completions", () => {
  it("ranks exact, prefix, and fuzzy with multi-token and localized labels", async () => {
    const cmds = commandsFor([
      { provider: "custom", modelId: "my-deepseek-flash" },
      { provider: "deepseek", modelId: "flash-pro" },
      { provider: "deepseek", modelId: "flash", current: true },
      { provider: "openrouter", modelId: "anthropic/claude-opus-5" },
      { provider: "qwen", modelId: "qwen3-max", label: "通义大模型 旗舰" },
    ]);
    const order = ["deepseek/flash", "deepseek/flash-pro", "custom/my-deepseek-flash"];
    const opus = ["openrouter/anthropic/claude-opus-5"];

    expect(await values(cmds, "model", "deepseek/flash")).toEqual(order);
    expect(await values(cmds, "model", "flash")).toEqual(order);
    expect(await values(cmds, "model", "or opus")).toEqual(opus);
    expect(await values(cmds, "model", "or/opus")).toEqual(opus);
    expect(await values(cmds, "model", "通义 旗舰")).toEqual(["qwen/qwen3-max"]);
  });

  it("enforces eligibility, localized badges, and /switch-model space replacement", async () => {
    const catalog: readonly ModelChoice[] = [
      { provider: "deepseek", modelId: "flash", current: true },
      { provider: "openai", modelId: "gpt-5", available: false },
    ];
    const enCmds = commandsFor(catalog, "en");
    const zhCmds = commandsFor(catalog, "zh");

    expect(await complete(enCmds, "model", "")).toEqual([
      { value: "deepseek/flash", label: "deepseek/flash", description: "current" },
    ]);
    expect(await complete(enCmds, "switch-model", "gpt")).toBeNull();
    expect(await complete(enCmds, "default", "gpt")).toEqual([
      { value: "openai/gpt-5", label: "openai/gpt-5", description: "unavailable" },
    ]);
    expect(await complete(zhCmds, "login", "gpt")).toEqual([
      { value: "openai/gpt-5", label: "openai/gpt-5", description: "不可用" },
    ]);

    const provider = new PenguinAutocompleteProvider({ commands: enCmds });
    const line = "/switch-model deep flash";
    const sug = await provider.getSuggestions([line], 0, line.length, {
      signal: new AbortController().signal,
    });
    expect(sug?.items[0]?.value).toBe("deepseek flash");
    const applied = provider.applyCompletion([line], 0, line.length, sug!.items[0]!, sug!.prefix);
    expect(applied.lines[0]).toBe("/switch-model deepseek flash");
  });

  it("completes /scoped-models reset aliases", async () => {
    const cmds = commandsFor([]);
    const description = getTuiCopy("en").pickers.scopedResetLabel;
    for (const [prefix, value] of [
      ["", "reset"],
      ["cl", "clear"],
      ["a", "all"],
    ] as const) {
      expect(await complete(cmds, "scoped-models", prefix)).toEqual([
        { value, label: value, description },
      ]);
    }
  });
});
