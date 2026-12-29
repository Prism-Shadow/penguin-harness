// @vitest-environment jsdom
/**
 * The company mode's form dialogs under the settings commit model: the organization's settings
 * (library/organization/src/web/company/org-dialogs.tsx), an employee's budget (library/organization/src/web/company/employee-dialogs.tsx)
 * and a channel's rename (library/organization/src/web/company/channel-dialogs.tsx).
 *
 * - Save waits until a field differs from what is stored, and while a required field is empty
 *   or a value is malformed (said under the field as it is typed).
 * - Closing with edits asks first: "keep editing" keeps the dialog and the typing, "discard"
 *   closes it; an untouched dialog closes at once.
 * - Pausing the organization writes at once, alone, and the typed fields beside it keep their
 *   edits.
 * - An employee's budget is written by its Save, with no second question; so is a calendar
 *   event (library/organization/src/web/company/calendar-page.tsx).
 * - A desk renewal is valid untouched — a plain renewal, writing no workspace — and asks before
 *   Esc drops a changed workspace. Once it has renewed, nothing is left unsaved by the time the
 *   page is told, so the page's move to the new desk session is not held by the leave guard.
 * - A new ticket (library/organization/src/web/company/tickets-page.tsx) waits for a title and a slug that keeps
 *   its rule, said under the field as it is typed.
 * - A hire writes at once, the employee's name with it; a new Agent whose picked plugin runs a
 *   stdio MCP server asks first, showing the command it runs on this server, and the question's
 *   own Hire hires. Every Agent of the Project but the system Agent can be hired as it is.
 * - An employee's name is written by its Save alone, once it differs from the stored one, and
 *   Esc asks before a typed name is dropped.
 * - Restore default on an employee's picture asks first, since it deletes the picture: cancelled,
 *   nothing is written and the dialog stays; confirmed, the picture is removed.
 */
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { createElement as h, Fragment, type ReactElement } from "react";

import { MemoryRouter } from "react-router";
import type { OrgEmployeeItem, OrganizationSettings } from "@prismshadow/penguin-server/api";
import { setActiveStrings, zh } from "../src/lib/strings";
import { en } from "../src/lib/strings-en";
import { UnsavedPrompt } from "../src/lib/unsaved/unsaved-prompt";
import { CalendarEventDialog } from "@prismshadow/penguin-library-organization/web/company/calendar-page";
import { CreateTicketDialog } from "@prismshadow/penguin-library-organization/web/company/tickets-page";
import { ThemeProvider } from "../src/state/theme";
import { AuthProvider } from "../src/state/auth";
import { CompanyProvider } from "@prismshadow/penguin-library-organization/web/company/company-state";
import { LocaleProvider } from "../src/state/locale";
import { ProjectProvider } from "../src/state/project";
import { ADMIN_ME } from "./helpers/admin-settings";
import { PROJECT } from "./helpers/project-settings";
import { apiError, json, stubFetch, type FakeFetch } from "./helpers/fetch";

import {
  button,
  click,
  field,
  hasButton,
  mount,
  pressEscape,
  type,
  unmountAll,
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

describe("the calendar event dialog", () => {
  beforeAll(() => setActiveStrings(en));
  afterAll(() => setActiveStrings(zh));
  afterEach(async () => {
    await unmountAll();
  });

  it("waits for a name and a prompt, writes the event on Create, and asks before Esc drops it", async () => {
    const onClose = vi.fn();
    const onSave = vi.fn(async () => true);
    await mount(
      h(
        Fragment,
        null,
        h(CalendarEventDialog, {
          opening: {
            editing: null,
            agentId: "writer",
            name: "",
            title: "",
            prompt: "",
            enabled: true,
            startAt: "2026-10-12T09:00",
            endAt: "",
            period: "",
          },
          event: undefined,
          employees: [EMPLOYEE],
          busy: false,
          onClose,
          onSave,
          onDelete: () => {},
          onOpenDesk: () => {},
        }),
        h(UnsavedPrompt),
      ),
    );
    expect(button(en.common.create).disabled).toBe(true);
    await type(field(en.company.calendar.name), "daily_sweep");
    expect(button(en.common.create).disabled).toBe(true);
    await type(field(en.company.calendar.prompt), "Sweep the inbox.");
    expect(button(en.common.create).disabled).toBe(false);

    await pressEscape();
    expect(promptOpen()).toBe(true);
    await click(button(en.common.keepEditing));
    await click(button(en.common.create));
    expect(onSave).toHaveBeenCalledWith(
      expect.objectContaining({ name: "daily_sweep", prompt: "Sweep the inbox." }),
    );
  });
});

describe("the new ticket dialog", () => {
  beforeAll(() => setActiveStrings(en));
  afterAll(() => setActiveStrings(zh));
  afterEach(async () => {
    await unmountAll();
  });

  it("waits for a title and a slug that keeps its rule, and asks before Cancel drops the typing", async () => {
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
    expect(button(en.common.create).disabled).toBe(true);
    await type(field(en.company.tickets.ticketTitle), "Write the FAQ");
    expect(button(en.common.create).disabled).toBe(false);
    await type(field(en.company.tickets.slug), "Bad Slug");
    expect(document.body.textContent).toContain(en.company.tickets.slugInvalid);
    expect(button(en.common.create).disabled).toBe(true);

    await click(button(en.common.cancel));
    expect(promptOpen()).toBe(true);
    await click(button(en.common.discard));
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

const ORG = "/api/projects/p1/organizations/acme";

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
