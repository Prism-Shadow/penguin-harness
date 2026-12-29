// @vitest-environment jsdom
/**
 * A ticket's detail dialog (library/organization/src/web/company/ticket-dialog.tsx): one Edit opens all its
 * fields and texts in place, under the settings commit model, against a fake of the ticket routes.
 *
 * - Save waits for an edit and writes it at once, with no second question.
 * - What an employee writes while the form is open is not written over: only the edit is sent.
 * - What is typed while the form saves stays in it, open and unsaved; so do words typed while the
 *   ticket is being marked blocked.
 * - An emptied title is named under it when Save is pressed, and nothing is sent.
 * - Leaving with unsaved edits asks first — its Cancel, and the dialog's close —
 *   "keep editing" keeps the text; an untouched form closes without a question.
 * - Escape leaves the form first, and the ticket only on the next press.
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createElement as h, useEffect } from "react";
import { MemoryRouter } from "react-router";
import type { OrgTicketDetail } from "@prismshadow/penguin-server/api";
import { setActiveStrings, zh } from "../src/lib/strings";
import { en } from "../src/lib/strings-en";
import { UnsavedPrompt } from "../src/lib/unsaved/unsaved-prompt";
import { TicketDialogHost } from "@prismshadow/penguin-library-organization/web/company/ticket-dialog";
import { AuthProvider } from "../src/state/auth";
import {
  CompanyProvider,
  useCompany,
} from "@prismshadow/penguin-library-organization/web/company/company-state";
import { ProjectProvider } from "../src/state/project";
import { ThemeProvider } from "../src/state/theme";
import "./helpers/kit-beside";
import { ADMIN_ME } from "./helpers/admin-settings";
import { topDialog } from "./helpers/agent-app";
import { PROJECT } from "./helpers/project-settings";
import { apiError, json, stubFetch, type FakeFetch } from "./helpers/fetch";

import {
  button,
  click,
  dialogs,
  field,
  hasButton,
  mount,
  pressEscape,
  run,
  settle,
  type,
  unmountAll,
  waitFor,
} from "./helpers/dom";

const TICKET: OrgTicketDetail = {
  ticketId: "T-1",
  title: "Write the install guide",
  status: "in_progress",
  owner: "agent:writer",
  notify: [],
  priority: "P1",
  sessions: [],
  running: false,
  cost: 0,
  goal: "Ship the guide",
  acceptanceCriteria: "",
  progress: [],
  result: "",
  history: [],
  body: "",
  children: [],
  rolledUpCost: 0,
  sessionItems: [],
};

const ORG = "/api/projects/p1/organizations/acme";

let ticket: OrgTicketDetail;

/** The ticket's routes: GET reads it, PUT merges the update into it and answers it. */
function ticketServer(): FakeFetch {
  ticket = { ...TICKET };
  return stubFetch((req) => {
    if (req.path === "/api/me") return json(ADMIN_ME);
    if (req.path === "/api/projects") return json({ projects: [PROJECT] });
    if (req.path === "/api/projects/p1/agents") return json({ agents: [] });
    if (req.path === `${ORG}/tickets/T-1` && req.method === "PUT") {
      ticket = { ...ticket, ...(req.body as Partial<OrgTicketDetail>) };
      return json(ticket);
    }
    if (req.path === `${ORG}/tickets/T-1/block`) {
      ticket = { ...ticket, blocked: (req.body as { reason: string }).reason };
      return json(ticket);
    }
    if (req.path === `${ORG}/tickets/T-1`) return json(ticket);
    if (req.path === `${ORG}/tickets`) {
      return json({
        columns: { proposed: [], in_progress: [ticket], review: [], done: [], rejected: [] },
        invalidFiles: [],
      });
    }
    if (req.path === `${ORG}/chart`) {
      return json({
        ceoAgentId: "writer",
        employees: [
          {
            agentId: "writer",
            name: "Writer",
            title: "Docs engineer",
            reportsTo: null,
            workspace: ".",
            state: "idle",
            spend: { own: 0, cumulative: 0 },
          },
        ],
      });
    }
    return apiError(404, "not_found");
  });
}

/** What the server says when a ticket was written elsewhere. */
let writtenElsewhere: () => void;

/** Opens the ticket the way every company surface does: by naming it in the shell state. */
function OpenTicket() {
  const company = useCompany();
  writtenElsewhere = company.ticketsChanged;
  useEffect(() => {
    company.openTicket("p1", "acme", "T-1");
    // Once, on mount.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return null;
}

async function openTicket() {
  const network = ticketServer();
  await mount(
    h(
      MemoryRouter,
      null,
      h(
        ThemeProvider,
        null,
        h(
          AuthProvider,
          null,
          h(
            ProjectProvider,
            null,
            h(CompanyProvider, null, h(OpenTicket), h(TicketDialogHost), h(UnsavedPrompt)),
          ),
        ),
      ),
    ),
  );
  await waitFor(() => document.body.textContent?.includes("Ship the guide") === true);
  return network;
}

const edit = () => click(button(en.common.edit));
const promptOpen = () => hasButton(en.common.discard);

/** Holds every write until the answer is let go. */
function holdWrites(): () => void {
  let answer = () => {};
  const held = new Promise<void>((resolve) => (answer = resolve));
  const send = globalThis.fetch;
  vi.stubGlobal("fetch", async (input: string | URL, init?: RequestInit) => {
    if (init?.method === "PUT" || init?.method === "POST") await held;
    return send(input, init);
  });
  return answer;
}

describe("editing a ticket", () => {
  beforeAll(() => setActiveStrings(en));
  afterAll(() => setActiveStrings(zh));
  beforeEach(() => {
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: false,
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    }));
  });
  afterEach(async () => {
    await unmountAll();
  });

  it("writes what changed at once on Save, and nothing else", async () => {
    const network = await openTicket();
    await edit();
    expect(button(en.common.save).disabled).toBe(true);
    await type(field(en.company.tickets.goal), "Ship the guide and the FAQ");
    await click(button(en.common.save));
    await waitFor(() => network.requests.some((r) => r.method === "PUT"));
    expect(dialogs()).toHaveLength(1);
    expect(network.requests.find((r) => r.method === "PUT")!.body).toEqual({
      goal: "Ship the guide and the FAQ",
    });
  });

  it("stays open with what is typed while the form saves, unsaved", async () => {
    const network = await openTicket();
    const answer = holdWrites();
    await edit();
    await type(field(en.company.tickets.ticketTitle), "Write the guide");
    await type(field(en.company.tickets.goal), "Ship the guide and the FAQ");
    await click(button(en.common.save));
    await type(field(en.company.tickets.goal), "Ship the guide, the FAQ and a video");
    await run(answer);
    await waitFor(() => !button(en.common.save).disabled);
    expect(field(en.company.tickets.goal).value).toBe("Ship the guide, the FAQ and a video");

    await click(button(en.common.save));
    await waitFor(() => !hasButton(en.common.save));
    expect(network.requests.filter((r) => r.method === "PUT").map((r) => r.body)).toEqual([
      { title: "Write the guide", goal: "Ship the guide and the FAQ" },
      { goal: "Ship the guide, the FAQ and a video" },
    ]);
  });

  it("keeps what is typed while the ticket is being marked blocked", async () => {
    const network = await openTicket();
    const answer = holdWrites();
    await click(button(en.company.tickets.block));
    await type(field(en.company.tickets.blockedReason), "The paint is late");
    await click(button(en.company.tickets.block));
    await type(field(en.company.tickets.blockedReason), "The paint is late, Friday at best");
    await run(answer);
    await waitFor(() => !button(en.company.tickets.block).disabled);
    expect(field(en.company.tickets.blockedReason).value).toBe("The paint is late, Friday at best");

    await click(button(en.company.tickets.block));
    await waitFor(() => hasButton(en.company.tickets.unblock));
    const sent = network.requests.filter((r) => r.path === `${ORG}/tickets/T-1/block`);
    expect(sent.map((r) => r.body)).toEqual([
      { reason: "The paint is late" },
      { reason: "The paint is late, Friday at best" },
    ]);
  });

  it("sends a value typed back to what it was while the form saved", async () => {
    const network = await openTicket();
    const answer = holdWrites();
    await edit();
    await type(field(en.company.tickets.goal), "Ship the guide and the FAQ");
    await click(button(en.common.save));
    await type(field(en.company.tickets.goal), "Ship the guide");
    await run(answer);
    await waitFor(() => !button(en.common.save).disabled);
    await click(button(en.common.save));
    await waitFor(() => !hasButton(en.common.save));
    expect(network.requests.filter((r) => r.method === "PUT").map((r) => r.body)).toEqual([
      { goal: "Ship the guide and the FAQ" },
      { goal: "Ship the guide" },
    ]);
  });

  it("sends only the edit when an employee wrote the result meanwhile", async () => {
    const network = await openTicket();
    await edit();
    await type(field(en.company.tickets.goal), "Ship the guide and the FAQ");
    ticket = { ...ticket, result: "The guide is in docs/install.md" };
    const reads = () => network.requests.filter((r) => r.path === `${ORG}/tickets/T-1`).length;
    const before = reads();
    await run(writtenElsewhere);
    await waitFor(() => reads() > before);
    await settle();
    await click(button(en.common.save));
    await waitFor(() => network.requests.some((r) => r.method === "PUT"));
    expect(network.requests.find((r) => r.method === "PUT")!.body).toEqual({
      goal: "Ship the guide and the FAQ",
    });
    expect(ticket.result).toBe("The guide is in docs/install.md");
  });

  it("names an emptied title on Save, and sends nothing", async () => {
    const network = await openTicket();
    await edit();
    await type(field(en.company.tickets.ticketTitle), " ");
    expect(document.body.textContent).not.toContain(en.company.tickets.titleMissing);
    await click(button(en.common.save));
    expect(document.body.textContent).toContain(en.company.tickets.titleMissing);
    expect(field(en.company.tickets.ticketTitle).getAttribute("aria-invalid")).toBe("true");
    expect(network.requests.filter((r) => r.method !== "GET")).toEqual([]);
  });

  it("asks before Cancel or the dialog's close drop an edit", async () => {
    await openTicket();
    await edit();
    await type(field(en.company.tickets.goal), "Ship the guide and the FAQ");
    await click(button(en.common.cancel));
    expect(promptOpen()).toBe(true);
    await click(button(en.common.keepEditing));
    expect(field(en.company.tickets.goal).value).toBe("Ship the guide and the FAQ");

    // The kit's dialog hears Esc where a key pressed inside it lands.
    topDialog().dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    await waitFor(promptOpen);
    expect(promptOpen()).toBe(true);
    await click(button(en.common.discard));
    // Escape left the form; the ticket is still there, as it was.
    expect(dialogs()).toHaveLength(1);
    expect(hasButton(en.common.save)).toBe(false);
    expect(document.body.textContent).toContain("Ship the guide");
    await pressEscape();
    await waitFor(() => dialogs().length === 0);
    expect(dialogs()).toEqual([]);
  });

  it("Escape in an untouched form closes the form alone", async () => {
    await openTicket();
    await edit();
    await pressEscape();
    expect(promptOpen()).toBe(false);
    expect(hasButton(en.common.save)).toBe(false);
    expect(dialogs()).toHaveLength(1);
  });

  it("closes an untouched form without a question", async () => {
    await openTicket();
    await edit();
    await click(button(en.common.cancel));
    expect(promptOpen()).toBe(false);
    expect(hasButton(en.common.save)).toBe(false);
  });
});
