/**
 * GET /api/contributions names the server modules plugins run in this generation (`modules`),
 * which is what the Web App draws a plugin's web half on.
 *
 * - Given no plugin, it names none; the platform's own modules are never listed.
 * - Given a plugin that runs, its modules are listed — also when this build dropped one of its
 *   contributions and runs the rest of it.
 * - Given a plugin this build left out of the generation, none of its modules is listed.
 * - When an admin lists a shipped plugin for a Project and the App re-assembles on it, every
 *   signed-in user's channel is told `contributions_changed` once the new App answers, and the
 *   list then names the plugin's module.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import fs from "node:fs/promises";
import path from "node:path";
import { writeClassPackage } from "./plugin-fixtures.js";
import { parseManifest, type ModuleDef } from "@prismshadow/penguin-core/kernel";
import type { ContributionsResponse } from "../src/api/types.js";
import { PluginHost } from "@prismshadow/penguin-library-plugin/host";
import { apiClient, createTestApp, loginAdmin } from "./helpers.js";
import type { TestApp } from "./helpers.js";

/** A plugin module with the given manifest, providing whatever it declares as an empty object. */
const moduleOf = (
  manifest: Record<string, unknown> & { name: string; provides: Record<string, string> },
): ModuleDef => ({
  manifest: parseManifest({ requires: {}, contributes: {}, children: [], ...manifest }),
  create: () => ({
    api: Object.fromEntries(Object.keys(manifest.provides).map((alias) => [alias, {}])),
  }),
});

const board = moduleOf({
  name: "BoardModule",
  requires: {},
  provides: {},
  contributes: {},
  children: [],
});
/** Contributes to a missing slot alongside a valid page: only the missing slot is dropped, the module and page stay. */
const partial = moduleOf({
  name: "PartialModule",
  requires: {},
  provides: {},
  contributes: {
    "nowhere.slot": [{ id: "partial.x" }],
    "WebModule.pages": [
      {
        id: "partial.ok",
        key: "partial-ok",
        path: "/partial-ok",
        nav: "none",
        admin: false,
        renderer: { iframe: { src: "/partial.html", namespace: "partial" } },
      },
    ],
  },
  children: [],
});
/** Stands in for a platform node under an interface no table carries: left out whole, with its page. */
const unmet = moduleOf({
  name: "ServerSettingsRepo",
  requires: {},
  provides: { Settings: "penguin.server#Nope" },
  contributes: {
    "WebModule.pages": [
      {
        id: "unmet.page",
        key: "unmet-page",
        path: "/unmet-page",
        nav: "none",
        admin: false,
        renderer: { iframe: { src: "/unmet.html", namespace: "unmet" } },
      },
    ],
  },
  children: [],
});

async function contributionsOf(t: TestApp): Promise<ContributionsResponse> {
  const admin = apiClient(t.app, (await loginAdmin(t.app)).cookie);
  const res = await admin.get("/api/contributions");
  expect(res.status).toBe(200);
  return (await res.json()) as ContributionsResponse;
}

async function modulesOf(t: TestApp): Promise<string[] | undefined> {
  return (await contributionsOf(t)).modules;
}

describe("the server modules /api/contributions names", () => {
  let t: TestApp | undefined;
  afterEach(async () => {
    await t?.cleanup();
    t = undefined;
    vi.restoreAllMocks();
  });

  it("names none without a plugin", async () => {
    t = await createTestApp();
    expect(await modulesOf(t)).toEqual([]);
  });

  it("names a running plugin's modules, and none of a plugin this build left out", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const host = new PluginHost();
    host.use({ specifier: "@acme/board", modules: [board], replaces: [] });
    host.use({ specifier: "@acme/partial", modules: [partial], replaces: [] });
    host.use({ specifier: "@acme/unmet", modules: [], replaces: [unmet] });
    t = await createTestApp({ plugins: host });
    const body = await contributionsOf(t);
    expect(body.modules).toEqual(["BoardModule", "PartialModule"]);
    expect(body.pages.map((p) => p.key)).toContain("partial-ok");
    expect(body.pages.map((p) => p.key)).not.toContain("unmet-page");
  });

  it("tells every signed-in tab to re-read once a plugin change re-assembled the App", async () => {
    const programEntry = process.argv[1];
    try {
      t = await createTestApp();
      const admin = apiClient(t.app, (await loginAdmin(t.app)).cookie);
      // Shipped as the build ships it: under the installation's plugin prefix, which the
      // program entry points into (pluginBases).
      const prefix = path.join(t.root, "install", "plugins");
      process.argv[1] = path.join(t.root, "install", "bin", "server.js");
      await fs.mkdir(prefix, { recursive: true });
      await fs.writeFile(
        path.join(prefix, "package.json"),
        JSON.stringify({ name: "prefix", private: true, dependencies: { "@acme/board": "0.0.0" } }),
      );
      await writeClassPackage(path.join(prefix, "node_modules", "@acme", "board"), {
        name: "@acme/board",
        module: "AcmeBoard",
      });
      const told: unknown[] = [];
      t.deps.hostEvents.subscribe((event) => told.push(event));

      const saved = await admin.put("/api/projects/default_project/plugins/installed", {
        plugins: ["@acme/board"],
      });
      expect(saved.status).toBe(200);
      expect(told.filter((e) => (e as { type?: string }).type === "contributions_changed")).toEqual(
        [{ type: "contributions_changed" }],
      );
      expect(await modulesOf(t)).toEqual(["AcmeBoard"]);

      // Disabling the whole plugin re-assembles without it and announces contributions_changed again.
      const disabled = await admin.put("/api/projects/default_project/plugins/installed", {
        plugins: [],
      });
      expect(disabled.status).toBe(200);
      expect(told.filter((e) => (e as { type?: string }).type === "contributions_changed")).toEqual(
        [{ type: "contributions_changed" }, { type: "contributions_changed" }],
      );
      expect(await modulesOf(t)).toEqual([]);
    } finally {
      if (programEntry !== undefined) process.argv[1] = programEntry;
    }
  });
});
