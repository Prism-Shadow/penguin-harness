// @vitest-environment jsdom
/**
 * The MCP Server add / edit dialog (the agents feature's mcp-server-dialog.tsx, opened from the
 * Tools tab's MCP section) as one record form under the settings commit model.
 *
 * - Save waits for a name and an address; a broken address is named as soon as it is typed,
 *   while an untouched required field shows only its asterisk.
 * - Esc, Cancel, a press outside and the × each ask while anything is typed; "keep editing"
 *   leaves the dialog and the typing.
 * - An untouched dialog closes at once.
 * - A saved entry closes the dialog without asking and joins the list.
 * - A refused save keeps the dialog open with the reason at its foot, still unsaved.
 * - An edit typed back to the stored entry is no change: Save stays held, and Cancel asks
 *   nothing.
 * - The connection test sends an untouched saved entry as it is saved; an edited entry that reads
 *   the vault is told to save first, said beside the button rather than as a failure, until the
 *   next edit.
 * - A test says how much the server's tools add to every request, where direct or on demand is
 *   chosen; choosing on demand asks for a description, and choosing back is no change.
 */
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { createElement as h } from "react";
import type { MCPServerConfig } from "@prismshadow/penguin-core/interfaces";
import { hasUnsaved } from "@prismshadow/penguin-ui";
import { setActiveStrings, zh, en } from "@prismshadow/penguin-web/internal";
import { McpServersSection } from "@prismshadow/penguin-library-agent/web/agents/mcp-servers-section";
import {
  AGENT_ID,
  agentServer,
  buttonIn,
  fieldIn,
  mountAgentApp,
  topDialog,
} from "@prismshadow/penguin-web/test-helpers/agent-app";
import {
  button,
  click,
  dialogs,
  hasButton,
  pressEscape,
  pressScrim,
  type,
  unmountAll,
  waitFor,
} from "@prismshadow/penguin-web/test-helpers/dom";

const STORED: MCPServerConfig = {
  name: "search",
  config: { transport: "http", url: "https://search.example/mcp" },
};

/** Saved by hand: no transport named, and a header that reads the vault. */
const READS_VAULT: MCPServerConfig = {
  name: "search",
  config: {
    url: "https://search.example/mcp",
    headers: { Authorization: "Bearer ${SEARCH_TOKEN}" },
  },
};

async function openSection(initial: MCPServerConfig[] = []) {
  const server = agentServer();
  await mountAgentApp(h(McpServersSection, { agentId: AGENT_ID, initial }), {
    at: `/agents/${AGENT_ID}`,
  });
  await waitFor(() => hasButton(en.agent.mcpAdd));
  return server;
}

const inDialog = (title: string) => fieldIn(topDialog(), title);
const dialogSave = () => buttonIn(topDialog(), en.common.save);
const promptOpen = () => hasButton(en.common.discard);

async function addOne() {
  await click(button(en.agent.mcpAdd));
  await type(inDialog(en.agent.mcpName), "files");
  await type(inDialog(en.agent.mcpUrl), "https://files.example/mcp");
}

describe("the MCP Server dialog", () => {
  beforeAll(() => setActiveStrings(en));
  afterAll(() => setActiveStrings(zh));
  afterEach(async () => {
    await unmountAll();
  });

  it("waits for a name and an address, naming a broken address but not an untouched one", async () => {
    await openSection();
    await click(button(en.agent.mcpAdd));
    expect(dialogSave().disabled).toBe(true);
    await type(inDialog(en.agent.mcpName), "files");
    expect(dialogSave().disabled).toBe(true);
    expect(topDialog().textContent).not.toContain(en.common.requiredField);

    await type(inDialog(en.agent.mcpUrl), "ftp://files.example");
    expect(dialogSave().disabled).toBe(true);
    expect(topDialog().textContent).toContain(en.agent.mcpUrlInvalid);
    await type(inDialog(en.agent.mcpUrl), "https://files.example/mcp");
    expect(dialogSave().disabled).toBe(false);
  });

  it.each([
    ["Escape", pressEscape],
    ["Cancel", () => click(buttonIn(topDialog(), en.common.cancel))],
    ["a press outside", pressScrim],
    ["the ×", () => click(buttonIn(topDialog(), "Close"))],
  ])("asks on %s with anything typed, and keep editing keeps the typing", async (_, leave) => {
    await openSection();
    await click(button(en.agent.mcpAdd));
    await type(inDialog(en.agent.mcpName), "files");
    await leave();
    expect(promptOpen()).toBe(true);
    await click(button(en.common.keepEditing));
    expect(dialogs()).toHaveLength(1);
    expect(inDialog(en.agent.mcpName).value).toBe("files");
  });

  it("closes an untouched dialog at once", async () => {
    await openSection();
    await click(button(en.agent.mcpAdd));
    await click(buttonIn(topDialog(), en.common.cancel));
    expect(promptOpen()).toBe(false);
    expect(dialogs()).toEqual([]);
  });

  it("closes without asking once saved, and the entry joins the list", async () => {
    const server = await openSection();
    await addOne();
    await click(dialogSave());
    await waitFor(() => dialogs().length === 0);
    expect(promptOpen()).toBe(false);
    expect(hasUnsaved()).toBe(false);
    expect(server.config().config.mcpServers).toEqual([
      { name: "files", config: { transport: "http", url: "https://files.example/mcp" } },
    ]);
    expect(document.body.textContent).toContain("https://files.example/mcp");
  });

  it("keeps a refused save open with the reason at its foot, still unsaved", async () => {
    const server = await openSection();
    server.refuseNext(400, "invalid_config", "the transport refused it");
    await addOne();
    await click(dialogSave());
    await waitFor(() => topDialog().textContent?.includes("the transport refused it") === true);
    expect(hasUnsaved()).toBe(true);
    await click(buttonIn(topDialog(), en.common.cancel));
    expect(promptOpen()).toBe(true);
  });

  it("tests a saved entry as saved, and tells an edited one that reads the vault to save first", async () => {
    const server = await openSection([READS_VAULT]);
    // The server's rule: vault values are filled only into an entry saved exactly as tested.
    server.answerMcpTest((entry) =>
      JSON.stringify(entry) === JSON.stringify(READS_VAULT)
        ? { ok: true, tools: [], latencyMs: 3 }
        : { ok: false, saveFirst: true },
    );
    const tested = () =>
      server.fetch.requests.filter((r) => r.path.endsWith("/config/mcp-test")).map((r) => r.body);
    await click(button(en.common.edit));
    await click(buttonIn(topDialog(), en.agent.mcpTest));
    expect(tested()).toEqual([READS_VAULT]);
    expect(topDialog().textContent).not.toContain(en.agent.mcpTestSaveFirst);

    await type(inDialog(en.agent.mcpUrl), "https://search.example/v2");
    await click(buttonIn(topDialog(), en.agent.mcpTest));
    expect(topDialog().textContent).toContain(en.agent.mcpTestSaveFirst);
    await type(inDialog(en.agent.mcpUrl), "https://search.example/v3");
    expect(topDialog().textContent).not.toContain(en.agent.mcpTestSaveFirst);
  });

  it("measures what the tools take, and asks for a description of an on-demand server", async () => {
    const server = await openSection([STORED]);
    server.answerMcpTest(() => ({
      ok: true,
      tools: ["a", "b"],
      latencyMs: 3,
      definitionBytes: 48_000,
    }));
    await click(button(en.common.edit));
    await click(buttonIn(topDialog(), en.agent.mcpTest));
    expect(topDialog().textContent).toContain(en.agent.mcpExposureMeasured(2, "12k", "46.9KB"));

    const choose = async (from: string, to: string) => {
      await click(buttonIn(topDialog(), from));
      const options = [...document.querySelectorAll('[role="option"]')];
      await click(options.find((option) => option.textContent?.startsWith(to))!);
    };
    expect(topDialog().textContent).not.toContain(en.agent.mcpDescription);
    await choose(en.agent.mcpExposureDirect, en.agent.mcpExposureOnDemand);
    expect(dialogSave().disabled).toBe(false);
    await choose(en.agent.mcpExposureOnDemand, en.agent.mcpExposureDirect);
    expect(dialogSave().disabled).toBe(true);
    expect(topDialog().textContent).not.toContain(en.agent.mcpDescription);
    await choose(en.agent.mcpExposureDirect, en.agent.mcpExposureOnDemand);
    await type(inDialog(en.agent.mcpDescription), "Web search");
    await click(dialogSave());
    await waitFor(() => dialogs().length === 0);
    expect(server.config().config.mcpServers).toEqual([
      {
        name: "search",
        config: { ...STORED.config, exposure: "on-demand", description: "Web search" },
      },
    ]);
    expect(document.body.textContent).toContain(en.agent.mcpExposureOnDemand);
  });

  it("says that an empty list enables no tool, and enables them all on request", async () => {
    const server = await openSection([
      { ...STORED, config: { ...STORED.config, enabledTools: [] } },
    ]);
    await click(button(en.common.edit));
    expect(topDialog().textContent).toContain(en.agent.mcpEnabledToolsNone);
    await click(buttonIn(topDialog(), en.agent.mcpEnableAllTools));
    expect(topDialog().textContent).not.toContain(en.agent.mcpEnabledToolsNone);
    expect(topDialog().textContent).toContain(en.agent.mcpEnabledToolsHint);
    await click(dialogSave());
    await waitFor(() => dialogs().length === 0);
    expect(server.config().config.mcpServers[0]!.config).not.toHaveProperty("enabledTools");
  });

  it("says in the row that an on-demand server's size counts only when it is direct", async () => {
    const server = await openSection([
      STORED,
      { name: "large", config: { ...STORED.config, exposure: "on-demand" } },
    ]);
    server.answerMcpTest(() => ({ ok: true, tools: ["a"], latencyMs: 3, definitionBytes: 8000 }));
    await click(button(en.agent.mcpTestAll));
    await click(button(en.agent.mcpTestAllStart));
    await waitFor(() => document.body.textContent.includes(en.agent.mcpTestTokensIfDirect));
    const rows = [...document.querySelectorAll("tbody tr")].map((row) => row.textContent);
    expect(rows[0]).toContain(en.agent.mcpTestTokens("2k"));
    expect(rows[0]).not.toContain(en.agent.mcpTestTokensIfDirect);
    expect(rows[1]).toContain(en.agent.mcpTestTokens("2k") + en.agent.mcpTestTokensIfDirect);
  });

  it("holds Save on an edit typed back to the stored entry, and closes without asking", async () => {
    await openSection([STORED]);
    await click(button(en.common.edit));
    await type(inDialog(en.agent.mcpName), "search2");
    expect(dialogSave().disabled).toBe(false);
    await type(inDialog(en.agent.mcpName), "search");
    expect(dialogSave().disabled).toBe(true);
    await click(buttonIn(topDialog(), en.common.cancel));
    expect(promptOpen()).toBe(false);
    expect(dialogs()).toEqual([]);
  });
});
