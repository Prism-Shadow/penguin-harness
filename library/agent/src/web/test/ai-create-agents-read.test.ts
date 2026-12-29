// @vitest-environment jsdom
/**
 * Who does the work in a "Create with AI" dialog: a list that could not be read is said, never that there is no Agent, and a press before the list is there waits for it.
 */
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { createElement as h } from "react";
import { AiCreateModal } from "@prismshadow/penguin-library-agent/web/ai-create";
import { en, setActiveStrings, zh } from "@prismshadow/penguin-web/internal";
import {
  PROJECT_ID,
  agentServer,
  mountAgentApp,
  topDialog,
} from "@prismshadow/penguin-web/test-helpers/agent-app";
import { unmountAll, waitFor, waitForMotion } from "@prismshadow/penguin-web/test-helpers/dom";

const AGENTS = new RegExp(`/projects/${PROJECT_ID}/agents$`);

const Dialog = ({ machineId = null }: { machineId?: string | null }) =>
  h(AiCreateModal, { open: true, onClose: () => undefined, title: "T", examples: [], machineId });
const open = (machineId: string | null = null) =>
  mountAgentApp(h(Dialog, { machineId }), { route: "/here", at: "/here" });

const words = () => topDialog().textContent ?? "";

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
    // It is read again for a while first (lib/ask-again.ts).
    await waitForMotion(() => document.querySelector("[data-list-failed]") !== null, 12_000);
    expect(words()).toContain(en.listFailed.agents);
    expect(words()).not.toContain(en.aiCreate.noAgent);
  }, 15_000);
});
