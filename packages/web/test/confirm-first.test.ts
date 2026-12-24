// @vitest-environment jsdom
/**
 * A consequential action asks first: pressing it opens a confirmation and sends nothing, and only
 * the confirmation's own button sends the request. Each surface is the real one, mounted against
 * the package's fake server.
 *
 * - On an Agent's API tab: turning the API off, opening it to keyless callers, and deleting a key.
 * - In Settings, today's and the next: giving one's own Chrome to one's Agents, and turning Chrome
 *   connections on for every user.
 * - In the server's Settings: turning the Agent API, Chrome connections and company mode off for
 *   every user.
 *
 * (A workbench's restore is agent-workbenches.test.ts's; replacing an Agent's State from a file is
 * agent-archive-dialogs.test.ts's.)
 */
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { createElement as h } from "react";
import type { AgentApiKeyInfo } from "@prismshadow/penguin-server/api";
// The browser reaches the app's own helpers through the plugin face; this hands them over.
import "../src/web-app/plugin-host";
import { ApiTab } from "@prismshadow/penguin-library-agent/web/agents/api-tab";
import { AgentApiSection } from "@prismshadow/penguin-library-setting/web/agent-api-section";
import { BrowserAccessSection } from "../../../plugins/browser-automation/src/web/browser-access-section";
import { BrowserBackendSection } from "../../../plugins/browser-automation/src/web/browser-backend-section";
import { ChromeExtensionSection } from "../../../plugins/browser-automation/src/web/chrome-extension-section";
import { CompanySection } from "@prismshadow/penguin-library-setting/web/company-section";
import { AuthProvider } from "../src/state/auth";
import { setActiveStrings, zh } from "../src/lib/strings";
import { en as browserEn } from "../../../plugins/browser-automation/src/web/strings";
import { en } from "../src/lib/strings-en";
import {
  AGENT_ID,
  PROJECT_ID,
  agentServer,
  buttonIn,
  mountAgentApp,
  topDialog,
} from "./helpers/agent-app";
import { STORED_SETTINGS, adminSettingsServer } from "./helpers/admin-settings";
import { button, click, menuItem, mount, switchNamed, unmountAll, waitFor } from "./helpers/dom";
import { apiError, json, stubFetch, type FetchRequest } from "./helpers/fetch";

const KEY: AgentApiKeyInfo = {
  keyId: "kq3VtX9cRb2LmN0a",
  name: "docs-site search",
  prefix: "penguin_Zr8kQ2vT",
  createdBy: "admin",
  createdAt: "2026-10-01T08:00:00.000Z",
  lastUsedAt: null,
};

/** The writes a surface's server has seen so far, oldest first. */
type Writes = () => FetchRequest[];

/** One action: how to press it, the confirmation's button, and the write it must end in. */
interface Action {
  name: string;
  open: () => Promise<Writes>;
  press: () => Promise<void>;
  confirm: string;
  write: { method: string; path: string; body?: unknown };
}

async function apiTab(): Promise<Writes> {
  const server = agentServer(undefined, { apiKeys: [KEY] });
  await mountAgentApp(h(ApiTab, { projectId: PROJECT_ID, agentId: AGENT_ID, isOwner: true }), {
    at: `/agents/${AGENT_ID}?tab=api`,
  });
  await waitFor(() => document.querySelector('[role="switch"]') !== null);
  return () => server.writes();
}

/** The API tab's switch in the row its label names (the kit's switch is labelled by the row). */
function rowSwitch(label: string): HTMLElement {
  const title = [...document.querySelectorAll("label")].find((l) =>
    l.textContent?.startsWith(label),
  );
  const found = title
    ?.closest('[data-slot="field"]')
    ?.querySelector<HTMLElement>('[role="switch"]');
  if (found == null) throw new Error(`no switch in the row ${JSON.stringify(label)}`);
  return found;
}

/** A section of the server's Settings, its switch on, against the server-global settings. */
const settingsSection = (section: () => ReturnType<typeof h>, label: string) => async () => {
  const server = adminSettingsServer();
  await mount(h(AuthProvider, null, section()));
  await waitFor(() => {
    try {
      return switchNamed(label).getAttribute("aria-checked") === "true";
    } catch {
      return false;
    }
  });
  return () => server.fetch.requests.filter((r) => r.method !== "GET");
};

const AGENT_PATH = `/api/projects/${PROJECT_ID}/agents/${AGENT_ID}`;

const BACKEND = "/api/builtin-browser/backend";
/** The user's own Chrome, the second of the two browsers to choose from. */
const ownChrome = () => document.querySelectorAll<HTMLElement>('[role="radio"]')[1];

const ACTIONS: Action[] = [
  {
    name: "turning an Agent's API off",
    open: apiTab,
    press: () => click(rowSwitch(en.agent.apiEnable)),
    confirm: en.agent.apiOff,
    write: { method: "PUT", path: `${AGENT_PATH}/api`, body: { enabled: false } },
  },
  {
    name: "opening an Agent's API to keyless callers",
    open: apiTab,
    press: () => click(rowSwitch(en.agent.apiOpen)),
    confirm: en.agent.apiOpenConfirm,
    write: { method: "PUT", path: `${AGENT_PATH}/api`, body: { open: true } },
  },
  {
    name: "deleting one of an Agent's API keys",
    open: apiTab,
    press: async () => {
      // Delete is in the key's row menu.
      await click(button(en.agent.actionsFor(KEY.name)));
      await click(menuItem(en.agent.apiDeleteKey));
    },
    confirm: en.common.delete,
    write: { method: "DELETE", path: `${AGENT_PATH}/api/keys/${KEY.keyId}` },
  },
  {
    name: "turning the Agent API off for every user",
    open: settingsSection(() => h(AgentApiSection), en.settings.agentApiToggle),
    press: () => click(switchNamed(en.settings.agentApiToggle)),
    confirm: en.settings.agentApiOff,
    write: { method: "PUT", path: "/api/admin/settings", body: { agentApiEnabled: false } },
  },
  {
    name: "turning Chrome connections off for every user",
    open: settingsSection(() => h(ChromeExtensionSection), browserEn.browserSettings.allow),
    press: () => click(switchNamed(browserEn.browserSettings.allow)),
    confirm: browserEn.browserSettings.off,
    write: {
      method: "PUT",
      path: "/api/admin/settings",
      body: { browserExtensionsEnabled: false },
    },
  },
  {
    name: "turning Chrome connections on for every user",
    open: async () => {
      const server = adminSettingsServer({
        ...STORED_SETTINGS,
        browserExtensionsEnabled: false,
      });
      await mount(h(AuthProvider, null, h(ChromeExtensionSection)));
      await waitFor(() => !switchNamed(browserEn.browserSettings.allow).disabled);
      return () => server.fetch.requests.filter((r) => r.method !== "GET");
    },
    press: () => click(switchNamed(browserEn.browserSettings.allow)),
    confirm: browserEn.browserSettings.on,
    write: { method: "PUT", path: "/api/admin/settings", body: { browserExtensionsEnabled: true } },
  },
  ...[BrowserAccessSection, BrowserBackendSection].map((section): Action => ({
    name: `giving one's own Chrome to one's Agents (${section.name})`,
    open: async () => {
      const server = stubFetch((request) =>
        request.path === BACKEND
          ? json({ backend: "builtin", choices: ["builtin", "chrome"] })
          : apiError(404, "not_found"),
      );
      await mount(h(section));
      await waitFor(() => ownChrome() !== undefined);
      return () => server.requests.filter((r) => r.method !== "GET");
    },
    press: () => click(ownChrome()!),
    confirm: browserEn.browserSettings.ownYes,
    write: { method: "PUT", path: BACKEND, body: { backend: "chrome" } },
  })),
  {
    name: "turning company mode off for every user",
    open: settingsSection(() => h(CompanySection), en.settings.companyModeServer),
    press: () => click(switchNamed(en.settings.companyModeServer)),
    confirm: en.settings.companyModeOff,
    write: { method: "PUT", path: "/api/admin/settings", body: { companyMode: false } },
  },
];

describe("a consequential action asks first", () => {
  beforeAll(() => setActiveStrings(en));
  afterAll(() => setActiveStrings(zh));
  afterEach(unmountAll);

  it.each(ACTIONS)("$name: sends nothing until the confirmation's button", async (action) => {
    const writes = await action.open();
    const before = writes().length;
    await action.press();
    // A confirmation drawn by the kit is an alert dialog.
    await waitFor(() => document.querySelector('[role="dialog"], [role="alertdialog"]') !== null);
    expect(writes()).toHaveLength(before);

    await click(buttonIn(topDialog(), action.confirm));
    await waitFor(() => writes().length > before);
    const sent = writes().slice(before);
    expect(sent.map((r) => [r.method, r.path])).toEqual([[action.write.method, action.write.path]]);
    if (action.write.body !== undefined) expect(sent[0]!.body).toEqual(action.write.body);
  });
});
