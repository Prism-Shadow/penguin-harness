// The settings card's Advanced fold (the kit's Fold): collapsed by default, its panel in the DOM but hidden.
import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { AdvancedFold } from "@prismshadow/penguin-library-setting/web/advanced-fold";

const render = (defaultOpen?: boolean) =>
  renderToStaticMarkup(
    createElement(AdvancedFold, {
      ...(defaultOpen === undefined ? {} : { defaultOpen }),
      children: createElement("p", null, "masked paths"),
    }),
  );

describe("the Advanced fold", () => {
  it.each([
    [undefined, "false", true],
    [true, "true", false],
  ] as const)("defaultOpen %s: aria-expanded=%s, panel hidden: %s", (open, expanded, hidden) => {
    const html = render(open);
    // The kit Fold: its trigger carries aria-expanded (aria-controls joins once mounted), and the
    // panel stays in the DOM, hidden while folded.
    expect(html).toMatch(new RegExp(`data-slot="fold-trigger"`));
    expect(html).toMatch(new RegExp(`aria-expanded="${expanded}"`));
    const panel = /<div[^>]*data-slot="fold-content"[^>]*>/.exec(html)![0];
    expect(/\shidden=""/.test(panel)).toBe(hidden);
    expect(html).toContain("masked paths");
  });
});
