import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { MODEL_PROVIDERS } from "../../model-catalog/index";
import { ModelMark, ProviderMark } from "../brand-mark";

function logo(id: string, label: string) {
  return renderToStaticMarkup(createElement(ProviderMark, { id, label, className: "size-4" }));
}

describe("the provider mark shared by chat and the model picker", () => {
  it("draws the generic provider glyph for unknown groups, never a letter from the label", () => {
    for (const mark of [logo("local", "Work"), logo("constructor", "自建")]) {
      expect(mark).toContain('data-slot="model-selector-logo-glyph"');
      expect(mark).not.toMatch(/>[^<]+<\/span>/);
    }
  });

  it("has a mark for every built-in provider that publishes one", () => {
    const plain = MODEL_PROVIDERS.filter(({ id, label }) =>
      logo(id, label).includes("model-selector-logo-glyph"),
    );
    expect(plain.map(({ id }) => id)).toEqual(["jina", "custom"]);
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
});
