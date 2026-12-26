// @vitest-environment jsdom
/**
 * The right dock's least width (dock/use-panel-width.ts): 20rem, so it grows with the text.
 *
 * - Given a row with room, the dock has its chosen width; with less, what the chat's 480px leave;
 *   and never under its least.
 * - Given a larger text, a dock chosen narrower than the new least is drawn at that least, and at
 *   its chosen width again once the text is small.
 * - Given a window that jumped to where both docks are one, the sidebar's answer stays as it was.
 * - Given a sidebar that leaves less than both need, the dock crowds the chat, sooner with a
 *   larger text.
 */
import { afterEach, beforeEach, expect, it } from "vitest";
import {
  dockWidthCss,
  dockWidthFor,
  panelWidth,
  rightDockCrowdsChat,
  setPanelWidth,
} from "@prismshadow/penguin-library-session/web/dock/use-panel-width";
import { openPanel, setDockScope } from "@prismshadow/penguin-library-session/web/dock/dock-state";

/** The text size; what reads it hears of the change as a mutation does, a moment later. */
async function text(px: number) {
  document.documentElement.style.fontSize = `${px}px`;
  await new Promise((done) => setTimeout(done));
}

beforeEach(async () => {
  Object.defineProperty(window, "innerWidth", { configurable: true, value: 1440 });
  await text(16);
});
afterEach(() => document.documentElement.removeAttribute("style"));

it("gives the chat its 480px first, down to its own least", () => {
  expect([1200, 900, 806, 700].map((row) => dockWidthFor(500, row))).toEqual([500, 414, 320, 320]);
  expect(dockWidthCss(500)).toBe("max(20rem, min(500px, 100% - 486px))");
});

it("grows its least with the text, and keeps the width that was chosen", async () => {
  setPanelWidth(340);
  expect(dockWidthFor(panelWidth(), 1200)).toBe(340);
  await text(20);
  expect(dockWidthFor(panelWidth(), 1200)).toBe(400);
  await text(16);
  expect(dockWidthFor(panelWidth(), 1200)).toBe(340);
});

it("crowds the chat where both do not fit, sooner with a larger text", async () => {
  setDockScope("least-width");
  openPanel("memory", "right");
  const crowds = () => [885, 806, 805].map((row) => rightDockCrowdsChat(row));
  expect(crowds()).toEqual([false, false, true]);
  await text(20);
  expect(crowds()).toEqual([true, true, true]);
  expect(rightDockCrowdsChat(886)).toBe(false);
});

it("keeps its answer in a window just made so narrow that both docks are one", () => {
  setDockScope("least-width-jump");
  openPanel("memory", "right");
  Object.defineProperty(window, "innerWidth", { configurable: true, value: 1000 });
  expect([false, true].map((crowded) => rightDockCrowdsChat(680, crowded))).toEqual([false, true]);
});
