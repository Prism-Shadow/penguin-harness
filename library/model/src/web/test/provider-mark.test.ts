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

  it("falls back to the label for unknown groups, including object property names", () => {
    expect(logo("local", "Work")).toContain(">W</span>");
    expect(logo("constructor", "自建")).toContain(">自</span>");
  });
});
