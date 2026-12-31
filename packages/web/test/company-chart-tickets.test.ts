// @vitest-environment jsdom
/**
 * The org chart while its ticket list is slow (library/organization/src/web/company/org-chart-page.tsx).
 *
 * - Given a ticket list that does not answer, then the people stand on the page after a second.
 * - When the list answers later, then the person's box has the ticket they work on.
 */
import { afterAll, afterEach, beforeAll, expect, it, vi } from "vitest";
import { createElement as h } from "react";
import { CompanyProvider } from "@prismshadow/penguin-library-organization/web/company/company-state";
import { OrgChartPage } from "@prismshadow/penguin-library-organization/web/company/org-chart-page";
import { OrgContext } from "@prismshadow/penguin-library-organization/web/company/org-layout";
import { setActiveStrings, zh } from "../src/lib/strings";
import { en } from "../src/lib/strings-en";
import { ThemeProvider } from "../src/state/theme";
import "./helpers/kit-beside";
import { PROJECT_ID, agentServer, mountAgentApp } from "./helpers/agent-app";
import { run, unmountAll, waitFor, waitForMotion } from "./helpers/dom";
import { json } from "./helpers/fetch";

beforeAll(() => setActiveStrings(en));
afterAll(() => setActiveStrings(zh));
afterEach(async () => {
  await unmountAll();
  localStorage.clear();
});

const TICKETS = `/api/projects/${PROJECT_ID}/organizations/acme/tickets`;
const person = () => document.querySelector('[data-org-person="acme_dev"]');

it("shows the people without a ticket list that hangs, and the ticket when it comes", async () => {
  agentServer(undefined, {
    organizations: [
      {
        orgId: "acme",
        name: "Acme",
        employees: [
          { agentId: "acme_ceo", title: "CEO" },
          { agentId: "acme_dev", title: "Developer" },
        ],
      },
    ],
  });
  const answered = fetch;
  let asked = 0;
  let answer: (response: Response) => void = () => {};
  const list = new Promise<Response>((resolve) => (answer = resolve));
  vi.stubGlobal("fetch", (input: string | URL, init?: RequestInit) => {
    if (new URL(String(input), "http://localhost").pathname !== TICKETS)
      return answered(input, init);
    asked += 1;
    return list.then((response) => response.clone());
  });
  await mountAgentApp(
    h(
      ThemeProvider,
      null,
      h(
        CompanyProvider,
        null,
        h(
          OrgContext.Provider,
          { value: { projectId: PROJECT_ID, orgId: "acme", org: null } },
          h(OrgChartPage),
        ),
      ),
    ),
    { route: "/list", at: "/list" },
  );
  await waitFor(() => asked > 0);
  expect(person()).toBeNull();
  await waitForMotion(() => person() !== null, 5000);
  expect(person()!.textContent).toContain("Developer");

  const ticket = { ticketId: "t1", title: "Write the guide", owner: "agent:acme_dev" };
  await run(() => answer(json({ columns: { in_progress: [ticket] } })));
  await waitFor(() => person()!.textContent!.includes("Write the guide"));
});
