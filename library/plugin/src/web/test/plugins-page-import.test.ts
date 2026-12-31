// @vitest-environment jsdom
/**
 * The plugin market header's 「导入插件」 (library/plugin/src/web/plugins-page.tsx), on the real
 * page over the fake server (06 「插件库页」, 2026-12-09).
 *
 * - Given an administrator, "Import plugin" stands in the header with its words, beside the
 *   search box and the list / cards switch; clicking it opens the import dialog, and the
 *   header's overflow menu no longer lists it.
 * - Given a member who is no administrator, the header offers no import.
 */
import { createElement as h } from "react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { PluginItem } from "@prismshadow/penguin-server/api";
import { PluginsPage } from "@prismshadow/penguin-library-plugin/web/plugins-page";
import { setActiveStrings, en } from "@prismshadow/penguin-web/internal";
import { agentServer, mountAgentApp } from "@prismshadow/penguin-web/test-helpers/agent-app";
import {
  button,
  click,
  dialogs,
  hasButton,
  unmountAll,
  waitFor,
} from "@prismshadow/penguin-web/test-helpers/dom";

const CHARTS = {
  name: "charts",
  description: "Draw charts",
  version: "1.0.0",
  package: "@penguinharness/charts",
  source: "builtin",
  title: "Charts",
  skills: [{ name: "chart", description: "Draw a chart", version: "2026.10.01.1" }],
  hooks: [],
  mcpServers: [],
} as unknown as PluginItem;

beforeEach(() => {
  localStorage.setItem("penguin.lang", "en");
  setActiveStrings(en);
});

afterEach(async () => {
  await unmountAll();
  localStorage.clear();
});

const open = async (admin: boolean) => {
  agentServer(undefined, { library: [CHARTS], admin });
  await mountAgentApp(h(PluginsPage), { route: "/plugins", at: "/plugins" });
  await waitFor(() => document.querySelector('[data-plugin="charts"]') !== null, 40);
};

/** The open dialogs, by the heading that names each. */
const dialogTitles = () =>
  dialogs().map((d) => {
    const by = d.getAttribute("aria-labelledby");
    return (
      by === null ? d.getAttribute("aria-label") : document.getElementById(by)?.textContent
    )?.trim();
  });

/** The rows of the header's overflow menu, opening and closing it around the read. */
const menuRows = async () => {
  await click(button("More actions"));
  const rows = [...document.querySelectorAll(".pk-page-header-menu button")].map(
    (row) => row.textContent?.trim() ?? "",
  );
  expect(rows).toContain(en.settings.pluginsTitle);
  await click(button("More actions"));
  return rows;
};

describe("the market header's import", () => {
  it("stands beside the search for an administrator, opens the import dialog, and is gone from the menu", async () => {
    await open(true);
    const importButton = button(en.plugins.importPlugin);
    expect(importButton.textContent?.trim()).toBe(en.plugins.importPlugin);
    expect(await menuRows()).not.toContain(en.plugins.importPlugin);

    await click(importButton);
    await waitFor(() => dialogTitles().includes(en.plugins.importPlugin), 40);
  });

  it("is not offered to a member", async () => {
    await open(false);
    expect(hasButton(en.plugins.importPlugin)).toBe(false);
  });
});
