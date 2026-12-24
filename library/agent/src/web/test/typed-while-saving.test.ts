// @vitest-environment jsdom
/**
 * What a person types while an Agent settings tab saves: the server's answer to the text that was
 * sent must not replace the text typed since, the old stored text typed back included. It stays in
 * the box, unsaved, and the next Save sends it. A box left alone takes the stored answer.
 */
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { createElement as h } from "react";
import { hasUnsaved } from "@prismshadow/penguin-kit";
import { setActiveStrings, zh, en } from "@prismshadow/penguin-web/internal";
import { AgentSettingsPage } from "@prismshadow/penguin-library-agent/web/agents/agent-settings-page";
import {
  AGENT_ID,
  agentServer,
  mountAgentApp,
} from "@prismshadow/penguin-web/test-helpers/agent-app";
import {
  button,
  click,
  field,
  run,
  type,
  unmountAll,
  waitFor,
} from "@prismshadow/penguin-web/test-helpers/dom";

/** Holds every write until the returned function lets the server answer. */
function holdWrites(): () => void {
  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  const answer = globalThis.fetch;
  vi.stubGlobal("fetch", async (input: string | URL, init?: RequestInit) => {
    if ((init?.method ?? "GET") !== "GET") await held;
    return answer(input, init);
  });
  return release;
}

const hasField = (label: string) => {
  try {
    return !(field(label) as HTMLInputElement).readOnly;
  } catch {
    return false;
  }
};

const TABS: [tab: string, label: () => string, sent: string, more: string][] = [
  ["overview", () => en.common.name, "Coder", "Coder of the team"],
  ["prompt", () => en.agent.systemPrompt, "You are terse.", "You are terse. Answer in French."],
  ["runtime", () => en.agent.maxTurns, "60", "600"],
  ["memory", () => en.memory.promptLabel, "Remember names.", "Remember names and dates."],
  ["vault", () => en.vault.injection.promptLabel, "Use the keys.", "Use the keys, print none."],
];

describe("a box edited while its tab saves", () => {
  beforeAll(() => setActiveStrings(en));
  afterAll(() => setActiveStrings(zh));
  afterEach(async () => {
    await unmountAll();
  });

  it.each(
    TABS.flatMap(([tab, label, sent, more]) => [
      [`${tab}, more`, tab, label, sent, more] as const,
      [`${tab}, the old text again`, tab, label, sent, null] as const,
    ]),
  )("keeps what was typed since: %s", async (_, tab, label, sent, more) => {
    const server = agentServer();
    await mountAgentApp(h(AgentSettingsPage), { at: `/agents/${AGENT_ID}?tab=${tab}` });
    await waitFor(() => hasField(label()));
    const box = () => field(label());
    const typed = more ?? box().value;

    const release = holdWrites();
    await type(box(), sent);
    await click(button(en.common.save));
    await type(box(), typed);
    expect(hasUnsaved()).toBe(true);
    await run(release);
    await waitFor(() => server.writes("/config").length === 1);
    await waitFor(() => !button(en.common.save).disabled);
    expect(box().value).toBe(typed);
    expect(hasUnsaved()).toBe(true);

    await click(button(en.common.save));
    await waitFor(() => !hasUnsaved());
    expect(server.writes("/config")).toHaveLength(2);
    expect(box().value).toBe(typed);
  });
});
