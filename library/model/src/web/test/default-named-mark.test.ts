import { createElement, type ComponentProps } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { siQwen } from "simple-icons";
import type { ModelInfo } from "@prismshadow/penguin-server/api";
import { ModelCatalogSelect } from "../model-picker/model-select";

const qwen = {
  provider: "openrouter",
  modelId: "qwen3-max",
  displayName: "Qwen3 Max",
} as ModelInfo;

const field = (props: Partial<ComponentProps<typeof ModelCatalogSelect>>) =>
  renderToStaticMarkup(
    createElement(ModelCatalogSelect, {
      variant: "form",
      models: [qwen],
      value: null,
      emptyLabel: "Project default (Qwen3 Max)",
      onChange: () => undefined,
      disabled: false,
      ...props,
    }),
  );

it("shows the mark of the default a field follows before its name", () => {
  const html = field({ emptyModel: qwen });
  expect(html.indexOf(siQwen.path)).toBeGreaterThan(0);
  expect(html.indexOf(siQwen.path)).toBeLessThan(html.lastIndexOf("Project default (Qwen3 Max)"));
  // Words that name no model get none.
  expect(field({})).not.toContain("model-selector-logo");
});

it("is named once and without a thinking level while no model is chosen", () => {
  const name = (props: Parameters<typeof field>[0]) =>
    /aria-label="([^"]*)"/.exec(field({ title: "Choose model", suffix: "medium", ...props }))![1];
  expect(name({ emptyLabel: "Choose model" })).toBe("Choose model");
  expect(name({ emptyLabel: "Project default" })).toBe("Project default, Choose model");
  expect(name({ value: { provider: "openrouter", modelId: "qwen3-max" } })).toBe(
    "Qwen3 Max medium, Choose model",
  );
});
