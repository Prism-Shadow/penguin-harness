/**
 * Finished builds stay independent of the author, and share only store-owned file contents.
 * Bad inputs must not change a previous version or the directory supplied by the operator.
 */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { makeTempRoot } from "./helpers.js";
import { localSites } from "../src/published-sites.js";

describe("independent static sites", () => {
  const sitesAt = (home: string) => localSites(home, 7364, "project/agent/slides");
  const id = (url: URL) => url.hostname.split(".")[0]!;

  it("never reissues an active or withdrawn local origin", async () => {
    const store = await makeTempRoot();
    const source = new Map([["index.html", new Blob(["hello"])]]);
    const sites = sitesAt(store);
    const rng: { randomInt(max: number): number } = crypto;
    const draw = vi.spyOn(rng, "randomInt");
    try {
      for (const suffix of ["k7m3p8", "k7m3p8", "second", "k7m3p8", "third0"]) {
        draw.mockReturnValueOnce(parseInt(suffix, 36));
      }
      const first = await sites.deploy(source, "Agenda");
      expect(first.href).toBe("http://agenda-k7m3p8.app.localhost:7364/");
      const second = await sites.deploy(source, "Agenda");
      expect(second.hostname).toBe("agenda-second.app.localhost");
      await sites.withdraw(id(first));
      const third = await sitesAt(store).deploy(source, "Agenda");
      expect(third.hostname).toBe("agenda-third0.app.localhost");
      await sites.withdraw(id(second));
      await sites.withdraw(id(third));
    } finally {
      draw.mockRestore();
    }
  });

  it("shares assets between snapshots, never with the next in-place build", async () => {
    const store = await makeTempRoot();
    const sites = sitesAt(store);
    const source = await makeTempRoot();
    const renamed = path.join(source, "image.png");
    fs.writeFileSync(renamed, "original");
    const assets = new Map([
      ["index.html", new Blob(["page"])],
      [".vite/manifest.json", new Blob(["{}"])],
      ["state.json", new Blob(["first"])],
      ["cover.png", await fs.openAsBlob(renamed)],
    ]);
    const first = await sites.deploy(assets);
    assets.delete("cover.png");
    assets.set("title.png", await fs.openAsBlob(renamed));
    assets.set("state.json", new Blob(["second"]));
    const second = await sites.deploy(assets);
    fs.writeFileSync(renamed, "overwritten");

    expect(first.href).not.toBe(second.href);
    const file = (url: URL, name: string) => {
      return path.join(store, "sites", "public", id(url), name);
    };
    const cover = file(first, "cover.png");
    const title = file(second, "title.png");
    expect(fs.readFileSync(file(first, "state.json"), "utf8")).toBe("first");
    expect(fs.readFileSync(file(second, "state.json"), "utf8")).toBe("second");
    expect(fs.readFileSync(file(first, ".vite/manifest.json"), "utf8")).toBe("{}");
    expect(fs.statSync(cover).ino).toBe(fs.statSync(title).ino);
    const other = localSites(store, 7364, "other/agent/slides");
    expect(other.list()).toEqual([]);
    expect(await other.withdraw(id(first))).toBe(false);
    expect(sitesAt(store).list()).toHaveLength(2);
    const unrelated = path.join(store, "sites", ".published-sites", "objects", "unrelated");
    fs.writeFileSync(unrelated, "not in this version");
    await sites.withdraw(id(first));
    expect(fs.existsSync(unrelated)).toBe(true);
    fs.unlinkSync(unrelated);
    expect(
      sitesAt(store)
        .list()
        .map((v) => v.url),
    ).toEqual([second.href]);
    expect(fs.existsSync(cover)).toBe(false);
    expect(fs.readFileSync(title, "utf8")).toBe("original");
    await sites.withdraw(id(second));
    expect(fs.readdirSync(path.join(store, "sites", "public"))).toEqual([]);
    expect(fs.readdirSync(path.join(store, "sites", ".published-sites", "objects"))).toEqual([]);
    expect(fs.readFileSync(renamed, "utf8")).toBe("overwritten");
  });

  it("rejects incomplete releases and invalid paths", async () => {
    const sites = sitesAt(await makeTempRoot());
    const assets = new Map<string, Blob>();
    await expect(sites.deploy(assets)).rejects.toThrow("index.html");
    assets.set("index.html", new Blob(["index"]));
    assets.set("../other", new Blob(["not a site file"]));
    await expect(sites.deploy(assets)).rejects.toThrow("Invalid site path");
    expect(sites.list()).toEqual([]);
  });
});
