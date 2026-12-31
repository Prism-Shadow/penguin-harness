// @vitest-environment jsdom
/**
 * Settings drawn (library/setting/src/web/pages), against the fetch fake.
 *
 * - An administrator has each of the eight pages under its own name; a member's address of the
 *   server's opens their first one.
 * - A part an unknown plugin added to an old page is found on the page it stands on now.
 * - An address of a row in a fold opens the fold; the page alone leaves it folded.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createElement as h } from "react";
import { RouterProvider, createMemoryRouter, type DataRouter } from "react-router";
import type { MeResponse } from "@prismshadow/penguin-server/api";
import { setContributedSections } from "@prismshadow/penguin-library-setting/web/contributed-sections";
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

describe("a part an unknown plugin added to an old page", () => {
  afterEach(() => setContributedSections([]));

  it("is found by its old place and by its key, on the page it stands on now", async () => {
    setContributedSections([
      section(
        "gauge",
        { label: () => "Gauge", Body: () => h("p", null, "Dial") },
        { category: "usage" },
      ),
    ]);
    for (const address of ["/settings/usage#gauge", "/settings?section=gauge"]) {
      await open(address);
      await waitFor(() => here() === "/settings/general#gauge");
      await waitFor(() => document.body.textContent!.includes("Dial"));
      await unmountAll();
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
