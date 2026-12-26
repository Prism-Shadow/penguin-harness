// @vitest-environment jsdom
/**
 * The company's name in the sidebar before the server has listed it
 * (library/organization/src/web/company/company-state.tsx `organizationNames`, org-switcher.tsx).
 *
 * - Given a company listed once, when the app starts again and the list is still on its way, then
 *   the sidebar shows its name and state, and once the list comes, what that says.
 * - Given the Projects are still on their way too, then no id stands in for the Project's name.
 * - Given another account in the same browser, then it reads nothing of it.
 * - Given a sign-out while the list is on its way, then its late answer is not kept.
 * - Given a refusal, then the names of that Project are forgotten; a server that fails takes none.
 */
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { createElement as h } from "react";
import { SidebarProvider } from "@prismshadow/penguin-kit";
import type { OrganizationSummary } from "@prismshadow/penguin-server/api";
import {
  CompanyProvider,
  createCompanyStore,
  organizationNames,
} from "@prismshadow/penguin-library-organization/web/company/company-state";
import { OrgSwitcher } from "@prismshadow/penguin-library-organization/web/company/org-switcher";
import { catalogScope, forgetCatalogs } from "../src/lib/catalog-storage";
import { resetReadStores } from "../src/lib/read-store";
import { setActiveStrings, zh } from "../src/lib/strings";
import { en } from "../src/lib/strings-en";
import { LAST_ORG_KEY } from "../src/lib/work-mode";
import { ThemeProvider } from "../src/state/theme";
import { ADMIN_ME } from "./helpers/admin-settings";
import { PROJECT_ID, agentServer, mountAgentApp } from "./helpers/agent-app";
import { run, unmountAll, waitFor } from "./helpers/dom";
import { apiError, json, stubFetch } from "./helpers/fetch";

const summary = (name: string, status: "active" | "paused" = "active"): OrganizationSummary => ({
  projectId: PROJECT_ID,
  orgId: "acme",
  name,
  mission: "Ship the site",
  status,
  employeeCount: 0,
  runningCount: 0,
  pausedCount: 0,
  openTickets: 0,
  blockedTickets: 0,
  createdBy: "user:alice",
  spend: { period: "2026-12", cost: 0 },
});
const listed = (...organizations: OrganizationSummary[]) => json({ organizations });
const namesFor = (userId: string) =>
  organizationNames.get(catalogScope(PROJECT_ID, userId)).value?.map((org) => org.name) ?? null;
const written = () => Object.values(localStorage).join("\n");

/** Lists the Project's companies for alice, as the shell does. */
const list = () => createCompanyStore().getState().reloadOrganizations([PROJECT_ID], "alice");

beforeAll(() => setActiveStrings(en));
beforeEach(() => {
  resetReadStores();
  localStorage.clear();
});
afterAll(() => setActiveStrings(zh));
afterEach(unmountAll);

it("names the open company after a restart, before the list has come", async () => {
  const userId = ADMIN_ME.user.userId;
  organizationNames.accept(catalogScope(PROJECT_ID, userId), [summary("Harbour", "paused")]);
  resetReadStores();
  localStorage.setItem(LAST_ORG_KEY, `${PROJECT_ID}/acme`);

  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: false,
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
  agentServer();
  const others = globalThis.fetch;
  let answer = (_: Response): void => {};
  let answerProjects = (): void => {};
  vi.stubGlobal("fetch", (...asked: Parameters<typeof fetch>) => {
    if (String(asked[0]) === "/api/me")
      return Promise.resolve(json({ ...ADMIN_ME, companyMode: true }));
    if (String(asked[0]) === `/api/projects/${PROJECT_ID}/organizations`)
      return new Promise<Response>((resolve) => (answer = resolve));
    if (String(asked[0]) === "/api/projects")
      return new Promise<Response>((resolve) => {
        answerProjects = () => resolve(others(...asked));
      });
    return others(...asked);
  });
  await mountAgentApp(
    h(ThemeProvider, null, h(CompanyProvider, null, h(SidebarProvider, null, h(OrgSwitcher)))),
    {
      route: "/list",
      at: "/list",
    },
  );

  await waitFor(() => document.body.textContent!.includes("Harbour"));
  expect(document.body.textContent).toContain(en.company.statusPaused);
  // The Projects have not come: the row says nothing of the one it is in, and no id.
  expect(document.body.textContent).not.toMatch(/proj/i);
  await run(() => answerProjects());
  await waitFor(() => document.body.textContent!.includes("Project"));
  await run(() => answer(listed(summary("Harbour Works"))));
  await waitFor(() => document.body.textContent!.includes("Harbour Works"));
  expect(document.body.textContent).not.toContain(en.company.statusPaused);
});

it("keeps names and states only, for the account that saw them", async () => {
  stubFetch(() => listed(summary("Harbour")));
  await list();
  resetReadStores();
  expect(namesFor("alice")).toEqual(["Harbour"]);
  expect(namesFor("bob")).toBeNull();
  expect(written()).not.toContain("Ship the site");
});

it("keeps nothing of a list that answers after the sign-out", async () => {
  let answer = (_: Response): void => {};
  stubFetch(() => new Promise<Response>((resolve) => (answer = resolve)));
  const read = list();
  await vi.waitFor(() => expect(answer.length).toBe(1));
  forgetCatalogs(() => true);
  answer(listed(summary("Harbour")));
  await read;
  expect(namesFor("alice")).toBeNull();
  expect(written()).not.toContain("Harbour");
});

it("forgets the names on a refusal, and holds them while the server fails", async () => {
  stubFetch(() => listed(summary("Harbour")));
  await list();
  stubFetch(() => apiError(500, "internal"));
  await list();
  expect(namesFor("alice")).toEqual(["Harbour"]);
  stubFetch(() => apiError(403, "project_forbidden"));
  await list();
  expect(namesFor("alice")).toBeNull();
  expect(written()).not.toContain("Harbour");
});
