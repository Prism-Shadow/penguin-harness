import { describe, expect, it } from "vitest";
import {
  formatModelLabel,
  parseSwitchModelCommand,
  switchModelRefusal,
} from "../src/switch-model-command.js";
import { getMessages } from "@prismshadow/penguin-server/cli";

describe("parseSwitchModelCommand", () => {
  it("bare /switch-model asks to show the current model", () => {
    expect(parseSwitchModelCommand("/switch-model")).toEqual({ ok: true, target: null });
    expect(parseSwitchModelCommand("  /switch-model   ")).toEqual({ ok: true, target: null });
  });

  it("/switch-model <provider> <model_id> names the target pair, verbatim", () => {
    expect(parseSwitchModelCommand("/switch-model deepseek deepseek-v4-pro")).toEqual({
      ok: true,
      target: { provider: "deepseek", modelId: "deepseek-v4-pro" },
    });
    // Case is kept: a model id is an upstream identifier, not a keyword.
    expect(parseSwitchModelCommand("/switch-model  custom   Qwen3-Coder ")).toEqual({
      ok: true,
      target: { provider: "custom", modelId: "Qwen3-Coder" },
    });
  });

  it("a model id may carry slashes and colons (gateway and local ids)", () => {
    expect(parseSwitchModelCommand("/switch-model openrouter anthropic/claude-opus-5")).toEqual({
      ok: true,
      target: { provider: "openrouter", modelId: "anthropic/claude-opus-5" },
    });
    expect(
      parseSwitchModelCommand("/switch-model fireworks accounts/fireworks/models/deepseek-v4-pro"),
    ).toEqual({
      ok: true,
      target: { provider: "fireworks", modelId: "accounts/fireworks/models/deepseek-v4-pro" },
    });
    expect(parseSwitchModelCommand("/switch-model vllm qwen3:8b")).toEqual({
      ok: true,
      target: { provider: "vllm", modelId: "qwen3:8b" },
    });
  });

  it("anything but <provider> <model_id> (plus at most one mode flag) is a usage error", () => {
    expect(parseSwitchModelCommand("/switch-model deepseek-v4-pro")).toEqual({ ok: false });
    expect(parseSwitchModelCommand("/switch-model openrouter claude opus 5")).toEqual({
      ok: false,
    });
    expect(parseSwitchModelCommand("/switch-model --preserve")).toEqual({ ok: false });
    expect(parseSwitchModelCommand("/switch-model --compact")).toEqual({ ok: false });
    expect(parseSwitchModelCommand("/switch-model --preserve --compact openai gpt-5.4")).toEqual({
      ok: false,
    });
    expect(parseSwitchModelCommand("/switch-model --unknown openai gpt-5.4")).toEqual({
      ok: false,
    });
  });

  it("accepts --preserve or --compact in any token position and maps to mode", () => {
    expect(parseSwitchModelCommand("/switch-model --preserve openai gpt-5.4")).toEqual({
      ok: true,
      target: { provider: "openai", modelId: "gpt-5.4", mode: "preserve" },
    });
    expect(parseSwitchModelCommand("/switch-model openai gpt-5.4 --compact")).toEqual({
      ok: true,
      target: { provider: "openai", modelId: "gpt-5.4", mode: "compact" },
    });
  });
});

describe("formatModelLabel", () => {
  it("names the upstream id, then its provider group", () => {
    expect(formatModelLabel("openrouter", "anthropic/claude-opus-5")).toBe(
      "anthropic/claude-opus-5 (openrouter)",
    );
  });
});

describe("switchModelRefusal (409 codes -> one localized line)", () => {
  const t = getMessages("en");
  const target = { provider: "openrouter", modelId: "anthropic/claude-opus-5" };
  const label = "anthropic/claude-opus-5 (openrouter)";
  const refuse = (code: string, detail = "", projectId = "default_project"): string | null =>
    switchModelRefusal({ code, detail }, target, projectId, t);

  it("both busy codes read as busy", () => {
    expect(refuse("task_in_progress")).toBe(t.switchModelBusy());
    expect(refuse("compacting")).toBe(t.switchModelBusy());
  });

  it("same_model", () => {
    expect(refuse("same_model")).toBe(t.switchModelSame(label));
  });

  it("model_not_configured names the config commands, with --project-id only off the default Project", () => {
    expect(refuse("model_not_configured")).toBe(
      t.switchModelNotConfigured(
        label,
        "penguin config model list",
        "penguin config model add --provider openrouter --model-id anthropic/claude-opus-5",
      ),
    );
    expect(refuse("model_not_configured", "", "proj_x")).toBe(
      t.switchModelNotConfigured(
        label,
        "penguin config model list --project-id proj_x",
        "penguin config model add --provider openrouter --model-id anthropic/claude-opus-5 --project-id proj_x",
      ),
    );
  });

  it("model_unavailable carries the server's detail", () => {
    const line = refuse("model_unavailable", "OPENROUTER_API_KEY is not set");
    expect(line).toBe(t.switchModelUnavailable(label, "OPENROUTER_API_KEY is not set"));
    expect(line).toContain("OPENROUTER_API_KEY is not set");
  });

  it("context_exceeds_target and unsupported_preserve localize in both EN and ZH", () => {
    for (const lang of ["en", "zh"] as const) {
      const m = getMessages(lang);
      const exceeds = switchModelRefusal(
        { code: "context_exceeds_target", detail: "150k > 24k" },
        target,
        "default_project",
        m,
      );
      const unsupported = switchModelRefusal(
        { code: "unsupported_preserve", detail: "stateless adapter" },
        target,
        "default_project",
        m,
      );
      expect(exceeds).toBe(m.switchModelContextExceedsTarget(label, "150k > 24k"));
      expect(unsupported).toBe(m.switchModelUnsupportedPreserve(label, "stateless adapter"));
      expect(exceeds).not.toBe(unsupported);
    }
  });

  it("an unknown code is left to the caller", () => {
    expect(refuse("not_found")).toBeNull();
  });
});
