// @vitest-environment jsdom
/**
 * Settings as a route (library/setting/src/web/settings-route.tsx), mounted in a memory router
 * with the app's leave guard, against the fetch fake.
 *
 * - Given a dirty proxy address, moving to another category asks first: keep editing stays with
 *   the text, discard moves and leaves nothing dirty. A clean page moves at once.
 * - Given a clean page, Escape leaves Settings for the page it was opened from.
 * - Given a member asking for a server category, they land on their first category.
 * - Given an admin, Plugins lists plugin sources, module requests (with the count waiting) and a
 *   row per plugin named by the library, and no row per contributed page; a member gets only the
 *   plugin with a part for every viewer, and the plugin settings are never read for them.
 * - Given a contributed page's old key, Settings opens its plugin's page, headed by the plugin's
 *   name and version, with both parts for an admin and the personal part alone for a member.
 * - Given a plugin page asked for before the plugins are known, no other page shows meanwhile.
 * - Given the old plugins and sandbox keys, they land on plugin sources and the Agent sandbox.
 * - On the Agent sandbox page the sandbox's switch saves alone; a backend's line opens its page.
 */
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { createElement as h } from "react";
import { RouterProvider, createMemoryRouter, type DataRouter } from "react-router";
import { SidebarProvider } from "@prismshadow/penguin-kit";
import { hasUnsaved } from "@prismshadow/penguin-ui";
import type {
  MeResponse,
  PluginConfigEntry,
  PluginItem,
  PluginModuleRequestsResponse,
} from "@prismshadow/penguin-server/api";
import { setActiveStrings, zh } from "../src/lib/strings";
import { en } from "../src/lib/strings-en";
import { NavigationGuard } from "../src/lib/unsaved/navigation-guard";
import { UnsavedPrompt } from "../src/lib/unsaved/unsaved-prompt";
import { settingsRequestPath } from "../src/lib/settings-categories";
import { SettingsRoutePage } from "@prismshadow/penguin-library-setting/web/settings-route";
import { SettingsRuntime } from "@prismshadow/penguin-library-setting/web/settings-runtime";
import { setContributedSections } from "@prismshadow/penguin-library-setting/web/contributed-sections";
import { setRunningServerModules, setServerModuleGates } from "../src/lib/module-gate";
import { AuthProvider } from "../src/state/auth";
import { LocaleProvider } from "../src/state/locale";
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
  switchNamed,
  type,
  unmountAll,
  waitFor,
} from "./helpers/dom";

let router: DataRouter | null = null;

/** Settings at `path`, beside an app page it was opened from. */
async function open(path: string, from = "/chat/abc") {
  router = createMemoryRouter(
    [
      {
        path: "*",
        element: h(
          LocaleProvider,
          null,
          h(
            AuthProvider,
            null,
            h(
              SidebarProvider,
              null,
              h(NavigationGuard),
              h(SettingsRuntime),
              h(SettingsRoutePage),
              h(UnsavedPrompt),
            ),
          ),
        ),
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

/** One member's request to run a plugin's server module, waiting. */
const WAITING: PluginModuleRequestsResponse = {
  pending: 1,
  requests: [
    {
      package: "@acme/charts",
      plugin: "charts",
      projectId: "proj",
      projectName: "Research",
      agentId: "helper",
      requestedBy: "alice",
      requestedByName: "Alice",
      requestedAt: "2026-11-19T08:00:00.000Z",
      decision: null,
      decidedBy: null,
      decidedAt: null,
      via: null,
      builtin: false,
      state: "off",
      onServer: true,
    },
  ],
};

/**
 * This server: who is signed in, its library, its plugin settings (the library may be held), and
 * its module requests (none known unless given).
 */
function server(
  me: MeResponse,
  opts: { holdLibrary?: boolean; requests?: PluginModuleRequestsResponse } = {},
) {
  let releaseLibrary: () => void = () => {};
  const held = new Promise<void>((resolve) => (releaseLibrary = resolve));
  const fetch: FakeFetch = stubFetch(async (request) => {
    if (request.path === "/api/me") return json(me);
    if (request.path === "/api/plugins") {
      if (opts.holdLibrary === true) await held;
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
    if (request.path === "/api/admin/plugin-modules" && opts.requests !== undefined) {
      return json(opts.requests);
    }
    if (request.path === "/api/admin/plugin-config") {
      return me.user.isAdmin ? json({ plugins: ENTRIES }) : apiError(403, "forbidden");
    }
    return apiError(404, "not_found");
  });
  return { fetch, releaseLibrary };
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
  afterAll(() => setActiveStrings(zh));
  afterEach(async () => {
    setContributedSections([]);
    await unmountAll();
    router = null;
  });

  it("asks before leaving a dirty proxy address for another category, and moves on discard", async () => {
    adminSettingsServer();
    await open("/settings/network");
    const proxy = () => field(en.settings.proxyAddress);
    await waitFor(() => document.querySelector("input:enabled") !== null);
    await type(proxy(), "http://other:3128");
    await go("/settings/general");
    expect(hasButton("Discard changes")).toBe(true);
    await click(button("Keep editing"));
    expect(here()).toBe("/settings/network");
    expect(proxy().value).toBe("http://other:3128");

    await go("/settings/general");
    await click(button("Discard changes"));
    await settle();
    expect(here()).toBe("/settings/general");
    expect(hasUnsaved()).toBe(false);
  });

  it("leaves for the page it was opened from on Escape", async () => {
    adminSettingsServer();
    await open("/settings/users");
    await pressEscape();
    expect(here()).toBe("/chat/abc");
  });

  it("holds a direct visit to a category a plugin brings until the running list is in", async () => {
    setServerModuleGates(new Map([["BackupWeb", ["backup"]]]));
    setContributedSections([
      {
        from: "BackupWeb",
        data: {
          key: "backup",
          group: "server",
          category: "backup",
          visibility: "admin",
          icon: "database",
          order: 0,
        },
        code: { label: () => "Backup", Body: Body("Back up by part") },
      },
    ]);
    server(ADMIN_ME);
    await open("/settings/backup");
    // Not known yet: no landing on Account, nothing drawn.
    expect(here()).toBe("/settings/backup");
    expect(document.body.textContent).not.toContain("Back up by part");
    await run(() => setRunningServerModules(["backup"]));
    await waitFor(() => document.body.textContent?.includes("Back up by part") === true);
    expect(here()).toBe("/settings/backup");
    await run(() => setRunningServerModules(null));
    setServerModuleGates(new Map());
    setContributedSections([]);
  });

  it("lands a member asking for a server category on their first category", async () => {
    server(MEMBER_ME);
    await open("/settings/network");
    await waitFor(() => here() === "/settings/account");
  });

  it("lists sources, requests and a row per plugin under Plugins for an admin", async () => {
    contribute();
    server(ADMIN_ME, { requests: WAITING });
    await open("/settings/plugins");
    await waitFor(() => rows().some((r) => r.includes("Acme Helper")));
    expect(rows()).toEqual(["Plugin sources", "Module requests", "Acme Browser", "Acme Helper"]);
    expect(document.querySelector('a[aria-label="Module requests, 1 waiting"]')).not.toBeNull();
  });

  it("gives a member only the plugin with a part for them, and never reads plugin settings", async () => {
    contribute();
    const { fetch } = server(MEMBER_ME);
    await open("/settings/plugins");
    await waitFor(() => rows().length > 0);
    expect(rows()).toEqual(["Acme Browser"]);
    expect(fetch.requests.some((r) => r.path === "/api/admin/plugin-config")).toBe(false);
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

  it("opens the personal part alone for a member", async () => {
    contribute();
    server(MEMBER_ME);
    await open(settingsRequestPath("acmeBrowser"));
    await waitFor(() => heroTitle() === "Acme Browser");
    expect(document.body.textContent).toContain("Backend and paired browsers");
    expect(document.body.textContent).not.toContain("Allow extension connections");
  });

  it("shows no other page while the plugin pages are not known yet", async () => {
    contribute();
    const { releaseLibrary } = server(ADMIN_ME, { holdLibrary: true });
    await open(settingsRequestPath(`plugin:${BROWSER}`));
    await settle();
    expect(document.body.textContent).not.toContain("Backend and paired browsers");
    releaseLibrary();
    await waitFor(() => heroTitle() === "Acme Browser");
  });

  it.each([
    ["the plugins key", "plugins", "/settings/plugins/sources"],
    ["the sandbox key", "sandbox", "/settings/sandbox"],
  ])("lands %s where its settings moved", async (_, key, path) => {
    server(ADMIN_ME);
    await open(settingsRequestPath(key));
    expect(here()).toBe(path);
  });

  it("saves the sandbox's switch alone, and opens a backend's page from its line", async () => {
    const { fetch } = server(ADMIN_ME);
    await open("/settings/sandbox");
    await waitFor(() => document.querySelector('[data-plugin-config="sandbox"]') !== null);
    await click(switchNamed("Enable"));
    expect(
      fetch.requests
        .filter((r) => r.path === "/api/admin/plugin-config" && r.method === "PUT")
        .map((r) => r.body),
    ).toEqual([{ name: "sandbox", values: { enabled: true } }]);
    await waitFor(() => hasButton("Open"));
    await click(button("Open"));
    await waitFor(() => heroTitle() === "Acme Helper");
    expect(here()).toBe("/settings/plugins/@acme/helper");
  });
});
