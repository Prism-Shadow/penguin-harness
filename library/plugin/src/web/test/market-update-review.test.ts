// @vitest-environment jsdom
/**
 * Given agents behind on overlapping plugins, review lists each plugin once with just its
 * affected agents. Opening or cancelling the review must not reinstall anything.
 * Given two agents with the same display name and a missing library row, their IDs and the
 * plugin's fallback name still identify the exact targets.
 * Given a running batch, neither action can run again and the scope stays visible.
 */
import { createElement as h } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { MarketUpdateReview } from "@prismshadow/penguin-library-plugin/web/market-update-review";
import { pluginUpdatePlan } from "@prismshadow/penguin-library-plugin/web/plugins-page";
import { LocaleProvider, setActiveStrings, en, zh } from "@prismshadow/penguin-web/internal";
import { CHARTS, NOTES_KIT } from "@prismshadow/penguin-web/test-helpers/agent-plugins";
import { topDialog } from "@prismshadow/penguin-web/test-helpers/agent-app";
import {
  button,
  click,
  mount,
  pressEscape,
  pressScrim,
  unmountAll,
} from "@prismshadow/penguin-web/test-helpers/dom";

const update = (name: string) => ({ name, version: "2026.12.01.1" });
const plan = pluginUpdatePlan([
  { agentId: "art", pluginUpdates: [update(CHARTS.name), update(NOTES_KIT.name)] },
  { agentId: "qa", pluginUpdates: [update(CHARTS.name)] },
  { agentId: "other", pluginUpdates: [] },
]);

async function show(overrides: Partial<Parameters<typeof MarketUpdateReview>[0]> = {}) {
  const actions = { onConfirm: vi.fn(), onClose: vi.fn() };
  await mount(
    h(
      LocaleProvider,
      null,
      h(MarketUpdateReview, {
        plan,
        library: [CHARTS, NOTES_KIT],
        agentNames: new Map([
          ["art", "Editor"],
          ["qa", "Reviewer"],
          ["other", "Helper"],
        ]),
        busy: false,
        ...actions,
        ...overrides,
      }),
    ),
  );
  return actions;
}

beforeEach(() => setActiveStrings(en));
afterEach(async () => {
  await unmountAll();
  setActiveStrings(zh);
});

it("maps each plugin to its affected agents without starting an update", async () => {
  const actions = await show();
  const dialog = topDialog();
  expect(dialog.querySelector("h2")?.textContent).toContain("2 plugins on 2 agents");
  const rows = dialog.querySelectorAll("li");
  expect(rows).toHaveLength(2);
  expect(rows[0]?.textContent).toContain("Charts");
  expect(rows[0]?.textContent).toContain("Editor");
  expect(rows[0]?.textContent).toContain("Reviewer");
  expect(rows[1]?.textContent).toContain("Notes kit");
  expect(rows[1]?.textContent).toContain("Editor");
  expect(rows[1]?.textContent).not.toContain("Reviewer");
  expect(dialog.textContent).not.toContain("Helper");
  await click(button("Cancel"));
  expect(actions.onClose).toHaveBeenCalledOnce();
  expect(actions.onConfirm).not.toHaveBeenCalled();
});

it("keeps targets identifiable when names coincide or a plugin is missing", async () => {
  const actions = await show({
    plan: pluginUpdatePlan(
      ["art", "qa", "archived"].map((agentId) => ({
        agentId,
        pluginUpdates: [update("retired-plugin")],
      })),
    ),
    agentNames: new Map([
      ["art", "Helper"],
      ["qa", "Helper"],
    ]),
  });
  const row = topDialog().querySelector("li")?.textContent;
  for (const label of ["retired-plugin", "Helper (art)", "Helper (qa)", "archived"])
    expect(row).toContain(label);
  await click(button("Update"));
  expect(actions.onConfirm).toHaveBeenCalledOnce();
});

it("keeps the scope visible and both actions disabled during the update", async () => {
  const actions = await show({ busy: true });
  await pressEscape();
  await pressScrim();
  expect(actions.onClose).not.toHaveBeenCalled();
  expect(topDialog().textContent).toContain("Editor");
  expect(button("Cancel").disabled).toBe(true);
  expect(button("Update all").disabled).toBe(true);
});
