// @vitest-environment jsdom
/**
 * Given a right dock that is put on the page as it opens, then the window's rule for such a dock
 * finds it, so its header is cut before the window's switches from the first frame.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createElement as h } from "react";
import { afterEach, expect, it } from "vitest";
import { Dock, DockHeader } from "@prismshadow/penguin-kit";
import { mount, unmountAll } from "./helpers/dom";

afterEach(unmountAll);

const css = readFileSync(join(import.meta.dirname, "../src/window-chrome.css"), "utf8");
const arriving = [...css.matchAll(/@starting-style\s*\{\s*([^{]+?)\s*\{/g)]
  .map((m) => m[1]!)
  .filter((selector) => selector.includes(".pk-dock-header"));

it("finds the header of a dock that appears, and of no other", async () => {
  expect(arriving).toHaveLength(1);
  const dock = (appear: boolean) =>
    h(
      "div",
      { className: "ui-shell" },
      h(Dock, { side: "right", open: true, appear }, h(DockHeader)),
    );
  await mount(dock(true));
  expect(document.querySelectorAll(arriving[0]!)).toHaveLength(1);
  await unmountAll();
  await mount(dock(false));
  expect(document.querySelectorAll(arriving[0]!)).toHaveLength(0);
});
