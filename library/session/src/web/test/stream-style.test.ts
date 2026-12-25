/** @vitest-environment jsdom */
/**
 * When the theme's stream style is read off <html> (stream-style.ts): asking for the root's
 * computed style works out the style of the whole page.
 *
 * Given a conversation that left the screen,
 * When it comes back and nothing about the theme has changed,
 * Then the root's style is not read again.
 *
 * Given a conversation off screen,
 * When the theme changes and the conversation comes back,
 * Then its replies have the new theme's style.
 */
import { act, createElement as h } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useStreamStyle } from "../chat/stream/stream-style";
import { mount, unmountAll, type Mounted } from "@prismshadow/penguin-web/test-helpers/dom";

let page: Mounted;
const Reply = () => h("p", null, useStreamStyle().reveal);
const Page = ({ on }: { on: boolean }) => (on ? h(Reply) : null);
const show = (on: boolean) => page.rerender(h(Page, { on }));
const theme = (reveal: string) =>
  act(async () => document.documentElement.setAttribute("style", `--ui-stream-reveal: ${reveal}`));

beforeEach(async () => {
  await theme("fade");
  page = await mount(h(Page, { on: true }));
});
afterEach(async () => {
  vi.restoreAllMocks();
  await unmountAll();
});

it("doesn't read the root's style again as a conversation comes back", async () => {
  await show(false);
  const read = vi.spyOn(window, "getComputedStyle");
  await show(true);
  expect(document.body.textContent).toBe("fade");
  expect(read).not.toHaveBeenCalled();
});

it("has the style of a theme picked while the conversation was away", async () => {
  await show(false);
  await theme("typewriter");
  await show(true);
  expect(document.body.textContent).toBe("typewriter");
});
