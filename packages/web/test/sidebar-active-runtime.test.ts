// @vitest-environment jsdom
import { createElement as h } from "react";
import { MemoryRouter } from "react-router";
import { beforeAll, beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import { Sidebar } from "../src/web-app/sidebar/sidebar";
import { sidebarDeps } from "../src/web-app/sidebar/deps";
import { sessionListDeps } from "@prismshadow/penguin-library-session/web/session-list/deps";
import { MainSessionListSection } from "@prismshadow/penguin-library-session/web/session-list/main-sidebar-fragments";
import { PagesContext } from "../src/lib/web-app-pages";
import { AuthContext, type AuthContextValue } from "../src/state/auth";
import { LocaleContext, type LocaleContextValue } from "../src/state/locale";
import { ProjectContext, type ProjectContextValue } from "../src/state/project";
import { SessionsContext, type SessionsContextValue } from "../src/state/sessions";
import { CompanyContext, type CompanyContextValue } from "../src/lib/company-context";
import { mount, unmountAll, type } from "./helpers/dom";
import { apiError, json, stubFetch } from "./helpers/fetch";

const fixture = {
  current: false,
  empty: [],
  map: new Map(),
  project: { projectId: "p1", name: "Project", role: "owner" as const },
  company: { currentOrgKey: null, lastOrgKey: null },
};

const rows = { sessionEntries: [], marks: [], workspaceEntries: [] };
const Full = sessionListDeps.provide(
  { drafts: {} as never, rows, useRowMarks: () => () => ({}) },
  MainSessionListSection,
);
const modes = [
  {
    id: "company.mode",
    key: "company",
    title: "Company",
    titleZh: "公司",
    icon: "building",
    order: 10,
    mode: {
      listName: () => "Channels",
      useMode: () => ({
        available: true,
        current: fixture.current,
        select: () => null,
        navItems: [],
      }),
    },
  },
];
const Column = sidebarDeps.provide(
  {
    drafts: {} as never,
    modes,
    badges: [],
    sections: [{ id: "sessions", mode: "dev", place: "body", order: 30, section: { Full } }],
    useModes: () => modes.map((m) => m.mode.useMode()),
    useNotes: () => new Map(),
  },
  Sidebar,
);

const authValue = {
  user: { userId: "u", isAdmin: false },
  sessionVia: null,
} as unknown as AuthContextValue;
const localeValue = { locale: "en", lang: "en", setLang: vi.fn() } as LocaleContextValue;
const projectValue = {
  currentProject: fixture.project,
  agents: fixture.empty,
  setCurrentAgentId: vi.fn(),
} as unknown as ProjectContextValue;
const sessionsValue = {
  sessions: fixture.empty,
  byAgent: fixture.map,
  countsByAgent: fixture.map,
  workspaceCountsByAgent: fixture.map,
  workspaceLatestByAgent: fixture.map,
  workspaceLatestActiveByAgent: fixture.map,
  liveStatuses: fixture.map,
  machineLabels: fixture.map,
  machineIds: fixture.empty,
  offlineMachineIds: fixture.empty,
  disconnectedMachineIds: fixture.empty,
  askingMachineIds: fixture.empty,
  isLoadedFor: () => true,
  hasMoreFor: () => false,
  activityWatermarkFor: () => null,
  loadMoreFor: vi.fn(),
  loading: false,
  remove: vi.fn(),
  replace: vi.fn(),
} as unknown as SessionsContextValue;
const companyValue = fixture.company as unknown as CompanyContextValue;

function view() {
  return h(
    AuthContext.Provider,
    { value: authValue },
    h(
      LocaleContext.Provider,
      { value: localeValue },
      h(
        ProjectContext.Provider,
        { value: projectValue },
        h(
          SessionsContext.Provider,
          { value: sessionsValue },
          h(
            CompanyContext.Provider,
            { value: companyValue },
            h(
              MemoryRouter,
              null,
              h(
                PagesContext.Provider,
                {
                  value: { pages: [], pending: false, quickStarts: [], refresh: async () => null },
                },
                h(Column, { initialSearchOpen: true }),
              ),
            ),
          ),
        ),
      ),
    ),
  );
}
beforeAll(() => {
  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    value: () => ({ matches: true, addEventListener() {}, removeEventListener() {} }),
  });
});
beforeEach(() => {
  stubFetch((req) => {
    if (req.path.endsWith("/workspaces")) return json({ workspaces: [] });
    if (req.path.endsWith("/version")) return json({ version: "0.0.0" });
    return apiError(404, "not_found");
  });
});
afterEach(async () => {
  await unmountAll();
  fixture.current = false;
  localStorage.clear();
});
describe("the actual decomposed sidebar", () => {
  it("mounts the one live controller and list contribution and keeps search state across mode changes", async () => {
    const root = await mount(view());
    const input = document.querySelector("input") as HTMLInputElement;
    expect(input).not.toBeNull();
    await type(input, "remember this query");
    fixture.current = true;
    await root.rerender(view());
    fixture.current = false;
    await root.rerender(view());
    expect((document.querySelector("input") as HTMLInputElement).value).toBe("remember this query");
  });
});
