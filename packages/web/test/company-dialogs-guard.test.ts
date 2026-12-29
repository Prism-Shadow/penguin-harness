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
 * - Hire is always pressable: on an empty form it asks for the name and hires nothing. A new
 *   employee takes only a name: the id is made from it, and the rest stands under Details. A thinking level picked there is written to the new
 *   Agent; when that fails, the hire stands. A hire that got no answer is looked for on the chart
 *   before the next press sends another one. A hire writes at once; a new Agent whose picked plugin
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
import type { OrgEmployeeItem, OrganizationSettings } from "@prismshadow/penguin-server/api";
import { setActiveStrings, zh } from "../src/lib/strings";
import { en } from "../src/lib/strings-en";
import { UnsavedPrompt } from "../src/lib/unsaved/unsaved-prompt";
import { OrganizationSettingsDialog } from "@prismshadow/penguin-library-organization/web/company/org-dialogs";
import { ChannelTextDialog } from "@prismshadow/penguin-library-organization/web/company/channel-dialogs";
import { ThemeProvider } from "../src/state/theme";
import { AuthProvider } from "../src/state/auth";
import { CompanyProvider } from "@prismshadow/penguin-library-organization/web/company/company-state";
import { ProjectProvider } from "../src/state/project";
import { LocaleProvider } from "../src/state/locale";
import { SessionsProvider } from "../src/state/sessions";
import "./helpers/kit-beside";
import { ADMIN_ME } from "./helpers/admin-settings";
import { topDialog } from "./helpers/agent-app";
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
