// @vitest-environment jsdom
/**
 * What a person types while a part of an Agent's page saves: the server's answer to the text that was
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
  hasButton,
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

/** The Save of the form with edits: a part with two forms shows two, and one of them is off. */
const liveSave = () =>
  [...document.querySelectorAll("button")].find(
    (b) => b.textContent?.trim() === en.common.save && !b.disabled,
  );
const pressSave = async () => {
  await waitFor(() => liveSave() !== undefined);
  await click(liveSave()!);
};

const TABS: [tab: string, label: () => string, sent: string, more: string][] = [
  ["prompt", () => en.agent.home.agentsMdLabel, "Be brief.", "Be brief. Answer in French."],
  ["prompt", () => en.agent.home.systemPromptLabel, "You are terse.", "You are terse. Be kind."],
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
      [`${tab}, ${sent} then more`, tab, label, sent, more] as const,
      [`${tab}, ${sent} then the old text again`, tab, label, sent, null] as const,
    ]),
  )("keeps what was typed since: %s", async (_, tab, label, sent, more) => {
    const server = agentServer();
    await mountAgentApp(h(AgentSettingsPage), { at: `/agents/${AGENT_ID}?tab=${tab}` });
    await waitFor(() => hasField(label()));
    const box = () => field(label());
    const typed = more ?? box().value;

    const release = holdWrites();
    await type(box(), sent);
    await pressSave();
    await type(box(), typed);
    expect(hasUnsaved()).toBe(true);
    await run(release);
    await waitFor(() => server.writes("/config").length === 1);
    await waitFor(() => liveSave() !== undefined);
    expect(box().value).toBe(typed);
    expect(hasUnsaved()).toBe(true);

    await pressSave();
    await waitFor(() => !hasUnsaved());
    expect(server.writes("/config")).toHaveLength(2);
    expect(box().value).toBe(typed);
  });

  it("takes nothing in the profile dialog, which closes on the server's answer", async () => {
    const server = agentServer();
    await mountAgentApp(h(AgentSettingsPage), { at: `/agents/${AGENT_ID}` });
    await waitFor(() => hasButton(en.agent.home.edit));
    await click(button(en.agent.home.edit));
    await waitFor(() => hasField(en.common.name));
    const release = holdWrites();
    await type(field(en.common.name), "Coder");
    await click(button(en.common.save));
    expect(field(en.common.name).disabled).toBe(true);
    await run(release);
    await waitFor(() => !hasField(en.common.name));
    expect(server.writes("/config")).toHaveLength(1);
    expect(hasUnsaved()).toBe(false);
  });

  it("takes nothing in the add dialog of a key, which closes on the server's answer", async () => {
    agentServer();
    await mountAgentApp(h(AgentSettingsPage), { at: `/agents/${AGENT_ID}?tab=vault` });
    await waitFor(() => hasButton(en.aiCreate.manual));
    await click(button(en.aiCreate.manual));
    const release = holdWrites();
    await type(field(en.vault.key), "NEW_KEY");
    await type(field(en.vault.value), "made-up");
    await click(button(en.vault.add));
    expect(field(en.vault.key).readOnly).toBe(true);
    expect(field(en.vault.value).readOnly).toBe(true);
    await run(release);
    await waitFor(() => !hasUnsaved());
  });
});
