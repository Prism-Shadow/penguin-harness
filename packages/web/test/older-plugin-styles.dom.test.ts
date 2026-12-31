// @vitest-environment jsdom
/**
 * The look of the old library's parts, for plugins from elsewhere (older-plugins/styles.ts):
 *
 * - A page without a plugin that draws never loads it; it goes again with the last such plugin. The
 *   plugins are shown when it is there, or their first paint would be bare.
 * - It stands before every other sheet, so the app's rule wins where both name a thing.
 * - It is asked for once, however many plugins run; one that could not be read is asked for again.
 * - It names the layers in the order the app's sheet does: the first sheet of a page decides.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createElement as h } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mount, settle, unmountAll } from "./helpers/dom";
import {
  dropOlderPluginStyles,
  ensureOlderPluginStyles,
  OLDER_PLUGIN_STYLES_ATTR,
} from "../src/older-plugins/styles";
import {
  useRuntimeWebPlugins,
  type RuntimePluginManifestEntry,
} from "../src/web-app/runtime-plugins";

const src = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../src");
const sheets = () => [...document.head.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"]')];
const older = () => document.head.querySelectorAll(`link[${OLDER_PLUGIN_STYLES_ATTR}]`).length;

beforeEach(() => {
  document.head.innerHTML = '<title>App</title><link rel="stylesheet" href="/assets/index-a.css">';
});

afterEach(async () => {
  await unmountAll();
  dropOlderPluginStyles();
  vi.restoreAllMocks();
});

describe("the old library's styles", () => {
  it("stand before the app's sheet, are asked for once, and are waited for", async () => {
    let ready = false;
    const waits = [ensureOlderPluginStyles(), ensureOlderPluginStyles()];
    void Promise.all(waits).then(() => (ready = true));

    expect(sheets().map((link) => link.hasAttribute(OLDER_PLUGIN_STYLES_ATTR))).toEqual([
      true,
      true,
      false,
    ]);
    sheets()[0]!.dispatchEvent(new Event("load"));
    await settle();
    expect(ready).toBe(false);

    sheets()[1]!.dispatchEvent(new Event("load"));
    await Promise.all(waits);
    await ensureOlderPluginStyles();
    expect(older()).toBe(2);
  });

  it.each([0, 1])(
    "never keep a plugin waiting when sheet %i can't be read, and are asked for again",
    async (nth) => {
      const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
      const wait = ensureOlderPluginStyles();
      sheets()[nth]!.dispatchEvent(new Event("error"));
      await wait;
      expect(warn).toHaveBeenCalledOnce();
      expect(older()).toBe(0);

      void ensureOlderPluginStyles();
      expect(older()).toBe(2);
    },
  );

  it("are in the page only while a plugin that draws runs", async () => {
    const said = vi.spyOn(console, "error").mockImplementation(() => undefined);
    let modules: RuntimePluginManifestEntry[] = [];
    vi.spyOn(globalThis, "fetch").mockImplementation(async () =>
      Response.json({ imports: {}, modules, unsatisfied: [] }),
    );
    const plugin = (specifier: string): RuntimePluginManifestEntry => ({
      specifier,
      hash: "0",
      entry: `/assets/modules/${specifier}/0/index.js`,
      ifacesUrl: `/assets/modules/${specifier}/0/ifaces.json`,
    });
    let shown = false;
    function Host({ at }: { at: string }) {
      shown = !useRuntimeWebPlugins(true, at).loading;
      return null;
    }
    const mounted = await mount(h(Host, { at: "none" }));
    await settle();
    expect(older()).toBe(0);

    modules = [plugin("draws-nothing")];
    await mounted.rerender(h(Host, { at: "nothing" }));
    await settle();
    expect(older()).toBe(0);

    modules = [plugin("draws-nothing"), { ...plugin("older"), olderStyles: true }];
    await mounted.rerender(h(Host, { at: "older" }));
    // Its module has been asked for, and there is none here: only the sheets are waited for now.
    await vi.waitFor(() => expect(said.mock.calls.flat().join()).toContain('module "older"'));
    await settle();
    expect([older(), shown]).toEqual([2, false]);
    for (const link of sheets().slice(0, 2)) link.dispatchEvent(new Event("load"));
    await settle();
    expect(shown).toBe(true);

    modules = [plugin("draws-nothing")];
    await mounted.rerender(h(Host, { at: "gone" }));
    await settle();
    expect(older()).toBe(0);
  });

  it("name the layers in the order of the app's sheet", () => {
    const layers = (file: string) =>
      /^@layer ([^;{]+);/m.exec(fs.readFileSync(path.join(src, file), "utf8"))![1]!.split(/,\s*/);
    for (const file of ["older-plugins.css", "older-utilities.css"]) {
      const named = layers(`older-plugins/${file}`);
      expect(named.indexOf("older-utilities")).toBe(named.indexOf("utilities") + 1);
      expect(named.filter((name) => name !== "properties" && name !== "older-utilities")).toEqual(
        layers("styles.css"),
      );
    }
  });
});
