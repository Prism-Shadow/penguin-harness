// @vitest-environment jsdom
/**
 * The company mode's form dialogs under the settings commit model: the organization's settings
 * (library/organization/src/web/company/org-dialogs.tsx), an employee's edit (library/organization/src/web/company/employee-dialogs.tsx)
 * and a channel's rename (library/organization/src/web/company/channel-dialogs.tsx).
 *
 * - Save waits until a field differs from what is stored, never for the form to be right:
 *   pressed with a required field emptied or a value malformed, it says what to type under that
 *   field and writes nothing (the kit's Forms pattern); after that the field is rechecked as it
 *   changes.
 * - Closing with edits asks first: "keep editing" keeps the dialog and the typing, "discard"
 *   closes it; an untouched dialog closes at once.
 * - Pausing the organization writes at once, alone, and the typed fields beside it keep their
 *   edits.
 * - An employee's edit is written by its Save, with no second question; so is a calendar
 *   event (library/organization/src/web/company/calendar-event-dialog.tsx).
 * - A desk renewal is valid untouched — a plain renewal, writing no workspace — and asks before
 *   Esc drops a changed workspace. Once it has renewed, nothing is left unsaved by the time the
 *   page is told, so the page's move to the new desk session is not held by the leave guard.
 * - A new ticket (library/organization/src/web/company/create-ticket-dialog.tsx) checks its title and its slug's
 *   rule when Create is pressed (always pressable), each problem said under its field.
 * - Rejecting a ticket closes once the server has the reason: until then nothing can be pressed, and
 *   a refused one keeps the reason and says which ticket.
 * - Hire is always pressable: on an empty form it asks for the name and hires nothing. A new
 *   employee takes only a name: the id is made from it, and the rest stands under Details. A thinking level picked there is written to the new
 *   Agent; when that fails, the hire stands. A hire that got no answer is looked for on the chart
 *   before the next press sends another one, also when the form was closed meanwhile and opened again
 *   with what was typed. A hire writes at once; a new Agent whose picked plugin
 *   runs a stdio MCP server asks first, showing the command it runs on this server, and the
 *   question's own Hire hires. Every Agent of the Project but the system Agent can be hired as it is.
 * - An employee's edit sends only the fields that changed, a budget only when it is one, and Esc
 *   asks before a typed name is dropped. It writes the money that was typed, whatever currency the
 *   reader changes to meanwhile.
 * - Restore default on an employee's picture asks first, since it deletes the picture: cancelled,
 *   nothing is written and the dialog stays; confirmed, the picture is removed.
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement as h, Fragment, type ReactElement } from "react";

import { MemoryRouter } from "react-router";
import { toast, hasUnsaved } from "@prismshadow/penguin-kit";
import type {
  OrgCalendarItem,
  OrgEmployeeItem,
  OrganizationSettings,
} from "@prismshadow/penguin-server/api";
import { setActiveStrings, zh } from "../src/lib/strings";
import { en } from "../src/lib/strings-en";
import { UnsavedPrompt } from "../src/lib/unsaved/unsaved-prompt";
import { OrganizationSettingsDialog } from "@prismshadow/penguin-library-organization/web/company/org-dialogs";
import {
  DeskRenewDialog,
  EmployeeEditDialog,
  HireDialog,
} from "@prismshadow/penguin-library-organization/web/company/employee-dialogs";
import { ChannelTextDialog } from "@prismshadow/penguin-library-organization/web/company/channel-dialogs";
import { CalendarEventDialog } from "@prismshadow/penguin-library-organization/web/company/calendar-event-dialog";
import { CreateTicketDialog } from "@prismshadow/penguin-library-organization/web/company/create-ticket-dialog";
import { RejectTicketDialog } from "@prismshadow/penguin-library-organization/web/company/ticket-dialog";
import { ThemeProvider, useTheme, type CurrencyPref } from "../src/state/theme";
import { AuthProvider } from "../src/state/auth";
import { CompanyProvider } from "@prismshadow/penguin-library-organization/web/company/company-state";
import { ProjectProvider } from "../src/state/project";
import { whenOf } from "../src/lib/schedule-when";
import { LocaleProvider } from "../src/state/locale";
import { SessionsProvider } from "../src/state/sessions";
import "./helpers/kit-beside";
import { ApiError } from "../src/api/client";
import { ADMIN_ME } from "./helpers/admin-settings";
import { buttonIn, topDialog } from "./helpers/agent-app";
import { PROJECT } from "./helpers/project-settings";
import { apiError, json, stubFetch, type FakeFetch } from "./helpers/fetch";

import {
  button,
  click,
  field,
  hasButton,
  mount,
  run,
  type,
  unmountAll,
  waitFor,
} from "./helpers/dom";

const promptOpen = () => hasButton(en.common.discard);

const SETTINGS: OrganizationSettings = {
  name: "Acme",
  mission: "Ship the docs",
  status: "active",
  timezone: "Asia/Shanghai",
  approvalMode: "allow-all",
  mentionChainLimit: 3,
  budgetWarnRatio: 0.8,
  budgetPauseRatio: 1,
  createdBy: "admin",
};

/** The organization's routes: GET reads the settings, PATCH merges into them and answers them. */
function organizationServer(): FakeFetch {
  let settings = { ...SETTINGS };
  return stubFetch((req) => {
    if (req.path === "/api/projects/p1/organizations/acme" && req.method === "GET") {
      return json({ settings });
    }
    if (req.path === "/api/projects/p1/organizations/acme" && req.method === "PATCH") {
      settings = { ...settings, ...(req.body as Partial<OrganizationSettings>) };
      return json(settings);
    }
    if (req.path === "/api/projects/p1/models") return json({ providers: {}, models: [] });
    // The shell around the dialog: the workspace picker reads the conversations' recent folders.
    if (req.path === "/api/me") return json(ADMIN_ME);
    if (req.path === "/api/projects") return json({ projects: [PROJECT] });
    if (req.path === "/api/projects/p1/agents") return json({ agents: [] });
    return apiError(404, "not_found");
  });
}

describe("the organization settings dialog", () => {
  beforeAll(() => setActiveStrings(en));
  afterAll(() => setActiveStrings(zh));
  beforeEach(() => {
    // The conversations' live stream, which jsdom does not have; nothing here listens to it.
    vi.stubGlobal(
      "EventSource",
      class {
        addEventListener() {}
        removeEventListener() {}
        close() {}
      },
    );
  });
  afterEach(async () => {
    await unmountAll();
  });

  async function openSettings() {
    const network = organizationServer();
    const onClose = vi.fn();
    await mount(
      h(
        AuthProvider,
        null,
        h(
          ProjectProvider,
          null,
          h(
            SessionsProvider,
            null,
            h(OrganizationSettingsDialog, {
              open: true,
              projectId: "p1",
              orgId: "acme",
              onClose,
              onChanged: () => {},
            }),
            h(UnsavedPrompt),
          ),
        ),
      ),
    );
    await waitFor(() => field(en.company.displayName).value === "Acme");
    return { network, onClose };
  }

  it("waits for a change before Save goes live, and names an emptied name on Save", async () => {
    const { network } = await openSettings();
    expect(button(en.common.save).disabled).toBe(true);
    await type(field(en.company.mission), "Ship the docs and the site");
    expect(button(en.common.save).disabled).toBe(false);
    await type(field(en.company.displayName), "  ");
    expect(button(en.common.save).disabled).toBe(false);
    expect(document.body.textContent).not.toContain(en.company.nameRequired);
    await click(button(en.common.save));
    expect(document.body.textContent).toContain(en.company.nameRequired);
    expect(network.requests.filter((r) => r.method === "PATCH")).toEqual([]);
    await type(field(en.company.displayName), "Acme");
    expect(document.body.textContent).not.toContain(en.company.nameRequired);
  });

  /** Esc as a keyboard sends it: from the focused field, which is where the kit dialog hears it. */
  async function escapeFrom(target: Element) {
    await act(async () => {
      target.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });
    await waitFor(() => true);
  }

  it("asks before Esc drops the typing, and closes an untouched dialog at once", async () => {
    const { onClose } = await openSettings();
    await type(field(en.company.mission), "Ship the docs and the site");
    await escapeFrom(field(en.company.mission));
    expect(promptOpen()).toBe(true);
    await click(button(en.common.keepEditing));
    expect(field(en.company.mission).value).toBe("Ship the docs and the site");

    await type(field(en.company.mission), "Ship the docs");
    await escapeFrom(field(en.company.mission));
    expect(promptOpen()).toBe(false);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("pauses at once, alone, and keeps the mission being typed", async () => {
    const { network } = await openSettings();
    await type(field(en.company.mission), "Ship the docs and the site");
    await click(button(en.company.pause));
    await waitFor(() => hasButton(en.company.resume));
    expect(network.requests.find((r) => r.method === "PATCH")!.body).toEqual({ status: "paused" });
    expect(field(en.company.mission).value).toBe("Ship the docs and the site");
    expect(button(en.common.save).disabled).toBe(false);
  });
});

const EMPLOYEE: OrgEmployeeItem = {
  agentId: "writer",
  name: "Writer",
  title: "Docs engineer",
  reportsTo: "ceo",
  workspace: "docs",
  budget: 50,
  state: "idle",
  spend: { own: 0, cumulative: 0 },
};

describe("a channel's rename", () => {
  beforeAll(() => setActiveStrings(en));
  afterAll(() => setActiveStrings(zh));
  afterEach(async () => {
    await unmountAll();
  });

  it("waits for a new name, names an empty one on Save, and asks before Esc drops it", async () => {
    const onClose = vi.fn();
    const onSubmit = vi.fn(async () => {});
    await mount(
      h(
        Fragment,
        null,
        h(ChannelTextDialog, {
          open: true,
          title: en.company.channels.rename,
          label: en.company.channels.nameField,
          initial: "general",
          required: true,
          onClose,
          onSubmit,
        }),
        h(UnsavedPrompt),
      ),
    );
    expect(button(en.common.save).disabled).toBe(true);
    await type(field(en.company.channels.nameField), "");
    await click(button(en.common.save));
    expect(document.body.textContent).toContain(en.company.channels.nameRequired);
    expect(onSubmit).not.toHaveBeenCalled();
    await type(field(en.company.channels.nameField), "announcements");
    expect(document.body.textContent).not.toContain(en.company.channels.nameRequired);
    expect(button(en.common.save).disabled).toBe(false);
    // The kit's dialog hears Esc where a key pressed inside it lands.
    topDialog().dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    await waitFor(promptOpen);
    expect(promptOpen()).toBe(true);
    await click(button(en.common.keepEditing));
    await click(button(en.common.save));
    await waitFor(() => onSubmit.mock.calls.length === 1);
    expect(onSubmit).toHaveBeenCalledWith("announcements");
  });
});

/** Picks an option of the kit Select with this name, as a mouse does: a press, then its click. */
async function choose(select: string, option: string): Promise<void> {
  const box = [...document.querySelectorAll<HTMLElement>('[role="combobox"]')].find(
    (el) =>
      el.getAttribute("aria-label") === select ||
      document.querySelector(`label[for="${el.id}"]`)?.textContent?.trim() === select,
  );
  await click(box!);
  const named = () =>
    [...document.querySelectorAll<HTMLElement>('[role="option"]')].find(
      (o) => o.textContent?.trim() === option,
    );
  await waitFor(() => named() !== undefined);
  await run(() => named()!.dispatchEvent(new Event("pointerdown", { bubbles: true })));
  await click(named()!);
}

describe("the calendar event dialog", () => {
  beforeAll(() => setActiveStrings(en));
  afterAll(() => setActiveStrings(zh));
  afterEach(async () => {
    await unmountAll();
  });

  const { when: words } = en.schedule;
  const open = async (over: Partial<Parameters<typeof CalendarEventDialog>[0]>) => {
    const onSave = vi.fn(async () => true);
    await mount(
      h(
        LocaleProvider,
        null,
        h(CalendarEventDialog, {
          opening: {
            editing: null,
            agentId: "writer",
            name: "",
            title: "",
            prompt: "",
            enabled: true,
            when: { startAt: "2099-10-12T09:00", period: "", days: [], endAt: "" },
          },
          event: undefined,
          employees: [EMPLOYEE],
          daysKnown: true,
          busy: false,
          onClose: () => {},
          onSave,
          onDelete: () => {},
          onOpenDesk: () => {},
          ...over,
        }),
        h(UnsavedPrompt),
      ),
    );
    return onSave;
  };

  it("checks the name, the prompt and the period on Create, writes the event once they pass, and asks before Esc drops it", async () => {
    const onSave = await open({});
    // Create is always pressable (the kit's Forms pattern): pressing it says what is missing.
    expect(button(en.common.create).disabled).toBe(false);
    await click(button(en.common.create));
    expect(onSave).not.toHaveBeenCalled();
    expect(document.body.textContent).toContain(en.company.calendar.errTitle);
    expect(document.body.textContent).toContain(en.company.calendar.errPrompt);
    expect(document.activeElement).toBe(field(en.common.name));
    await type(field(en.common.name), "Daily sweep");
    await type(field(en.company.calendar.prompt), "Sweep the inbox.");
    await choose(words.label, words.repeats.every);
    await type(field(words.count), "");
    await click(button(en.common.create));
    expect(onSave).not.toHaveBeenCalled();
    expect(document.body.textContent).toContain(words.problems.period);
    await type(field(words.count), "3");
    expect(document.body.textContent).not.toContain(words.problems.period);

    // The kit's dialog hears Esc where a key pressed inside it lands.
    topDialog().dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    await waitFor(promptOpen);
    expect(promptOpen()).toBe(true);
    await click(button(en.common.keepEditing));
    await click(button(en.common.create));
    expect(onSave).toHaveBeenCalledWith(
      expect.objectContaining({ title: "Daily sweep", prompt: "Sweep the inbox." }),
      expect.objectContaining({ period: "3h" }),
    );
  });

  const WORKDAYS: OrgCalendarItem = {
    agentId: "writer",
    name: "standup",
    title: "Standup",
    prompt: "Say what is next.",
    enabled: true,
    startAt: "2026-10-12T09:00:00+08:00",
    period: "1d",
    days: ["mon", "tue", "wed", "thu", "fri"],
    status: "active",
    paused: false,
  };
  const editing = {
    event: WORKDAYS,
    opening: {
      editing: { agentId: "writer", name: "standup" },
      agentId: "writer",
      name: "standup",
      title: "Standup",
      prompt: "Say what is next.",
      enabled: true,
      when: whenOf(WORKDAYS),
    },
  };

  it("sends the days back as they were when another field is edited", async () => {
    const onSave = await open(editing);
    await type(field(en.common.name), "Morning round");
    await click(button(en.common.save));
    const { startAt, period, days } = WORKDAYS;
    expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ title: "Morning round" }), {
      startAt,
      period,
      days,
    });
  });

  it("takes the days away when the event becomes a daily one", async () => {
    const onSave = await open(editing);
    await choose(words.label, words.repeats.daily);
    await click(button(en.common.save));
    expect(onSave).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ period: "1d", days: [] }),
    );
  });

  it("takes nothing more while it is written: a save that lands closes the form", async () => {
    const isHeld = () => field(en.company.calendar.prompt).closest("[inert]") !== null;
    await open({ busy: false });
    expect(isHeld()).toBe(false);
    await unmountAll();
    await open({ busy: true });
    expect(isHeld()).toBe(true);
  });
});

describe("the new ticket dialog", () => {
  beforeAll(() => setActiveStrings(en));
  afterAll(() => setActiveStrings(zh));
  afterEach(async () => {
    await unmountAll();
  });

  it("checks the title and the slug's rule on Create, and asks before Cancel drops the typing", async () => {
    stubFetch(() => apiError(404, "not_found"));
    const onClose = vi.fn();
    await mount(
      h(
        Fragment,
        null,
        h(CreateTicketDialog, {
          open: true,
          projectId: "p1",
          orgId: "acme",
          employees: [],
          tickets: [],
          onClose,
          onCreated: () => {},
        }),
        h(UnsavedPrompt),
      ),
    );
    expect(button(en.common.create).disabled).toBe(false);
    await click(button(en.common.create));
    expect(document.body.textContent).toContain(en.company.tickets.errTitle);
    await type(field(en.company.tickets.ticketTitle), "Write the FAQ");
    expect(document.body.textContent).not.toContain(en.company.tickets.errTitle);
    expect(document.body.textContent).not.toContain(en.company.tickets.slug);
    await click(button(en.semanticId.details));
    await type(field(en.company.tickets.slug), "Bad Slug");
    expect(document.body.textContent).toContain(en.company.tickets.slugInvalid);

    await click(button(en.common.cancel));
    expect(promptOpen()).toBe(true);
    await click(button(en.common.discard));
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe("rejecting a ticket", () => {
  beforeAll(() => setActiveStrings(en));
  afterAll(() => setActiveStrings(zh));
  afterEach(async () => {
    await unmountAll();
  });

  it("keeps the reason until the server has it, and names the ticket it refused", async () => {
    let answer = { ok: () => {}, refuse: (_: Error) => {} };
    const onConfirm = vi.fn(
      (_reason: string) =>
        new Promise<void>((ok, refuse) => {
          answer = { ok, refuse };
        }),
    );
    const onClose = vi.fn();
    await mount(h(RejectTicketDialog, { title: "Paint the oars", onClose, onConfirm }));
    const reason = () => field(en.company.tickets.rejectReason);
    const reject = () => buttonIn(topDialog(), en.company.tickets.reject);
    await type(reason(), "Painted last week");
    await click(reject());
    expect(reject().disabled).toBe(true);
    expect(buttonIn(topDialog(), en.common.cancel).disabled).toBe(true);
    await run(() =>
      topDialog().dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })),
    );
    expect(onClose).not.toHaveBeenCalled();

    await run(() => answer.refuse(new ApiError(500, "internal", "out of paint")));
    expect(topDialog().textContent).toContain(
      en.company.tickets.notRejected("Paint the oars", "").trim(),
    );
    expect(reason().value).toBe("Painted last week");
    expect(onClose).not.toHaveBeenCalled();

    await click(reject());
    await run(() => answer.ok());
    expect(onConfirm.mock.calls).toEqual([["Painted last week"], ["Painted last week"]]);
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe("a desk renewal", () => {
  beforeAll(() => setActiveStrings(en));
  afterAll(() => setActiveStrings(zh));
  afterEach(async () => {
    await unmountAll();
  });

  async function openRenewal() {
    const network = stubFetch((req) =>
      req.path.endsWith("/desk") ? json({ sessionId: "desk-2" }) : json(EMPLOYEE),
    );
    const onClose = vi.fn();
    const onRenewed = vi.fn();
    await mount(
      h(
        Fragment,
        null,
        h(DeskRenewDialog, {
          open: true,
          projectId: "p1",
          orgId: "acme",
          employee: EMPLOYEE,
          onClose,
          onChartChanged: () => {},
          onRenewed,
        }),
        h(UnsavedPrompt),
      ),
    );
    return { network, onClose, onRenewed };
  }

  it("renews untouched without rewriting the workspace", async () => {
    const { network, onRenewed } = await openRenewal();
    await click(button(en.company.chart.renewDesk));
    await waitFor(() => onRenewed.mock.calls.length === 1);
    expect(network.requests.map((r) => r.method)).toEqual(["POST"]);
  });

  it("leaves nothing unsaved by the time it hands a renewed desk on", async () => {
    const { onRenewed } = await openRenewal();
    let unsavedAtHandOff: boolean | null = null;
    onRenewed.mockImplementation(() => {
      unsavedAtHandOff = hasUnsaved();
    });
    await type(field(en.company.chart.workspace), "docs-v2");
    await click(button(en.company.chart.renewDesk));
    await waitFor(() => onRenewed.mock.calls.length === 1);
    expect(unsavedAtHandOff).toBe(false);
  });

  it("asks before Esc drops a changed workspace", async () => {
    const { onClose } = await openRenewal();
    await type(field(en.company.chart.workspace), "docs-v2");
    // The kit's dialog hears Esc where a key pressed inside it lands.
    await act(async () => {
      topDialog().dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });
    await waitFor(promptOpen);
    expect(promptOpen()).toBe(true);
    await click(button(en.common.discard));
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

const ORG = "/api/projects/p1/organizations/acme";

const CEO: OrgEmployeeItem = {
  agentId: "ceo",
  name: "Chief",
  title: "CEO",
  reportsTo: null,
  workspace: ".",
  state: "idle",
  spend: { own: 0, cumulative: 0 },
};

/** The plugin library: one plugin whose MCP server is a command this server runs. */
const LIBRARY = {
  groups: [
    {
      id: "tools",
      title: "Tools",
      plugins: [
        {
          name: "mail",
          description: "Mail tools",
          version: "1.0.0",
          title: "Mail tools",
          skills: [],
          mcpServers: [
            {
              name: "mail",
              transport: "stdio",
              target: "node mail-server.js",
              setup: [],
              oauth: false,
              signIn: false,
            },
          ],
        },
      ],
    },
  ],
};

/** The Project's system Agent, which no organization can hire. */
const SYSTEM_AGENT = { agentId: "system_agent", name: "System", system: true };

/**
 * The org routes a personnel dialog writes, inside the shell the company surfaces sit in. The
 * Project's Agents are `agents`, none by default.
 */
function companyServer(agents: object[] = []): FakeFetch {
  return stubFetch((req) => {
    if (req.path === "/api/me") return json(ADMIN_ME);
    if (req.path === "/api/projects") return json({ projects: [PROJECT] });
    if (req.path === "/api/projects/p1/agents") return json({ agents });
    if (req.path === "/api/plugins") return json(LIBRARY);
    if (req.path === `${ORG}/employees` && req.method === "POST") {
      return json({ ...EMPLOYEE, ...(req.body as { title: string }) });
    }
    if (req.path === `${ORG}/employees/writer` && req.method === "PATCH") {
      return json({ ...EMPLOYEE, ...(req.body as object) });
    }
    // Read, never written: a level that is picked fails to save.
    if (req.path === "/api/projects/p1/agents/writer/config" && req.method === "GET") {
      return json({ config: {} });
    }
    if (req.path === `${ORG}/employees/writer/avatar` && req.method === "PUT") {
      return json(EMPLOYEE);
    }
    return apiError(404, "not_found");
  });
}

/** Mounts a personnel dialog the way the org chart does: inside the company shell. */
async function mountInCompany(dialog: ReactElement) {
  await mount(
    h(
      MemoryRouter,
      null,
      h(
        LocaleProvider,
        null,
        h(
          ThemeProvider,
          null,
          h(
            AuthProvider,
            null,
            h(ProjectProvider, null, h(CompanyProvider, null, dialog, h(UnsavedPrompt))),
          ),
        ),
      ),
    ),
  );
}

/** The posts a hire made, by their bodies. */
const hires = (network: FakeFetch) =>
  network.requests.filter((r) => r.method === "POST" && r.path === `${ORG}/employees`);

describe("hiring", () => {
  beforeAll(() => setActiveStrings(en));
  afterAll(() => setActiveStrings(zh));
  beforeEach(() => {
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: false,
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    }));
    vi.stubGlobal(
      "EventSource",
      class {
        addEventListener() {}
        removeEventListener() {}
        close() {}
      },
    );
  });
  afterEach(async () => {
    await unmountAll();
  });

  async function openHire(manager = CEO, network = companyServer()) {
    const onHired = vi.fn();
    const onClose = vi.fn();
    await mountInCompany(
      h(HireDialog, {
        open: true,
        projectId: "p1",
        orgId: "acme",
        manager,
        employees: [CEO, EMPLOYEE],
        onClose,
        onHired,
      }),
    );
    await waitFor(() => network.requests.some((r) => r.path === "/api/plugins"));
    return { network, onHired, onClose };
  }

  /** The kit's Select takes a pick that began with a press on the option. */
  async function pick(box: Element, label: string) {
    await click(box);
    const option = [...document.querySelectorAll('[role="option"]')].find(
      (o) => o.textContent === label,
    )!;
    await run(() => option.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true })));
    await click(option);
  }

  it("offers every Agent but the system Agent to hire as it is", async () => {
    const network = companyServer([SYSTEM_AGENT, { agentId: "scout", name: "Scout" }]);
    await mountInCompany(
      h(HireDialog, {
        open: true,
        projectId: "p1",
        orgId: "acme",
        manager: CEO,
        employees: [CEO],
        onClose: () => {},
        onHired: () => {},
      }),
    );
    await waitFor(() => network.requests.some((r) => r.path === "/api/projects/p1/agents"));
    // The source is the kit's Segmented: each option a radio.
    const existing = () =>
      [...document.querySelectorAll('[role="radio"]')].find(
        (r) => r.textContent?.trim() === en.company.chart.hireExisting,
      );
    await waitFor(() => existing() !== undefined);
    await click(existing()!);
    // Nobody is picked beforehand: Hire asks for the Agent, and a click opens the list.
    await click(button(en.company.chart.hire));
    expect(topDialog().textContent).toContain(en.company.chart.agentRequired);
    await click(document.querySelector('input[role="combobox"]')!);
    const options = () =>
      [...document.querySelectorAll('[role="listbox"] [role="option"]')].map((o) =>
        o.textContent?.trim(),
      );
    expect(options()).toEqual(["Scout (scout)"]);

    // The organization may call them by another name than the Agent's own.
    await click(document.querySelector('[role="listbox"] [role="option"]')!);
    await click(button(en.semanticId.details));
    await type(field(en.company.chart.nameHere), "Harbour scout");
    await click(button(en.company.chart.hire));
    await waitFor(() => hires(network).length === 1);
    expect(hires(network)[0]!.body).toEqual({
      agentId: "scout",
      name: "Harbour scout",
      title: en.company.chart.defaultTitle,
      reportsTo: "ceo",
    });
  });

  it("describes a new employee's Agent apart from their duties", async () => {
    const { network } = await openHire();
    await type(field(en.company.chart.employeeName), "Wren");
    await click(button(en.semanticId.details));
    await type(field(en.company.chart.duties), "Keeps the guide true");
    await type(field(en.company.chart.agentDescription), "Writes and checks guides");
    await click(button(en.company.chart.hire));
    await waitFor(() => hires(network).length === 1);
    expect(hires(network)[0]!.body).toMatchObject({
      duties: "Keeps the guide true",
      newAgent: { description: "Writes and checks guides" },
    });
  });

  it("asks on Hire for the name alone, and hires nothing without it", async () => {
    const { network, onHired } = await openHire();
    // The choice of new or existing stands above the name; the name has the caret.
    expect(document.querySelectorAll('[role="radio"]')).toHaveLength(2);
    await waitFor(() => document.activeElement === field(en.company.chart.employeeName));
    expect(document.body.textContent).not.toContain(en.company.chart.agentIdHint);
    expect(button(en.company.chart.hire).disabled).toBe(false);
    await click(button(en.company.chart.hire));
    expect(document.body.textContent).toContain(en.company.chart.hireNameRequired);
    expect(hires(network)).toEqual([]);
    expect(onHired).not.toHaveBeenCalled();
    await type(field(en.company.chart.employeeName), "Wren");
    expect(document.body.textContent).not.toContain(en.company.chart.hireNameRequired);
  });

  it("hires at once with a name alone, for the manager it was opened on", async () => {
    const { network, onHired, onClose } = await openHire();
    await type(field(en.company.chart.employeeName), "Wren Writer");
    await click(button(en.company.chart.hire));
    await waitFor(() => onHired.mock.calls.length === 1);
    expect(hires(network).map((r) => r.body)).toEqual([
      {
        title: en.company.chart.defaultTitle,
        reportsTo: "ceo",
        newAgent: {
          agentId: "wren_writer",
          name: "Wren Writer",
          plugins: ["agent-company", "agent-development"],
        },
      },
    ]);
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(network.requests.filter((r) => r.method === "PUT")).toEqual([]);
  });

  it("sends what Details holds, and the hire stands when the thinking level is refused", async () => {
    const { network, onHired } = await openHire();
    await type(field(en.company.chart.employeeName), "Wren");
    await click(button(en.semanticId.details));
    await type(field(en.company.chart.employeeTitle), "Docs engineer");
    await type(field(en.company.chart.duties), "Keeps the guide true");
    await type(field(en.company.chart.agentId), "docs_wren");
    // The manager's box, and the level's once the model's levels are read.
    const boxes = () => topDialog().querySelectorAll('[data-slot="select-trigger"]');
    await waitFor(() => boxes().length === 2);
    await pick(boxes()[1]!, en.chat.thinkingLevelNames.high!);
    await click(button(en.company.chart.hire));
    await waitFor(() => onHired.mock.calls.length === 1);
    expect(hires(network).map((r) => r.body)).toEqual([
      {
        title: "Docs engineer",
        reportsTo: "ceo",
        duties: "Keeps the guide true",
        newAgent: {
          agentId: "docs_wren",
          name: "Wren",
          description: "Keeps the guide true",
          plugins: ["agent-company", "agent-development"],
        },
      },
    ]);
    // The server of these cases answers the hire with "writer", and takes no level.
    expect(network.requests.filter((r) => r.method === "PUT").map((r) => [r.path, r.body])).toEqual(
      [["/api/projects/p1/agents/writer/config", { config: { model: { thinkingLevel: "high" } } }]],
    );
  });

  it.each([
    ["had landed: it is found on the chart, not sent twice", true],
    ["had not landed: it is sent again under the same id", false],
  ])("after a hire without an answer that %s", async (_, landed) => {
    const { network, onHired, onClose } = await openHire();
    const said = vi.spyOn(toast, "success");
    const answered = fetch;
    let first = true;
    vi.stubGlobal("fetch", async (input: string | URL, init: RequestInit = {}) => {
      const path = String(input);
      if (path.endsWith("/acme/chart")) {
        const wren = { ...EMPLOYEE, agentId: "wren", name: "Wren" };
        return json({ employees: landed ? [CEO, wren] : [CEO] });
      }
      const response = await answered(input, init);
      if (init.method === "POST" && path.endsWith("/employees") && first) {
        first = false;
        throw new TypeError("Failed to fetch");
      }
      return response;
    });
    await type(field(en.company.chart.employeeName), "Wren");
    await click(button(en.company.chart.hire));
    // The chart behind the form is read again: they may stand there already.
    await waitFor(() => onHired.mock.calls.length === 1);
    expect(onClose).not.toHaveBeenCalled();
    await waitFor(() => !button(en.company.chart.hire).disabled);
    await click(button(en.company.chart.hire));
    await waitFor(() => onClose.mock.calls.length === 1);
    expect(
      hires(network).map((r) => (r.body as { newAgent: { agentId: string } }).newAgent.agentId),
    ).toEqual(landed ? ["wren"] : ["wren", "wren"]);
    expect(said.mock.calls.map(([text]) => text)).toEqual([en.company.chart.hired("Wren")]);
    said.mockRestore();
  });

  it("opened again after a hire that was left and got no answer, has the words and hires nobody twice", async () => {
    const network = companyServer();
    const answered = fetch;
    let drop = () => {};
    vi.stubGlobal("fetch", async (input: string | URL, init: RequestInit = {}) => {
      if (String(input).endsWith("/acme/chart"))
        return json({ employees: [CEO, { ...EMPLOYEE, agentId: "wren", name: "Wren" }] });
      const response = await answered(input, init);
      if (init.method === "POST" && String(input).endsWith("/employees"))
        await new Promise((_, refuse) => (drop = () => refuse(new TypeError("Failed to fetch"))));
      return response;
    });
    const first = await openHire(CEO, network);
    await type(field(en.company.chart.employeeName), "Wren");
    await click(button(en.semanticId.details));
    await type(field(en.company.chart.duties), "Keeps the guide true");
    await click(button(en.company.chart.hire));
    await waitFor(() => hires(network).length === 1);
    await click(button(en.common.cancel));
    expect(first.onClose).toHaveBeenCalledTimes(1);
    await unmountAll();
    await run(() => drop());

    const { onClose } = await openHire(EMPLOYEE, network);
    expect(field(en.company.chart.employeeName).value).toBe("Wren");
    await click(button(en.semanticId.details));
    expect(field(en.company.chart.duties).value).toBe("Keeps the guide true");
    // Opened from another person this time, who is then the manager.
    expect(topDialog().querySelector('[data-slot="select-trigger"]')!.textContent).toContain(
      EMPLOYEE.name,
    );
    await click(button(en.company.chart.hire));
    await waitFor(() => onClose.mock.calls.length === 1);
    expect(hires(network)).toHaveLength(1);
  });

  it("asks before a new Agent whose picked plugin runs a stdio server is hired, and the question's Hire hires", async () => {
    const { network, onHired } = await openHire();
    await type(field(en.company.chart.employeeName), "Writer");
    await click(button(en.semanticId.details));
    await click(button(en.company.chart.plugins));
    const row = [...document.querySelectorAll('[role="checkbox"]')].find((b) =>
      b.closest('[role="listitem"]')?.textContent?.includes("mail"),
    );
    await click(row!);
    await click(button(en.company.chart.hire));
    expect(topDialog().textContent).toContain("node mail-server.js");
    expect(hires(network)).toEqual([]);

    await click(buttonIn(topDialog(), en.company.chart.hire));
    await waitFor(() => onHired.mock.calls.length === 1);
    expect(
      hires(network).map((r) => (r.body as { newAgent: { plugins: string[] } }).newAgent.plugins),
    ).toEqual([["agent-company", "agent-development", "mail"]]);
  });
});

describe("editing an employee", () => {
  beforeAll(() => setActiveStrings(en));
  afterAll(() => setActiveStrings(zh));
  beforeEach(() => {
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: false,
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    }));
    vi.stubGlobal(
      "EventSource",
      class {
        addEventListener() {}
        removeEventListener() {}
        close() {}
      },
    );
  });
  afterEach(async () => {
    await unmountAll();
  });

  it("writes a changed name with Save alone, and asks before Esc drops a typed one", async () => {
    const network = companyServer();
    const onClose = vi.fn();
    const onChanged = vi.fn();
    await mountInCompany(
      h(EmployeeEditDialog, {
        open: true,
        projectId: "p1",
        orgId: "acme",
        employee: EMPLOYEE,
        employees: [CEO, EMPLOYEE],
        ceo: false,
        onClose,
        onChanged,
      }),
    );
    expect(button(en.common.save).disabled).toBe(true);
    await type(field(en.company.chart.employeeName), "Wren");
    expect(button(en.common.save).disabled).toBe(false);
    // The kit's dialog hears Esc where a key pressed inside it lands.
    await act(async () => {
      topDialog().dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });
    await waitFor(promptOpen);
    expect(promptOpen()).toBe(true);
    await click(button(en.common.keepEditing));
    expect(field(en.company.chart.employeeName).value).toBe("Wren");

    await click(button(en.common.save));
    await waitFor(() => onClose.mock.calls.length === 1);
    expect(network.requests.filter((r) => r.method === "PATCH").map((r) => r.body)).toEqual([
      { name: "Wren" },
    ]);
    expect(onChanged).toHaveBeenCalledTimes(1);
    expect(promptOpen()).toBe(false);
  });

  it("writes only a budget that is one, and a budget alone when nothing else changed", async () => {
    const network = companyServer();
    const onClose = vi.fn();
    await mountInCompany(
      h(EmployeeEditDialog, {
        open: true,
        projectId: "p1",
        orgId: "acme",
        employee: EMPLOYEE,
        employees: [CEO, EMPLOYEE],
        ceo: false,
        onClose,
        onChanged: vi.fn(),
      }),
    );
    const writes = () => network.requests.filter((r) => r.method !== "GET").map((r) => r.body);
    await type(field(en.company.chart.budget), "-5");
    expect(field(en.company.chart.budget).getAttribute("aria-invalid")).toBeNull();
    await click(button(en.common.save));
    expect(field(en.company.chart.budget).getAttribute("aria-invalid")).toBe("true");
    expect(writes()).toEqual([]);
    await type(field(en.company.chart.budget), "80");
    await click(button(en.common.save));
    await waitFor(() => onClose.mock.calls.length === 1);
    expect(writes()).toEqual([{ budget: 80 }]);
  });

  it("writes the money that was typed when the reader's currency changes under the form", async () => {
    let chooseCurrency: (currency: CurrencyPref) => void = () => {};
    function Currency() {
      chooseCurrency = useTheme().setCurrency;
      return null;
    }
    localStorage.setItem("penguin.currency", "CNY");
    const network = companyServer();
    const onClose = vi.fn();
    await mountInCompany(
      h(
        Fragment,
        null,
        h(Currency),
        h(EmployeeEditDialog, {
          open: true,
          projectId: "p1",
          orgId: "acme",
          employee: EMPLOYEE,
          employees: [CEO, EMPLOYEE],
          ceo: false,
          onClose,
          onChanged: vi.fn(),
        }),
      ),
    );
    expect(field(en.company.chart.budget).value).toBe("350");
    await type(field(en.company.chart.budget), "1400");
    await run(() => chooseCurrency("USD"));
    await click(button(en.common.save));
    await waitFor(() => onClose.mock.calls.length === 1);
    expect(network.requests.find((r) => r.method === "PATCH")!.body).toEqual({ budget: 200 });
    localStorage.removeItem("penguin.currency");
  });

  it("asks before Restore default removes the picture, and writes nothing when cancelled", async () => {
    const network = companyServer();
    const onChanged = vi.fn();
    await mountInCompany(
      h(EmployeeEditDialog, {
        open: true,
        projectId: "p1",
        orgId: "acme",
        employee: { ...EMPLOYEE, avatarRev: "e1" },
        employees: [CEO, EMPLOYEE],
        ceo: false,
        onClose: vi.fn(),
        onChanged,
      }),
    );
    const restore = () => button(en.profile.restoreDefaultOf(en.profile.avatar));
    const avatarWrites = () =>
      network.requests
        .filter((r) => r.method === "PUT" && r.path === `${ORG}/employees/writer/avatar`)
        .map((r) => r.body);
    const openDialogs = () =>
      document.querySelectorAll('[role="dialog"], [role="alertdialog"]').length;

    await click(restore());
    expect(openDialogs()).toBe(2);
    expect(topDialog().textContent).toContain(en.profile.avatarResetConfirm);
    await click(buttonIn(topDialog(), en.common.cancel));
    expect(openDialogs()).toBe(1);
    expect(avatarWrites()).toEqual([]);

    await click(restore());
    await click(buttonIn(topDialog(), en.profile.restoreDefault));
    await waitFor(() => onChanged.mock.calls.length === 1);
    expect(avatarWrites()).toEqual([{ avatar: null }]);
    expect(openDialogs()).toBe(1);
  });
});
