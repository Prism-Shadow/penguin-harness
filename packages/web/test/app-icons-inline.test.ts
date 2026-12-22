// @vitest-environment jsdom
/**
 * Our own apps' icons are inlined (lib/app-icons-inline.ts): the tile and flat forms of every app
 * drawing we ship become `data:` URLs before the first render, so they never wait on a request;
 * our plugins' drawings and the disc form stay files.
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

it("draws our apps from inlined data, in the tile and the flat form", () => {
  for (const app of ["models", "terminal", "use-bento-slides/slides"]) {
    expect(src({ app })).toMatch(/^data:image\/svg\+xml,/);
    expect(src({ app, size: 20 })).toMatch(/^data:image\/svg\+xml,/);
  }
  expect(src({})).toMatch(/^data:image\/svg\+xml,/);
  expect(decodeURIComponent(src({ app: "models" }))).toContain("<svg");
});

it("keeps our plugins' drawings and the disc form as files", () => {
  expect(src({ plugin: "@penguinharness/goal" })).toMatch(/@penguinharness--goal\.\w+\.svg/);
  expect(src({ app: "models", shape: "disc" })).toMatch(/models\.purple\.disc\.svg/);
});
