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
 * - A save writes first and checks the connection after it. Once the server answers with its tools
 *   the dialog closes without asking; until then it can be closed, and a late answer changes nothing.
 * - Where the check fails, the dialog says that the entry is saved and why it doesn't connect, or
 *   which vault keys are missing, and edits that entry: the next save replaces or renames it.
 * - A server that wants a sign-in gets it in the same dialog, and the connection is checked again
 *   after it. Who may not sign in reads who has to. The list offers the sign-in with a button.
 * - Text typed during the check is neither closed over nor covered by the sign-in, and only the
 *   newest save's check is heard.
 * - A refused save keeps the dialog open with the reason at its foot, still unsaved.
 * - An edit typed back to the stored entry is no change: Save stays held, and Cancel asks
 *   nothing.
 * - The connection test sends an untouched saved entry as it is saved; an edited entry that reads
 *   the vault is told to save first, said beside the button rather than as a failure, until the
 *   next edit.
 * - A test says how much the server's tools add to every request, where direct or on demand is
 *   chosen; choosing on demand asks for a description, and choosing back is no change.
 * - A test that finds a sign-in wanted offers it: with the save, or at once for a stored entry.
 */
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { createElement as h, Fragment } from "react";
import type { MCPServerConfig } from "@prismshadow/penguin-core/interfaces";
import type { AgentMcpServerItem } from "@prismshadow/penguin-server/api";
import { hasUnsaved, Toaster } from "@prismshadow/penguin-ui";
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
import { json } from "@prismshadow/penguin-web/test-helpers/fetch";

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

async function openSection(
  initial: MCPServerConfig[] = [],
  options: Parameters<typeof agentServer>[1] = {},
) {
  const server = agentServer(undefined, options);
  await mountAgentApp(
    h(Fragment, null, h(McpServersSection, { agentId: AGENT_ID, initial }), h(Toaster)),
    {
      at: `/agents/${AGENT_ID}`,
    },
  );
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

  describe("the check after a save", () => {
    const FAILS = { ok: false, error: "connect ECONNREFUSED" };
    const text = () => topDialog().textContent ?? "";
    const names = (server: Awaited<ReturnType<typeof openSection>>) =>
      server.config().config.mcpServers.map(({ name }) => name);
    const saveNew = async () => {
      await addOne();
      await click(dialogSave());
    };

    it("says that the entry is saved and why it doesn't connect, and edits it from then on", async () => {
      const server = await openSection();
      server.answerMcpTest(() => FAILS);
      await saveNew();
      await waitFor(() => text().includes(en.agent.mcpSaved(en.agent.mcpTestFail(FAILS.error))));
      expect(names(server)).toEqual(["files"]);
      expect(dialogSave().disabled).toBe(true);

      await type(inDialog(en.agent.mcpUrl), "https://files.example/v2");
      await click(dialogSave());
      await waitFor(() => text().includes(FAILS.error));
      server.answerMcpTest(() => ({ ok: true, tools: ["a"] }));
      await type(inDialog(en.agent.mcpName), "docs");
      await click(dialogSave());
      await waitFor(() => dialogs().length === 0);
      expect(server.config().config.mcpServers).toEqual([
        { name: "docs", config: { transport: "http", url: "https://files.example/v2" } },
      ]);
    });

    it("names the vault keys that are missing", async () => {
      const files: AgentMcpServerItem = {
        name: "files",
        transport: "http",
        target: "",
        missingKeys: ["FILES_TOKEN"],
        signIn: false,
      };
      const server = await openSection([], { parts: { mcpServers: [files] } });
      server.answerMcpTest(() => ({ ok: false, error: "needs setup" }));
      await saveNew();
      await waitFor(() => text().includes(en.plugins.mcpNeedsSetup(["FILES_TOKEN"])));
      expect(text()).toContain(en.plugins.mcpSetUpWhere);
      server.refuseNext(400, "invalid_config", "the transport refused it");
      await type(inDialog(en.agent.mcpUrl), "https://files.example/v2");
      await click(dialogSave());
      await waitFor(() => text().includes("the transport refused it"));
    });

    it("can be left while it runs: the entry stays, and a late answer does nothing", async () => {
      const server = await openSection();
      server.answerMcpTest(() => ({ ok: true, tools: ["a", "b", "c", "d", "e"] }));
      const check = server.holdNext(null, /mcp-test$/);
      await saveNew();
      await waitFor(() => text().includes(en.agent.mcpSaved(en.agent.mcpChecking)));
      await click(buttonIn(topDialog(), en.common.close));
      expect(dialogs()).toEqual([]);
      await click(button(en.agent.mcpAdd));
      check.release();
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(dialogs()).toHaveLength(1);
      expect(document.body.textContent).not.toContain(en.agent.mcpTestOk(5));
      expect(names(server)).toEqual(["files"]);
    });

    it("hears the newest save only, and doesn't close over typed text", async () => {
      const server = await openSection();
      server.answerMcpTest(({ config }) =>
        config.url === "https://files.example/mcp" ? FAILS : { ok: true, tools: ["a", "b", "c"] },
      );
      const first = server.holdNext(null, /mcp-test$/);
      await saveNew();
      await type(inDialog(en.agent.mcpUrl), "https://files.example/v2");
      const second = server.holdNext(null, /mcp-test$/);
      await click(dialogSave());
      first.release();
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(text()).not.toContain(FAILS.error);
      expect(text()).toContain(en.agent.mcpSaved(en.agent.mcpChecking));
      await type(inDialog(en.agent.mcpName), "typed");
      second.release();
      await waitFor(() => document.body.textContent!.includes(en.agent.mcpTestOk(3)));
      expect(inDialog(en.agent.mcpName).value).toBe("typed");
    });
  });

  describe("a server that wants a sign-in", () => {
    const t = en.mcpAuth;
    const FILES = {
      name: "files",
      config: { transport: "http", url: "https://files.example/mcp" },
    };
    let signedIn: boolean;
    const openGuarded = async (
      initial: MCPServerConfig[] = [],
      options?: Parameters<typeof agentServer>[1],
    ) => {
      signedIn = false;
      const server = agentServer(undefined, options);
      server.answerMcpTest(() =>
        signedIn ? { ok: true, tools: ["a", "b"] } : { ok: false, signInRequired: true },
      );
      const rest = globalThis.fetch;
      vi.stubGlobal("fetch", (input: string, init?: RequestInit) => {
        if (!input.includes("/mcp-oauth")) return rest(input, init);
        if (input.endsWith("/paste")) signedIn = true;
        return Promise.resolve(
          json(
            input.endsWith("/start")
              ? {
                  flowId: "f1",
                  // The way back is another origin than the page's: the address is asked for.
                  authorizeUrl: "https://login.example/a?redirect_uri=http://127.0.0.1:1/callback",
                  authorizationHost: "login.example",
                  serverHost: "files.example",
                  scopes: [],
                }
              : input.endsWith("/paste")
                ? { status: "done" }
                : { servers: [{ name: "files", signedIn }] },
          ),
        );
      });
      await mountAgentApp(
        h(Fragment, null, h(McpServersSection, { agentId: AGENT_ID, initial }), h(Toaster)),
        {
          at: `/agents/${AGENT_ID}`,
        },
      );
      await waitFor(() => hasButton(en.agent.mcpAdd));
      vi.stubGlobal("open", vi.fn());
      return server;
    };
    const signInHere = async () => {
      await waitFor(() => topDialog().textContent!.includes("login.example"));
      expect(dialogs()).toHaveLength(1);
      expect(window.open).not.toHaveBeenCalled();
      await click(buttonIn(topDialog(), t.signIn));
      expect(window.open).toHaveBeenCalledOnce();
      await type(inDialog(t.addressLabel), "http://127.0.0.1:1/callback?code=c&state=s");
      await click(buttonIn(topDialog(), t.finish));
      await waitFor(() => dialogs().length === 0);
      expect(document.body.textContent).toContain(en.agent.mcpTestOk(2));
    };

    it("is signed in to where it was saved, and then checked again", async () => {
      const server = await openGuarded();
      await addOne();
      await click(dialogSave());
      await signInHere();
      expect(server.config().config.mcpServers).toEqual([FILES]);
    });

    it("can be signed in to later, from its row", async () => {
      const server = await openGuarded();
      await addOne();
      await click(dialogSave());
      await waitFor(() => hasButton(t.later));
      await click(button(t.later));
      expect(dialogs()).toEqual([]);
      expect(server.config().config.mcpServers).toEqual([FILES]);
      await waitFor(() => hasButton(t.signIn));
      expect(document.querySelector(`[aria-label="${t.needsSignIn}"]`)).not.toBeNull();
    });

    it("tells a member who has to sign in", async () => {
      await openGuarded([], { role: "member" });
      await addOne();
      await click(dialogSave());
      await waitFor(() => topDialog().textContent!.includes(en.agent.mcpSaved(t.ownerSignsIn)));
      expect(hasButton(t.signIn)).toBe(false);
    });

    it("is offered by a test, with the save or at once for a stored entry", async () => {
      const server = await openGuarded();
      await addOne();
      await click(buttonIn(topDialog(), en.agent.mcpTest));
      await waitFor(() => hasButton(t.saveAndSignIn));
      expect(server.config().config.mcpServers).toEqual([]);
      await click(button(t.saveAndSignIn));
      await signInHere();
      expect(server.config().config.mcpServers).toEqual([FILES]);

      await unmountAll();
      await openGuarded([FILES]);
      await click(button(en.common.edit));
      await click(buttonIn(topDialog(), en.agent.mcpTest));
      await waitFor(() => topDialog().textContent!.includes(t.testSignIn));
      await click(buttonIn(topDialog(), t.signIn));
      await signInHere();
    });
  });
});
