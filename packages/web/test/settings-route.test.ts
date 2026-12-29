// @vitest-environment jsdom
/**
 * Settings as a route (library/setting/src/web/settings-route.tsx), mounted in a memory router
 * with the app's leave guard, against the fetch fake.
 *
 * - A dirty proxy address asks before the page is left: keep editing stays with the text, discard
 *   moves on and leaves nothing dirty.
 * - A member asking for the server's page lands on their first page.
 * - A contributed page's old key opens its plugin's page, with both parts for an admin and the
 *   personal part alone for a member, who never reads the plugins' settings.
 * - Where the plugins' settings cannot be read, the page says why and asks again on request.
 * - A phone's list searches every setting, and Enter opens the first.
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createElement as h } from "react";
import { RouterProvider, createMemoryRouter, type DataRouter } from "react-router";
import { hasUnsaved } from "@prismshadow/penguin-kit";
import type { MeResponse, PluginConfigEntry, PluginItem } from "@prismshadow/penguin-server/api";
import { setActiveStrings, zh } from "../src/lib/strings";
import { en } from "../src/lib/strings-en";
import { NavigationGuard } from "../src/lib/unsaved/navigation-guard";
import { UnsavedPrompt } from "../src/lib/unsaved/unsaved-prompt";
import { settingsRequestPath } from "../src/lib/settings-categories";
import { setContributedSections } from "@prismshadow/penguin-library-setting/web/contributed-sections";
import { ADMIN_ME, adminSettingsServer } from "./helpers/admin-settings";
import { apiError, json, stubFetch, type FakeFetch } from "./helpers/fetch";
import {
  button,
  click,
  field,
  hasButton,
  mount,
  pressEscape,
  run,
  settle,
  type,
  unmountAll,
  waitFor,
} from "./helpers/dom";
import { section } from "./helpers/settings-search-rows";
import { mixedIconLists } from "../e2e/one-icon-kind.mjs";
import { settingsTree, stubMatchMedia } from "./helpers/settings-tree";

let router: DataRouter | null = null;

/** Settings at `path`, beside an app page it was opened from. */
async function open(path: string, from = "/chat/abc") {
  router = createMemoryRouter(
    [
      {
        path: "*",
        element: settingsTree(h(NavigationGuard), h(UnsavedPrompt)),
      },
    ],
    { initialEntries: [from] },
  );
  await mount(h(RouterProvider, { router }));
  await settle();
  await go(path);
  await settle();
}

const here = () => `${router!.state.location.pathname}${router!.state.location.hash}`;
const go = (to: string) => run(() => void router!.navigate(to));
const heroTitle = () => document.querySelector("h1")?.textContent ?? "";
/** The link rows' names: each row's title, without its value or its "Configure". */
const rows = () =>
  [...document.querySelectorAll('[data-slot="inset-group-content"] a')].map(
    (a) => a.querySelector('[data-slot="item-title"]')?.textContent ?? "",
  );
const partHeadings = () =>
  [...document.querySelectorAll('[data-slot="page-part"] h3, section h3')].map(
    (e) => e.textContent?.trim() ?? "",
  );

const BROWSER = "@acme/browser";
const HELPER = "@acme/helper";

const MEMBER_ME: MeResponse = {
  ...ADMIN_ME,
  user: { ...ADMIN_ME.user, userId: "mia", isAdmin: false },
};

const item = (pkg: string, title: string): PluginItem => ({
  name: pkg.split("/")[1]!,
  package: pkg,
  title,
  description: `What ${title} does.`,
  version: "1.2.3",
  source: "builtin",
  skills: [],
  hooks: [],
  mcpServers: [],
});

const ENTRIES: PluginConfigEntry[] = [
  {
    name: "sandbox",
    configuration: {
      title: "Agent Sandbox",
      switch: "enabled",
      properties: { enabled: { type: "boolean", title: "Enable" } },
    },
    values: { enabled: false },
    report: {
      checks: [
        {
          id: "acme-backend",
          label: "Acme Helper",
          state: "ok",
          text: "In use",
          page: `plugin:${HELPER}`,
        },
      ],
    },
  },
  {
    name: "acme-helper",
    plugin: HELPER,
    configuration: { title: "Acme Helper", properties: {} },
    values: {},
  },
];

/**
 * This server: who is signed in, its library, and its plugin settings (the library may be held).
 */
function server(
  me: MeResponse,
  /** The plugins' settings cannot be read, for as long as `now` holds. */
  unread?: { now: boolean },
) {
  const fetch: FakeFetch = stubFetch((request) => {
    if (request.path === "/api/me") return json(me);
    if (request.path === "/api/plugins") {
      return json({
        groups: [
          {
            id: "other",
            title: "Other",
            plugins: [item(BROWSER, "Acme Browser"), item(HELPER, "Acme Helper")],
          },
        ],
      });
    }
    if (request.path === "/api/admin/plugin-config" && request.method === "PUT") {
      const body = request.body as { name: string; values: Record<string, unknown> };
      const stored = ENTRIES.map((e) =>
        e.name === body.name ? { ...e, values: { ...e.values, ...body.values } } : e,
      );
      return json({ plugins: stored });
    }
    if (request.path === "/api/admin/plugin-config") {
      if (unread?.now === true) return apiError(500, "internal");
      return me.user.isAdmin ? json({ plugins: ENTRIES }) : apiError(403, "forbidden");
    }
    return apiError(404, "not_found");
  });
  return fetch;
}

const Body = (text: string) => () => h("p", null, text);

function contribute() {
  setContributedSections([
    {
      from: "AcmeBrowserWeb",
      data: {
        key: "acmeBrowser",
        group: "plugin",
        plugin: BROWSER,
        visibility: "everyone",
        icon: "appWindow",
        order: 10,
      },
      code: { label: () => "Browser", Body: Body("Backend and paired browsers") },
    },
    {
      from: "AcmeBrowserWeb",
      data: {
        key: "acmeExtension",
        group: "plugin",
        plugin: BROWSER,
        visibility: "admin",
        icon: "plug",
        order: 20,
      },
      code: { label: () => "Extension", Body: Body("Allow extension connections") },
    },
  ]);
}

describe("Settings as a route", () => {
  beforeAll(() => setActiveStrings(en));
  beforeEach(stubMatchMedia);
  afterAll(() => {
    setActiveStrings(zh);
    vi.unstubAllGlobals();
  });
  afterEach(async () => {
    setContributedSections([]);
    await unmountAll();
    localStorage.clear();
    router = null;
  });

  it("asks before leaving a dirty proxy address for another page, and moves on discard", async () => {
    adminSettingsServer();
    await open("/settings/server");
    const proxy = () =>
      document.querySelector<HTMLInputElement>('[data-settings-anchor="proxy-address"] input')!;
    await waitFor(() => document.querySelector("input:enabled") !== null);
    await type(proxy(), "http://other:3128");
    await go("/settings/general");
    expect(hasButton("Discard changes")).toBe(true);
    await click(button("Keep editing"));
    expect(here()).toBe("/settings/server");
    expect(proxy().value).toBe("http://other:3128");

    await go("/settings/general");
    await click(button("Discard changes"));
    await settle();
    expect(here()).toBe("/settings/general");
    expect(hasUnsaved()).toBe(false);
  });

  it("lands a member asking for the server's page on their first page", async () => {
    server(MEMBER_ME);
    await open("/settings/network");
    await waitFor(() => here() === "/settings/appearance");
  });

  it("opens a plugin's page for a contributed page's old key, both parts for an admin", async () => {
    contribute();
    server(ADMIN_ME);
    await open(settingsRequestPath("acmeExtension"));
    await waitFor(() => heroTitle() === "Acme Browser");
    expect(here()).toBe("/settings/plugins/@acme/browser#acmeExtension");
    expect(document.body.textContent).toContain("v1.2.3");
    expect(document.body.textContent).toContain("Backend and paired browsers");
    expect(document.body.textContent).toContain("Allow extension connections");
  });

  it("opens the personal part alone for a member, and never reads the plugins' settings", async () => {
    contribute();
    const fetch = server(MEMBER_ME);
    await open(settingsRequestPath("acmeBrowser"));
    await waitFor(() => heroTitle() === "Acme Browser");
    expect(document.body.textContent).toContain("Backend and paired browsers");
    expect(document.body.textContent).not.toContain("Allow extension connections");
    expect(fetch.requests.some((r) => r.path === "/api/admin/plugin-config")).toBe(false);
  });

  it("says on Agent access that the plugins' settings could not be read, and asks again", async () => {
    const unread = { now: true };
    server(ADMIN_ME, unread);
    await open("/settings/access");
    await waitFor(() => hasButton(en.common.retry));
    const reason = en.plugins.machineUnreadable(en.plugins.thisServer, "");
    expect(document.body.textContent).toContain(reason);
    unread.now = false;
    await click(button(en.common.retry));
    await waitFor(() => !document.body.textContent!.includes(reason));
  });

  it("gives a phone's list its title and a search over every setting", async () => {
    const width = window.innerWidth;
    window.innerWidth = 390;
    try {
      server(ADMIN_ME);
      await open("/settings");
      expect(heroTitle()).toBe(en.settingsPage.title);
      expect(document.querySelector("h1")?.classList.contains("sr-only")).toBe(false);
      const search = () => field(en.settingsPage.searchLabel);
      expect(document.querySelector('a[href="/settings/server"]')).not.toBeNull();
      await type(search(), "proxy address");
      expect(document.querySelector('a[href="/settings/server"]')).toBeNull();
      expect(document.querySelector('a[href="/settings/server#proxy-address"]')).not.toBeNull();
      await run(() =>
        search().dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })),
      );
      await settle();
      expect(here()).toBe("/settings/server#proxy-address");
    } finally {
      window.innerWidth = width;
    }
  });
});
