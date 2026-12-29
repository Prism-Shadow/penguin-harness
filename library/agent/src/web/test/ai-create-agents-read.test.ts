// @vitest-environment jsdom
/**
 * Who does the work in a "Create with AI" dialog: a list that could not be read is said, never that there is no Agent, and a press before the list is there waits for it.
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
  it("is a list that could not be loaded, when it could not", async () => {
    const server = agentServer();
    for (let i = 0; i < 9; i += 1) server.failNext(null, AGENTS);
    await open();
    // It is read again for a while first (lib/read-until-listed.ts).
    await waitForMotion(() => document.querySelector("[data-list-failed]") !== null, 12_000);
    expect(words()).toContain(en.listFailed.agents);
    expect(words()).not.toContain(en.aiCreate.noAgent);
  }, 15_000);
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
