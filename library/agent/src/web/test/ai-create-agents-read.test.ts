// @vitest-environment jsdom
/**
 * Who does the work in a "Create with AI" dialog, while the Agents are read
 * (library/agent/src/web/ai-create/ai-create-modal.tsx), and the presses that hand a failed
 * plugin to an Agent (`useAgentsToAsk` in lib/machine-agent-lists.ts).
 *
 * - Given the list is on its way, then nothing is said about it; given it comes, then its Agent.
 * - Given it could not be read, then that is said, never that there is no Agent.
 * - Given an empty list, then there is no Agent.
 * - Given a machine nobody has asked yet, when the dialog opens, then its Agents are read.
 * - Given a press before the list is there, then it waits for the list and opens the chat.
 */
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { createElement as h } from "react";
import { AiCreateModal } from "@prismshadow/penguin-library-agent/web/ai-create";
import { usePluginRepair } from "@prismshadow/penguin-library-plugin/web/plugin-repair";
import { en, setActiveStrings, zh } from "@prismshadow/penguin-web/internal";
import {
  PROJECT_ID,
  agentServer,
  buttonIn,
  mountAgentApp,
  topDialog,
} from "@prismshadow/penguin-web/test-helpers/agent-app";
import {
  click,
  run,
  unmountAll,
  waitFor,
  waitForMotion,
} from "@prismshadow/penguin-web/test-helpers/dom";

const AGENTS = new RegExp(`/projects/${PROJECT_ID}/agents$`);
const MACHINE = { machineId: "m1", alias: "build-box", agents: ["far"] };

const Dialog = ({ machineId = null }: { machineId?: string | null }) =>
  h(AiCreateModal, { open: true, onClose: () => undefined, title: "T", examples: [], machineId });
const open = (machineId: string | null = null) =>
  mountAgentApp(h(Dialog, { machineId }), { route: "/here", at: "/here" });

const words = () => topDialog().textContent ?? "";
const settle = () => run(() => new Promise((done) => setTimeout(done, 50)));

beforeAll(() => setActiveStrings(en));
afterAll(() => setActiveStrings(zh));
afterEach(async () => {
  await unmountAll();
  localStorage.clear();
});

describe("who does the work, in a dialog of the AI path", () => {
  it("is not said before the list is there", async () => {
    const list = agentServer().holdNext(null, AGENTS);
    await open();
    await waitFor(() => document.querySelector('[role="dialog"]') !== null);
    await settle();
    expect(words()).not.toContain(en.aiCreate.noAgent);
    expect(document.querySelector("[data-list-failed]")).toBeNull();
    await run(() => list.release());
    await waitFor(() => words().includes(en.aiCreate.byAgent("Helper")));
  });

  it("is a list that could not be loaded, when it could not", async () => {
    const server = agentServer();
    for (let i = 0; i < 9; i += 1) server.failNext(null, AGENTS);
    await open();
    // It is read again for a while first (lib/read-until-listed.ts).
    await waitForMotion(() => document.querySelector("[data-list-failed]") !== null, 12_000);
    expect(words()).toContain(en.listFailed.agents);
    expect(words()).not.toContain(en.aiCreate.noAgent);
  }, 15_000);

  it("is a machine's own Agent, read there when nobody has yet", async () => {
    const server = agentServer(undefined, { machines: [MACHINE] });
    const list = server.holdNext("m1", AGENTS);
    await open("m1");
    await waitFor(() => document.querySelector('[role="dialog"]') !== null);
    await settle();
    expect(words()).not.toContain(en.aiCreate.noAgent);
    await run(() => list.release());
    await waitFor(() => /\bfar\b/.test(words()));
  });
});

describe("a failed plugin handed to an Agent", () => {
  function Page() {
    const { repair, modal } = usePluginRepair();
    const target = { specifier: "@acme/unmet", disabled: true, reason: "x" };
    return h("div", null, h("button", { onClick: () => repair(target) }, "Go"), modal);
  }

  it("waits for a list that is still on its way", async () => {
    const list = agentServer().holdNext(null, AGENTS);
    const router = await mountAgentApp(h(Page), { route: "/here", at: "/here" });
    await waitFor(() => buttonIn(document.body, "Go") !== undefined);
    await click(buttonIn(document.body, "Go"));
    await click(buttonIn(topDialog(), en.plugins.repairOpen));
    await settle();
    expect(document.body.textContent).not.toContain(en.plugins.repairNoAgent);
    await run(() => list.release());
    await waitFor(() => router.state.location.pathname.startsWith("/chat"));
    expect(router.state.location.state).toMatchObject({ agentId: "helper" });
  });
});
