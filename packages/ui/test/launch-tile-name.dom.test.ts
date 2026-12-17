// @vitest-environment jsdom
/**
 * A launch tile's name (src/components/shell/launch-grid/) on a real page (test/helpers/dom.ts),
 * where its two lines may break.
 *
 * - Given a name whose every phrase (its text between two spaces) fits on a line, the name has no
 *   break opportunity of its own: `keep-all` breaks it at its spaces and punctuation, so a name of
 *   two phrases around a spaced dot breaks after the dot.
 * - Given a phrase wider than the line, that phrase alone takes a `<wbr>` between each two of its
 *   words; on a line wide enough for it, it takes none.
 * - The name reads whole either way, to assistive technology and to a copy. A row's name, one
 *   line, is drawn as it is.
 *
 * jsdom lays nothing out, so the page here does: text kept on one line (`white-space: nowrap`) is
 * 14px a character wide, and the tile's name is as wide as each test says.
 */
import { createElement as h } from "react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { LaunchTile } from "../src/components/shell/launch-grid/launch-grid";
import { mount, unmountAll } from "./helpers/dom";

const CHAR_PX = 14;
let linePx = 0;
const restore: (() => void)[] = [];

/** Lays out what the name measures: its line's width, and a phrase's width on one line. */
function layOut(property: "clientWidth" | "offsetWidth", width: (el: HTMLElement) => number) {
  const before = Object.getOwnPropertyDescriptor(HTMLElement.prototype, property);
  Object.defineProperty(HTMLElement.prototype, property, {
    configurable: true,
    get(this: HTMLElement) {
      return width(this);
    },
  });
  restore.push(() => {
    if (before) Object.defineProperty(HTMLElement.prototype, property, before);
    else Reflect.deleteProperty(HTMLElement.prototype, property);
  });
}

beforeEach(() => {
  layOut("clientWidth", (el) => (el.className.includes("line-clamp-2") ? linePx : 0));
  layOut("offsetWidth", (el) =>
    el.style.whiteSpace === "nowrap" ? Array.from(el.textContent ?? "").length * CHAR_PX : 0,
  );
});

afterEach(async () => {
  await unmountAll();
  for (const undo of restore.splice(0)) undo();
});

/** A tile named `name` on a line `chars` characters wide; its name element. */
async function tile(name: string, chars: number, layout: "tile" | "row" = "tile") {
  linePx = chars * CHAR_PX;
  const { container } = await mount(h(LaunchTile, { icon: null, name, layout }));
  const button = container.querySelector("button")!;
  return { button, html: button.innerHTML };
}

describe("a launch tile's name", () => {
  it("has no break of its own while every phrase fits on a line", async () => {
    const { html } = await tile("每日一签 · 抽签写感想", 7);
    expect(html).not.toContain("<wbr");
  });

  it("breaks a phrase too wide for the line only between its words", async () => {
    const { html, button } = await tile("英雄联盟全球总决赛主题曲", 7);
    expect(html).toContain("英雄<wbr>联盟<wbr>全球<wbr>总决赛<wbr>主题曲");
    expect(button.textContent).toBe("英雄联盟全球总决赛主题曲");
  });

  it("breaks only the phrase that is too wide, and leaves the dot and the phrase before it whole", async () => {
    const { html, button } = await tile("PyBot · 自进化规则机器人", 7);
    expect(html).toContain("<span>PyBot · 自进化<wbr>规则<wbr>机器人</span>");
    expect(button.textContent).toBe("PyBot · 自进化规则机器人");
  });

  it("gives a phrase no break on a line wide enough for it", async () => {
    const { html } = await tile("PyBot · 自进化规则机器人", 9);
    expect(html).not.toContain("<wbr");
  });

  it("draws a row's one-line name as it is", async () => {
    const { html } = await tile("英雄联盟全球总决赛主题曲", 7, "row");
    expect(html).toContain(">英雄联盟全球总决赛主题曲</span>");
    expect(html).not.toContain("<wbr");
  });
});
