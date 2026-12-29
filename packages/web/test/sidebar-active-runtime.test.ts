// @vitest-environment jsdom
import { createElement as h } from "react";
import { MemoryRouter } from "react-router";
import { beforeAll, afterEach, describe, expect, it, vi } from "vitest";
import { SidebarProvider } from "@prismshadow/penguin-kit";
import { runCommand } from "../src/lib/shortcuts/dispatcher";
import { Sidebar } from "../src/web-app/sidebar/sidebar";
import { sidebarDeps } from "../src/web-app/sidebar/deps";
import { sessionListDeps } from "@prismshadow/penguin-library-session/web/session-list/deps";
import { MainSessionListSection } from "@prismshadow/penguin-library-session/web/session-list/main-sidebar-fragments";
import { PagesContext } from "../src/lib/web-app-pages";
import { mount, unmountAll, type, run } from "./helpers/dom";
const fixture = vi.hoisted(() => ({
  current: false,
  empty: [],
  map: new Map(),
  project: { projectId: "p1", name: "Project", role: "owner" },
  badges: { software: null, softwareNote: null },
  company: { currentOrgKey: null, lastOrgKey: null },
}));
vi.mock("../src/state/auth", () => ({
  useAuth: () => ({ user: { userId: "u", isAdmin: false }, sessionVia: null }),
}));
vi.mock("../src/state/locale", () => ({ useLocale: () => ({ locale: "en" }) }));
vi.mock("../src/state/project", () => {
  // The rows' avatar lookup reads the Project through `useProjectIfAny`, the rest through
  // `useProject`: both see the one Project.
  const project = () => ({
    currentProject: fixture.project,
    agents: fixture.empty,
    setCurrentAgentId: vi.fn(),
  });
  return {
    useProject: project,
    useProjectIfAny: project,
    agentDisplayName: (a: { name: string }) => a.name,
    projectDisplayName: (p: { name?: string; projectId: string }) => p.name ?? p.projectId,
  };
});
vi.mock("../src/state/sessions", () => ({
  useSessionRowNow: () => (row: unknown) => row,
  useSessionList: () => ({
    sessions: fixture.empty,
    byAgent: fixture.map,
    countsByAgent: fixture.map,
    workspaceCountsByAgent: fixture.map,
    workspaceLatestActiveByAgent: fixture.map,
    machineLabels: fixture.map,
    isLoadedFor: () => true,
    hasMoreFor: () => false,
    activityWatermarkFor: () => null,
    loadGroups: vi.fn(async () => {}),
    loadRestFor: vi.fn(async () => true),
    releaseRest: vi.fn(),
    searchFor: vi.fn(async () => ({ missing: [] })),
    endSearch: vi.fn(),
    isDeleted: () => false,
    machineIds: fixture.empty,
    loading: false,
    listFailure: null,
    remove: vi.fn(),
    replace: vi.fn(),
  }),
  useSessionsStore: () => ({ getState: vi.fn(), setState: vi.fn() }),
  useArchivedWaiting: () => 0,
}));
vi.mock("../src/lib/company-context", () => ({ useCompany: () => fixture.company }));
vi.mock("../src/lib/use-update-badges", () => ({
  useUpdateBadges: () => fixture.badges,
  navNoteFor: () => null,
}));
vi.mock("@prismshadow/penguin-library-session/web/schedules", () => ({
  useProjectSchedules: () => ({ items: null }),
  pendingScheduleSessions: () => new Set(),
  useSchedulesAcross: () => null,
}));
vi.mock("@prismshadow/penguin-library-workspace/web", () => ({ WorkspaceSelect: () => null }));
vi.mock("../src/web-app/sidebar/user-menu", () => ({
  UserMenu: () => null,
  useAccountAlone: () => false,
  DOCS_URL: "/docs",
}));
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
function view() {
  return h(
    MemoryRouter,
    null,
    h(
      PagesContext.Provider,
      { value: { pages: [], pending: false, quickStarts: [], refresh: async () => null } },
      h(SidebarProvider, null, h(Column)),
    ),
  );
}
beforeAll(() => {
  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    value: () => ({ matches: true, addEventListener() {}, removeEventListener() {} }),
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
    // The command opens the field of a list that is on screen; jsdom lays nothing out.
    const boxes = vi
      .spyOn(HTMLElement.prototype, "getClientRects")
      .mockReturnValue([{}] as unknown as DOMRectList);
    await run(() => void runCommand("sessions.search"));
    boxes.mockRestore();
    // The session search field: the first text field (the work-mode switch's radios come first).
    const search = () =>
      document.querySelector(
        'input:not([type="radio"]):not([aria-hidden="true"])',
      ) as HTMLInputElement;
    const input = search();
    expect(input).not.toBeNull();
    await type(input, "remember this query");
    fixture.current = true;
    await root.rerender(view());
    fixture.current = false;
    await root.rerender(view());
    expect(search().value).toBe("remember this query");
  });
});
