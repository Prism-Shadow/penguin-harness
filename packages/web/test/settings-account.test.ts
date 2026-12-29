// @vitest-environment jsdom
/**
 * Settings › Account & users.
 *
 * - An administrator has their own rows, the people and both switches of company mode; a member
 *   their own rows and their own switch, and is told nothing about the server's.
 * - A nickname is saved trimmed, and a blank one as none.
 * - Signing out says that words which aren't saved will be lost, where there are any.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createElement as h } from "react";
import { RouterProvider, createMemoryRouter } from "react-router";
import type { MeResponse } from "@prismshadow/penguin-server/api";
import { setActiveStrings } from "../src/lib/strings";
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
import "./helpers/kit-beside";

const MEMBER_ME: MeResponse = {
  ...ADMIN_ME,
  user: { ...ADMIN_ME.user, userId: "mia", isAdmin: false },
};

/** The nicknames sent, oldest first. */
let named: (string | null)[];

async function open(path: string, me: MeResponse = ADMIN_ME) {
  if (me === ADMIN_ME) adminSettingsServer();
  else {
    stubFetch(({ path: p, body }) => {
      if (p === "/api/me") return json(me);
      if (p !== "/api/me/profile") return apiError(404, "not_found");
      const { displayName } = body as { displayName: string | null };
      named.push(displayName);
      return json({ user: { ...me.user, ...(displayName !== null && { displayName }) } });
    });
  }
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
beforeEach(() => {
  named = [];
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
    expect(rows()).toContain("company-mode");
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

  it("saves a trimmed nickname, and a blank one as none", async () => {
    await open("/settings/account", MEMBER_ME);
    for (const text of ["  Skipper ", "   "]) {
      await type(document.querySelector("#account-nickname")!, text);
      await click(button(en.common.save));
      await settle();
    }
    expect(named).toEqual(["Skipper", null]);
  });
});
