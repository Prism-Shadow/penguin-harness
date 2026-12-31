/** The home page's films reach a build only as the pinned files, and never stop it. */
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { fetchHomeFilms, sha256 } from "../scripts/home-films/fetch.mjs";

const bytes = (text: string) => new TextEncoder().encode(text);
const manifest = { commit: "abc123", films: { "race.mp4": sha256(bytes("the race")) } };

/** The community repository, which has `text` at the pinned commit and nothing anywhere else. */
const host = (text: string) => async (url: string) =>
  url.includes("/abc123/") && url.endsWith("/race.mp4")
    ? new Response(text)
    : new Response("", { status: 404 });

describe("fetching the films", () => {
  let dir = "";
  beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), "home-films-"));
  });
  afterEach(() => rmSync(dir, { recursive: true }));

  it("keeps the pinned film", async () => {
    const report = await fetchHomeFilms({ manifest, dir, fetcher: host("the race") });
    expect(report.fetched).toEqual(["race.mp4"]);
    expect(readFileSync(path.join(dir, "race.mp4"), "utf8")).toBe("the race");
  });

  it("leaves out a film whose content is another", async () => {
    const report = await fetchHomeFilms({ manifest, dir, fetcher: host("something else") });
    expect(report.missing.map((film) => film.name)).toEqual(["race.mp4"]);
    expect(readdirSync(dir)).toEqual([]);
  });

  it("goes on without a film when the host cannot be reached", async () => {
    const fetcher = () => Promise.reject(new Error("no route"));
    const report = await fetchHomeFilms({ manifest, dir, fetcher });
    expect(report.missing).toEqual([{ name: "race.mp4", reason: "no route" }]);
  });

  it("keeps a new take that is already there, and says that it is one", async () => {
    writeFileSync(path.join(dir, "race.mp4"), "a new take");
    const report = await fetchHomeFilms({ manifest, dir, fetcher: host("the race") });
    expect(report.own).toEqual(["race.mp4"]);
    expect(readFileSync(path.join(dir, "race.mp4"), "utf8")).toBe("a new take");
  });
});
