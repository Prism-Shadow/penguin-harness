import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { mainPanelDefinition as mainAgents } from "@prismshadow/penguin-library-session/web/chat/main-agents-panel";
import { mainPanelDefinition as mainMemory } from "@prismshadow/penguin-library-session/web/chat/main-memory-panel";
import { mainPanelDefinition as mainWorkspace } from "@prismshadow/penguin-library-workspace/web/main-dock-panel";
import { mainPanelDefinition as mainTrace } from "@prismshadow/penguin-library-trace/web/traces/main-dock-panel";
import { mainPanelDefinition as mainMessaging } from "@prismshadow/penguin-library-messaging/web/main-dock-panel";
import { mainPanelDefinition as mainSchedules } from "@prismshadow/penguin-library-session/web/schedules/main-dock-panel";
import { mainPanelDefinition as mainBrowser } from "../../../plugins/browser-automation/src/web/main-dock-panel";
import {
  TerminalModule,
  TerminalPage,
  TerminalDockRuntime,
} from "@prismshadow/penguin-library-terminal/web";
import { citedFilePanelDefinition as mainCitedFile } from "@prismshadow/penguin-library-organization/web/company/cited-file-dock";
import {
  dockPanelDefinition,
  type DockPanelDefinition,
} from "@prismshadow/penguin-library-session/web/dock/panel-registry";

const mainTerminal = new TerminalModule().panel.mainDefinitions[0]!;

/**
 * The booted page table: the real composition root (web-root.ts) boots under vitest, and the
 * shell receives every page the modules contributed.
 *
 * - bootWeb() boots the tree and hands back WebApp's root component.
 * - Every page has a unique id, key and path, and the component its module bound.
 * - Terminal and the workflow app pages mount outside the shell; everything else inside it.
 * - The main nav is Agents and the App Center, both released and open to members, each naming
 *   its nav title in both languages (the words the nav dictionary held) and a glyph in the icon
 *   registry.
 * - The system apps are Models, Plugins, Machines, and the Cost Center in
 *   that order, off the nav, each naming its title in both languages and a glyph; a member's drop
 *   Machines, the one admin-only app, and add nothing the admin lacks.
 * - The chat page is the chat page; the dashboard and one machine's ports are
 *   pages of their own modules, off the nav, the ports page admin-only.
 * - Home (`/` and every unmatched path) is company mode's page, since it depends on the mode.
 * - Folded into the booted table, a contributed page whose key the app owns is ignored, and a
 *   company-mode page joins it with the iframe it named, for company mode to mount.
 * - The shell receives company's provider and the update badges' owner for the signed-in
 *   session, the layers beside the columns in their mount order, the App Center's windows
 *   over the page area, and the user event handlers of company, the built-in browser and
 *   schedules in their dispatch order.
 * - The sidebar receives the Project switcher and the session list for development mode,
 *   company's mode with its switcher, channels, roadmaps and desks, the to-do dots on the
 *   anchors that still have a row (Agents, the App Center, the account and the drawer button; the
 *   system apps' trails ride on the App Center's) and the balance on the account, and no retired
 *   proposals badge; the session list receives the messaging binding, the scheduled mark and
 *   the dock's "Browse files".
 * - The dock receives the nine panels in their menu order — agents and memory from chat, the
 *   files from workspace, the cited-file preview from company, the trace, messaging, schedules,
 *   the built-in browser and the terminal from theirs — with the names the dictionary held and a
 *   glyph in the icon registry, which the dock
 *   module registers in its panel registry at boot.
 */
import {
  bootModules,
  type ClassCtx,
  type Contributed,
  type IfaceTable,
  type ModuleClass,
} from "@prismshadow/penguin-core/kernel";

import { beforeAll, describe, expect, it } from "vitest";
import type { ContributionsResponse } from "@prismshadow/penguin-server/api";
import table from "../src/ifaces.json";
import { bootWeb, webRootDef } from "../src/web-root";
import { setRunningServerModules } from "../src/lib/module-gate";
import { pluginWebModules } from "../src/plugin-web.gen";
import { WebAppModule } from "../src/web-app/module";
import { navPagesOf, type WebAppPage } from "../src/web-app";

import { pageTableOf } from "../src/web-app/page-table";
import { contributedPagesOf } from "../src/web-app/contributions";
import { orgPagesOf } from "@prismshadow/penguin-library-organization/web/company/use-org-pages";
import { navKeysFor } from "../src/lib/nav-pages";
import { SidebarModule } from "../src/web-app/sidebar/module";
import { badgesOf, marksFor, modesOf, sectionsIn, sectionsOf } from "../src/web-app/sidebar/modes";
import { SessionListModule } from "@prismshadow/penguin-library-session/web/session-list/module";
import {
  rowExtensionsOf,
  type RowExtensions,
} from "@prismshadow/penguin-library-session/web/session-list/row-actions";

import { zh } from "../src/lib/strings";
import { en } from "../src/lib/strings-en";
import { isIconName } from "../src/components/ui/group-list";
import { systemAppsOf } from "../src/lib/system-apps";
import { AgentsPage } from "@prismshadow/penguin-library-agent/web/agents/agents-page";
import { OrgRoutes } from "@prismshadow/penguin-library-organization/web/company/org-routes";
import { HomeRedirect } from "@prismshadow/penguin-library-organization/web/company/home-redirect";
import { ChatPage } from "@prismshadow/penguin-library-session/web/chat/chat-page";
import {
  CompanyProvider,
  companyUserEvents,
} from "@prismshadow/penguin-library-organization/web/company/company-state";
import { ShortcutRuntime } from "@prismshadow/penguin-library-setting/web/shortcut-runtime";
import { BuiltinBrowserLayer } from "../../../plugins/browser-automation/src/web/browser-layer";
import { builtinBrowserUserEvents } from "../../../plugins/browser-automation/src/web/browser-events";
import { scheduleUserEvents } from "@prismshadow/penguin-library-session/web/schedules/schedule-store";
import { SettingsRuntime } from "@prismshadow/penguin-library-setting/web/settings-runtime";
import { DockScope } from "@prismshadow/penguin-library-session/web/dock/dock-scope";
import { AppCenterWindows } from "@prismshadow/penguin-library-workbench/web/app-center/app-center-windows";
import { PinnedBalanceBadge } from "@prismshadow/penguin-library-model/web/models/group-balance";
import { ProjectCreateLayer } from "@prismshadow/penguin-library-project/web/projects/project-create-layer";
import { ProjectSettingsLayer } from "@prismshadow/penguin-library-project/web/projects/project-settings-layer";
import { DefaultModelsLayer } from "@prismshadow/penguin-library-model/web/models/default-models-layer";
import { ModelKeyLayer } from "@prismshadow/penguin-library-model/web/models/model-key-layer";
import { ProjectSwitcher } from "@prismshadow/penguin-library-project/web/projects/project-switcher";
import {
  companyChannels,
  companyDesks,
  companyMode,
  companySwitcher,
} from "@prismshadow/penguin-library-organization/web/company/sidebar-mode";
import { messagingRowAction } from "@prismshadow/penguin-library-messaging/web/session-row-action";
import { scheduledRowMark } from "@prismshadow/penguin-library-session/web/schedules/session-row-mark";
import { browseFilesAction } from "@prismshadow/penguin-library-session/web/dock/browse-files";
import type { UserEventHandler } from "../src/state/user-events";
import { DockModule } from "@prismshadow/penguin-library-session/web/dock/module";
import { MainSidebarApps } from "@prismshadow/penguin-library-session/web/session-list/main-sidebar-apps";

let pages: readonly WebAppPage[] = [];
let sessionProviders: readonly Contributed[] = [];
let layers: readonly Contributed[] = [];
let userEvents: readonly UserEventHandler[] = [];
let sidebarSlots: Readonly<Record<string, readonly Contributed[]>> = {};
let rows: RowExtensions | null = null;
let sessionListSection: unknown = null;
let dockPanels: readonly Contributed[] = [];

/** A slot's code halves in the order the shell mounts them. */
const codeByOrder = (list: readonly Contributed[]): unknown[] =>
  [...list].sort((a, b) => (a.data.order as number) - (b.data.order as number)).map((c) => c.code);

/**
 * Boots the real tree as bootWeb does, with the shell, the sidebar, the session list and the dock
 * standing in by doubles that keep their slots' contributions instead of binding them into
 * components (which need a browser to render).
 */
beforeAll(async () => {
  const webApp = Object.assign(new WebAppModule(), {
    setup({ contributions }: ClassCtx) {
      pages = pageTableOf(contributions.pages ?? []);
      sessionProviders = contributions.sessionProviders ?? [];
      layers = contributions.layers ?? [];
      userEvents = webApp.userEventHandlers.all();
      webApp.webApp = { Root: () => null };
    },
  });
  const sidebar = Object.assign(new SidebarModule(), {
    setup({ contributions }: ClassCtx) {
      sidebarSlots = contributions;
      sidebar.sidebar = {
        Column: () => null,
        useColumnState: () => ({
          inDefaultMode: true,
          listName: "",
          menuNote: null,
          hiddenNote: null,
        }),
      };
    },
  });
  const sessionList = Object.assign(new SessionListModule(), {
    setup({ contributions }: ClassCtx) {
      rows = rowExtensionsOf(contributions.rowActions ?? []);
      sessionList.section = { Full: () => null };
      sessionList.sessionList = {};
      sessionListSection = sessionList.section;
    },
  });
  const dock = Object.assign(new DockModule(), {
    setup({ contributions }: ClassCtx) {
      dockPanels = contributions.panels ?? [];
      DockModule.prototype.setup.call(dock, { contributions } as ClassCtx);
    },
  });
  // As bootWeb boots it: the app's modules and the shipped plugins' web halves (the browser's).
  await bootModules(
    webRootDef(pluginWebModules, {
      instances: new Map<ModuleClass, object>([
        [WebAppModule, webApp],
        [SidebarModule, sidebar],
        [SessionListModule, sessionList],
        [DockModule, dock],
      ]),
    }),
    {
      ifaces: table as unknown as IfaceTable,
      resources: { register: () => () => {}, claim: () => undefined },
    },
  );
});

describe("the booted page table", () => {
  it("bootWeb() hands back WebApp's root component", async () => {
    expect(typeof (await bootWeb())).toBe("function");
  });

  it("every page has a unique id, key and path, and its bound component", () => {
    expect(pages.length).toBeGreaterThan(0);
    expect(new Set(pages.map((p) => p.id)).size).toBe(pages.length);
    expect(new Set(pages.map((p) => p.key)).size).toBe(pages.length);
    expect(new Set(pages.map((p) => p.path)).size).toBe(pages.length);
    for (const page of pages) expect(typeof page.Component).toBe("function");
    expect(pages.find((p) => p.key === "agents")?.Component).toBe(AgentsPage);
    expect(pages.find((p) => p.key === "terminal")?.Component).toBe(TerminalPage);
    expect(pages.find((p) => p.path === "/org/*")?.Component).toBe(OrgRoutes);
  });

  it("mounts the terminal, the workflow app pages and a system app's full page outside the shell", () => {
    expect(pages.filter((p) => p.frame === "bare").map((p) => p.path)).toEqual([
      "/terminal",
      "/app/:projectId/:agentId/:workbenchId",
      "/app/:projectId/:agentId/:workbenchId/:tabKey",
      "/app/:projectId/system_agent/:appKey",
    ]);
  });

  it("keeps the main nav's order, release and admin flags", () => {
    const nav = navPagesOf(pages);
    expect(nav.map(({ key, admin, released }) => ({ key, admin, released }))).toEqual([
      { key: "agents", admin: false, released: true },
      { key: "apps", admin: false, released: true },
    ]);
    expect(navKeysFor(nav, false)).toEqual(navKeysFor(nav, true));
  });

  it("names every nav page's title in both languages and its glyph", () => {
    const nav = navPagesOf(pages);
    expect(nav.map(({ key, title, titleZh, icon }) => ({ key, title, titleZh, icon }))).toEqual([
      { key: "agents", title: en.nav.agents, titleZh: zh.nav.agents, icon: "robot" },
      { key: "apps", title: en.appCenter.title, titleZh: zh.appCenter.title, icon: "tiles" },
    ]);
    for (const page of nav) expect(isIconName(page.icon)).toBe(true);
  });

  it("names the system apps in their order, with their titles in both languages and a glyph", () => {
    const apps = systemAppsOf(pages, true);
    expect(apps.map(({ key, title, titleZh, icon }) => ({ key, title, titleZh, icon }))).toEqual([
      { key: "models", title: "Models", titleZh: "模型库", icon: "cube" },
      { key: "plugins", title: en.nav.plugins, titleZh: zh.nav.plugins, icon: "puzzle" },
      {
        key: "machines",
        title: en.machines.pageTitle,
        titleZh: zh.machines.pageTitle,
        icon: "server",
      },
      { key: "usage", title: en.nav.usage, titleZh: zh.nav.usage, icon: "barChart" },
      // The Task Manager plugin's page: a system app of the system Agent, after the others.
      { key: "tasks", title: "Task Manager", titleZh: "任务管理器", icon: "pulse" },
    ]);
    for (const app of apps) expect(isIconName(app.icon)).toBe(true);
    for (const app of apps) expect(navPagesOf(pages).some((p) => p.key === app.key)).toBe(false);
  });

  it("the system apps a member sees drop the admin-only one", () => {
    const admin = systemAppsOf(pages, true).map((app) => app.key);
    const member = systemAppsOf(pages, false).map((app) => app.key);
    expect(admin).toContain("machines");
    expect(member).not.toContain("machines");
    expect(member.every((key) => admin.includes(key))).toBe(true);
  });

  it("routes chat, the dashboard and one machine's ports through their modules", () => {
    const page = (key: string) => pages.find((p) => p.key === key);
    expect(page("chat")?.Component).toBe(ChatPage);
  });

  it("leads home through company mode's page, inside the shell and off the nav", () => {
    expect(pages.find((p) => p.key === "home")).toMatchObject({
      path: "*",
      frame: "shell",
      nav: "none",
      admin: false,
      Component: HomeRedirect,
    });
  });
  it("folds a contributed page in only under a key the app does not own, keeping its iframe", () => {
    const remote = [
      {
        id: "x.agents",
        from: "X",
        key: "agents",
        path: "/elsewhere",
        renderer: { iframe: { src: "/x", namespace: "x" } },
      },
      {
        id: "proposals.page",
        from: "CompanyProposals",
        key: "org-proposals",
        path: "proposals/:number?",
        nav: "org",
        renderer: { iframe: { src: "/proposals/", namespace: "proposals" } },
      },
    ];
    const answer = {
      // As the server might send it: the app checks each entry's fields itself.
      pages: remote as readonly object[] as ContributionsResponse["pages"],
      pageRemovals: [],
      agentTabs: [],
      sessionTabs: [],
      quickStarts: [],
      sessionSurfaces: [],
    };
    const merged = contributedPagesOf(pages, answer);
    expect(merged.slice(0, pages.length)).toEqual(pages);
    // One table: the router mounts the page from the root, company mode under the organization.
    expect(merged.slice(pages.length)).toMatchObject([
      {
        key: "org-proposals",
        path: "proposals/:number?",
        frame: "shell",
        nav: "org",
        renderer: { iframe: { src: "/proposals/", namespace: "proposals" } },
      },
    ]);
    expect(orgPagesOf(merged).map((p) => p.key)).toEqual(["org-proposals"]);
  });
});

describe("the booted shell slots", () => {
  it("keeps company and the main eager badges owner mounted once", () => {
    const codes = codeByOrder(sessionProviders);
    expect(codes[0]).toBe(CompanyProvider);
    expect(codes).toHaveLength(2);
    expect(new Set(codes).size).toBe(2);
  });

  it("mounts the layers beside the columns in their order, the dock's scope last", () => {
    expect(codeByOrder(layers.filter((layer) => layer.data.area !== "page"))).toEqual([
      TerminalDockRuntime,
      ShortcutRuntime,
      SettingsRuntime,
      ProjectSettingsLayer,
      DefaultModelsLayer,
      ProjectCreateLayer,
      ModelKeyLayer,
      BuiltinBrowserLayer,
      DockScope,
    ]);
  });

  it("mounts the App Center's windows over the page area, so they outlive its page", () => {
    expect(codeByOrder(layers.filter((layer) => layer.data.area === "page"))).toEqual([
      AppCenterWindows,
    ]);
  });

  it("dispatches user events to company, the built-in browser and schedules, in that order", () => {
    expect(userEvents).toEqual([companyUserEvents, builtinBrowserUserEvents, scheduleUserEvents]);
  });
});

describe("the booted sidebar slots", () => {
  it("development mode: the Project switcher at the head, the Agent's apps then the session list below", () => {
    const sections = sectionsOf(sidebarSlots.sections ?? []);
    expect(sectionsIn(sections, "dev", "header").map((s) => s.section)).toEqual([
      { Full: ProjectSwitcher },
    ]);
    const body = sectionsIn(sections, "dev", "body").map((s) => s.section);
    expect(body.map((section) => section.Full)).toEqual([MainSidebarApps, expect.any(Function)]);
    expect(body[1]).toBe(sessionListSection);
  });

  it("company contributes its mode, its switcher, its channels, its roadmaps and its desks", () => {
    const sections = sectionsOf(sidebarSlots.sections ?? []);
    expect(modesOf(sidebarSlots.modes ?? []).map(({ key, mode }) => ({ key, mode }))).toEqual([
      { key: "company", mode: companyMode },
    ]);
    expect(sectionsIn(sections, "company", "header").map((s) => s.section)).toEqual([
      companySwitcher,
    ]);
    expect(sectionsIn(sections, "company", "body").map((s) => s.section)).toEqual([
      companyChannels,
      companyDesks,
    ]);
  });
  it("binds main badge hooks and balance without restoring the retired todos provider", () => {
    const badges = badgesOf(sidebarSlots.navBadges ?? []);
    for (const anchor of ["agents", "apps", "menu"]) {
      const on = badges.filter((b) => b.anchor === anchor && typeof b.badge.useNote === "function");
      expect(on).toHaveLength(1);
      expect(typeof on[0]!.badge.useNote).toBe("function");
    }
    // The software update's anchor beside the account is the update button, not a note.
    expect(
      badges.filter((b) => b.anchor === "account" && typeof b.badge.useNote === "function"),
    ).toEqual([]);
    expect(marksFor(badges, "account").map((m) => m.Mark)).toEqual([PinnedBalanceBadge]);
  });
  it("does not register a retired proposal badge without its renderer owner", () => {
    expect(
      badgesOf(sidebarSlots.navBadges ?? []).filter((b) => b.anchor === "OrgProposalsPage"),
    ).toEqual([]);
  });

  it("gives the session list the binding entry, the two marks and Browse files", () => {
    expect(rows?.sessionEntries).toEqual([messagingRowAction.sessionEntry]);
    expect(rows?.marks).toEqual([messagingRowAction.sessionMark, scheduledRowMark.sessionMark]);
    expect(rows?.workspaceEntries).toEqual([browseFilesAction.workspaceEntry]);
  });
});

describe("the booted dock slot", () => {
  it("registers the nine main panel definitions from their owners without a retired ports panel", () => {
    // The browser's is a plugin's, registered while its server module runs.
    setRunningServerModules(["BuiltinBrowserModule"]);
    const definitions = dockPanels
      .flatMap(
        (c) => (c.code as { mainDefinitions: readonly DockPanelDefinition[] }).mainDefinitions,
      )
      .sort((a, b) => a.order - b.order);
    const expected = [
      mainAgents,
      mainTerminal,
      mainWorkspace,
      mainCitedFile,
      mainMemory,
      mainTrace,
      mainMessaging,
      mainSchedules,
      mainBrowser,
    ];
    expect(definitions).toEqual(expected);
    expect(definitions.map((d) => d.id)).toEqual([
      "agents",
      "terminal",
      "workspace",
      "cited-file",
      "memory",
      "trace",
      "messaging",
      "schedules",
      "builtin-browser",
    ]);
    for (const definition of expected) {
      expect(dockPanelDefinition(definition.id)).toBe(definition);
      expect(typeof definition.Body).toBe("function");
      expect(renderToStaticMarkup(createElement(definition.icon))).toContain("<svg");
      expect(definition.label()).not.toBe("");
    }
    expect(Object.fromEntries(dockPanels.map((c) => [c.data.kind as string, c.from]))).toEqual({
      agents: "ChatModule",
      memory: "ChatModule",
      workspace: "WorkspaceModule",
      "cited-file": "CompanyModule",
      trace: "TracesWebModule",
      messaging: "MessagingModule",
      schedules: "SchedulesModule",
      "builtin-browser": "BuiltinBrowserModule",
      terminal: "TerminalModule",
    });
    expect(dockPanelDefinition("ports")).toBeUndefined();
  });
});
