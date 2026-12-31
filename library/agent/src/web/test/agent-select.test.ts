/** @vitest-environment jsdom */
/**
 * Choosing an Agent: found by its description, chosen once, and nothing chosen by leaving.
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
