// @vitest-environment jsdom
/**
 * A part of an Agent's page while it saves: the answer replaces the form, so nothing can be typed
 * in it until it is there. A refused save gives the boxes back with what was typed, unsaved.
 */
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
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

const PARTS: [part: string, label: () => string, others: () => string[]][] = [
  ["prompt", () => en.agent.home.agentsMdLabel, () => []],
  ["prompt", () => en.agent.home.systemPromptLabel, () => []],
  ["runtime", () => en.agent.maxTurns, () => [en.agent.maxTokens, en.agent.timeoutMs]],
  [
    "runtime",
    () => en.agent.maxContextLength,
    () => [en.agent.maxSessionTurns, en.agent.compactionPrompt],
  ],
  ["memory", () => en.memory.promptLabel, () => [en.memory.workspacePromptLabel]],
  ["vault", () => en.vault.injection.promptLabel, () => []],
];

describe("a part of an Agent's page while it saves", () => {
  beforeAll(() => setActiveStrings(en));
  afterAll(() => setActiveStrings(zh));
  afterEach(unmountAll);

  it.each(PARTS.map(([part, label, others]) => [part, label(), label, others] as const))(
    "%s, %s: takes no edit, and keeps what was typed when refused",
    async (part, _, label, others) => {
      const server = agentServer();
      await mountAgentApp(h(AgentSettingsPage), { at: `/agents/${AGENT_ID}?tab=${part}` });
      await waitFor(() => hasField(label()));
      const form = () => [label(), ...others()].map((name) => field(name).disabled);
      expect(form()).not.toContain(true);
      await type(field(label()), "60");
      server.hold();
      server.refuseNext(500, "internal");
      await waitFor(() => liveSave() !== undefined);
      await click(liveSave()!);
      expect(form()).not.toContain(false);
      await run(() => server.release());
      await waitFor(() => liveSave() !== undefined);
      expect(form()).not.toContain(true);
      expect(field(label()).value).toBe("60");
      expect(hasUnsaved()).toBe(true);
    },
  );

  it("takes nothing in the profile dialog, which closes on the server's answer", async () => {
    const server = agentServer();
    await mountAgentApp(h(AgentSettingsPage), { at: `/agents/${AGENT_ID}` });
    await waitFor(() => hasButton(en.agent.home.edit));
    await click(button(en.agent.home.edit));
    await waitFor(() => hasField(en.common.name));
    server.hold();
    await type(field(en.common.name), "Coder");
    await click(button(en.common.save));
    expect(field(en.common.name).disabled).toBe(true);
    await run(() => server.release());
    await waitFor(() => !hasField(en.common.name));
    expect(server.writes("/config")).toHaveLength(1);
    expect(hasUnsaved()).toBe(false);
  });
});
