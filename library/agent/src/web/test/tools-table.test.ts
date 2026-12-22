// @vitest-environment jsdom
/**
 * The built-in tools table on the Agent settings Tools tab (the agents feature's tools-form.ts and
 * the tab in agent-settings-page.tsx): a typed table with deletable rows and a
 * `call_description` switch on each row that commits on its own.
 *
 * - Permissions show semantic choices; a choice is saved as its wire value only on Save.
 * - Deleting asks first: Cancel does nothing; confirmation removes only that tool while keeping
 *   other typed edits unsent. A later Save cannot resurrect it, and every tool can be removed.
 * - A refused deletion keeps the row and draft; retrying once commits one removal.
 * - The switch writes at once: the stored table with that one row flipped. A timeout typed
 *   beside it is neither sent nor reset — it stays typed and unsaved.
 * - A flip alone leaves nothing unsaved, so leaving the tab after it asks nothing.
 * - A later Save lays the typed cells over the table as it now is, so it never undoes the flip.
 * - A refused flip puts the switch back and says why.
 * - A cell holding a number the server refuses is named under it and holds Save; a cell cleared
 *   of an override is a valid change that drops the override.
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createElement as h } from "react";
import { hasUnsaved, toastStore } from "@prismshadow/penguin-ui";
import { setActiveStrings, zh, en } from "@prismshadow/penguin-web/internal";
import { AgentSettingsPage } from "@prismshadow/penguin-library-agent/web/agents/agent-settings-page";
import {
  AGENT_ID,
  agentConfig,
  agentServer,
  mountAgentApp,
  whereIs,
} from "@prismshadow/penguin-web/test-helpers/agent-app";
import {
  button,
  click,
  field,
  hasButton,
  type,
  unmountAll,
  waitFor,
} from "@prismshadow/penguin-web/test-helpers/dom";

/** The switch named `label`: the kit's switch, whatever element it is drawn on. */
function switchNamed(label: string): HTMLElement {
  const found = [...document.querySelectorAll<HTMLElement>('[role="switch"]')].find(
    (s) => s.getAttribute("aria-label") === label,
  );
  if (found === undefined) throw new Error(`no switch named ${JSON.stringify(label)}`);
  return found;
}

const STORED_TOOLS = agentConfig().config.toolsBuiltin;

async function openTools() {
  const server = agentServer();
  const router = await mountAgentApp(h(AgentSettingsPage), {
    at: `/agents/${AGENT_ID}?tab=tools`,
  });
  await waitFor(() => document.querySelector('[role="switch"]') !== null);
  return { server, router };
}

const timeout = () => field(`exec_command ${en.agent.toolTimeout}`);
const readFileSwitch = () => switchNamed(`read_file ${en.agent.toolCallDescription}`);
const save = () => button(en.common.save);
type ToolsBody = { config: { toolsBuiltin: typeof STORED_TOOLS } };
const tableSent = (server: ReturnType<typeof agentServer>, i: number) =>
  (server.writes("/config")[i]!.body as ToolsBody).config.toolsBuiltin;

describe("the built-in tools table", () => {
  beforeAll(() => setActiveStrings(en));
  afterAll(() => setActiveStrings(zh));
  beforeEach(() => toastStore.setState({ items: [] }));
  afterEach(async () => {
    await unmountAll();
  });

  it("presents semantic permissions and saves their wire values with the table", async () => {
    const { server } = await openTools();
    await click(button(`exec_command ${en.agent.toolPermission}`));
    // A kit Select opened over a chosen value ignores the press that opened it for a moment;
    // a person's next press comes later than that.
    await new Promise((resolve) => setTimeout(resolve, 450));
    const pick = [...document.querySelectorAll<HTMLElement>('[role="option"]')].findLast((el) =>
      el.textContent?.includes(en.agent.permissionReadLabel),
    )!;
    await click(pick);
    expect(server.writes()).toEqual([]);
    expect(button(`exec_command ${en.agent.toolPermission}`).textContent).toContain("Read-only");
    await click(save());
    expect(tableSent(server, 0).find((t) => t.name === "exec_command")?.permission).toBe("r");
  });

  it("confirms each deletion, preserves another draft and never restores removed tools on Save", async () => {
    const { server } = await openTools();
    await type(timeout(), "90000");
    await click(button(en.agent.deleteToolNamed("read_file")));
    expect(document.querySelector('[role="alertdialog"]')?.textContent).toContain(
      "can no longer use",
    );
    await click(button(en.common.cancel));
    expect(server.writes()).toEqual([]);
    await click(button(en.agent.deleteToolNamed("read_file")));
    await click(button(en.common.delete));
    expect(tableSent(server, 0).map((t) => t.name)).toEqual(["exec_command"]);
    expect(tableSent(server, 0)[0]?.timeoutMs).toBe(60000);
    expect(timeout().value).toBe("90000");
    expect(hasUnsaved()).toBe(true);
    expect(hasButton(en.agent.deleteToolNamed("read_file"))).toBe(false);
    await click(save());
    expect(tableSent(server, 1).map((t) => t.name)).toEqual(["exec_command"]);
    expect(tableSent(server, 1)[0]?.timeoutMs).toBe(90000);
    await click(button(en.agent.deleteToolNamed("exec_command")));
    await click(button(en.common.delete));
    expect(tableSent(server, 2)).toEqual([]);
    expect(hasUnsaved()).toBe(false);
  });

  it("retains the tool and unsaved cells after a refused deletion, then retries", async () => {
    const { server } = await openTools();
    await type(timeout(), "90000");
    server.refuseNext(400, "invalid_config");
    await click(button(en.agent.deleteToolNamed("exec_command")));
    await click(button(en.common.delete));
    expect(server.config().config.toolsBuiltin).toEqual(STORED_TOOLS);
    expect(timeout().value).toBe("90000");
    expect(hasUnsaved()).toBe(true);
    await click(button(en.common.delete));
    expect(server.config().config.toolsBuiltin.map((t) => t.name)).toEqual(["read_file"]);
    expect(hasUnsaved()).toBe(false);
  });

  it("writes a flipped switch at once, alone, and leaves the typed timeout typed and unsent", async () => {
    const { server } = await openTools();
    await type(timeout(), "90000");
    await click(readFileSwitch());
    await waitFor(() => server.writes("/config").length === 1);
    expect(tableSent(server, 0)).toEqual(
      STORED_TOOLS.map((t) => (t.name === "read_file" ? { ...t, call_description: true } : t)),
    );
    await waitFor(() => readFileSwitch().getAttribute("aria-checked") === "true");
    expect(timeout().value).toBe("90000");
    expect(save().disabled).toBe(false);
    expect(hasUnsaved()).toBe(true);
  });

  it("leaves the tab without asking after a flip alone", async () => {
    const { server, router } = await openTools();
    await click(readFileSwitch());
    await waitFor(() => server.writes("/config").length === 1);
    expect(hasUnsaved()).toBe(false);
    await click(button(en.agent.tabRuntime));
    expect(hasButton(en.common.discard)).toBe(false);
    expect(whereIs(router)).toBe(`/agents/${AGENT_ID}?tab=runtime`);
  });

  it("saves the typed cells over the table as it now is, keeping an earlier flip", async () => {
    const { server } = await openTools();
    await type(timeout(), "90000");
    await click(readFileSwitch());
    await waitFor(() => server.writes("/config").length === 1);
    await click(save());
    await waitFor(() => server.writes("/config").length === 2);
    const sent = tableSent(server, 1);
    expect(sent.find((t) => t.name === "exec_command")?.timeoutMs).toBe(90000);
    expect(sent.find((t) => t.name === "read_file")?.call_description).toBe(true);
    await waitFor(() => save().disabled);
    expect(hasUnsaved()).toBe(false);
  });

  it("puts a refused flip back and says why", async () => {
    const { server } = await openTools();
    server.refuseNext(400, "invalid_config");
    await click(readFileSwitch());
    await waitFor(() => toastStore.getState().items.length > 0);
    expect(toastStore.getState().items.map((t) => t.kind)).toEqual(["error"]);
    expect(readFileSwitch().getAttribute("aria-checked")).toBe("false");
    expect(server.config().config.toolsBuiltin).toEqual(STORED_TOOLS);
  });

  it("names a refused number on Save and writes nothing; a cleared override is a valid change", async () => {
    const { server } = await openTools();
    await type(timeout(), "0");
    expect(document.body.textContent).not.toContain(
      en.agent.toolFieldInvalid("exec_command", en.agent.toolTimeout),
    );
    await click(save());
    expect(document.body.textContent).toContain(
      en.agent.toolFieldInvalid("exec_command", en.agent.toolTimeout),
    );
    expect(server.writes("/config")).toEqual([]);

    await type(timeout(), "");
    expect(document.body.textContent).not.toContain(
      en.agent.toolFieldInvalid("exec_command", en.agent.toolTimeout),
    );
    await click(save());
    await waitFor(() => server.writes("/config").length === 1);
    expect(tableSent(server, 0).find((t) => t.name === "exec_command")).not.toHaveProperty(
      "timeoutMs",
    );
  });
});
