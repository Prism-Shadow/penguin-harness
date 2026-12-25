// @vitest-environment jsdom
/**
 * What a conversation without messages shows (chat/empty-desk.tsx).
 *
 * - Given an employee's desk, when it has no messages, then it says who sits there, and lists the
 *   first of the tickets they have open: not somebody else's, not a finished one. One of them opens.
 * - Given the tickets can't be read, then the desk still says whose it is.
 * - Given the employees aren't there yet, then nothing stands in their place; given that they can't
 *   be read, no organization is open to read them of, or a conversation of no organization, then the
 *   brand does.
 */
import { afterEach, expect, it, vi } from "vitest";
import { createElement as h } from "react";
import { MemoryRouter } from "react-router";
import type { SessionInfo } from "@prismshadow/penguin-server/api";
import { EmptyChat } from "@prismshadow/penguin-library-session/web/chat/empty-desk";
import { CompanyContext, S } from "@prismshadow/penguin-web/internal";
import type { CompanyContextValue } from "@prismshadow/penguin-web/internal";
import { click, mount, unmountAll, waitFor } from "@prismshadow/penguin-web/test-helpers/dom";
import { apiError, json, stubFetch } from "@prismshadow/penguin-web/test-helpers/fetch";

afterEach(unmountAll);

const DESK = { sessionId: "desk-ada", orgId: "harbour" } as unknown as SessionInfo;
const openTicket = vi.fn();
const company = (over: object = {}) =>
  ({
    currentOrg: { projectId: "p", orgId: "harbour", name: "Harbour" },
    currentOrgKey: "p/harbour",
    lastOrgKey: "p/harbour",
    workMode: "company",
    orgChart: {
      employees: [
        {
          agentId: "ada",
          name: "Ada",
          title: "Tide tables",
          duties: "Keeps the tables",
          desk: { sessionId: "desk-ada" },
        },
      ],
    },
    orgChartError: null,
    versions: { tickets: 0 },
    openTicket,
    ...over,
  }) as unknown as CompanyContextValue;

const ticket = (n: number, over: object = {}) => ({
  ticketId: `t${n}`,
  title: `Ticket ${n}`,
  owner: "agent:ada",
  status: "in_progress",
  ...over,
});

const show = (value: CompanyContextValue, session: SessionInfo) =>
  mount(h(MemoryRouter, null, h(CompanyContext.Provider, { value }, h(EmptyChat, { session }))));

it("says who sits at the desk and what they have open", async () => {
  stubFetch(() =>
    json({
      columns: {
        proposed: [ticket(6), ticket(7)],
        in_progress: [ticket(1), ticket(3, { owner: "agent:bob" })],
        review: [ticket(4), ticket(5, { blocked: "waits" })],
        done: [ticket(2)],
        rejected: [],
      },
      invalidFiles: [],
    }),
  );
  const { container } = await show(company(), DESK);
  await waitFor(() => container.textContent!.includes("Ticket 1"));
  const text = container.textContent!;
  for (const word of ["Ada", "Tide tables", "Keeps the tables", "Ticket 4", "Ticket 5"])
    expect(text).toContain(word);
  for (const word of ["Ticket 2", "Ticket 3", "Ticket 6"]) expect(text).not.toContain(word);
  expect(text).toContain(S.company.tickets.blocked);
  expect(text).toContain(S.company.sessionList.moreTickets(2));

  await click(container.querySelector("button[data-slot=item]")!);
  expect(openTicket).toHaveBeenCalledWith("p", "harbour", "t1");
});

it("says whose desk it is without the tickets", async () => {
  stubFetch(() => apiError(500, "internal"));
  const { container } = await show(company(), DESK);
  await waitFor(() => container.textContent!.includes("Ada"));
  expect(container.querySelector("button[data-slot=item]")).toBeNull();
});

it("waits for the employees, and shows the brand where there are none", async () => {
  stubFetch();
  expect((await show(company({ orgChart: null }), DESK)).container.textContent).toBe("");
  const failed = company({ orgChart: null, orgChartError: "failed" });
  expect((await show(failed, DESK)).container.textContent).not.toBe("");
  const none = { currentOrg: null, currentOrgKey: null, lastOrgKey: null, orgChart: null };
  expect((await show(company(none), DESK)).container.textContent).not.toBe("");
  const own = { sessionId: "s1" } as unknown as SessionInfo;
  const { container } = await show(company({ currentOrg: null, orgChart: null }), own);
  expect(container.textContent).not.toBe("");
  expect(container.textContent).not.toContain("Ada");
});
