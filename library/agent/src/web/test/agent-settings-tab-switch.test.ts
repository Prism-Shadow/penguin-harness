// @vitest-environment jsdom
/**
 * Switching tabs on the Agent settings page (the agents feature's agent-settings-page.tsx): one rule
 * for every tab, and no placeholder for data the page already has.
 *
 * - Given the page holds the Agent's config, the tabs drawn from it — Overview, System Prompt,
 *   Runtime and Tools — switch in without any waiting state, there and back.
 * - Given a tab that reads its own data (the Vault), while that read is out the tab holds one
 *   waiting state under its description and nothing of what the read brings; when it answers,
 *   the switch, the keys and the prompt arrive together and the wait is gone.
 * - Given a change on the Schedules tab (a task's switch), the read after it refreshes the list in
 *   place: the list stays on screen while the answer is out, and the tab never drops back to its
 *   wait.
 */
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { createElement as h } from "react";
import type { ScheduleItem } from "@prismshadow/penguin-server/api";
import { setActiveStrings, zh, en } from "@prismshadow/penguin-web/internal";
import { AgentSettingsPage } from "@prismshadow/penguin-library-agent/web/agents/agent-settings-page";
import {
  AGENT_ID,
  agentConfig,
  agentServer,
  mountAgentApp,
} from "@prismshadow/penguin-web/test-helpers/agent-app";
import {
  button,
  click,
  field,
  unmountAll,
  waitFor,
} from "@prismshadow/penguin-web/test-helpers/dom";

const PAGE = `/agents/${AGENT_ID}`;

const NIGHTLY: ScheduleItem = {
  name: "nightly-report",
  prompt: "Summarise the day.",
  enabled: true,
  startAt: "2026-11-19T02:00:00.000Z",
  period: "1d",
  status: "active",
  queued: false,
};

/** The tab's waiting state: kit-parts' Loading, a status region that is pending or shown. */
const WAIT = '[role="status"][data-state="pending"], [role="status"][data-state="shown"]';
const waits = () => document.querySelectorAll(WAIT);
const switches = () => document.querySelectorAll('[role="switch"]');

/** The switch named `label`: the kit's switch, whatever element it is drawn on. */
function switchNamed(label: string): HTMLElement {
  const found = [...document.querySelectorAll<HTMLElement>('[role="switch"]')].find(
    (s) => s.getAttribute("aria-label") === label,
  );
  if (found === undefined) throw new Error(`no switch named ${JSON.stringify(label)}`);
  return found;
}

/**
 * Every waiting state that entered the page while it was watched, however briefly: the
 * observer's records keep a node that was added and removed again before anyone looked.
 */
function watchWaits() {
  let entered = 0;
  const count = (records: MutationRecord[]) => {
    for (const record of records) {
      for (const node of record.addedNodes) {
        if (!(node instanceof Element)) continue;
        if (node.matches(WAIT)) entered++;
        entered += node.querySelectorAll(WAIT).length;
      }
    }
  };
  const observer = new MutationObserver(count);
  observer.observe(document.body, { subtree: true, childList: true });
  return () => {
    count(observer.takeRecords());
    observer.disconnect();
    return entered;
  };
}

describe("switching Agent settings tabs", () => {
  beforeAll(() => setActiveStrings(en));
  afterAll(() => setActiveStrings(zh));
  afterEach(async () => {
    await unmountAll();
  });

  it("shows no waiting state for the tabs drawn from the config the page holds", async () => {
    agentServer();
    await mountAgentApp(h(AgentSettingsPage), { at: `${PAGE}?tab=overview` });
    await waitFor(() => document.querySelector('[role="tablist"]') !== null);
    const entered = watchWaits();
    for (const tab of [
      en.agent.tabPrompt,
      en.agent.tabRuntime,
      en.agent.tabTools,
      en.agent.tabOverview,
      en.agent.tabPrompt,
    ]) {
      await click(button(tab));
      await waitFor(() => document.querySelector('[aria-selected="true"]')?.textContent === tab);
    }
    expect(field(en.agent.systemPrompt)).toBeDefined();
    expect(entered()).toBe(0);
  });

  it("holds one wait while the Vault is read, then brings its switch, keys and prompt together", async () => {
    const server = agentServer();
    await mountAgentApp(h(AgentSettingsPage), { at: `${PAGE}?tab=overview` });
    await waitFor(() => document.querySelector('[role="tablist"]') !== null);
    const read = server.holdNext(null, /\/vault$/);

    await click(button(en.agent.tabVault));
    expect(waits()).toHaveLength(1);
    expect(switches()).toHaveLength(0);
    expect(document.body.textContent).not.toContain("GITHUB_TOKEN");
    expect(document.querySelector("textarea")).toBeNull();

    read.release();
    await waitFor(() => waits().length === 0);
    expect(switches().length).toBeGreaterThan(0);
    expect(document.body.textContent).toContain("GITHUB_TOKEN");
    expect(field(en.vault.injection.promptLabel)).toBeDefined();
  });

  it("refreshes the Schedules list in place after a change, never dropping back to the wait", async () => {
    const server = agentServer(agentConfig(), { schedules: [{ item: NIGHTLY }] });
    await mountAgentApp(h(AgentSettingsPage), { at: `${PAGE}?tab=schedules` });
    await waitFor(() => document.body.textContent?.includes(NIGHTLY.prompt) === true);
    const entered = watchWaits();
    const reread = server.holdNext(null, /\/schedules$/);

    await click(switchNamed(en.agent.scheduleSwitch(NIGHTLY.prompt)));
    await waitFor(() => server.requests().some((r) => r.method === "PUT"));
    expect(document.body.textContent).toContain(NIGHTLY.prompt);
    expect(waits()).toHaveLength(0);

    reread.release();
    await waitFor(
      () =>
        switchNamed(en.agent.scheduleSwitch(NIGHTLY.prompt)).getAttribute("aria-checked") ===
        "false",
    );
    expect(document.body.textContent).toContain(NIGHTLY.prompt);
    expect(entered()).toBe(0);
  });
});
