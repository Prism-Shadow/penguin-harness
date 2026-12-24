// @vitest-environment jsdom
/**
 * The providers of the proxy's test (proxy-providers.ts): each wears its maker's mark, not the box
 * a provider without one gets.
 */
import { expect, it } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ProviderMark } from "@prismshadow/penguin-web/internal-hub";
import { MODEL_GROUP } from "../proxy-providers";

const drawn = (id: string) => renderToStaticMarkup(h(ProviderMark, { id, label: "Someone" }));

it.each(Object.entries(MODEL_GROUP))("%s has a mark", (_provider, group) => {
  expect(drawn(group)).not.toBe(drawn("nobody-knows"));
});
