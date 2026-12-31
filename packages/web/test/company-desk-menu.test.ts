// @vitest-environment jsdom
/**
 * A desk's row in the company's sidebar (library/organization/src/web/company/org-session-groups.tsx):
 * a right-click on it opens the desk's menu, which its "…" button opens too. An employee whose desk
 * has not been made yet has a row without one.
 */
import {
  act,
  createElement as h,
  type FunctionComponent,
  type ReactElement,
  type ReactNode,
} from "react";
import { MemoryRouter } from "react-router";
import { SidebarProvider, TooltipProvider } from "@prismshadow/penguin-kit";
import { OrgSessionGroups } from "@prismshadow/penguin-library-organization/web/company/org-session-groups";
import { afterEach, expect, it, vi } from "vitest";
import { CompanyContext, type CompanyContextValue } from "../src/lib/company-context";
import { AuthProvider } from "../src/state/auth";
import { LocaleProvider } from "../src/state/locale";
import { ProjectProvider } from "../src/state/project";
import { SessionsProvider } from "../src/state/sessions";
import { ADMIN_ME } from "./helpers/admin-settings";
import { mount, unmountAll, waitFor } from "./helpers/dom";
import { apiError, json, stubFetch } from "./helpers/fetch";

const employee = (name: string, sessionId: string | null) => ({
  agentId: name.toLowerCase().replace(" ", "_"),
  name,
  title: "Clerk",
  state: "idle",
  ...(sessionId === null ? {} : { desk: { sessionId } }),
});
const COMPANY = {
  orgSessions: new Map(),
  orgChart: { employees: [employee("Tide clerk", "session-1"), employee("Lamp clerk", null)] },
  orgChartError: null,
} as unknown as CompanyContextValue;

afterEach(unmountAll);

it("opens the desk's menu on a right-click", async () => {
  // jsdom has no `matchMedia`; the theme asks it for the system's mode.
  vi.stubGlobal("matchMedia", (media: string) => ({
    media,
    matches: false,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
  stubFetch(({ path }) =>
    path === "/api/me"
      ? json(ADMIN_ME)
      : path === "/api/projects"
        ? json({ projects: [] })
        : apiError(404, "not_found"),
  );
  const Sessions = ({ children }: { children: ReactNode }) =>
    h(SessionsProvider, { userEvents: [], children });
  const Company = ({ children }: { children: ReactNode }) =>
    h(CompanyContext.Provider, { value: COMPANY }, children);
  const nesting = [
    MemoryRouter,
    LocaleProvider,
    AuthProvider,
    ProjectProvider,
    TooltipProvider,
    Sessions,
    Company,
    SidebarProvider,
  ] as FunctionComponent<{ children: ReactNode }>[];
  await mount(
    nesting.reduceRight<ReactElement>(
      (inside, Provider) => h(Provider, null, inside),
      h(OrgSessionGroups, { projectId: "p", orgId: "harbour", activeSessionId: null }),
    ),
  );
  const row = (name: string) =>
    document.querySelector<HTMLElement>(`[data-sidebar="menu-button"][aria-label^="${name}"]`);
  await waitFor(() => row("Tide clerk") !== null);
  const rightClick = (name: string) => {
    const press = new MouseEvent("contextmenu", { bubbles: true, cancelable: true, button: 2 });
    return act(async () => void row(name)!.dispatchEvent(press));
  };
  await rightClick("Lamp clerk");
  expect(document.querySelector('[role="menu"]')).toBeNull();
  await rightClick("Tide clerk");
  const entries = document.querySelectorAll<HTMLElement>('[role="menu"] [data-hotkey]');
  expect([...entries].map((entry) => entry.dataset.hotkey)).toEqual(["t", "c"]);
});
