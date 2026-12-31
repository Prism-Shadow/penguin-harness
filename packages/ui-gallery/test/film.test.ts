import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { stageFilm, type FilmScene, type FilmStage } from "../src/app/film";
import { resetStore, type DemoStore } from "../src/app/mock/store";

/** A film's stage: what the page holds is what the scene brings, and only the script answers. */
describe("a film's stage", () => {
  const scene: FilmScene = {
    user: "Me",
    project: "Support team",
    sessions: [
      { row: { sessionId: "one", title: "First" }, history: [] },
      { row: { sessionId: "two", title: "Second" }, history: [] },
    ],
    apps: [],
    files: { "docs/report.html": "<p>ok</p>" },
  };
  const stage = (store: DemoStore) => {
    const win = {
      galleryFilmScene: scene,
      localStorage: { setItem: () => undefined },
    } as unknown as Window & { galleryFilm: FilmStage };
    stageFilm(store, win);
    return win.galleryFilm;
  };

  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it("shows the scene's conversations and files, and none of the demo's", () => {
    const store = resetStore({ lang: "en", signedIn: true });
    stage(store);
    expect(store.f.sessions.map((row) => row.sessionId)).toEqual(["one", "two"]);
    expect(store.f.workspace.entries["docs"]?.map((entry) => entry.name)).toEqual(["report.html"]);
  });

  it("leaves a message sent in the film for the script to answer", () => {
    const store = resetStore({ lang: "en", signedIn: true });
    const film = stage(store);
    store.startTask("one", "Hello?");
    vi.advanceTimersByTime(60_000);
    expect(store.session("one")?.status).toBe("running");
    film.status("one", "idle");
    expect(store.session("one")?.status).toBe("idle");
  });

  it("puts a new version of an app in the old one's place", () => {
    const store = resetStore({ lang: "en", signedIn: true });
    const film = stage(store);
    const app = { id: "bot", title: "Bot", titleZh: "机器人", icon: "/icon.svg", src: "/bot" };
    film.app({ ...app, rev: "v1" });
    film.app({ ...app, rev: "v2" });
    expect(store.f.appCenter.shortcuts).toHaveLength(1);
    expect(store.f.installed["default_agent"]?.workbenches?.map((w) => w.uiRev)).toEqual(["v2"]);
  });
});
