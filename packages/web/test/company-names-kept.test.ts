// @vitest-environment jsdom
/**
 * The companies' names this browser keeps (library/organization/src/web/company/company-state.tsx
 * `organizationNames`): only names and states, for the account that saw them; nothing after a sign-out,
 * and a refusal forgets them, while a server that fails takes none.
 */
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import type { OrganizationSummary } from "@prismshadow/penguin-server/api";
import {
  createCompanyStore,
  organizationNames,
} from "@prismshadow/penguin-library-organization/web/company/company-state";
import { catalogScope, forgetCatalogs } from "../src/lib/catalog-storage";
import { resetReadStores } from "../src/lib/read-store";
import { setActiveStrings, zh } from "../src/lib/strings";
import { en } from "../src/lib/strings-en";
import { PROJECT_ID } from "./helpers/agent-app";
import { unmountAll } from "./helpers/dom";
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
