import { createElement } from "react";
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

const field = (props: { emptyModel?: ModelInfo }) =>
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
