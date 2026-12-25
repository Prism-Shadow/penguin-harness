import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { siAnthropic, siNvidia, siQwen } from "simple-icons";
import { ModelMark, ModelName, ProviderMark, brandColor, modelMarkData } from "../brand-mark";
import { ImportPickList } from "../models/group-import-picker";
import { ModelWords } from "../model-picker/model-select";

function logo(id: string, label: string) {
  return renderToStaticMarkup(createElement(ProviderMark, { id, label, className: "size-4" }));
}

describe("the provider mark shared by chat and the model picker", () => {
  it("uses the kit logo slot for brand marks and the custom group", () => {
    const brand = logo("deepseek", "DeepSeek");
    expect(brand).toContain('data-slot="model-selector-logo"');
    expect(brand).toContain("size-4");
    expect(brand).toContain("<path");
    expect(logo("custom", "Custom")).toContain("lucide-box");
  });

  it("draws the generic provider glyph for unknown groups, never a letter from the label", () => {
    for (const mark of [logo("local", "Work"), logo("constructor", "自建")]) {
      expect(mark).toContain('data-slot="model-selector-logo-glyph"');
      expect(mark).not.toMatch(/>[^<]+<\/span>/);
    }
  });

  it("draws a model by its maker, whichever provider serves it", () => {
    const model = (provider: string, name: string, modelId = name) =>
      renderToStaticMarkup(createElement(ModelMark, { provider, modelId, name }));
    expect(model("openrouter", "Claude Opus 5.5")).toBe(model("anthropic", "Claude Sonnet 5"));
    expect(model("openrouter", "Claude Opus 5.5")).toContain('data-provider="Claude"');
    expect(model("siliconflow", "zai-org/GLM-5.3")).toContain('data-provider="Z.ai"');
    // The first family named is the model's: a distilled one names what it was made from after it.
    expect(model("vllm", "DeepSeek R1 Distill Qwen 32B")).toContain('data-provider="DeepSeek"');
    // A maker Simple Icons has no mark for gets the box, not the mark of who serves it.
    expect(model("openrouter", "Grok 5")).toContain("lucide-box");
    expect(model("openrouter", "GPT-6.3 Astra")).toContain('data-provider="OpenAI"');
    // No maker known: whose key it runs on.
    expect(model("openrouter", "Space Bunny")).toContain('data-provider="openrouter"');
  });

  it("tells a workbench's page the same mark as data", () => {
    const drawnAs = (provider: string, name: string, modelId = name) =>
      renderToStaticMarkup(createElement(ModelMark, { provider, modelId, name }));
    for (const name of ["qwen3-max", "Claude Opus 5.5", "Space Bunny"]) {
      const mark = modelMarkData("openrouter", name, name)!;
      expect(drawnAs("openrouter", name)).toContain(`d="${mark.path}"`);
      expect(drawnAs("openrouter", name)).toContain(`fill="${mark.color ?? "currentColor"}"`);
    }
    // A user's own group: the maker's mark by the model's name, not the group's box.
    expect(modelMarkData("custom", "qwen3-max", "qwen3-max")?.path).toBe(siQwen.path);
    // The box where the maker has no mark; nothing where the page draws the provider itself.
    expect(modelMarkData("openrouter", "Grok 5", "Grok 5")).toBeNull();
    expect(modelMarkData("penguin-go", "Space Bunny", "Space Bunny")).toBeUndefined();
  });

  it("stands before a chosen model's name in the ink of the text, at every width", () => {
    const words = (provider: string, label: string, modelId = label) =>
      renderToStaticMarkup(createElement(ModelWords, { provider, modelId, label, level: "High" }));
    // Qwen has a colour of its own; a user's group and an unknown maker get the neutral mark.
    for (const [provider, name, mark] of [
      ["openrouter", "qwen3-max", siQwen.path],
      ["my-group", "Space Bunny", "lucide-box"],
      ["openrouter", "Grok 5", "lucide-box"],
    ] as const) {
      const html = words(provider, name);
      expect(html.indexOf(mark)).toBeGreaterThan(0);
      expect(html.indexOf(mark)).toBeLessThan(html.indexOf('data-leave="7"'));
      expect(html).not.toMatch(/ hidden|fill="(?!currentColor|none)/);
    }
  });

  it("stands before a model's name in a line of facts, in the ink of the text", () => {
    const html = renderToStaticMarkup(
      createElement(ModelName, { provider: "openrouter", modelId: "q", name: "Qwen3 Max" }),
    );
    expect(html).toContain(`d="${siQwen.path}"`);
    expect(html).toContain('fill="currentColor"');
    expect(html.endsWith("Qwen3 Max")).toBe(true);
    // A group's name beside the model's never chooses the mark.
    const grouped = createElement(
      ModelName,
      { provider: "my-proxy", modelId: "llm-x", name: "llm-x" },
      "llm-x (My GPT proxy)",
    );
    const neutral = createElement(ModelName, {
      provider: "my-proxy",
      modelId: "llm-x",
      name: "llm-x",
    });
    expect(renderToStaticMarkup(grouped)).toBe(
      renderToStaticMarkup(neutral).replace(/llm-x$/, "llm-x (My GPT proxy)"),
    );
  });

  it("stands in the list of models to import, before each id", () => {
    const html = renderToStaticMarkup(
      createElement(ImportPickList, {
        ids: ["qwen/qwen3-max", "llm-x"],
        picked: new Set<string>(),
        onChange: () => undefined,
        disabled: false,
      }),
    );
    const [, known, unknown] = html.split("data-pick-row=");
    expect(known).toContain(`d="${siQwen.path}"`);
    expect(known!.indexOf(siQwen.path)).toBeLessThan(known!.indexOf('data-slot="truncate"'));
    expect(unknown).toContain('data-slot="model-selector-logo"');
    expect(unknown).not.toContain(siQwen.path);
  });

  it("shifts a colour that is too faint on one theme, and leaves a near-black one to the text", () => {
    expect(brandColor(siAnthropic)).toBeNull();
    const [light, dark] = brandColor(siQwen)!.match(/#[0-9a-f]{6}/g)!;
    expect(light).toBe(`#${siQwen.hex.toLowerCase()}`);
    expect(dark).not.toBe(light);
    expect(brandColor(siNvidia)!.match(/#[0-9a-f]{6}/g)![1]).toBe(`#${siNvidia.hex.toLowerCase()}`);
  });
});
