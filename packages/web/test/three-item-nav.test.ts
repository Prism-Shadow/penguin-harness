/** @vitest-environment jsdom */
/**
 * The three-item nav (PRFC-0033): the real sidebar, open and folded, over the one fake server, with
 * the page table the features contribute (test/helpers/system-app-pages.ts).
 *
 * - Given development mode, an administrator's column holds New chat, Agents and the App Center
 *   in its fixed block, and nothing to star, drag or fold; the scroll area holds no nav rows.
 *   Folded, the same rows stand in the same order, and the way back to the last conversation
 *   comes after them, in the lists' place, then the foot's help, archived chats and Settings. The
 *   system apps are not among them, though an administrator may open every one.
 * - Agents and the App Center wear their own drawings in both; New chat and Search are controls and
 *   keep line icons, and an organization's pages, which have no drawings, their glyphs.
 * - Given company mode, the organization's rows are plain links in the same fixed block,
 *   above the mode's channel list, with nothing to star or fold.
 * - Given the favourites and fold choices an earlier build stored in this browser, the nav is the
 *   same three rows, and the stored choices are left where they are, unread.
 * - An open row shows its name, so hovering it shows no hint; folded, a row is its icon, so
 *   hovering it names it.
 */
import { createElement as h, type ComponentType } from "react";
import { afterAll, afterEach, beforeAll, expect, it, vi } from "vitest";
import type { ChatDrafts } from "@prismshadow/penguin-library-session/web/chat";
import { CompanyProvider } from "@prismshadow/penguin-library-organization/web/company/company-state";
import type { SidebarMode } from "../src/lib/sidebar-contributions";
import { SidebarProvider } from "@prismshadow/penguin-kit";
import { setActiveStrings, zh } from "../src/lib/strings";
import { en } from "../src/lib/strings-en";
import { ThemeProvider } from "../src/state/theme";
import { sidebarDeps, type SidebarDeps } from "../src/web-app/sidebar/deps";
import type { ModeEntry, SectionEntry } from "../src/web-app/sidebar/modes";
import { Sidebar } from "../src/web-app/sidebar/sidebar";
import { agentServer, mountAgentApp } from "./helpers/agent-app";
import { unmountAll } from "./helpers/dom";
import { hint } from "./helpers/kit-dom";
import { SYSTEM_APP_PAGES } from "./helpers/system-app-pages";

const drafts: ChatDrafts = {
  newChatId: "new",
  useParked: () => [],
  removeParked: () => undefined,
  forgetSession: () => undefined,
  prepareNewChat: () => undefined,
  useNewChat: () => () => undefined,
};

/** A company mode contributed to the sidebar, current, with two organization pages. */
const companyMode: SidebarMode = {
  listName: () => "Channels",
  useMode: () => ({
    available: true,
    current: true,
    select: () => null,
    navItems: [
      { key: "overview", to: "/org/proj/acme/overview", label: "Overview", icon: "tiles" },
      { key: "chart", to: "/org/proj/acme/chart", label: "Org Chart", icon: "robot" },
    ],
  }),
};
const COMPANY: ModeEntry[] = [
  {
    id: "company.mode",
    key: "company",
    title: "Company",
    titleZh: "公司",
    icon: "building",
    order: 10,
    mode: companyMode,
  },
];
const ChannelList: ComponentType = () => h("p", null, "Channel list");
const CHANNELS: SectionEntry[] = [
  { id: "channels", mode: "company", place: "body", order: 10, section: { Full: ChannelList } },
];

async function open(modes: readonly ModeEntry[] = [], sections: readonly SectionEntry[] = []) {
  agentServer();
  const deps: SidebarDeps = {
    sections,
    modes,
    badges: [],
    useModes: () => modes.map((m) => m.mode.useMode()),
    useNotes: () => new Map(),
    drafts,
  };
  const Column = sidebarDeps.provide(deps, Sidebar);
  await mountAgentApp(
    h(
      ThemeProvider,
      null,
      h(
        CompanyProvider,
        null,
        // One column, open and folded: each reads its provider.
        h(SidebarProvider, null, h("aside", { "aria-label": "Sidebar" }, h(Column))),
        h(
          SidebarProvider,
          { defaultOpen: false },
          h("aside", { "aria-label": "Folded" }, h(Column)),
        ),
      ),
    ),
    { route: "/home", at: "/home", pages: SYSTEM_APP_PAGES },
  );
}

const column = () => document.querySelector<HTMLElement>('aside[aria-label="Sidebar"]')!;
/** The column's scroll area: everything under the fixed block. */
const scrollArea = () => column().querySelector<HTMLElement>("[data-find-region]")!;
/** The rows of the column's fixed block (the nav above the scroll area), by their visible names. */
const fixedRows = () =>
  [...column().querySelectorAll("nav")]
    .filter((nav) => !scrollArea().contains(nav))
    .flatMap((nav) => [...nav.querySelectorAll("a, button")])
    .map((el) => el.textContent?.trim());
/** What the folded sidebar offers, by name, top to bottom: the rows both states show, then its own. */
const foldedEntries = () =>
  [
    ...document.querySelectorAll(
      'aside[aria-label="Folded"] :is(nav, [data-only="rail"]) :is(a, button)',
    ),
  ].map((el) => el.getAttribute("aria-label") ?? el.textContent?.trim());
/** Whether the column offers anything that stars or drags a nav row, or folds the nav away. */
const pinOrFold = () =>
  [...column().querySelectorAll("nav")].some(
    (nav) => nav.querySelector('[aria-pressed], [draggable="true"]') !== null,
  ) ||
  column().querySelector(
    `button[aria-label="${en.nav.expandGroup}"], button[aria-label="${en.nav.collapseGroup}"]`,
  ) !== null;

beforeAll(() => setActiveStrings(en));
afterAll(() => setActiveStrings(zh));
afterEach(async () => {
  await unmountAll();
  vi.unstubAllGlobals();
  localStorage.clear();
});

it("shows New chat, Agents, the App Center and Search, and folded the same rows before the last conversation", async () => {
  await open();
  expect(fixedRows()).toEqual([
    en.chat.newSessionMenu,
    en.nav.agents,
    en.appCenter.title,
    en.nav.search,
  ]);
  expect(scrollArea().children).toHaveLength(0);
  expect(pinOrFold()).toBe(false);
  expect(foldedEntries()).toEqual([
    en.chat.newSessionMenu,
    en.nav.agents,
    en.appCenter.title,
    en.nav.search,
    en.nav.lastConversation,
    // The foot's three, over the account's picture (sidebar-foot.test.tsx).
    en.nav.help,
    en.nav.archivedChats,
    en.settings.title,
  ]);
});

it("draws Agents and the App Center by their own drawings, open and folded, and company's pages by their glyphs", async () => {
  const drawings = (where: "Sidebar" | "Folded") =>
    [...document.querySelectorAll(`aside[aria-label="${where}"] nav a`)].map((a) => [
      a.getAttribute("href"),
      /([\w-]+)\.svg/.exec(a.querySelector("img")?.getAttribute("src") ?? "")?.[1],
    ]);
  await open();
  for (const where of ["Sidebar", "Folded"] as const)
    expect(drawings(where)).toEqual([
      ["/agents", "agents"],
      ["/apps", "app-center"],
    ]);
  await unmountAll();
  await open(COMPANY, CHANNELS);
  expect(drawings("Sidebar").map(([, drawing]) => drawing)).toEqual([undefined, undefined]);
});

it("names an entry on hover only while folded, where it is an icon: the open rows show their names", async () => {
  await open();
  const entry = (where: "Sidebar" | "Folded") =>
    document.querySelector<HTMLElement>(`aside[aria-label="${where}"] a[href="/apps"]`)!;
  expect(entry("Sidebar").textContent?.trim()).toBe(en.appCenter.title);
  expect(await hint(entry("Sidebar"))).toBeNull();
  expect(await hint(entry("Folded"))).toBe(en.appCenter.title);
});

it("draws company mode's rows as plain links in the fixed block, above its channels", async () => {
  await open(COMPANY, CHANNELS);
  // The rail keeps these rows, so they never scroll with the lists.
  expect([...column().querySelectorAll("nav")].some((nav) => scrollArea().contains(nav))).toBe(
    false,
  );
  const rows = [...column().querySelectorAll("nav a")];
  expect(rows.map((a) => [a.textContent?.trim(), a.getAttribute("href")])).toEqual([
    ["Overview", "/org/proj/acme/overview"],
    ["Org Chart", "/org/proj/acme/chart"],
  ]);
  const text = column().textContent ?? "";
  expect(text.indexOf("Org Chart")).toBeLessThan(text.indexOf("Channel list"));
  expect(pinOrFold()).toBe(false);
});

it("keeps the rows whatever favourites and fold an earlier build stored, and leaves them stored", async () => {
  const stored = {
    "penguin.sidebarNavPinned": '{"agents":false,"apps":false}',
    "penguin.sidebarNavGroupCollapsed": "collapsed",
    "penguin.sidebarModeNavPinned.company": '{"overview":true}',
  };
  for (const [key, value] of Object.entries(stored)) localStorage.setItem(key, value);
  await open();
  expect(fixedRows()).toEqual([
    en.chat.newSessionMenu,
    en.nav.agents,
    en.appCenter.title,
    en.nav.search,
  ]);
  expect(scrollArea().children).toHaveLength(0);
  for (const [key, value] of Object.entries(stored)) expect(localStorage.getItem(key)).toBe(value);
});
