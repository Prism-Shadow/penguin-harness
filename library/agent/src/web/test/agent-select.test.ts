/** @vitest-environment jsdom */
/**
 * Choosing an Agent opens a searchable dialog with its description and workbench count.
 * Selecting an Agent commits once and closes; dismissal changes no selection.
 * A large list can be filtered and selected using the keyboard without scrolling the page.
 * Escape clears the search, except while an input method is composing in it.
 */
import { act, createElement as h } from "react";
import { afterEach, expect, it, vi } from "vitest";
import type { AgentSummary } from "@prismshadow/penguin-server/api";
import { AgentSelect } from "@prismshadow/penguin-library-agent/web/agents/agent-select";
import { S } from "@prismshadow/penguin-web/internal";
import {
  button,
  click,
  field,
  mount,
  settle,
  type,
  unmountAll,
  run,
} from "@prismshadow/penguin-web/test-helpers/dom";

/** A press on the kit dialog's backdrop: the way out that commits nothing. */
async function pressScrim() {
  const scrims = document.querySelectorAll('[data-slot="dialog-overlay"]');
  const top = scrims[scrims.length - 1];
  if (top === undefined) throw new Error("no dialog backdrop on screen");
  await act(async () => {
    for (const kind of ["pointerdown", "mousedown", "pointerup", "mouseup", "click"]) {
      top.dispatchEvent(new MouseEvent(kind, { bubbles: true, cancelable: true, button: 0 }));
    }
  });
  await settle();
}
const general: AgentSummary = {
  agentId: "general",
  name: "General",
  description: "Everyday help",
  activeSessionCount: 0,
  sessionCount: 0,
  sessionActivity: [],
  toolCount: 0,
  version: 1,
  kernelOutdated: false,
  vaultKeyCount: 0,
  scheduleCount: 0,
  workbenchCount: 0,
  skillCount: 0,
  hookCount: 0,
  pluginUpdates: [],
  memoryCount: 0,
  apiEnabled: false,
};
const support = {
  ...general,
  agentId: "support",
  name: "Support",
  description: "Documentation questions",
  workbenchCount: 2,
};
afterEach(unmountAll);
it("finds an Agent by description, shows its workbenches and commits only on selection", async () => {
  const onSelect = vi.fn();
  await mount(
    h(AgentSelect, { agents: [general, support], selected: general, onSelect, empty: "No agents" }),
  );
  // The pill's name starts with the Agent it shows (WCAG 2.5.3 label in name).
  await click(button(S.chat.agentPillName("General")));
  await type(field(S.workbenches.searchAgents), "documentation");
  const dialog = document.querySelector('[role="dialog"]')!;
  expect(dialog.textContent).toContain(S.workbenches.count(2));
  expect(dialog.textContent).not.toContain("Everyday help");
  await pressScrim();
  expect(onSelect).not.toHaveBeenCalled();
  await click(button(S.chat.agentPillName("General")));
  const row = [...document.querySelectorAll<HTMLElement>('[role="dialog"] [role="option"]')].find(
    (b) => b.textContent?.includes("Support"),
  )!;
  await click(row);
  expect(onSelect).toHaveBeenCalledExactlyOnceWith(support);
  expect(document.querySelector('[role="dialog"]')).toBeNull();
});

it("filters a large list and selects from the keyboard", async () => {
  const agents = Array.from({ length: 60 }, (_, n) => ({
    ...general,
    agentId: `agent_${n}`,
    name: `Helper ${n}`,
    description: `Topic ${n}`,
  }));
  const onSelect = vi.fn();
  await mount(h(AgentSelect, { agents, selected: agents[0]!, onSelect, empty: "No agents" }));
  await click(button(S.chat.agentPillName("Helper 0")));
  const search = field(S.workbenches.searchAgents);
  await type(search, "Topic 59");
  await run(() =>
    search.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true })),
  );
  await run(() =>
    search.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })),
  );
  expect(onSelect).toHaveBeenCalledExactlyOnceWith(agents[59]);
  expect(document.querySelector('[role="dialog"]')).toBeNull();
});

it("leaves the search alone when Escape ends what an input method composes", async () => {
  await mount(
    h(AgentSelect, { agents: [general], selected: general, onSelect: vi.fn(), empty: "No agents" }),
  );
  await click(button(S.chat.agentPillName("General")));
  const search = field(S.workbenches.searchAgents) as HTMLInputElement;
  await type(search, "gene");
  const escape = (isComposing: boolean) =>
    run(() =>
      search.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "Escape",
          bubbles: true,
          cancelable: true,
          isComposing,
        }),
      ),
    );
  await run(() =>
    search.dispatchEvent(new CompositionEvent("compositionstart", { bubbles: true })),
  );
  await escape(true);
  expect(search.value).toBe("gene");
  await run(() => search.dispatchEvent(new CompositionEvent("compositionend", { bubbles: true })));
  await escape(false);
  expect(search.value).toBe("");
  expect(document.querySelector('[role="dialog"]')).not.toBeNull();
});
