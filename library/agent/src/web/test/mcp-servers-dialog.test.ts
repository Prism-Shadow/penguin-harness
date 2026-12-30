// @vitest-environment jsdom
/**
 * The MCP Server add / edit dialog (the agents feature's mcp-server-dialog.tsx, opened from the
 * Tools tab's MCP section) as one record form under the settings commit model.
 *
 * - Save on a new entry is always pressable: pressed empty it names the name and the address
 *   under their fields and writes nothing; a broken address is named on Save, not as it is typed,
 *   then rechecked as it changes.
 * - Esc, Cancel, a press outside and the × each ask while anything is typed; "keep editing"
 *   leaves the dialog and the typing.
 * - An untouched dialog closes at once.
 * - A stored command's row keeps its arguments apart: one that contains blanks is quoted.
 * - A saved entry closes the dialog without asking and joins the list.
 * - Back on the Agent's own page the new entry is counted, and the next one is written beside it.
 * - A server saved while the page was left, and stored after the read of coming back was answered, is
 *   there, and the next one is written beside it.
 * - A plugin's server is there after its install, and gone after its uninstall, when the next one is
 *   written, also when the page's own read answers after the Tools part was opened.
 * - A refused save keeps the dialog open with the reason over its footer, still unsaved.
 * - While it saves its fields take nothing: it closes on the answer.
 * - An edit typed back to the stored entry is no change: Save stays held, and Cancel asks
 *   nothing.
 * - The connection test sends an untouched saved entry as it is saved; an edited entry that reads
 *   the vault is told to save first, said beside the button rather than as a failure, until the
 *   next edit.
 */
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { Activity, createElement as h, useState } from "react";
import type { MCPServerConfig } from "@prismshadow/penguin-core/interfaces";
import type { PluginItem } from "@prismshadow/penguin-server/api";
import { hasUnsaved } from "@prismshadow/penguin-kit";
import { setActiveStrings, zh, en } from "@prismshadow/penguin-web/internal";
import { AgentSettingsPage } from "@prismshadow/penguin-library-agent/web/agents/agent-settings-page";
import { McpServersSection } from "@prismshadow/penguin-library-agent/web/agents/mcp-servers-section";
import {
  AGENT_ID,
  PROJECT_ID,
  agentConfig,
  agentServer,
  buttonIn,
  fieldIn,
  mountAgentApp,
  topDialog,
} from "@prismshadow/penguin-web/test-helpers/agent-app";
import {
  MCP,
  NOTES_KIT,
  findPluginRow,
  openAgentPlugins,
  pressRowMenu,
  searchPlugins,
} from "@prismshadow/penguin-web/test-helpers/agent-plugins";
import {
  button,
  click,
  dialogs,
  hasButton,
  run,
  type,
  unmountAll,
  waitFor,
} from "@prismshadow/penguin-web/test-helpers/dom";
import { holdNextRead } from "@prismshadow/penguin-web/test-helpers/fetch";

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

/** The section as the page holds it: the list it shows is the page's. */
function Section({ initial }: { initial: MCPServerConfig[] }) {
  const [servers, setServers] = useState(initial);
  return h(McpServersSection, {
    agentId: AGENT_ID,
    servers,
    onStored: (stored) => setServers(stored.config.mcpServers),
  });
}

async function openSection(initial: MCPServerConfig[] = []) {
  const server = agentServer();
  await mountAgentApp(h(Section, { initial }), {
    at: `/agents/${AGENT_ID}`,
  });
  await waitFor(() => hasButton(en.agent.mcpAdd));
  return server;
}

/** An Escape press where the focus is: the kit's dialog listens for it on the document. */
async function pressEscape(): Promise<void> {
  const target = document.activeElement ?? document.body;
  await run(() => {
    target.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  });
}

/** A press on the dimmed page behind the dialog: down and up on the kit's overlay. */
async function pressOutside(): Promise<void> {
  const overlays = document.querySelectorAll('[data-slot="dialog-overlay"]');
  const overlay = overlays[overlays.length - 1];
  if (overlay === undefined) throw new Error("no dialog overlay on screen");
  await run(() => {
    for (const kind of ["pointerdown", "mousedown", "pointerup", "mouseup", "click"]) {
      const Event =
        kind.startsWith("pointer") && "PointerEvent" in window ? PointerEvent : MouseEvent;
      overlay.dispatchEvent(new Event(kind, { bubbles: true, cancelable: true, button: 0 }));
    }
  });
}

const inDialog = (title: string) => fieldIn(topDialog(), title);
const dialogSave = () => buttonIn(topDialog(), en.common.save);
/** Edit, in the row's "…". */
async function openEdit() {
  await click(button(en.agent.actionsFor("search")));
  await waitFor(() => document.querySelector('[role="menuitem"]') !== null);
  await click(
    [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find((el) =>
      el.textContent?.startsWith(en.common.edit),
    )!,
  );
}
const promptOpen = () => hasButton(en.common.discard);

async function addOne(name = "files") {
  await click(button(en.agent.mcpAdd));
  await type(inDialog(en.agent.mcpName), name);
  await type(inDialog(en.agent.mcpUrl), `https://${name}.example/mcp`);
}

const INSTALL = `${en.skills.install} Search kit`;

/** A plugin that brings one MCP server. */
const SEARCH_KIT = {
  ...NOTES_KIT,
  name: "search-kit",
  title: "Search kit",
  package: "@penguinharness/search-kit",
  mcpServers: [
    {
      name: "kit",
      transport: "http",
      target: "https://kit.example/mcp",
      setup: [],
      oauth: false,
      signIn: false,
    },
  ],
} as unknown as PluginItem;

async function openTools() {
  const link = (tab: string) => document.querySelector<HTMLElement>(`a[href$="tab=${tab}"]`);
  await click(link("overview")!);
  await waitFor(() => link("tools") !== null);
  await click(link("tools")!);
  await waitFor(() => hasButton(en.agent.mcpAdd));
}

/** The announced answer over the open dialog's footer, outside the fields that scroll. */
const answerInSight = () =>
  topDialog().querySelector('[role="alert"]:not([data-slot="dialog-body"] *)')?.textContent;

describe("the MCP Server dialog", () => {
  beforeAll(() => setActiveStrings(en));
  afterAll(() => setActiveStrings(zh));
  afterEach(async () => {
    await unmountAll();
  });

  it("shows a stored command with its arguments kept apart", async () => {
    await openSection([{ name: "local", config: { command: "sh", args: ["-c", "rm a b", 8080] } }]);
    expect(document.body.textContent).toContain('sh -c "rm a b" 8080');
  });

  it("checks on Save: an empty entry names its name and address, and nothing is written", async () => {
    const server = await openSection();
    await click(button(en.agent.mcpAdd));
    expect(dialogSave().disabled).toBe(false);
    await click(dialogSave());
    expect(topDialog().textContent).toContain(en.agent.mcpNameRequired);
    expect(topDialog().textContent).toContain(en.agent.mcpUrlRequired);
    expect(server.writes()).toEqual([]);
    expect(dialogs()).toHaveLength(1);
  });

  it("names a broken address on Save, not as it is typed, and clears it once fixed", async () => {
    await openSection();
    await click(button(en.agent.mcpAdd));
    await type(inDialog(en.agent.mcpName), "files");
    await type(inDialog(en.agent.mcpUrl), "ftp://files.example");
    expect(topDialog().textContent).not.toContain(en.agent.mcpUrlInvalid);
    await click(dialogSave());
    expect(topDialog().textContent).toContain(en.agent.mcpUrlInvalid);
    expect(dialogs()).toHaveLength(1);
    await type(inDialog(en.agent.mcpUrl), "https://files.example/mcp");
    expect(topDialog().textContent).not.toContain(en.agent.mcpUrlInvalid);
  });

  it.each([
    ["Escape", pressEscape],
    ["Cancel", () => click(buttonIn(topDialog(), en.common.cancel))],
    ["a press outside", pressOutside],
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

  it("is counted on the Agent's page, and keeps its place when the next one is added", async () => {
    const link = (tab: string) => document.querySelector<HTMLElement>(`a[href$="tab=${tab}"]`);
    const server = agentServer();
    await mountAgentApp(h(AgentSettingsPage), { at: `/agents/${AGENT_ID}?tab=tools` });
    for (const [i, name] of ["files", "search"].entries()) {
      await waitFor(() => hasButton(en.agent.mcpAdd));
      await addOne(name);
      await click(dialogSave());
      await waitFor(() => dialogs().length === 0);
      await click(link("overview")!);
      await waitFor(() => link("tools") !== null);
      expect(link("tools")!.textContent).toContain(`${i + 1} MCP`);
      await click(link("tools")!);
    }
    expect(server.config().config.mcpServers.map((entry) => entry.name)).toEqual([
      "files",
      "search",
    ]);
  });

  it("keeps a server that was being saved as the page was left and come back to", async () => {
    const server = agentServer();
    let show!: (mode: "visible" | "hidden") => void;
    const Kept = () => {
      const [mode, setMode] = useState<"visible" | "hidden">("visible");
      show = setMode;
      return h(Activity, { mode, children: h(AgentSettingsPage) });
    };
    await mountAgentApp(h(Kept), { at: `/agents/${AGENT_ID}?tab=tools` });
    await waitFor(() => hasButton(en.agent.mcpAdd));
    await addOne("files");
    server.hold();
    await click(dialogSave());
    await run(() => show("hidden"));
    const read = holdNextRead(`/api/projects/${PROJECT_ID}/agents/${AGENT_ID}/config`);
    await run(() => show("visible"));
    await waitFor(read.asked);
    await run(() => server.release());
    await waitFor(() => hasButton(en.agent.mcpAdd));
    await run(read.release);
    await addOne("search");
    await click(dialogSave());
    await waitFor(() => server.config().config.mcpServers.length !== 1);
    expect(server.config().config.mcpServers.map((entry) => entry.name)).toEqual([
      "files",
      "search",
    ]);
  });

  it.each([
    ["at once", false],
    ["after the Tools part was opened", true],
  ])("writes beside what a plugin brought, the page's read answering %s", async (_, late) => {
    const { server } = await openAgentPlugins({
      library: [SEARCH_KIT],
      ready: () => hasButton(en.agentPlugins.addFromMarket),
    });
    await searchPlugins("search");
    const names = () => server.config().config.mcpServers.map((entry) => entry.name);
    const reads = () => server.requests().filter((r) => r.path.endsWith("/config")).length;
    const before = reads();
    const read = late ? server.holdNext(null, /\/config$/) : null;
    await click(button(INSTALL));
    await waitFor(() => names().includes("kit") && reads() > before);
    await openTools();
    await run(() => read?.release());
    await waitFor(() => document.body.textContent?.includes("https://kit.example/mcp") === true);
    await addOne("files");
    await click(dialogSave());
    await waitFor(() => dialogs().length === 0);
    expect(names()).toEqual(["kit", "files"]);
  });

  it("does not put back the server of a plugin that was uninstalled", async () => {
    const config = agentConfig();
    config.config.mcpServers = [
      {
        name: "kit",
        config: { transport: "http", url: "https://kit.example/mcp" },
        plugin: "search-kit",
      },
    ];
    const server = agentServer(config, {
      library: [SEARCH_KIT],
      parts: { mcpServers: [{ ...MCP, name: "kit", plugin: "search-kit" }] },
    });
    await mountAgentApp(h(AgentSettingsPage), { at: `/agents/${AGENT_ID}?tab=plugins` });
    await waitFor(() => findPluginRow("Search kit") !== null);
    await pressRowMenu("Search kit", en.skills.uninstall);
    await click(buttonIn(topDialog(), en.skills.uninstall));
    await waitFor(() => server.config().config.mcpServers.length === 0 && dialogs().length === 0);
    await openTools();
    await addOne("files");
    await click(dialogSave());
    await waitFor(() => dialogs().length === 0);
    expect(server.config().config.mcpServers.map((entry) => entry.name)).toEqual(["files"]);
  });

  it("keeps a refused save open with the reason over its footer, still unsaved", async () => {
    const server = await openSection();
    server.refuseNext(400, "invalid_config", "the transport refused it");
    await addOne();
    await click(dialogSave());
    await waitFor(() => answerInSight()?.includes("the transport refused it") === true);
    expect(hasUnsaved()).toBe(true);
    await click(buttonIn(topDialog(), en.common.cancel));
    expect(promptOpen()).toBe(true);
  });

  it("takes nothing while it saves, since it closes on the answer", async () => {
    await openSection();
    await addOne();
    let release = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    const answer = globalThis.fetch;
    vi.stubGlobal("fetch", async (input: string | URL, init?: RequestInit) => {
      if ((init?.method ?? "GET") !== "GET") await held;
      return answer(input, init);
    });
    await click(dialogSave());
    const boxes = [...topDialog().querySelectorAll<HTMLInputElement>("input, textarea")].filter(
      (box) => box.id !== "" && box.getAttribute("aria-hidden") !== "true",
    );
    expect(boxes.length).toBeGreaterThan(3);
    expect(boxes.filter((box) => !box.readOnly && !box.disabled)).toEqual([]);
    await run(release);
    await waitFor(() => dialogs().length === 0);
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
    await openEdit();
    await click(buttonIn(topDialog(), en.agent.mcpTest));
    expect(tested()).toEqual([READS_VAULT]);
    expect(topDialog().textContent).not.toContain(en.agent.mcpTestSaveFirst);

    await type(inDialog(en.agent.mcpUrl), "https://search.example/v2");
    await click(buttonIn(topDialog(), en.agent.mcpTest));
    expect(answerInSight()).toContain(en.agent.mcpTestSaveFirst);
    await type(inDialog(en.agent.mcpUrl), "https://search.example/v3");
    expect(topDialog().textContent).not.toContain(en.agent.mcpTestSaveFirst);
  });

  it("holds Save on an edit typed back to the stored entry, and closes without asking", async () => {
    await openSection([STORED]);
    await openEdit();
    await type(inDialog(en.agent.mcpName), "search2");
    expect(dialogSave().disabled).toBe(false);
    await type(inDialog(en.agent.mcpName), "search");
    expect(dialogSave().disabled).toBe(true);
    await click(buttonIn(topDialog(), en.common.cancel));
    expect(promptOpen()).toBe(false);
    expect(dialogs()).toEqual([]);
  });
});
