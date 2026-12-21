// @vitest-environment jsdom
/**
 * A Settings page's large icon plays Kubai's motion once as its page is entered.
 *
 * - Given a page entered (a history entry's key), the icon moves a frame later and comes back to
 *   rest by itself: it does not loop.
 * - Given a re-render, or a remount for the same entry (a language switch remounts the tree), it
 *   stays still.
 * - Given a new entry (another category, or coming back), it plays again.
 * - Given reduced motion, it never moves.
 */
import { act, createElement as h } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PageIconHero } from "@prismshadow/penguin-library-setting/web/settings-kit";
import { mount, unmountAll } from "./helpers/dom";

const moving = () => document.querySelector("svg")?.hasAttribute("data-entry-motion") === true;

/** Runs the timers (and the frame the motion starts in) forward by `ms`. */
async function advance(ms: number) {
  await act(async () => {
    vi.advanceTimersByTime(ms);
  });
}

function reducedMotion(reduce: boolean) {
  window.matchMedia = ((query: string) => ({
    matches: reduce && query.includes("reduce"),
    media: query,
    addEventListener() {},
    removeEventListener() {},
  })) as unknown as typeof window.matchMedia;
}

describe("the page icon's entry motion", () => {
  beforeEach(() => {
    vi.useFakeTimers({
      toFake: [
        "setTimeout",
        "clearTimeout",
        "requestAnimationFrame",
        "cancelAnimationFrame",
        "performance",
      ],
    });
    reducedMotion(false);
  });
  afterEach(async () => {
    await unmountAll();
    vi.useRealTimers();
  });

  it("plays once on entry, and not again for a re-render or a remount of the same entry", async () => {
    const page = await mount(h(PageIconHero, { name: "general", entry: "e1" }));
    await advance(20);
    expect(moving()).toBe(true);
    await advance(800);
    expect(moving()).toBe(false);

    await page.rerender(h(PageIconHero, { name: "general", entry: "e1" }));
    await advance(20);
    expect(moving()).toBe(false);

    await unmountAll();
    await mount(h(PageIconHero, { name: "general", entry: "e1" }));
    await advance(20);
    expect(moving()).toBe(false);
  });

  it("plays again for a new entry", async () => {
    const page = await mount(h(PageIconHero, { name: "general", entry: "e2" }));
    await advance(820);
    expect(moving()).toBe(false);
    await page.rerender(h(PageIconHero, { name: "appearance", entry: "e3" }));
    await advance(20);
    expect(moving()).toBe(true);
  });

  it("stays still under reduced motion", async () => {
    reducedMotion(true);
    await mount(h(PageIconHero, { name: "general", entry: "e4" }));
    await advance(20);
    expect(moving()).toBe(false);
    await advance(800);
    expect(moving()).toBe(false);
  });
});
