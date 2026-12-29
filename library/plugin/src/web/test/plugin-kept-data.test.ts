// @vitest-environment jsdom
/**
 * What the server uninstall's confirmation says about the workbench data it leaves on each Agent
 * (library/plugin/src/web/plugin-kept-data.tsx).
 *
 * - Given holders whose workbenches keep data, it says the copies go, the data stays under each
 *   Agent's app/data/ with the Agents and the total, and its box to delete the data too is
 *   unticked; ticking it asks to delete.
 * - Given the box ticked, it says the data goes with the copies.
 * - The market's uninstall from one Agent keeps the data unless the box was ticked.
 * - Given holders with no data figures (a server older than the keep rule), it says the data goes,
 *   as such a server's uninstall does, and offers no box.
 */
import { createElement as h } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PluginHolder } from "@prismshadow/penguin-server/api";
import { AgentUninstallDialog } from "../agent-uninstall";
import { ServerKeptPluginData } from "@prismshadow/penguin-library-plugin/web/plugin-kept-data";
import { en, formatBytes, setActiveStrings, zh } from "@prismshadow/penguin-web/internal";
import {
  button,
  click,
  field,
  mount,
  unmountAll,
  waitFor,
} from "@prismshadow/penguin-web/test-helpers/dom";
import { json, stubFetch } from "@prismshadow/penguin-web/test-helpers/fetch";

const words = en.plugins.installModel;

const holder = (agentId: string, data?: PluginHolder["data"]): PluginHolder => ({
  projectId: "default_project",
  projectName: "Default",
  agentId,
  agentName: agentId,
  ...(data !== undefined ? { data } : {}),
});

const run = (agentId: string, bytes: number) => ({
  workbench: "llamaboard",
  path: `/data/agents/${agentId}/app/data/llamaboard`,
  files: 2,
  bytes,
  complete: true,
});

beforeEach(() => setActiveStrings(en));
afterEach(async () => {
  await unmountAll();
  setActiveStrings(zh);
});

describe("the server uninstall's account of the workbench data", () => {
  it("keeps the data, says where and how much, and offers an unticked box to delete it", async () => {
    const onDeleteData = vi.fn();
    const agents = [
      holder("lf_lab", [run("lf_lab", 3072)]),
      holder("helper", []),
      holder("tutor", [run("tutor", 1024)]),
    ];
    const size = en.agentPlugins.dataSize(4, formatBytes(4096), true);
    const view = await mount(
      h(ServerKeptPluginData, { agents, deleteData: false, onDeleteData, busy: false }),
    );
    const text = view.container.textContent ?? "";
    expect(text).toContain(words.uninstallCopiesKeep);
    expect(text).toContain(words.uninstallKeptData(2, size));
    const box = field(words.uninstallDeleteData(size)) as HTMLInputElement;
    expect(box.checked).toBe(false);
    await click(box);
    expect(onDeleteData).toHaveBeenCalledWith(true);

    await view.rerender(
      h(ServerKeptPluginData, { agents, deleteData: true, onDeleteData, busy: false }),
    );
    expect(view.container.textContent).toContain(words.uninstallCopies);
    expect(view.container.textContent).not.toContain(words.uninstallKeptData(2, size));
  });

  it("says the data goes, with no box, for a server older than the keep rule", async () => {
    const view = await mount(
      h(ServerKeptPluginData, {
        agents: [holder("lf_lab")],
        deleteData: false,
        onDeleteData: () => undefined,
        busy: false,
      }),
    );
    expect(view.container.textContent).toBe(words.uninstallCopies);
    expect(view.container.querySelector('input[type="checkbox"]')).toBeNull();
  });
});

it("deletes an Agent's app data only when the box was ticked", async () => {
  const folders = [run("helper", 3072)];
  stubFetch(() => json({ folders }));
  const onToggleInstall = vi.fn(() => Promise.resolve(true));
  const card = {
    projectId: "p",
    row: { key: "library:charts", name: "charts", category: "other" },
    targets: [{ key: "helper", agent: { agentId: "helper", name: "Helper" }, machine: null }],
    onToggleInstall,
  };
  const plugin = { name: "charts", mcpServers: [], workbenches: [{ id: "llamaboard" }] };
  for (const deleteData of [false, true]) {
    await mount(
      h(AgentUninstallDialog, {
        card: card as never,
        plugin: plugin as never,
        targetKey: "helper",
        title: "Charts",
        onClose: vi.fn(),
      }),
    );
    const box = () =>
      document.querySelector<HTMLElement>('[role="checkbox"], input[type="checkbox"]');
    await waitFor(() => box() !== null, 40);
    if (deleteData) await click(box()!);
    await click(button(en.plugins.uninstallRun.fromAgent));
    await waitFor(() => onToggleInstall.mock.calls.length > 0, 40);
    expect(onToggleInstall.mock.calls[0]).toEqual([
      "helper",
      plugin,
      false,
      expect.objectContaining({ deleteData }),
    ]);
    onToggleInstall.mockClear();
    await unmountAll();
  }
});
