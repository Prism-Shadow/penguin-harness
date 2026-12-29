// @vitest-environment jsdom
/**
 * The plugin market's sub-pages on the real page: an administrator opens the plugin sources and the
 * module requests by their address, a member gets the market at either, and requests that wait are
 * said over the market with the way to them.
 */
import { createElement as h } from "react";
import { afterEach, beforeEach, expect, it } from "vitest";
import type {
  PluginConfigEntry,
  PluginModuleRequest,
} from "@prismshadow/penguin-library-plugin/types";
import { PluginsPage } from "@prismshadow/penguin-library-plugin/web/plugins-page";
import { en, setActiveStrings } from "@prismshadow/penguin-web/internal";
import {
  agentServer,
  mountAgentApp,
  whereIs,
} from "@prismshadow/penguin-web/test-helpers/agent-app";
import {
  button,
  click,
  hasButton,
  unmountAll,
  waitFor,
} from "@prismshadow/penguin-web/test-helpers/dom";

const SOURCES: PluginConfigEntry = {
  name: "plugin-sources",
  configuration: {
    title: "Plugin sources",
    properties: { mirror: { type: "string", title: "Mirror address" } },
  },
  values: { mirror: "" },
};
const WAITING: PluginModuleRequest = {
  package: "@penguinharness/tidy",
  plugin: "tidy",
  projectId: "p",
  projectName: "Harbour",
  agentId: null,
  requestedBy: "mia",
  requestedByName: "Mia",
  requestedAt: "2026-12-20T08:00:00.000Z",
  decision: null,
  decidedBy: null,
  decidedAt: null,
  via: null,
  builtin: false,
  state: "off",
  onServer: false,
};

const open = (at: string, admin = true) => {
  agentServer(undefined, { admin, pluginSettings: [SOURCES], moduleRequests: [WAITING] });
  return mountAgentApp(h(PluginsPage), { route: "/plugins", at });
};
const title = () =>
  document.querySelector('[data-market-view] [data-slot="page-header-title"]')?.textContent;

beforeEach(() => {
  localStorage.setItem("penguin.lang", "en");
  setActiveStrings(en);
});
afterEach(async () => {
  await unmountAll();
  localStorage.clear();
});

it("opens the sources and the requests by their address, and leads back to the market", async () => {
  await open("/plugins?view=sources");
  await waitFor(() => document.body.textContent!.includes("Mirror address"), 40);
  expect(title()).toBe(en.settings.pluginsTitle);
  await unmountAll();

  const router = await open("/plugins?view=requests");
  await waitFor(() => document.body.textContent!.includes("Mia"), 40);
  expect(title()).toBe(en.settings.moduleRequests.title);
  await click(button(en.plugins.backToMarket));
  expect(whereIs(router)).toBe("/plugins");
});

it("gives a member the market at either address", async () => {
  for (const view of ["sources", "requests"]) {
    const router = await open(`/plugins?view=${view}`, false);
    await waitFor(() => whereIs(router) === "/plugins", 40);
    expect(title()).toBeUndefined();
    expect(document.body.textContent).not.toContain("Mirror address");
    await unmountAll();
  }
});

it("says how many requests wait and opens them", async () => {
  const router = await open("/plugins");
  const waiting = en.plugins.moduleRequestsNotice(1);
  await waitFor(() => hasButton(waiting), 40);
  await click(button(waiting));
  expect(whereIs(router)).toBe("/plugins?view=requests");
});
