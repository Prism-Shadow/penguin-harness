import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ProviderMark } from "../brand-mark";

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
});
