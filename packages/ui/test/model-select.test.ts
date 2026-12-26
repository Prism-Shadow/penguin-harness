/**
 * The model picker's trigger (src/components/chat/model-select/model-select.tsx): the composer's
 * pill or a dialog's form field, named and hinted by the caller, announcing the dialog it opens
 * and whether that is open; no logo where no provider is named, and the model's own mark in the
 * logo's place where the caller has one.
 */
import { createElement } from "react";
import { describe, expect, it } from "vitest";
import { ModelSelect } from "../src/components/chat/model-select/model-select";
import { renderStatic } from "../src/testing";

describe("ModelSelect", () => {
  const trigger = (
    variant: "pill" | "form",
    provider: string | null = "openai",
    expanded = false,
  ) =>
    renderStatic(
      createElement(ModelSelect, {
        label: "GPT",
        provider,
        ariaLabel: "Choose model",
        tooltip: "Choose model: GPT",
        variant,
        expanded,
        onClick: () => {},
      }),
    );

  it("is the toolbar trigger: named, hinted with the model, opening a dialog", () => {
    const html = trigger("pill");
    expect(html).toContain('aria-label="Choose model"');
    expect(html).toContain('data-tooltip="Choose model: GPT"');
    expect(html).toContain('aria-haspopup="dialog"');
    expect(html).toContain('aria-expanded="false"');
    expect(html).toContain(">GPT</span>");
    expect(trigger("pill", "openai", true)).toContain('aria-expanded="true"');
  });

  it("is a dialog's form field, and draws no logo where no provider is named", () => {
    const named = trigger("form");
    expect(named).toContain('aria-label="Choose model"');
    expect(named).toContain('aria-haspopup="dialog"');
    const svgs = (html: string) => html.match(/<svg/g)?.length ?? 0;
    expect(svgs(trigger("form", null))).toBe(svgs(named) - 1);
  });

  it("draws the model's own mark in place of the provider's logo, and the box for one without", () => {
    const select = (mark?: { path: string; color: string | null } | null) =>
      renderStatic(
        createElement(ModelSelect, {
          label: "Qwen3 Max",
          provider: "openai",
          ...(mark !== undefined && { mark }),
          ariaLabel: "Choose model",
          tooltip: "Choose model: Qwen3 Max",
          expanded: false,
          onClick: () => {},
        }),
      );
    const marked = select({ path: "M1 2h3", color: "#123456" });
    expect(marked).toContain('<path d="M1 2h3"');
    expect(marked).toContain("fill:#123456");
    expect(select({ path: "M1 2h3", color: null })).toContain("fill:currentColor");
    expect(select()).toBe(trigger("pill").replaceAll("GPT", "Qwen3 Max"));
    expect(select(null)).toBe(trigger("pill", "custom").replaceAll("GPT", "Qwen3 Max"));
  });
});
