// @vitest-environment jsdom
/**
 * The app booted WITHOUT the machines module (a composition that takes the root's other children
 * and leaves the machines feature out): the app runs, unchanged in shape, on an account that
 * holds nothing.
 *
 * - The shell renders at `/chat` and asks the server nothing about machines: no read, no
 *   `/machines` fetch, and the machines aggregate (openMachineEvents) is never opened.
 * - The one user event stream (/api/events) is opened, exactly as with the feature present:
 *   the machines' share of it (`machines_changed`) simply answers to nobody.
 */
import { createElement as h, type ComponentType } from "react";
import { beforeAll, afterEach, describe, expect, it, vi } from "vitest";
import {
  Module,
  bootModules,
  moduleDefOf,
  type IfaceTable,
  type ManifestTable,
  type Resources,
} from "@prismshadow/penguin-core/kernel";
import { MachinesModule } from "@prismshadow/penguin-library-machine/web";
import { AgentsWebModule } from "@prismshadow/penguin-library-agent/web";
import {
  ChatModule,
  DockModule,
  SessionListModule,
} from "@prismshadow/penguin-library-session/web";
import { ModelsModule, MainSidebarBadgesModule } from "@prismshadow/penguin-library-model/web";
import { AppCenterModule, WorkbenchesModule } from "@prismshadow/penguin-library-workbench/web";
import { PluginsModule } from "@prismshadow/penguin-library-plugin/web";
import { UsageModule } from "@prismshadow/penguin-library-observability/web/usage/module";
import { TerminalModule } from "@prismshadow/penguin-library-terminal/web";
import { CompanyModule } from "@prismshadow/penguin-library-organization/web";
import { SettingsModule } from "@prismshadow/penguin-library-setting/web";
import { ProjectsWebModule } from "@prismshadow/penguin-library-project/web";
import { MessagingModule } from "@prismshadow/penguin-library-messaging/web";
import { WorkspaceModule } from "@prismshadow/penguin-library-workspace/web";
import { TracesWebModule } from "@prismshadow/penguin-library-trace/web";
import table from "../src/ifaces.json";
import { WebAppModule } from "../src/web-app/module";
import { SidebarModule } from "../src/web-app/sidebar/module";
import { SessionsModule } from "../src/state/sessions.module";
import { SchedulesModule } from "../src/features/schedules/module";
import { App } from "../src/app";
import type { AppRouterProps } from "../src/web-app/router";
import type { WebApp } from "../src/web-app/module";
import { ADMIN_ME } from "./helpers/admin-settings";
import { apiError, json, stubFetch } from "./helpers/fetch";
import type { FetchRequest } from "./helpers/fetch";
import { mount, settle, unmountAll } from "./helpers/dom";

const streams = vi.hoisted(() => ({ user: 0, machines: 0 }));
vi.mock("../src/api/sse", async (original) => ({
  ...(await original<typeof import("../src/api/sse")>()),
  openUserEvents: () => {
    streams.user += 1;
    return { close: () => undefined };
  },
  openMachineEvents: () => {
    streams.machines += 1;
    return { close: () => undefined };
  },
}));

/** A media query that never matches, and never changes (jsdom has no `matchMedia`). */
const unmatchedQuery = (media: string) => ({
  matches: false,
  media,
  onchange: null,
  addEventListener: () => {},
  removeEventListener: () => {},
  addListener: () => {},
  removeListener: () => {},
  dispatchEvent: () => false,
});

const NO_RESOURCES: Resources = {
  register: () => () => {},
  claim: () => undefined,
};

/**
 * The root without the machines feature: the shipped app's own children, minus one. The list is
 * spelled out in full (as web-root.ts spells its own) — the generator reads the decorator's
 * argument off the source and never runs the test file, so it cannot follow a computed list.
 */
@Module({
  children: [
    WebAppModule,
    SidebarModule,
    MainSidebarBadgesModule,
    SessionsModule,
    ChatModule,
    AgentsWebModule,
    AppCenterModule,
    ModelsModule,
    PluginsModule,
    // MachinesModule: absent — that absence is what this suite boots and pins.
    UsageModule,
    TerminalModule,
    WorkbenchesModule,
    CompanyModule,
    SettingsModule,
    SchedulesModule,
    SessionListModule,
    ProjectsWebModule,
    MessagingModule,
    DockModule,
    WorkspaceModule,
    TracesWebModule,
  ],
})
class MachinesFreeRoot {}

let Root: ComponentType<AppRouterProps> | null = null;
let fetch: { requests: readonly FetchRequest[] } | null = null;

beforeAll(async () => {
  // The root's manifest is the shipped WebRoot's with the machines module taken out of it —
  // derived here, so the suite stands on the committed table alone (the per-test table is a
  // generated file no composition runs from).
  const webRoot = (table.modules as ManifestTable).WebRoot!;
  const manifests: ManifestTable = {
    ...table.modules,
    MachinesFreeRoot: {
      ...webRoot,
      name: "MachinesFreeRoot",
      children: webRoot.children.filter((name) => name !== "MachinesModule"),
    },
  } as unknown as ManifestTable;
  const tree = await bootModules(moduleDefOf(MachinesFreeRoot, { manifests }), {
    ifaces: table as unknown as IfaceTable,
    resources: NO_RESOURCES,
  });
  Root = tree.api<WebApp>("WebAppModule", "webApp").Root;
});

afterEach(async () => {
  await unmountAll();
  vi.unstubAllGlobals();
});

describe("the app booted without the machines module", () => {
  it("renders the shell at /chat and opens the user stream once", async () => {
    vi.stubGlobal("matchMedia", unmatchedQuery);
    fetch = stubFetch(async (request) => {
      if (request.path === "/api/me") return json(ADMIN_ME);
      if (request.path === "/api/me/prefs") return json({ prefs: {} });
      if (request.path === "/api/projects") {
        return json({
          projects: [
            {
              projectId: "proj",
              name: "proj",
              role: "owner",
              ownerUserId: "admin",
              createdAt: "2026-01-01T00:00:00Z",
            },
          ],
        });
      }
      if (request.path === "/api/projects/proj/agents") return json({ agents: [] });
      return apiError(404, "not_found");
    });
    const { container } = await mount(h(App, { Root: Root!, initialPath: "/chat" }));
    await settle();
    await settle();

    // The shell is up (nothing crashed it), the one user stream is open…
    expect(container.textContent).not.toBe("");
    expect(streams.user).toBe(1);
    // …and the absent feature is absent: its aggregate is never opened, and the app asked
    // the server nothing about machines — no read, no events stream, nothing keyed by one.
    expect(streams.machines).toBe(0);
    expect(fetch.requests.filter((r) => r.path.includes("/machines"))).toEqual([]);
  });
});
