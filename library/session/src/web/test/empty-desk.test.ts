// @vitest-environment jsdom
/**
 * What a conversation without messages shows (chat/empty-desk.tsx).
 *
 * - Given an employee's desk, when it has no messages, then it says who sits there, and lists the
 *   first of the tickets they have open: not somebody else's, not a finished one. One of them opens.
 */
import { afterEach, expect, it, vi } from "vitest";
import { createElement as h } from "react";
import { MemoryRouter } from "react-router";
import type { SessionInfo } from "@prismshadow/penguin-server/api";
import { EmptyChat } from "@prismshadow/penguin-library-session/web/chat/empty-desk";
import { CompanyContext, S } from "@prismshadow/penguin-web/internal";
import type { CompanyContextValue } from "@prismshadow/penguin-web/internal";
import { click, mount, unmountAll, waitFor } from "@prismshadow/penguin-web/test-helpers/dom";
import { json, stubFetch } from "@prismshadow/penguin-web/test-helpers/fetch";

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
