// @vitest-environment jsdom
/**
 * The budget in the form of a new company (library/organization/src/web/company/org-dialogs.tsx)
 * while the reader's currency changes under it, as it does when the system's language changes.
 *
 * - Given 1400 typed in ¥, when the currency becomes $ and Create is pressed, then the company gets
 *   the $200 that were typed, and the kept draft still says ¥.
 */
import { afterAll, afterEach, beforeAll, expect, it, vi } from "vitest";
import { createElement as h, Fragment } from "react";
import { CompanyProvider } from "@prismshadow/penguin-library-organization/web/company/company-state";
import { CreateOrganizationDialog } from "@prismshadow/penguin-library-organization/web/company/org-dialogs";
import { setActiveStrings, zh } from "../src/lib/strings";
import { en } from "../src/lib/strings-en";
import { ThemeProvider, useTheme, type CurrencyPref } from "../src/state/theme";
import { PROJECT_ID, agentServer, buttonIn, mountAgentApp, topDialog } from "./helpers/agent-app";
import { click, field, run, type, unmountAll, waitFor } from "./helpers/dom";

let chooseCurrency: (currency: CurrencyPref) => void;
function Currency() {
  chooseCurrency = useTheme().setCurrency;
  return null;
}

beforeAll(() => setActiveStrings(en));
afterAll(() => setActiveStrings(zh));
afterEach(async () => {
  await unmountAll();
  localStorage.clear();
});

it("keeps the money that was typed", async () => {
  const server = agentServer();
  const onCreated = vi.fn();
  localStorage.setItem("penguin.currency", "CNY");
  const form = h(CreateOrganizationDialog, { open: true, onClose: () => {}, onCreated });
  await mountAgentApp(
    h(ThemeProvider, null, h(CompanyProvider, null, h(Fragment, null, h(Currency), form))),
    { route: "/list", at: "/list" },
  );
  await waitFor(() => field(en.company.ceoBudget).value === "700");
  await type(field(en.company.orgId), "zeta");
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
