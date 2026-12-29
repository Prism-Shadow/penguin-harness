// @vitest-environment jsdom
/**
 * The width a right dock's content is laid out at (features/dock/dock-frame.tsx).
 *
 * - Given a dock that makes room for the sidebar, when it comes back to a row that is not yet as
 *   wide as it was, then its content keeps the width it stood at, and takes the row's only if that
 *   stays narrower.
 * - Given a dock the person closed, when it is opened in a narrower row, then its content has that
 *   row's width from the first frame: nothing of it is cut off.
 * - Given a window that got narrower while the dock was away, then its content takes the new width.
 */
import { afterEach, beforeEach, expect, it } from "vitest";
import { createElement as h } from "react";
import { DockFrame } from "@prismshadow/penguin-library-session/web/dock/dock-frame";
import { mount, unmountAll, waitForMotion } from "@prismshadow/penguin-web/test-helpers/dom";

const frame = (open: boolean, contentSize: number, keptBack = false) =>
  h(DockFrame, {
    position: "right",
    open,
    keptBack,
    size: `${contentSize}px`,
    contentSize,
    animate: true,
    value: "notes",
    onValueChange: () => {},
    onHide: () => {},
    header: h("div", null, "Header"),
    children: h("div", null, "Body"),
  });
const laidOutAt = () =>
  document
    .querySelector<HTMLElement>('[data-testid="dock"]')!
    .style.getPropertyValue("--dock-size");

const wide = window.innerWidth;
const MOTION = "--duration-spring-spatial-default";
beforeEach(() => {
  window.matchMedia ??= (() => ({ matches: false })) as unknown as typeof window.matchMedia;
  document.documentElement.style.setProperty(MOTION, "315ms");
});
afterEach(async () => {
  window.innerWidth = wide;
  document.documentElement.style.removeProperty(MOTION);
  await unmountAll();
});

it("a dock that made room for the sidebar comes back as wide as it was", async () => {
  const { rerender } = await mount(frame(true, 410));
  await rerender(frame(false, 320, true));
  expect(laidOutAt()).toBe("410px");
  await rerender(frame(true, 320));
  expect(laidOutAt()).toBe("410px");
  await waitForMotion(() => laidOutAt() === "320px");
});

it("a dock the person closed opens at the width there is", async () => {
  const { rerender } = await mount(frame(true, 480));
  await rerender(frame(false, 480));
  await rerender(frame(false, 394));
  await rerender(frame(true, 394));
  expect(laidOutAt()).toBe("394px");
});

it("a dock comes back to a narrower window at the width there is", async () => {
  const { rerender } = await mount(frame(true, 410));
  await rerender(frame(false, 320, true));
  window.innerWidth = wide - 100;
  await rerender(frame(true, 320));
  expect(laidOutAt()).toBe("320px");
});
