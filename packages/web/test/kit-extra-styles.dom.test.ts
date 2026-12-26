// @vitest-environment jsdom
import fs from "node:fs";
import path from "node:path";
import { createElement as h } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Bind, Module } from "@prismshadow/penguin-core/kernel";
import { verifyKitExtraCascade } from "../scripts/optimize-web-css.mjs";
import { BUILT_WEB } from "./helpers/built-web";
import { mount, run, unmountAll } from "./helpers/dom";
import {
  KIT_EXTRA_LINK_ATTR,
  KIT_EXTRA_META_NAME,
  ensureKitExtraStyles,
  kitExtraStylesHref,
  resetKitExtraStylesForTest,
} from "../src/lib/kit-extra-styles";
import {
  bootRuntimeWebPlugins,
  useRuntimeWebPlugins,
  type LoadedRuntimePlugin,
} from "../src/web-app/runtime-plugins";

/** A page as the build writes it: the app's sheet is the last of its `mainSheets`. */
function makeDoc(
  withMeta: string | null = null,
  mainSheets: readonly string[] = ["/assets/index-abc12345.css"],
): Document {
  const doc = document.implementation.createHTMLDocument("test");
  for (const href of mainSheets) {
    const mainLink = doc.createElement("link");
    mainLink.rel = "stylesheet";
    mainLink.href = href;
    doc.head.appendChild(mainLink);
  }
  const packLink = doc.createElement("link");
  packLink.rel = "stylesheet";
  packLink.setAttribute("data-theme-pack", "custom");
  packLink.href = "/api/themes/custom/files/index.css";
  doc.head.appendChild(packLink);
  if (withMeta !== null) {
    const meta = doc.createElement("meta");
    meta.name = KIT_EXTRA_META_NAME;
    meta.content = withMeta;
    doc.head.appendChild(meta);
  }
  return doc;
}

async function flushMicrotasks(turns = 6): Promise<void> {
  for (let i = 0; i < turns; i++) {
    await Promise.resolve();
  }
}

describe("kit-extra-styles lazy loader", () => {
  afterEach(async () => {
    await unmountAll();
    document.head.innerHTML = "";
    resetKitExtraStylesForTest(document);
    vi.restoreAllMocks();
  });

  it("is a no-op when penguin-kit-extra-css meta tag is absent (dev / unpruned builds)", async () => {
    const doc = makeDoc(null);
    expect(kitExtraStylesHref(doc)).toBeNull();
    await ensureKitExtraStyles(doc);
    expect(doc.head.querySelector(`link[${KIT_EXTRA_LINK_ATTR}]`)).toBeNull();
  });

  it("inserts the stylesheet link once right after the main index stylesheet, awaits load, and deduplicates concurrent/repeat calls", async () => {
    const href = "/assets/kit-extra-1234abcd.css";
    const doc = makeDoc(href);

    let resolved1 = false;
    let resolved2 = false;
    const p1 = ensureKitExtraStyles(doc).then(() => {
      resolved1 = true;
    });
    const p2 = ensureKitExtraStyles(doc).then(() => {
      resolved2 = true;
    });

    const links = doc.head.querySelectorAll<HTMLLinkElement>(`link[${KIT_EXTRA_LINK_ATTR}]`);
    expect(links.length).toBe(1);
    const link = links[0]!;
    expect(link.rel).toBe("stylesheet");
    expect(link.getAttribute("href")).toBe(href);

    // Placed immediately after main index stylesheet and before runtime theme-pack link
    const sheetLinks = Array.from(
      doc.head.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"]'),
    );
    expect(sheetLinks.map((el) => el.getAttribute("href"))).toEqual([
      "/assets/index-abc12345.css",
      href,
      "/api/themes/custom/files/index.css",
    ]);

    // Must not resolve before the stylesheet load event fires
    await flushMicrotasks();
    expect(resolved1).toBe(false);
    expect(resolved2).toBe(false);

    link.dispatchEvent(new Event("load"));
    await Promise.all([p1, p2]);
    expect(resolved1).toBe(true);
    expect(resolved2).toBe(true);

    // Repeat call resolves immediately and never adds a second <link>
    await ensureKitExtraStyles(doc);
    expect(doc.head.querySelectorAll(`link[${KIT_EXTRA_LINK_ATTR}]`).length).toBe(1);
  });

  // Before the app's sheet it would name the cascade layers first, in a wrong order, and the base
  // rules would win over every component of the app.
  it.each([1, 2, 3])("stands after the app's sheet when the build links %i", (count) => {
    const href = "/assets/kit-extra-1234abcd.css";
    const main = Array.from({ length: count }, (_, i) => `/assets/index-${i}abc1234.css`);
    const doc = makeDoc(href, main);
    void ensureKitExtraStyles(doc);
    const sheets = [...doc.head.querySelectorAll('link[rel="stylesheet"]')];
    expect(sheets.map((el) => el.getAttribute("href"))).toEqual([
      ...main,
      href,
      "/api/themes/custom/files/index.css",
    ]);
  });

  it("logs once and resolves cleanly on stylesheet load error so plugin UI still renders", async () => {
    const href = "/assets/kit-extra-broken.css";
    const doc = makeDoc(href);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});

    const p = ensureKitExtraStyles(doc);
    const link = doc.head.querySelector<HTMLLinkElement>(`link[${KIT_EXTRA_LINK_ATTR}]`);
    expect(link).not.toBeNull();

    link!.dispatchEvent(new Event("error"));
    await p;

    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0]?.[0]).toContain(href);
    expect(doc.head.querySelector(`link[${KIT_EXTRA_LINK_ATTR}]`)).toBeNull();

    // Subsequent calls stay settled without re-logging or re-inserting
    await ensureKitExtraStyles(doc);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(doc.head.querySelector(`link[${KIT_EXTRA_LINK_ATTR}]`)).toBeNull();
  });

  it("bootRuntimeWebPlugins awaits kit-extra stylesheet before exposing plugin pages using pruned kit components", async () => {
    const href = "/assets/kit-extra-boot9999.css";
    const meta = document.createElement("meta");
    meta.name = KIT_EXTRA_META_NAME;
    meta.content = href;
    document.head.appendChild(meta);

    function PrunedKitPluginPage() {
      return h(
        "div",
        { className: "pk-suggestions" },
        h("button", { type: "button", className: "pk-button pk-suggestion" }, "Ask follow-up"),
        h("div", { className: "pk-context-menu-checkbox-item" }, "Check item"),
      );
    }

    @Module({
      contributes: {
        "WebAppModule.pages": [
          {
            id: "pruned-kit.page",
            key: "pruned-kit",
            path: "/pruned-kit",
            frame: "shell",
            nav: "none",
            admin: false,
            released: true,
            order: 99,
            title: "Pruned Kit Demo",
          },
        ],
      },
    })
    class PrunedKitWebModule {
      @Bind("pruned-kit.page") page = PrunedKitPluginPage;
    }

    const plugin: LoadedRuntimePlugin = {
      specifier: "@example/pruned-kit",
      namespace: { default: { modules: [PrunedKitWebModule] } },
      ifaces: {
        ifaces: {},
        types: {},
        modules: {
          PrunedKitWebModule: {
            name: "PrunedKitWebModule",
            kind: "module",
            requires: {},
            provides: {},
            contributes: {
              "WebAppModule.pages": [
                {
                  id: "pruned-kit.page",
                  key: "pruned-kit",
                  path: "/pruned-kit",
                  frame: "shell",
                  nav: "none",
                  admin: false,
                  released: true,
                  order: 99,
                  title: "Pruned Kit Demo",
                },
              ],
            },
            children: [],
          },
        },
      },
    };

    let bootedResolved = false;
    const bootPromise = bootRuntimeWebPlugins([plugin]).then((res) => {
      bootedResolved = true;
      return res;
    });

    await flushMicrotasks(12);
    const link = document.head.querySelector<HTMLLinkElement>(`link[${KIT_EXTRA_LINK_ATTR}]`);
    expect(link).not.toBeNull();
    expect(link!.getAttribute("href")).toBe(href);
    // Still blocked until the stylesheet finishes loading
    expect(bootedResolved).toBe(false);

    link!.dispatchEvent(new Event("load"));
    const booted = await bootPromise;
    expect(bootedResolved).toBe(true);
    expect(booted.pages.length).toBe(1);

    // First paint happens only after kit-extra.css is applied
    const Page = booted.pages[0]!.Component;
    const { container } = await mount(h(Page));
    expect(container.querySelector(".pk-suggestion")).not.toBeNull();
    expect(container.querySelector(".pk-context-menu-checkbox-item")).not.toBeNull();
    booted.dispose();
  });

  it("bootRuntimeWebPlugins still renders plugin UI after logging once if kit-extra.css fails to load", async () => {
    const href = "/assets/kit-extra-failboot.css";
    const meta = document.createElement("meta");
    meta.name = KIT_EXTRA_META_NAME;
    meta.content = href;
    document.head.appendChild(meta);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});

    function FallbackPluginPage() {
      return h("div", { className: "pk-suggestion" }, "Fallback");
    }

    @Module({
      contributes: {
        "WebAppModule.pages": [
          {
            id: "fallback.page",
            key: "fallback",
            path: "/fallback",
            frame: "shell",
            nav: "none",
            admin: false,
            released: true,
            order: 100,
            title: "Fallback",
          },
        ],
      },
    })
    class FallbackWebModule {
      @Bind("fallback.page") page = FallbackPluginPage;
    }

    const plugin: LoadedRuntimePlugin = {
      specifier: "@example/fallback",
      namespace: { default: { modules: [FallbackWebModule] } },
      ifaces: {
        ifaces: {},
        types: {},
        modules: {
          FallbackWebModule: {
            name: "FallbackWebModule",
            kind: "module",
            requires: {},
            provides: {},
            contributes: {
              "WebAppModule.pages": [
                {
                  id: "fallback.page",
                  key: "fallback",
                  path: "/fallback",
                  frame: "shell",
                  nav: "none",
                  admin: false,
                  released: true,
                  order: 100,
                  title: "Fallback",
                },
              ],
            },
            children: [],
          },
        },
      },
    };

    const bootPromise = bootRuntimeWebPlugins([plugin]);
    await flushMicrotasks(12);
    const link = document.head.querySelector<HTMLLinkElement>(`link[${KIT_EXTRA_LINK_ATTR}]`);
    expect(link).not.toBeNull();
    link!.dispatchEvent(new Event("error"));

    const booted = await bootPromise;
    expect(warn).toHaveBeenCalledTimes(1);
    expect(booted.pages.length).toBe(1);
    const Page = booted.pages[0]!.Component;
    const { container } = await mount(h(Page));
    expect(container.querySelector(".pk-suggestion")?.textContent).toBe("Fallback");
    booted.dispose();
  });

  it("useRuntimeWebPlugins never loads kit-extra.css when the host app has no active runtime plugins", async () => {
    const meta = document.createElement("meta");
    meta.name = KIT_EXTRA_META_NAME;
    meta.content = "/assets/kit-extra-never.css";
    document.head.appendChild(meta);

    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ imports: {}, modules: [], unsatisfied: [] }), {
        status: 200,
        headers: { "content-type": "application/json" },
      }),
    );

    let lastLoading = true;
    function Host() {
      const state = useRuntimeWebPlugins(true, "0:");
      lastLoading = state.loading;
      return null;
    }

    await mount(h(Host));
    await run(async () => {
      await flushMicrotasks(12);
    });
    expect(lastLoading).toBe(false);
    expect(document.head.querySelector(`link[${KIT_EXTRA_LINK_ATTR}]`)).toBeNull();
  });

  it.skipIf(!BUILT_WEB.there)(
    "the build's index.html records kit-extra metadata without linking it and the emitted pair passes verifyKitExtraCascade",
    () => {
      const distDir = BUILT_WEB.dir;
      const html = fs.readFileSync(path.join(distDir, "index.html"), "utf8");
      const parsed = new DOMParser().parseFromString(html, "text/html");
      const href = kitExtraStylesHref(parsed);
      expect(href).toMatch(/^\/assets\/kit-extra-[0-9a-f]{8}\.css$/);

      // Host index.html must never eagerly link kit-extra.css
      const linkedHrefs = Array.from(parsed.querySelectorAll('link[rel="stylesheet"]')).map((el) =>
        el.getAttribute("href"),
      );
      expect(linkedHrefs.some((u) => u?.includes("kit-extra-"))).toBe(false);

      const kitExtraPath = path.join(distDir, href!.replace(/^\//, ""));
      expect(fs.existsSync(kitExtraPath), kitExtraPath).toBe(true);
      const kitExtraCss = fs.readFileSync(kitExtraPath, "utf8");
      const mainHref = linkedHrefs.findLast((u) => u?.includes("/assets/index-"));
      expect(mainHref).toBeDefined();
      const mainCss = fs.readFileSync(path.join(distDir, mainHref!.replace(/^\//, "")), "utf8");

      // Two that no screen draws. A row of a context menu is no example: it shares rules with the
      // dropdown's, which the app draws, and a shared rule stands in the main sheet.
      expect(kitExtraCss).toMatch(/\.pk-suggestion(?![A-Za-z0-9_-])/);
      expect(kitExtraCss).toMatch(/\.pk-menubar-item(?![A-Za-z0-9_-])/);
      expect(kitExtraCss).toContain("@keyframes pk-loading-dot");
      expect(kitExtraCss).not.toContain("@layer utilities");
      expect(mainCss).not.toMatch(/\.pk-suggestion(?![A-Za-z0-9_-])/);
      expect(mainCss).not.toMatch(/\.pk-menubar-item(?![A-Za-z0-9_-])/);
      expect(mainCss).not.toContain("@keyframes pk-loading-dot");

      const report = verifyKitExtraCascade(mainCss, kitExtraCss);
      expect(report.ok).toBe(true);
      expect(report.checkedExtraBranches).toBeGreaterThan(500);
    },
  );
});
