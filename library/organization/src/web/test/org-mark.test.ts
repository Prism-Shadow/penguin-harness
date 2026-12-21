// @vitest-environment jsdom
/**
 * The organization's mark (company/org-switcher.tsx `OrgMark`): a building on a tile its key
 * picks, so two organizations side by side read apart, and nothing of the earlier tinted tile
 * (a `seed` attribute) leaks into the page.
 */
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { OrgMark } from "@prismshadow/penguin-library-organization/web/company/org-switcher";

const mark = (orgKey: string | null) => {
  const html = renderToStaticMarkup(h(OrgMark, { orgKey }));
  return new DOMParser()
    .parseFromString(html, "text/html")
    .querySelector<HTMLElement>('[data-slot="app-icon"]')!;
};

it("draws each organization's building on a tile its key picks, never a seed attribute", () => {
  const first = mark("org_research");
  const second = mark("org_sales");
  expect(first.style.background).toMatch(/^var\(--app-tile-/);
  expect(first.style.background).not.toBe(second.style.background);
  expect(mark("org_research").style.background).toBe(first.style.background);
  expect(first.querySelector("svg")).not.toBeNull();
  expect(first.hasAttribute("seed")).toBe(false);
  expect(first.textContent).toBe("");
  // No organization open: the graphite tile.
  expect(mark(null).style.background).toBe("var(--app-tile-graphite)");
});
