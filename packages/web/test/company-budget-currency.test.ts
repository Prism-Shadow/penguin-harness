// @vitest-environment jsdom
/**
 * A budget being typed for a new company (library/organization/src/web/company/org-dialogs.tsx), a
 * new employee or an employee (employee-dialogs.tsx there) while the reader's currency changes
 * under it, as it does when the system's language changes.
 *
 * - Given 1400 typed in ¥, when the currency becomes $ and Create is pressed, then the company gets
 *   the $200 that were typed, and the kept draft still says ¥.
 * - Given the same in hiring and in an employee's budget, then the money that was typed is written.
 */
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { createElement as h, Fragment, type ReactElement } from "react";
import { CompanyProvider } from "@prismshadow/penguin-library-organization/web/company/company-state";
import {
  EmployeeEditDialog,
  HireDialog,
} from "@prismshadow/penguin-library-organization/web/company/employee-dialogs";
import type { OrgEmployeeItem } from "@prismshadow/penguin-server/api";
import { CreateOrganizationDialog } from "@prismshadow/penguin-library-organization/web/company/org-dialogs";
import { setActiveStrings, zh } from "../src/lib/strings";
import { en } from "../src/lib/strings-en";
import { ThemeProvider, useTheme, type CurrencyPref } from "../src/state/theme";
import { PROJECT_ID, agentServer, buttonIn, mountAgentApp, topDialog } from "./helpers/agent-app";
import { button, click, field, mount, run, type, unmountAll, waitFor } from "./helpers/dom";
import { json, stubFetch } from "./helpers/fetch";

let chooseCurrency: (currency: CurrencyPref) => void;
function Currency() {
  chooseCurrency = useTheme().setCurrency;
  return null;
}

const inApp = (form: ReactElement) =>
  mountAgentApp(
    h(ThemeProvider, null, h(CompanyProvider, null, h(Fragment, null, h(Currency), form))),
    { route: "/list", at: "/list" },
  );

const CEO: OrgEmployeeItem = {
  agentId: "acme_ceo",
  name: "Ceo",
  title: "CEO",
  reportsTo: null,
  workspace: "ceo",
  budget: 100,
  state: "idle",
  spend: { own: 0, cumulative: 0 },
};

beforeAll(() => setActiveStrings(en));
beforeEach(() => {
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: false,
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
});
afterAll(() => setActiveStrings(zh));
afterEach(async () => {
  await unmountAll();
  localStorage.clear();
});

it("gives a new company the money that was typed", async () => {
  const server = agentServer();
  const onCreated = vi.fn();
  localStorage.setItem("penguin.currency", "CNY");
  const form = h(CreateOrganizationDialog, { open: true, onClose: () => {}, onCreated });
  await inApp(form);
  await waitFor(() => field(en.company.ceoBudget).value === "700");
  await type(field(en.company.displayName), "Zeta");
  await type(field(en.company.mission), "Ship the site");
  await type(field(en.company.ceoBudget), "1400");
  await run(() => chooseCurrency("USD"));

  const kept = () =>
    Object.keys(localStorage)
      .filter((key) => key.startsWith("penguin.orgCreateDraft."))
      .map((key) => JSON.parse(localStorage.getItem(key)!));
  expect(kept()).toEqual([expect.objectContaining({ ceoBudget: "1400", currency: "CNY" })]);

  await click(buttonIn(topDialog(), en.common.create));
  await waitFor(() => onCreated.mock.calls.length === 1);
  const [sent] = server.writes(`/api/projects/${PROJECT_ID}/organizations`);
  expect(sent!.body).toMatchObject({ ceoBudget: 200 });
});

it("hires with the money that was typed", async () => {
  const server = agentServer(undefined, {
    organizations: [
      { orgId: "acme", name: "Acme", employees: [{ agentId: "acme_ceo", title: "CEO" }] },
    ],
  });
  const onHired = vi.fn();
  localStorage.setItem("penguin.currency", "CNY");
  await inApp(
    h(HireDialog, {
      open: true,
      projectId: PROJECT_ID,
      orgId: "acme",
      manager: CEO,
      employees: [CEO],
      onClose: () => {},
      onHired,
    }),
  );
  await waitFor(() => document.body.textContent!.includes(en.company.chart.hireNew));
  // The new-Agent half, which the dialog may already be on.
  await click(
    [...document.querySelectorAll('[role="radio"]')].find(
      (option) => option.textContent?.trim() === en.company.chart.hireNew,
    )!,
  );
  await type(field(en.company.chart.agentId), "writer");
  await type(field(en.company.chart.employeeTitle), "Docs engineer");
  await type(field(en.company.chart.budget), "700");
  await run(() => chooseCurrency("USD"));
  await click(buttonIn(topDialog(), en.company.chart.hire));
  await waitFor(() => onHired.mock.calls.length === 1);
  const [sent] = server.writes(`/api/projects/${PROJECT_ID}/organizations/acme/employees`);
  expect(sent!.body).toMatchObject({ budget: 100 });
});

it("writes an employee's budget as the money that was typed", async () => {
  const net = stubFetch(() => json(CEO));
  const onSaved = vi.fn();
  localStorage.setItem("penguin.currency", "CNY");
  await mount(
    h(
      ThemeProvider,
      null,
      h(Currency),
      h(EmployeeEditDialog, {
        edit: "budget",
        projectId: "p1",
        orgId: "acme",
        employee: CEO,
        employees: [CEO],
        onClose: () => {},
        onSaved,
      }),
    ),
  );
  expect(field(en.company.chart.budget).value).toBe("700");
  await type(field(en.company.chart.budget), "1400");
  await run(() => chooseCurrency("USD"));
  await click(button(en.common.save));
  await waitFor(() => onSaved.mock.calls.length === 1);
  expect(net.requests.find((r) => r.method === "PATCH")!.body).toEqual({ budget: 200 });
});
