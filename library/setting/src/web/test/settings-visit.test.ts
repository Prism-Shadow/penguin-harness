/**
 * What a visit to Settings remembers (settings-visit.ts), kept in the tab so a reload goes on with
 * it: a second visit made on the same storage stands for the page after a reload.
 *
 * - Leaving goes to the last address outside Settings, after a reload too, and never to one that is
 *   not an address of the app.
 * - Forward is there when the history has an entry ahead, after a reload too; a new entry drops
 *   what was ahead, and so does coming by an entry the tab did not leave from.
 * - Each history entry has its own scroll position; the same key on another page has none.
 */
import { beforeEach, describe, expect, it } from "vitest";
import { createSettingsVisit, type SettingsVisit } from "../settings-visit";

let kept: Map<string, string>;
const storage = {
  getItem: (key: string) => kept.get(key) ?? null,
  setItem: (key: string, value: string) => void kept.set(key, value),
};
/** The visit as the page finds it on loading. */
const load = (): SettingsVisit => createSettingsVisit(() => storage);

beforeEach(() => {
  kept = new Map();
});

/** From a chat into two Settings pages, then one step back. */
function walk(visit: SettingsVisit) {
  visit.arrive({ path: "/chat/abc", outside: true, entry: "a", index: 0, push: false });
  visit.arrive({ path: "/settings/general", outside: false, entry: "b", index: 1, push: true });
  visit.arrive({ path: "/settings/about", outside: false, entry: "c", index: 2, push: true });
  visit.arrive({ path: "/settings/general", outside: false, entry: "b", index: 1, push: false });
}

describe("a visit to Settings", () => {
  it("returns to where it was opened from after a reload", () => {
    walk(load());
    const after = load();
    expect(after.returnPath()).toBe("/chat/abc");
    after.arrive({
      path: "/settings/general",
      outside: false,
      entry: "b",
      index: 1,
      push: false,
    });
    expect(after.returnPath()).toBe("/chat/abc");
  });

  it("knows what is ahead of it after a reload", () => {
    walk(load());
    const after = load();
    after.arrive({
      path: "/settings/general",
      outside: false,
      entry: "b",
      index: 1,
      push: false,
    });
    expect(after.history()).toEqual({ canBack: true, canForward: true });
    after.arrive({ path: "/settings/users", outside: false, entry: "d", index: 2, push: true });
    expect(after.history()).toEqual({ canBack: true, canForward: false });
  });

  it("has nothing ahead when the tab was sent to another entry", () => {
    walk(load());
    const after = load();
    after.arrive({
      path: "/settings/general",
      outside: false,
      entry: "default",
      index: 0,
      push: false,
    });
    expect(after.history()).toEqual({ canBack: false, canForward: false });
  });

  it("keeps the scroll position of each entry, after a reload too", () => {
    const visit = load();
    visit.keepScroll("/settings/general", "b", 400);
    visit.keepScroll("/settings/about", "c", 12);
    visit.save();
    const after = load();
    expect(after.scrollTop("/settings/general", "b")).toBe(400);
    expect(after.scrollTop("/settings/about", "c")).toBe(12);
    expect(after.scrollTop("/settings/about", "b")).toBeUndefined();
  });

  it("keeps which folds were left open, after a reload too", () => {
    const visit = load();
    visit.keepFold("appearance-more", true);
    visit.keepFold("appearance-fonts", true);
    visit.keepFold("appearance-fonts", false);
    visit.save();
    const after = load();
    expect(after.foldOpen("appearance-more")).toBe(true);
    expect(after.foldOpen("appearance-fonts")).toBe(false);
  });

  it("starts over on a copy it cannot read, and without storage", () => {
    for (const bad of ["{", "[]", '{"returnPath":"https://elsewhere.test/"}', '"x"']) {
      for (const key of ["penguin.settingsVisit"]) kept.set(key, bad);
      expect(load().returnPath()).toBe("/");
    }
    const none = createSettingsVisit(() => {
      throw new Error("storage refused");
    });
    walk(none);
    expect(none.returnPath()).toBe("/chat/abc");
    expect(none.history()).toEqual({ canBack: true, canForward: true });
  });
});
