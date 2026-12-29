/**
 * What a visit to Settings remembers (settings-visit.ts), kept in the tab so a reload goes on with
 * it: leaving goes to the last address outside Settings, full screen included, and never to one
 * that is not an address of the app.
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

  it("returns to the app that was in full screen, also after a reload, and to no full screen that was left", () => {
    const fullScreen = {
      state: { windowFullScreen: "app:a/b", returnTo: "/apps?app=a%2Fb" },
      mask: "/app/p/a/b/main",
    };
    const app = { path: "/apps?app=a%2Fb", outside: true, index: 0, push: false };
    const visit = load();
    visit.arrive({ ...app, entry: "a", fullScreen });
    visit.arrive({ path: "/settings/general", outside: false, entry: "b", index: 1, push: true });
    expect(visit.returnFullScreen()).toEqual(fullScreen);
    expect(load().returnFullScreen()).toEqual(fullScreen);
    visit.arrive({ ...app, entry: "c", fullScreen: null });
    expect(visit.returnFullScreen()).toBeNull();
    expect(load().returnFullScreen()).toBeNull();
  });

  it("starts over on a copy it cannot read, and without storage", () => {
    for (const bad of ["{", "[]", '{"returnPath":"https://elsewhere.test/"}', '"x"']) {
      kept.set("penguin.settingsVisit", bad);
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
