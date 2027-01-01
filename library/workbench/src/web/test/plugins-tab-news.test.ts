// @vitest-environment jsdom
/**
 * News of an Agent's workbenches while its settings page's Plugins tab is open: a burst of it is
 * one more read, not one read per item.
 *
 * Right after a server start, listing an Agent's workbenches loads every one of them, and each
 * load tells the page (`workbench_updated`, forwarded as WORKBENCH_UPDATED_EVENT). The tab reads
 * its lists again on that news, and the app reads its Agent list again.
 *
 * - Given the tab's first read of the workbenches is still out, when the news of five loads
 *   arrives, then once that read answers the tab reads its lists once more — the newest ones on
 *   screen — and not once per load.
 * - Given the tab is open, when the news of five loads arrives at once, then the Agent list is
 *   read at most twice — the read the first item starts and one after it — not five times.
 */
import { WORKBENCH_UPDATED_EVENT } from "@prismshadow/penguin-library-workbench/web/workbenches/workbench-tabs";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { createElement as h } from "react";
import { setActiveStrings, zh, en } from "@prismshadow/penguin-web/internal";
import { AgentSettingsPage } from "@prismshadow/penguin-library-agent/web/agents/agent-settings-page";
import {
  AGENT_ID,
  PROJECT_ID,
  agentConfig,
  agentServer,
  mountAgentApp,
} from "@prismshadow/penguin-web/test-helpers/agent-app";
import { unmountAll, waitFor } from "@prismshadow/penguin-web/test-helpers/dom";

const PAGE = `/agents/${AGENT_ID}`;
const WORKBENCHES = /\/agents\/helper\/workbenches$/;
const AGENTS = new RegExp(`^/api/projects/${PROJECT_ID}/agents$`);

/** The tab drew its lists: no waiting state is left on the page. */
const settled = () =>
  document.querySelector('[role="tablist"]') !== null &&
  document.querySelectorAll(".ui-waiting").length === 0;

/** The server says one of the Agent's workbenches loaded. */
const loaded = () =>
  window.dispatchEvent(
    new CustomEvent(WORKBENCH_UPDATED_EVENT, {
      detail: { projectId: PROJECT_ID, agentId: AGENT_ID },
    }),
  );

describe("workbench news on the Plugins tab", () => {
  beforeAll(() => setActiveStrings(en));
  afterAll(() => setActiveStrings(zh));
  afterEach(async () => {
    await unmountAll();
  });

  it("keeps Skills usable without registering Workbench or requesting its inventory", async () => {
    const server = agentServer(agentConfig());
    await mountAgentApp(h(AgentSettingsPage), { at: `${PAGE}?tab=skills`, withWorkbenches: false });
    await waitFor(() =>
      Array.from(document.querySelectorAll("button")).some(
        (b) => b.textContent === en.skills.importSkill && !b.disabled,
      ),
    );
    expect(server.requests().some((r) => WORKBENCHES.test(r.path))).toBe(false);
    expect(document.querySelector('[role="tablist"]')?.textContent).not.toContain(
      en.agentPlugins.subPages.workbenches,
    );
  });

  it("keeps the loaded Skills list on screen if a background read fails", async () => {
    const server = agentServer(agentConfig());
    await mountAgentApp(h(AgentSettingsPage), { at: `${PAGE}?tab=skills` });
    await waitFor(() => document.querySelector("textarea") !== null);
    const reads = () => server.requests().filter((r) => WORKBENCHES.test(r.path)).length;
    const before = reads();
    server.failNext(null, WORKBENCHES);
    loaded();
    await waitFor(() => reads() > before);
    expect(document.querySelector("textarea")).not.toBeNull();
  });

  it("reads the lists once more after a burst of news that came while a read was out", async () => {
    const server = agentServer(agentConfig());
    const first = server.holdNext(null, WORKBENCHES);
    await mountAgentApp(h(AgentSettingsPage), { at: `${PAGE}?tab=plugins` });
    await waitFor(() => document.querySelector('[role="tablist"]') !== null);

    for (let i = 0; i < 5; i++) loaded();
    first.release();

    const reads = () => server.requests().filter((r) => WORKBENCHES.test(r.path)).length;
    await waitFor(() => reads() >= 2);
    // Whatever was still to come has had its turn.
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(reads()).toBe(2);
    await waitFor(() => settled());
  });

  it("reads the Agent list at most twice for a burst of news", async () => {
    const server = agentServer(agentConfig());
    await mountAgentApp(h(AgentSettingsPage), { at: `${PAGE}?tab=plugins` });
    await waitFor(() => settled());
    const agentReads = () => server.requests().filter((r) => AGENTS.test(r.path)).length;
    const before = agentReads();

    for (let i = 0; i < 5; i++) loaded();

    await waitFor(() => agentReads() > before);
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(agentReads() - before).toBeLessThanOrEqual(2);
  });
});
