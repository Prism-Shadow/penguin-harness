/** @vitest-environment jsdom */
/**
 * What waits on the system apps' pages (lib/system-app-notes.ts, PRFC-0033): the trails that end on a
 * system app's page have no nav row of their own, so they ride on the App Center's entry, then on
 * the app's tile, then on the page's notice. The world is the real sidebar column and rail with
 * the sidebar badges' module, the real App Center and Cost Center pages and the real badge stores,
 * over the one fake server.
 *
 * Given an Agent behind on a plugin, one unexpected error in the Cost Center's window, nothing
 * dismissed, and a folder holding the Plugins tile:
 * - the App Center's entry says "2 waiting" at its end while the sidebar is open and 2 on its
 *   icon's corner while it is folded, never a bare dot, and its hint names both trails; the Cost
 *   Center tile and the folder each carry their own trail's sentence and mark, the Plugins tile
 *   inside the folder its own, and the Models tile, with nothing waiting, neither — a tile's hint
 *   is that sentence alone, never its title again;
 * - when the errors are marked read on the Cost Center, the entry says "1 update" and names only
 *   the plugin's trail, and back in the App Center the Cost Center tile has no mark while the
 *   folder keeps its own.
 */
import { createElement as h, type ReactElement } from "react";
import { afterAll, afterEach, beforeAll, expect, it, vi } from "vitest";
import type { AppCenterLayout, UsageErrorItem } from "@prismshadow/penguin-server/api";
import type { ChatDrafts } from "@prismshadow/penguin-library-session/web/chat";
import { AppCenterPage } from "@prismshadow/penguin-library-workbench/web/app-center/app-center-page";
import { CompanyProvider } from "@prismshadow/penguin-library-organization/web/company/company-state";
import { MainSidebarBadgesModule } from "@prismshadow/penguin-library-model/web/models/main-sidebar-badges.module";
import { UsagePage } from "@prismshadow/penguin-library-observability/web/usage/usage-page";
import { setActiveStrings, zh } from "../src/lib/strings";
import { en } from "../src/lib/strings-en";
import { ThemeProvider } from "../src/state/theme";
import { sidebarDeps, type SidebarDeps } from "../src/web-app/sidebar/deps";
import { badgesOf, composeNotes } from "../src/web-app/sidebar/modes";
import { SidebarProvider } from "@prismshadow/penguin-kit";
import { Sidebar } from "../src/web-app/sidebar/sidebar";
import { agentServer, mountAgentApp, whereIs } from "./helpers/agent-app";
import { button, click, hasButton, run, unmountAll, waitFor } from "./helpers/dom";
import { SYSTEM_APP_PAGES } from "./helpers/system-app-pages";
import { hint } from "./helpers/kit-dom";

const ERROR: UsageErrorItem = {
  ts: "2026-11-19T01:00:00.000Z",
  firstTs: "2026-11-19T01:00:00.000Z",
  source: "session",
  kind: "unexpected",
  code: "run_failed",
  message: "The run failed",
  count: 1,
};

const PLUGINS = "system_agent/plugins";
const USAGE = "system_agent/usage";
const MODELS = "system_agent/models";
const LAYOUT: AppCenterLayout = {
  v: 1,
  items: [{ type: "folder", id: "tools", name: "Tools", apps: [PLUGINS, "system_agent/machines"] }],
};

const drafts: ChatDrafts = {
  newChatId: "new",
  useParked: () => [],
  removeParked: () => undefined,
  forgetSession: () => undefined,
  prepareNewChat: () => undefined,
  useNewChat: () => () => undefined,
};

/** The sidebar as the shell binds it: the badges' module's App Center anchor and its owner. */
const badgesModule = new MainSidebarBadgesModule();
const badges = badgesOf([
  {
    id: "main.apps-badge",
    from: "test",
    data: { anchor: "apps", order: 0 },
    code: badgesModule.apps,
  },
]);
const deps: SidebarDeps = {
  sections: [],
  modes: [],
  badges,
  useModes: () => [],
  useNotes: composeNotes(badges),
  drafts,
};
const Column = sidebarDeps.provide(deps, Sidebar);
const Owner = badgesModule.owner;

/** One page of the app with the sidebar open and folded beside it, under the badges' one owner. */
function shell(page: ReactElement): ReactElement {
  return h(
    ThemeProvider,
    null,
    h(
      CompanyProvider,
      null,
      h(
        Owner,
        null,
        h(SidebarProvider, null, h("aside", { "aria-label": "Sidebar" }, h(Column))),
        h(
          SidebarProvider,
          { defaultOpen: false },
          h("aside", { "aria-label": "Folded" }, h(Column)),
        ),
        h("main", null, page),
      ),
    ),
  );
}

const appCenterEntry = (where: "Sidebar" | "Folded") =>
  document.querySelector<HTMLAnchorElement>(`aside[aria-label="${where}"] a[href="/apps"]`)!;
const tile = (key: string) =>
  document.querySelector<HTMLButtonElement>(`li[data-app="${key}"] > button`)!;
const folder = () => document.querySelector<HTMLButtonElement>('li[data-folder="tools"] > button')!;
/** Whether a card says that something waits behind it. */
const marked = (el: Element) => el.querySelector('[data-tile-badge="update"]') !== null;
/** Whether a folded entry's icon says that something waits; how much is in the entry's name. */
const dotted = (el: Element) => el.querySelector("[data-corner-dot]") !== null;
/** The count and its word at the open entry's end. */
const words = () =>
  appCenterEntry("Sidebar").querySelector("[data-nav-count]")?.textContent ?? null;
/** What the sidebar's entry names: its label, then what waits behind its count. */
const entryName = (where: "Sidebar" | "Folded") =>
  appCenterEntry(where)?.getAttribute("aria-label");

beforeAll(() => setActiveStrings(en));
afterAll(() => setActiveStrings(zh));
afterEach(async () => {
  await unmountAll();
  vi.unstubAllGlobals();
  localStorage.clear();
});

it("carries the system apps' trails on the App Center's entry and their tiles, and the page clears both", async () => {
  agentServer(undefined, {
    role: "member",
    pluginUpdates: [{ name: "web-design", version: "2026.11.19.1" }],
    unexpectedErrors: [ERROR],
    prefs: {},
    appCenterLayout: LAYOUT,
  });
  const router = await mountAgentApp(shell(h(AppCenterPage)), {
    route: "/apps",
    at: "/apps",
    pages: SYSTEM_APP_PAGES,
    extra: [{ path: "/usage", element: shell(h(UsagePage)) }],
  });
  const plugin = en.todo.pluginUpdates(1);
  const error = en.todo.unexpectedErrors(1);
  const both = en.todo.joined([plugin, error]);
  await waitFor(() => entryName("Sidebar") === `${en.appCenter.title} · ${both}`, 60);

  // The entry, open and folded: one count, both trails named.
  expect(appCenterEntry("Sidebar").getAttribute("aria-label")).toBe(
    `${en.appCenter.title} · ${both}`,
  );
  expect(words()).toBe(en.todo.countWaiting(2));
  expect(dotted(appCenterEntry("Folded"))).toBe(true);
  expect(await hint(appCenterEntry("Folded"))).toBe(`${en.appCenter.title} · ${both}`);
  expect(document.querySelector("aside [data-update-dot]")).toBeNull();
  expect(appCenterEntry("Folded").getAttribute("aria-label")).toBe(
    `${en.appCenter.title} · ${both}`,
  );

  // Each tile its own trail; the folder the trails of the apps inside it.
  await waitFor(() => tile(USAGE) !== null && folder() !== null, 40);
  const costCenter = en.appCenter.systemTileName("Cost Center");
  // A hint says only what the visible name does not: the waiting trails; the accessible name
  // carries both.
  expect(await hint(tile(USAGE))).toBe(error);
  expect(tile(USAGE).getAttribute("aria-label")).toBe(en.todo.joined([costCenter, error]));
  expect(marked(tile(USAGE))).toBe(true);
  expect(await hint(folder())).toBe(plugin);
  expect(marked(folder())).toBe(true);
  expect(await hint(tile(MODELS))).toBeNull();
  expect(marked(tile(MODELS))).toBe(false);
  await click(folder());
  expect(await hint(tile(PLUGINS))).toBe(plugin);
  expect(marked(tile(PLUGINS))).toBe(true);
  // Esc where focus is closes the folder (the kit's layers hear it on the document).
  await run(() =>
    (document.activeElement ?? document.body).dispatchEvent(
      new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
    ),
  );

  // The Cost Center's notice clears its trail: off the entry, and off its tile.
  await click(tile(USAGE));
  expect(whereIs(router)).toBe("/usage");
  await waitFor(() => hasButton(en.todo.markRead), 40);
  await click(button(en.todo.markRead));
  await waitFor(() => entryName("Sidebar") === `${en.appCenter.title} · ${plugin}`, 40);
  expect(appCenterEntry("Folded").getAttribute("aria-label")).toBe(
    `${en.appCenter.title} · ${plugin}`,
  );
  expect(words()).toBe(en.todo.countUpdates(1));
  await click(appCenterEntry("Sidebar"));
  await waitFor(() => tile(USAGE) !== null, 40);
  expect(await hint(tile(USAGE))).toBeNull();
  expect(tile(USAGE).getAttribute("aria-label")).toBe(costCenter);
  expect(marked(tile(USAGE))).toBe(false);
  expect(marked(folder())).toBe(true);
});
