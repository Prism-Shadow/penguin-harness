// @vitest-environment jsdom
/**
 * The new Settings drawn (settings-map.ts turned on), each page in its folder
 * (library/setting/src/web/pages), against the fetch fake.
 *
 * - Given an administrator, each of the eight pages is drawn under its own name, and the sidebar's
 *   list has the eight.
 * - Given a member, the server's page is not there: its address opens their first page.
 * - Given a window whose sidebar lets the desktop through, Appearance has the slider for it.
 * - Given an old address in the bar, the page that has the setting now opens, at its row.
 * - Given a part an unknown plugin added to an old page, the page's address with the part's key and
 *   the key alone open the page it stands on now, and wait until the parts are known.
 * - Given a part with a sub-page of its own on Agent access, whose sub-pages are the sandbox's, its
 *   address opens it.
 * - Given an address of a row in a fold, the fold opens; the address of the page alone leaves it
 *   folded, and its toggle says what is inside.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.hoisted(() => vi.stubEnv("VITE_NEW_SETTINGS", "1"));

import { createElement as h } from "react";
import { RouterProvider, createMemoryRouter, type DataRouter } from "react-router";
import type { MeResponse } from "@prismshadow/penguin-server/api";
import { setContributedSections } from "@prismshadow/penguin-library-setting/web/contributed-sections";
import { setRunningServerModules } from "../src/lib/module-gate";
import { SETTINGS_PAGES } from "../src/lib/settings-map";
import { setActiveStrings } from "../src/lib/strings";
import { en } from "../src/lib/strings-en";
import { ADMIN_ME, adminSettingsServer } from "./helpers/admin-settings";
import { apiError, json, stubFetch } from "./helpers/fetch";
import { mount, run, settle, unmountAll, waitFor } from "./helpers/dom";
import { section } from "./helpers/settings-search-rows";
import { settingsTree, stubMatchMedia } from "./helpers/settings-tree";

const MEMBER_ME: MeResponse = {
  ...ADMIN_ME,
  user: { ...ADMIN_ME.user, userId: "mia", isAdmin: false },
};

let router: DataRouter;

async function open(path: string, me: MeResponse = ADMIN_ME) {
  if (me === ADMIN_ME) adminSettingsServer();
  else stubFetch(({ path: p }) => (p === "/api/me" ? json(me) : apiError(404, "not_found")));
  router = createMemoryRouter([{ path: "*", element: settingsTree() }], {
    initialEntries: ["/chat/abc"],
  });
  await mount(h(RouterProvider, { router }));
  await settle();
  await run(() => void router.navigate(path));
  await settle();
}
const here = () => `${router.state.location.pathname}${router.state.location.hash}`;
const title = () => document.querySelector("h1")?.textContent ?? "";
const toggle = () => document.querySelector<HTMLElement>('[data-slot="fold-trigger"]');

beforeEach(() => {
  setActiveStrings(en);
  stubMatchMedia();
});
afterEach(async () => {
  await unmountAll();
  vi.unstubAllGlobals();
});

describe("the eight pages", () => {
  for (const page of SETTINGS_PAGES) {
    it(`draws ${page} under its name`, async () => {
      await open(`/settings/${page}`);
      await waitFor(() => title() === en.settingsPage.pages[page]);
      expect(here()).toBe(`/settings/${page}`);
      // The sandbox's card waits for the plugin library, which this server does not have.
      if (page !== "access") {
        expect(document.querySelector('[data-slot="inset-group-content"]')).not.toBeNull();
      }
    });
  }

  it("has no server page for a member, whose pages are named by what they hold", async () => {
    await open("/settings/server", MEMBER_ME);
    await waitFor(() => here() === "/settings/appearance");
    await run(() => void router.navigate("/settings/storage"));
    await waitFor(() => title() === "Storage");
  });
});

describe("Appearance", () => {
  it("has the sidebar's transparency where the search and its address say", async () => {
    const root = document.documentElement;
    root.setAttribute("data-vibrancy", "");
    try {
      await open("/settings/appearance#sidebar-transparency");
      const row = () => document.querySelector('[data-settings-anchor="sidebar-transparency"]');
      await waitFor(() => row() !== null);
      expect(row()!.querySelector('input[type="range"]')).not.toBeNull();
      expect(here()).toBe("/settings/appearance#sidebar-transparency");
    } finally {
      root.removeAttribute("data-vibrancy");
    }
  });
});

describe("an old address", () => {
  it("opens the page that has the setting now, at its row", async () => {
    await open("/settings/general#send-shortcut");
    await waitFor(() => here() === "/settings/chat#send-shortcut");
    expect(document.querySelector('[data-settings-anchor="send-shortcut"]')).not.toBeNull();
  });
});

describe("an old address with a query", () => {
  it("keeps all of it", async () => {
    await open("/settings/sandbox?machine=m1&x=1&x=2");
    await waitFor(() => here() === "/settings/access");
    expect(router.state.location.search).toBe("?machine=m1&x=1&x=2");
  });
});

describe("a part an unknown plugin added to an old page", () => {
  afterEach(() => setContributedSections([]));

  for (const [old, page] of [
    ["usage", "general"],
    ["plugins", "general"],
    ["network", "server"],
  ]) {
    it(`is found from ${old} by its row and by its key, on ${page}`, async () => {
      setContributedSections([
        section(
          "gauge",
          { label: () => "Gauge", Body: () => h("p", null, "Dial") },
          { category: old },
        ),
      ]);
      for (const address of [`/settings/${old}#gauge`, "/settings?section=gauge"]) {
        await open(address);
        await waitFor(() => here() === `/settings/${page}#gauge`);
        await waitFor(() => document.body.textContent!.includes("Dial"));
        await unmountAll();
      }
    });
  }

  it("opens its own sub-page on Agent access, beside the sandbox's", async () => {
    const Body = () => h("p", null, "Dial");
    const Review = () => h("p", null, "Dial review");
    setContributedSections([
      section(
        "gauge",
        { label: () => "Gauge", Body, pages: { review: { label: () => "Review", Body: Review } } },
        { category: "sandbox" },
      ),
    ]);
    await open("/settings/access/gauge/review");
    await waitFor(() => document.body.textContent!.includes("Dial review"));
    expect(here()).toBe("/settings/access/gauge/review");
  });

  it("waits for the parts to be known before a row leads out of Settings", async () => {
    setRunningServerModules(null);
    try {
      await open("/settings/usage#gauge");
      expect(here()).toBe("/settings/usage#gauge");
    } finally {
      setRunningServerModules([]);
    }
  });
});

describe("a fold", () => {
  it("stays folded and says what is inside, and opens for a row in it", async () => {
    await open("/settings/server");
    await waitFor(() => toggle() !== null);
    expect(toggle()!.getAttribute("aria-expanded")).toBe("false");
    expect(toggle()!.textContent).toContain("Attachment sizes");
    await run(() => void router.navigate("/settings/network#upload-max"));
    await waitFor(() => toggle()?.getAttribute("aria-expanded") === "true");
    expect(here()).toBe("/settings/server#upload-max");
  });
});
