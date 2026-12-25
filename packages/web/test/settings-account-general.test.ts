// @vitest-environment jsdom
/**
 * Two of the new Settings pages with everything their old pages held (settings-map.ts turned on).
 *
 * - Account & users: an administrator has their own rows, the people and company mode, whose two
 *   switches stand in one card, everybody's first. A member has their own rows and their own
 *   switch, and is told nothing about the server's.
 * - General & updates: the language and the app's version, update, links, notes and licences, for
 *   everybody; the menu bar icon only in the desktop app's own window.
 * - Signing out says that words which aren't saved will be lost, where there are any.
 * - The names the rows had before still find them.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createElement as h } from "react";
import { RouterProvider, createMemoryRouter } from "react-router";
import type { MeResponse } from "@prismshadow/penguin-server/api";
import {
  SEARCH_ROWS,
  searchSettings,
} from "@prismshadow/penguin-library-setting/web/settings-search";
import { visibleSettingsGroups } from "../src/lib/settings-categories";
import { setActiveStrings, zh } from "../src/lib/strings";
import { en } from "../src/lib/strings-en";
import { ADMIN_ME, adminSettingsServer } from "./helpers/admin-settings";
import {
  button,
  click,
  dialogs,
  mount,
  run,
  settle,
  type,
  unmountAll,
  waitFor,
} from "./helpers/dom";
import { apiError, json, stubFetch } from "./helpers/fetch";
import { settingsTree, stubMatchMedia } from "./helpers/settings-tree";

const MEMBER_ME: MeResponse = {
  ...ADMIN_ME,
  user: { ...ADMIN_ME.user, userId: "mia", isAdmin: false },
};

async function open(path: string, me: MeResponse = ADMIN_ME) {
  if (me === ADMIN_ME) adminSettingsServer();
  else stubFetch(({ path: p }) => (p === "/api/me" ? json(me) : apiError(404, "not_found")));
  const router = createMemoryRouter([{ path: "*", element: settingsTree() }], {
    initialEntries: ["/chat/abc"],
  });
  await mount(h(RouterProvider, { router }));
  await settle();
  await run(() => void router.navigate(path));
  await waitFor(() => document.querySelector("[data-settings-anchor]") !== null);
  await settle();
}
/** The anchors on the page, top to bottom. */
const rows = () =>
  [...document.querySelectorAll("[data-settings-anchor]")].map((row) =>
    row.getAttribute("data-settings-anchor"),
  );
const cardOf = (anchor: string) =>
  document
    .querySelector(`[data-settings-anchor="${anchor}"]`)
    ?.closest('[data-slot="inset-group-content"]');

beforeEach(() => {
  setActiveStrings(en);
  stubMatchMedia();
});
afterEach(async () => {
  await unmountAll();
  vi.unstubAllGlobals();
});

describe("Account & users", () => {
  it("has the person, the people and company mode for an administrator", async () => {
    await open("/settings/account");
    await waitFor(() => rows().includes("company"));
    expect(rows()).toEqual(
      expect.arrayContaining(["profile", "avatar", "nickname", "password", "logout", "users"]),
    );
    expect(rows().slice(-2)).toEqual(["company", "company-mode"]);
    expect(cardOf("company")).toBe(cardOf("company-mode"));
  });

  it("has only a member's own things", async () => {
    await open("/settings/account", MEMBER_ME);
    await waitFor(() => rows().includes("company-mode"));
    expect(rows()).toEqual(
      expect.arrayContaining(["profile", "avatar", "nickname", "password", "logout"]),
    );
    expect(rows()).not.toContain("users");
    expect(rows()).not.toContain("company");
    expect(document.body.textContent).not.toContain("Open to everyone");
  });

  it("says in the sign-out's own question that unsaved words will be lost, and only then", async () => {
    await open("/settings/account", MEMBER_ME);
    const ask = async () => {
      await click(button(en.auth.logout));
      return dialogs().at(-1)!.textContent;
    };
    expect(await ask()).toContain(en.auth.logoutConfirmBody(false));
    expect(dialogs().at(-1)!.textContent).not.toContain("will be lost");
    await click(button(en.common.cancel));
    await type(document.querySelector("#account-nickname")!, "Skipper");
    expect(await ask()).toContain(en.auth.logoutConfirmBody(true));
  });
});

describe("General & updates", () => {
  const EVERYWHERE = ["language", "version", "updates", "links", "release-notes", "licenses"];

  it("has the language and all there is about the app", async () => {
    await open("/settings/general", MEMBER_ME);
    expect(rows()).toEqual(EVERYWHERE);
  });

  it("has the menu bar icon in the desktop app's window", async () => {
    await open("/settings/general", { ...MEMBER_ME, sessionVia: "desktop" });
    expect(rows()).toEqual(["language", "tray-icon", ...EVERYWHERE.slice(1)]);
  });
});

it("finds the rows by the names they had", () => {
  const viewer = { isAdmin: true, sessionVia: "password" } as const;
  const context = {
    viewer,
    categories: visibleSettingsGroups(viewer).flatMap((group) => group.categories),
    companyMode: true,
  };
  const found = (query: string) =>
    searchSettings(query, context, SEARCH_ROWS).map((hit) => hit.row.id);
  for (const [name, id] of [
    [zh.settings.companyModeServer, "company"],
    [en.settings.companyModeServer, "company"],
    [en.settings.companyModePersonal, "company-mode"],
    [zh.settings.proxyForApp, "proxy-app"],
    [en.settings.proxyForApp, "proxy-app"],
    [zh.settings.proxyForAgent, "proxy-agent"],
    [en.settings.proxyForAgent, "proxy-agent"],
    [zh.settings.proxyProbe, "proxy-probe"],
    [en.settings.proxyProbe, "proxy-probe"],
    [zh.settings.proxyAddress, "proxy-address"],
  ]) {
    expect(found(name!), name).toContain(id);
  }
});
