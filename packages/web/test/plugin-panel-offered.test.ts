// @vitest-environment jsdom
/**
 * A plugin's own dock panel, opened through the plugin face where the window has no room for the
 * right dock and the sidebar. Nothing that opens by itself moves the sidebar: only an `openPanel`
 * within a second of a press, in the conversation the press was made in, brings the dock.
 */
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { PuzzleIcon } from "lucide-react";
import { registerDockPanel } from "@prismshadow/penguin-library-session/web/dock/panel-registry";
import {
  isDockKeptBack,
  isDockVisible,
  keepDockBack,
  leaveStart,
  setDockScope,
} from "@prismshadow/penguin-library-session/web/dock/dock-state";
import { isTabShown, offerPanel, openPanel } from "@prismshadow/penguin-web-plugin";
import "../src/web-app/plugin-host";

const ends: Array<() => void> = [];
let conversations = 0;
beforeEach(() => {
  ends.push(
    registerDockPanel({
      id: "weather",
      label: () => "Weather",
      icon: PuzzleIcon,
      order: 900,
      Body: () => null,
    }),
    keepDockBack(() => ({ folds: isDockVisible("right"), fits: false })),
  );
  leaveStart();
  setDockScope(`weather-${++conversations}`);
});
afterEach(() => {
  for (const end of ends.splice(0)) end();
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

const press = (on: Element = document.body) =>
  on.dispatchEvent(new MouseEvent("click", { bubbles: true }));
const type = (key: string, more: KeyboardEventInit = {}) => {
  const field = document.body.appendChild(document.createElement("textarea"));
  field.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, ...more }));
};

it("keeps back what a plugin offers, and what it opens without a press", () => {
  press();
  offerPanel("weather");
  expect([isDockKeptBack(), isTabShown("weather")]).toEqual([true, false]);

  setDockScope("weather-by-itself");
  openPanel("weather");
  expect([isDockKeptBack(), isTabShown("weather")]).toEqual([true, false]);
});

it("brings what a plugin opens for a press, or for a shortcut", () => {
  press();
  openPanel("weather");
  expect([isDockKeptBack(), isTabShown("weather")]).toEqual([false, true]);

  setDockScope("weather-by-key");
  type("k", { metaKey: true });
  openPanel("weather");
  expect(isTabShown("weather")).toBe(true);
});

it("takes neither an earlier press, one that brought the conversation, nor typing for one", () => {
  const now = vi.spyOn(performance, "now").mockReturnValue(10_000);
  press();
  now.mockReturnValue(11_000);
  openPanel("weather");
  expect(isDockKeptBack(), "a second ago").toBe(true);

  press();
  setDockScope("weather-next");
  openPanel("weather");
  expect(isDockKeptBack(), "in the conversation before").toBe(true);

  now.mockReturnValue(20_000);
  setDockScope("weather-typing");
  type("k");
  openPanel("weather");
  expect(isDockKeptBack(), "typing").toBe(true);
});
