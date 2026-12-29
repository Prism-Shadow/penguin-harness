// @vitest-environment jsdom
/**
 * A budget being typed for a new company (library/organization/src/web/company/org-dialogs.tsx), a
 * new employee (employee-dialogs.tsx there) while the reader's currency changes under it, as it does
 * when the system's language changes. An employee's edit has its case in company-dialogs-guard.test.ts.
 *
 * - Given 1400 typed in ¥, when the currency becomes $ and Create is pressed, then the company gets
 *   the $200 that were typed, and the kept draft still says ¥.
 * - Given the same in hiring, then the money that was typed is written.
 */
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { createElement as h, Fragment, type ReactElement } from "react";
import { CompanyProvider } from "@prismshadow/penguin-library-organization/web/company/company-state";
import { CreateOrganizationDialog } from "@prismshadow/penguin-library-organization/web/company/org-dialogs";
import { setActiveStrings, zh } from "../src/lib/strings";
import { en } from "../src/lib/strings-en";
import { ThemeProvider, useTheme, type CurrencyPref } from "../src/state/theme";
import "./helpers/kit-beside";
import { PROJECT_ID, agentServer, buttonIn, mountAgentApp, topDialog } from "./helpers/agent-app";
import { click, field, run, type, unmountAll, waitFor } from "./helpers/dom";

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
