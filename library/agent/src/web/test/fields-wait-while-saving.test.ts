// @vitest-environment jsdom
/**
 * An Agent settings tab while it saves: its answer replaces the form, so nothing can be typed until
 * it is there. A refused save gives the boxes back with what was typed, unsaved.
 */
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { createElement as h } from "react";
import { hasUnsaved } from "@prismshadow/penguin-ui";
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

const TABS: [tab: string, label: () => string][] = [
  ["overview", () => en.common.name],
  ["prompt", () => en.agent.systemPrompt],
  ["runtime", () => en.agent.maxTurns],
  ["memory", () => en.memory.promptLabel],
  ["vault", () => en.vault.injection.promptLabel],
];

/** What can be edited on the page now; the read-only boxes and the buttons that open a dialog aside. */
const editable = () =>
  [
    ...document.querySelectorAll<HTMLInputElement | HTMLButtonElement>(
      'input:not([readonly], [type="file"]), textarea:not([readonly]), [aria-haspopup="listbox"], li > button.font-mono',
    ),
  ].filter((el) => !el.disabled);

describe("an Agent settings tab while it saves", () => {
  beforeAll(() => setActiveStrings(en));
  afterAll(() => setActiveStrings(zh));
  afterEach(unmountAll);

  it.each(TABS)("%s takes no edit, and keeps what was typed when refused", async (tab, label) => {
    const server = agentServer();
    await mountAgentApp(h(AgentSettingsPage), { at: `/agents/${AGENT_ID}?tab=${tab}` });
    await waitFor(() => {
      if (!hasButton(en.common.save)) return false;
      return !(field(label()) as HTMLInputElement).readOnly;
    });
    await type(field(label()), "60");
    server.hold();
    server.refuseNext(500, "internal");
    await click(button(en.common.save));
    expect(editable()).toEqual([]);
    await run(() => server.release());
    await waitFor(() => !button(en.common.save).disabled);
    expect(field(label()).value).toBe("60");
    expect(field(label()).disabled).toBe(false);
    expect(hasUnsaved()).toBe(true);
  });
});
