/**
 * Finished builds stay independent of the author, and share only store-owned file contents.
 * Bad inputs must not change a previous version or the directory supplied by the operator.
 */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { makeTempRoot } from "./helpers.js";
import { localSites, publishedSites } from "../src/published-sites.js";

describe("independent static sites", () => {
  const base = new URL("https://sites.example/exhibits/slides");

  it("never reissues an active or withdrawn local origin", async () => {
    const store = await makeTempRoot();
    const source = await makeTempRoot();
    fs.writeFileSync(path.join(source, "index.html"), "hello");
    const sites = localSites(store, 7364);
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
      await sites.withdraw(first);
      const third = await localSites(store, 7364).deploy(source, "Agenda");
      expect(third.hostname).toBe("agenda-third0.app.localhost");
      await sites.withdraw(second);
      await sites.withdraw(third);
    } finally {
      draw.mockRestore();
    }
  });

  it("shares assets between snapshots, never with the next in-place build", async () => {
    const store = await makeTempRoot();
    const sites = publishedSites(store, base);
    const source = await makeTempRoot();
    const state = path.join(source, "state.json");
    const image = path.join(source, "cover.png");
    fs.mkdirSync(path.join(source, ".vite"));
    fs.writeFileSync(path.join(source, ".vite/manifest.json"), "{}");
    fs.writeFileSync(path.join(source, "index.html"), "page");
    fs.writeFileSync(state, "first");
    fs.writeFileSync(image, "original");
    const first = await sites.deploy(source);
    fs.writeFileSync(state, "second");
    const renamed = path.join(source, "title.png");
    fs.renameSync(image, renamed);
    const second = await sites.deploy(source);
    fs.writeFileSync(renamed, "overwritten");

    expect(first.href).not.toBe(second.href);
    const file = (url: URL, name: string) => {
      expect(new URL("../", url).href).toBe(base.href + "/");
      return path.join(store, "public", path.basename(url.pathname), name);
    };
    const cover = file(first, "cover.png");
    const title = file(second, "title.png");
    expect(fs.readFileSync(file(first, "state.json"), "utf8")).toBe("first");
    expect(fs.readFileSync(file(second, "state.json"), "utf8")).toBe("second");
    expect(fs.readFileSync(file(first, ".vite/manifest.json"), "utf8")).toBe("{}");
    expect(fs.statSync(cover).ino).toBe(fs.statSync(title).ino);
    const other = new URL(first.pathname, "https://other.example");
    await expect(sites.withdraw(other)).rejects.toThrow();
    await expect(sites.withdraw(new URL("media/", first))).rejects.toThrow();
    await sites.withdraw(first);
    expect(fs.existsSync(cover)).toBe(false);
    expect(fs.readFileSync(title, "utf8")).toBe("original");
    await sites.withdraw(second);
    expect(fs.readdirSync(path.join(store, "public"))).toEqual([]);
    expect(fs.readdirSync(path.join(store, ".published-sites", "objects"))).toEqual([]);
    expect(fs.readFileSync(renamed, "utf8")).toBe("overwritten");
  });

  it("rejects missing pages, overlapping directories and links to private files", async () => {
    const store = await makeTempRoot();
    const sites = publishedSites(store, base);
    const source = await makeTempRoot();
    await expect(sites.deploy(source)).rejects.toThrow("index.html");
    fs.writeFileSync(path.join(source, "index.html"), "page");
    const nested = publishedSites(path.join(source, "out"), base);
    await expect(nested.deploy(source)).rejects.toThrow("separate");
    expect(fs.readdirSync(source)).toEqual(["index.html"]);

    const url = await sites.deploy(source);
    fs.symlinkSync(await makeTempRoot(), path.join(source, "link"), "junction");
    await expect(sites.deploy(source)).rejects.toThrow("regular");
    expect(fs.readdirSync(path.join(store, "public"))).toEqual([path.basename(url.pathname)]);
  });
});
