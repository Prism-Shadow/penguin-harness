// @vitest-environment jsdom
/**
 * Our own apps' icons are inlined (lib/app-icons-inline.ts): every app drawing we ship becomes a
 * `data:` URL before the first render, so it never waits on a request; our plugins' and the ideas'
 * drawings stay files.
 */
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { AppIcon } from "@prismshadow/penguin-kit";
import "../src/lib/app-icons-inline";

const src = (props: Parameters<typeof AppIcon>[0]) => {
  const html = renderToStaticMarkup(h(AppIcon, props));
  return new DOMParser()
    .parseFromString(html, "text/html")
    .querySelector("img")!
    .getAttribute("src")!;
};

it("draws our apps from inlined data, at every size", () => {
  for (const app of ["models", "terminal", "use-bento-slides/slides"]) {
    expect(src({ app })).toMatch(/^data:image\/svg\+xml,/);
    expect(src({ app, size: 20 })).toMatch(/^data:image\/svg\+xml,/);
  }
  expect(src({})).toMatch(/^data:image\/svg\+xml,/);
  expect(decodeURIComponent(src({ app: "models" }))).toContain("<svg");
});

it("keeps our plugins' and the ideas' drawings as files", () => {
  expect(src({ plugin: "@penguinharness/goal" })).toMatch(/@penguinharness--goal\.svg/);
  expect(src({ app: "idea/rag" })).toMatch(/idea--rag\.svg/);
});
