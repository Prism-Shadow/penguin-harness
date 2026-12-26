// @vitest-environment jsdom
/**
 * Settings as a route (library/setting/src/web/settings-route.tsx), mounted in a memory router
 * with the app's leave guard, against the fetch fake.
 *
 * - Given a dirty proxy address, moving to another page asks first: keep editing stays with
 *   the text, discard moves and leaves nothing dirty. A clean page moves at once.
 * - Given a clean page, Escape leaves Settings for the page it was opened from.
 * - Given a member asking for the server's page, they land on their first page.
 * - Given a page contributed without a category or a plugin, General & updates has a row for it.
 * - Given a contributed page's old key, Settings opens its plugin's page, headed by the plugin's
 *   name and version, with both parts for an admin and the personal part alone for a member.
 * - Given a plugin page asked for before the plugins are known, no other page shows meanwhile.
 * - Given the old plugins and sandbox keys, they land on the App Center's sources and on Agent access.
 * - Given a phone, `/settings` is a page with its title, a search field and the pages; what is
 *   typed there shows results in the pages' place, and Enter opens the first. Back from a
 *   screen outside Settings finds the search as it was left.
 * - After the language is changed the language select has focus again, though the app is redrawn.
 * - After Escape closes the dialog that adds a user, the button that opened it has focus again.
 * - Where the plugins' settings cannot be read, the page says why and asks again on request.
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
  opts: {
    holdLibrary?: boolean;
    /** The plugins' settings cannot be read, for as long as `now` holds. */
    unread?: { now: boolean };
  } = {},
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
    if (request.path === "/api/admin/plugin-config") {
      if (opts.unread?.now === true) return apiError(500, "internal");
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

  it("leaves for the page it was opened from on Escape", async () => {
    adminSettingsServer();
    await open("/settings/account");
    await pressEscape();
    expect(here()).toBe("/chat/abc");
  });

  it("lands a member asking for the server's page on their first page", async () => {
    server(MEMBER_ME);
    await open("/settings/network");
    await waitFor(() => here() === "/settings/appearance");
  });

  it("has a row for a contributed page that names no place, which opens it", async () => {
    setContributedSections([
      section(
        "gauge",
        { label: () => "Gauge", Body: Body("Dial") },
        { visibility: "everyone", group: "personal" },
      ),
    ]);
    server(MEMBER_ME);
    await open("/settings/general");
    await waitFor(() => rows().includes("Gauge"));
    expect(mixedIconLists()).toEqual([]);
    await click(document.querySelector('a[href="/settings/plugins/gauge"]')!);
    await waitFor(() => document.body.textContent!.includes("Dial"));
    expect(heroTitle()).toBe("Gauge");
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
    const { fetch } = server(MEMBER_ME);
    await open(settingsRequestPath("acmeBrowser"));
    await waitFor(() => heroTitle() === "Acme Browser");
    expect(document.body.textContent).toContain("Backend and paired browsers");
    expect(document.body.textContent).not.toContain("Allow extension connections");
    expect(fetch.requests.some((r) => r.path === "/api/admin/plugin-config")).toBe(false);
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
    ["the plugins key", "plugins", "/plugins"],
    ["the sandbox key", "sandbox", "/settings/access"],
  ])("lands %s where its settings moved", async (_, key, path) => {
    server(ADMIN_ME);
    await open(settingsRequestPath(key));
    expect(here()).toBe(path);
  });

  it("opens an old key's place from `?section=` as well", async () => {
    server(ADMIN_ME);
    await open("/settings?section=archived");
    await waitFor(() => here() === "/settings/storage/archived");
  });

  it("says on Agent access that the plugins' settings could not be read, and asks again", async () => {
    const unread = { now: true };
    server(ADMIN_ME, { unread });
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

  it("finds a search again on the way back from a screen outside Settings", async () => {
    const width = window.innerWidth;
    window.innerWidth = 390;
    try {
      server(ADMIN_ME);
      router = createMemoryRouter(
        [
          { path: "/settings/*", element: settingsTree() },
          { path: "*", element: h("main") },
        ],
        { initialEntries: ["/settings"] },
      );
      await mount(h(RouterProvider, { router }));
      await settle();
      const search = () => field(en.settingsPage.searchLabel) as HTMLInputElement;
      await type(search(), "models");
      const hit = document.querySelector('a[href="/models"]');
      expect(hit).not.toBeNull();
      await go("/models");
      expect(document.querySelector("a")).toBeNull();
      await run(() => void router!.navigate(-1));
      await settle();
      expect(search().value).toBe("models");
      expect(document.querySelector('a[href="/models"]')).not.toBeNull();
      // Opened anew, Settings starts with nothing searched for.
      await go("/models");
      await go("/settings");
      await settle();
      expect(search().value).toBe("");
    } finally {
      window.innerWidth = width;
    }
  });

  it("keeps focus on the language select once the app is redrawn in it", async () => {
    server(ADMIN_ME);
    await open("/settings/general");
    const select = () =>
      document.querySelector<HTMLElement>('[data-settings-anchor="language"] [role="combobox"]')!;
    await run(() => select().focus());
    await click(select());
    const next = [...document.querySelectorAll('[role="option"]')].find(
      (o) => o.getAttribute("aria-selected") !== "true",
    )!;
    const before = select();
    // The list takes a mouse's choice only from a press that began on it, for 0.4 s after opening.
    await run(() => next.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true })));
    await click(next);
    await waitFor(() => select() !== null && select() !== before);
    await waitFor(() => document.activeElement === select());
  });

  it("gives focus back to the button that opened the Add user dialog", async () => {
    server(ADMIN_ME);
    await open("/settings/account");
    await waitFor(() => document.body.textContent!.includes(en.admin.createUser));
    await run(() => button(en.admin.createUser).focus());
    await click(button(en.admin.createUser));
    await waitFor(() => document.querySelector('[role="dialog"]') !== null);
    await pressEscape();
    await waitFor(() => document.activeElement === button(en.admin.createUser));
    expect(here()).toBe("/settings/account");
  });
});
