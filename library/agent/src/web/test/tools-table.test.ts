// @vitest-environment jsdom
/**
 * The built-in tools on an Agent's Tools part (the agents feature's tools-form.ts and
 * agent-tools.tsx): a row each, with what the tool may do, and a menu for the rest.
 *
 * - A permission shows as a choice in words and is written at once, as its wire value, with the
 *   rest of the table as stored; a refused one goes back and says why.
 * - A row says its limits only where the tool has some of its own.
 * - The menu's form holds the two limits and the call description: Save sends the table with that
 *   tool changed, one Save for all three; closing it with typed edits asks.
 * - A number the server refuses is named under its box on Save and nothing is sent; a cleared box
 *   drops the override.
 * - Deleting asks first: Cancel does nothing, confirming removes only that tool, a refusal keeps it
 *   and the question, and every tool can be removed.
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createElement as h } from "react";
import { hasUnsaved } from "@prismshadow/penguin-kit";
import { hearToasts } from "@prismshadow/penguin-web/test-helpers/toasts";
import { setActiveStrings, zh, en } from "@prismshadow/penguin-web/internal";
import { AgentSettingsPage } from "@prismshadow/penguin-library-agent/web/agents/agent-settings-page";
import {
  AGENT_ID,
  agentConfig,
  agentServer,
  mountAgentApp,
  topDialog,
} from "@prismshadow/penguin-web/test-helpers/agent-app";
import {
  button,
  click,
  dialogs,
  field,
  hasButton,
  type,
  unmountAll,
  waitFor,
} from "@prismshadow/penguin-web/test-helpers/dom";

const STORED_TOOLS = agentConfig().config.toolsBuiltin;

async function openTools() {
  const server = agentServer();
  await mountAgentApp(h(AgentSettingsPage), {
    at: `/agents/${AGENT_ID}?tab=tools`,
  });
  await waitFor(() => hasButton(en.agent.actionsFor("exec_command")));
  return { server };
}

const permission = (name: string) => button(`${name} ${en.agent.toolPermission}`);
/** Opens a tool's "…" and chooses the entry named `label`. */
async function choose(name: string, label: string) {
  await click(button(en.agent.actionsFor(name)));
  await waitFor(() => document.querySelector('[role="menuitem"]') !== null);
  const entry = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find(
    (el) => el.textContent === label,
  )!;
  await click(entry);
}
const openLimits = async (name: string) => {
  await choose(name, en.agent.home.toolEdit);
  await waitFor(() => dialogs().length === 1);
};
const timeout = () => field(en.agent.toolTimeout);
const rowOf = (name: string) =>
  permission(name).closest<HTMLElement>('[data-slot="item"]')!.textContent!;
type ToolsBody = { config: { toolsBuiltin: typeof STORED_TOOLS } };
const tableSent = (server: ReturnType<typeof agentServer>, i: number) =>
  (server.writes("/config")[i]!.body as ToolsBody).config.toolsBuiltin;

describe("the built-in tools", () => {
  beforeAll(() => setActiveStrings(en));
  afterAll(() => setActiveStrings(zh));
  let heard: ReturnType<typeof hearToasts>;
  beforeEach(() => {
    heard = hearToasts();
  });
  afterEach(async () => {
    await unmountAll();
  });

  async function pickReadOnly(name: string) {
    await click(permission(name));
    // A kit Select opened over a chosen value ignores the press that opened it for a moment;
    // a person's next press comes later than that.
    await new Promise((resolve) => setTimeout(resolve, 450));
    await click(
      [...document.querySelectorAll<HTMLElement>('[role="option"]')].findLast((el) =>
        el.textContent?.includes(en.agent.permissionReadLabel),
      )!,
    );
  }

  it("writes a permission at once, as its wire value, and nothing else of the table", async () => {
    const { server } = await openTools();
    await pickReadOnly("exec_command");
    await waitFor(() => server.writes("/config").length === 1);
    expect(tableSent(server, 0)).toEqual(
      STORED_TOOLS.map((t) => (t.name === "exec_command" ? { ...t, permission: "r" } : t)),
    );
    expect(permission("exec_command").textContent).toContain(en.agent.permissionReadLabel);
    expect(hasUnsaved()).toBe(false);
  });

  it("puts a refused permission back and says why", async () => {
    const { server } = await openTools();
    const before = permission("exec_command").textContent;
    server.refuseNext(400, "invalid_config");
    await pickReadOnly("exec_command");
    await waitFor(() => heard.length > 0);
    expect(heard.map(([kind]) => kind)).toEqual(["error"]);
    expect(permission("exec_command").textContent).toBe(before);
    expect(server.config().config.toolsBuiltin).toEqual(STORED_TOOLS);
  });

  it("says a tool's limits only where it has its own", async () => {
    await openTools();
    expect(rowOf("exec_command")).toContain(en.agent.home.toolLimits(60000, undefined)!);
    expect(rowOf("read_file")).not.toMatch(/\d/);
  });

  it("saves the limits and the call description of one tool together", async () => {
    const { server } = await openTools();
    await openLimits("read_file");
    await type(timeout(), "90000");
    await click(topDialog().querySelector<HTMLElement>('[role="switch"]')!);
    expect(server.writes()).toEqual([]);
    await click(button(en.common.save));
    await waitFor(() => server.writes("/config").length === 1);
    expect(tableSent(server, 0)).toEqual(
      STORED_TOOLS.map((t) =>
        t.name === "read_file" ? { ...t, timeoutMs: 90000, call_description: true } : t,
      ),
    );
    await waitFor(() => !hasUnsaved());
  });

  it("asks before typed limits are thrown away", async () => {
    await openTools();
    await openLimits("exec_command");
    await type(timeout(), "90000");
    await click(button(en.common.cancel));
    expect(hasButton(en.common.discard)).toBe(true);
    await click(button(en.common.discard));
    expect(hasUnsaved()).toBe(false);
  });

  it("names a refused number on Save and writes nothing; a cleared override is dropped", async () => {
    const { server } = await openTools();
    await openLimits("exec_command");
    await type(timeout(), "0");
    expect(document.body.textContent).not.toContain(en.agent.numberInvalid);
    await click(button(en.common.save));
    expect(document.body.textContent).toContain(en.agent.numberInvalid);
    expect(server.writes("/config")).toEqual([]);
    await type(timeout(), "");
    expect(document.body.textContent).not.toContain(en.agent.numberInvalid);
    await click(button(en.common.save));
    await waitFor(() => server.writes("/config").length === 1);
    expect(tableSent(server, 0).find((t) => t.name === "exec_command")).not.toHaveProperty(
      "timeoutMs",
    );
  });

  it("asks before a tool is removed, keeps it on a refusal, and can remove them all", async () => {
    const { server } = await openTools();
    await choose("read_file", en.common.delete);
    expect(document.querySelector('[role="alertdialog"]')?.textContent).toContain(
      "can no longer use",
    );
    await click(button(en.common.cancel));
    expect(server.writes()).toEqual([]);

    server.refuseNext(400, "invalid_config");
    await choose("read_file", en.common.delete);
    await click(button(en.common.delete));
    expect(server.config().config.toolsBuiltin).toEqual(STORED_TOOLS);
    await click(button(en.common.delete));
    expect(server.config().config.toolsBuiltin.map((t) => t.name)).toEqual(["exec_command"]);

    await waitFor(() => !hasButton(en.agent.actionsFor("read_file")));
    await choose("exec_command", en.common.delete);
    await click(button(en.common.delete));
    expect(server.config().config.toolsBuiltin).toEqual([]);
    await waitFor(() => document.body.textContent!.includes(en.agent.home.noTools));
  });
});
