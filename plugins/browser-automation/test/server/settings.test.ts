/**
 * The settings store: backed by SQLite `server_settings` (`builtinBrowser.homepage`), migrates a
 * legacy `<root>/builtin-browser/settings.json` once when present, rejects unusable values, and
 * serializes concurrent writes so the last one asked for wins.
 */
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  BUILTIN_BROWSER_HOMEPAGE_KEY,
  SettingsStore,
  legacySettingsFile,
  memoryBrowserSettingsPort,
} from "../../src/server/settings.js";

let root: string;
beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), "penguin-bb-settings-"));
});
afterEach(async () => {
  await fs.rm(root, { recursive: true, force: true });
});

describe("SettingsStore", () => {
  it("has no homepage while unset in Settings and no legacy file exists", async () => {
    const logs: string[] = [];
    const store = new SettingsStore(memoryBrowserSettingsPort(), legacySettingsFile(root), (line) =>
      logs.push(line),
    );
    expect(await store.read()).toEqual({ homepage: null });
    expect(logs).toEqual([]);
  });

  it("persists into Settings without writing a standalone JSON file and shares across instances", async () => {
    const settings = memoryBrowserSettingsPort();
    const store = new SettingsStore(settings, legacySettingsFile(root));
    expect(await store.write({ homepage: "https://home.test/" })).toEqual({
      homepage: "https://home.test/",
    });
    expect(settings.get(BUILTIN_BROWSER_HOMEPAGE_KEY)).toBe(JSON.stringify("https://home.test/"));
    await expect(fs.stat(legacySettingsFile(root))).rejects.toMatchObject({ code: "ENOENT" });
    // Another store over the same Settings repo (the next App after a hot swap) reads the same.
    expect(await new SettingsStore(settings, legacySettingsFile(root)).read()).toEqual({
      homepage: "https://home.test/",
    });
    await store.write({ homepage: null });
    expect(await store.read()).toEqual({ homepage: null });
    expect(settings.get(BUILTIN_BROWSER_HOMEPAGE_KEY)).toBe("null");
  });

  it("migrates a legacy settings.json into Settings once and removes the old file", async () => {
    const file = legacySettingsFile(root);
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(file, JSON.stringify({ homepage: "HTTPS://Home.Test" }));
    const settings = memoryBrowserSettingsPort();
    const store = new SettingsStore(settings, file);
    expect(await store.read()).toEqual({ homepage: "https://home.test/" });
    expect(settings.get(BUILTIN_BROWSER_HOMEPAGE_KEY)).toBe(JSON.stringify("https://home.test/"));
    await expect(fs.stat(file)).rejects.toMatchObject({ code: "ENOENT" });
  });

  it("takes a corrupt legacy file for the defaults, and says so", async () => {
    const file = legacySettingsFile(root);
    await fs.mkdir(path.dirname(file), { recursive: true });
    const logs: string[] = [];
    const store = new SettingsStore(memoryBrowserSettingsPort(), file, (line) => logs.push(line));
    await fs.writeFile(file, "{ not json");
    expect(await store.read()).toEqual({ homepage: null });
    expect(logs).toHaveLength(1);
    expect(logs[0]).toMatch(/the settings could not be read/);
  });

  it("holds no homepage the browser could not open", async () => {
    const settings = memoryBrowserSettingsPort();
    const store = new SettingsStore(settings);
    for (const homepage of ["file:///etc/passwd", "javascript:alert(1)", "https://", 42, ""]) {
      settings.set(BUILTIN_BROWSER_HOMEPAGE_KEY, JSON.stringify(homepage));
      expect(await store.read()).toEqual({ homepage: null });
    }
    settings.set(BUILTIN_BROWSER_HOMEPAGE_KEY, JSON.stringify("HTTPS://Home.Test"));
    expect(await store.read()).toEqual({ homepage: "https://home.test/" });
  });

  it("keeps the last of several writes made together", async () => {
    const store = new SettingsStore(memoryBrowserSettingsPort());
    await Promise.all([
      store.write({ homepage: "https://first.test/" }),
      store.write({ homepage: "https://second.test/" }),
      store.write({ homepage: "https://third.test/" }),
    ]);
    expect(await store.read()).toEqual({ homepage: "https://third.test/" });
  });

  it("does not let legacy migration overwrite a concurrent acknowledged write", async () => {
    const file = legacySettingsFile(root);
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(file, JSON.stringify({ homepage: "https://legacy.test/" }));
    const settings = memoryBrowserSettingsPort();
    const store = new SettingsStore(settings, file);
    const [, written] = await Promise.all([
      store.read(),
      store.write({ homepage: "https://new.test/" }),
    ]);
    expect(written).toEqual({ homepage: "https://new.test/" });
    expect(await store.read()).toEqual({ homepage: "https://new.test/" });
  });
});
