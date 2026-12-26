// @vitest-environment jsdom
/**
 * An Agent's Plugins tab draws plugins and apps by their one icon (one-icon.test.ts has the rule).
 *
 * - Given a plugin of ours in the list, its row wears the market's drawing; given a plugin with no
 *   picture, its row wears the default app icon. Neither is the line-drawn puzzle.
 * - Given a Skill that came with a plugin, the chip naming the plugin wears the plugin's icon.
 * - Given a workbench on the Workbenches sub-page, its row wears the icon the App Center gives it.
 */
import { afterEach, beforeEach, expect, it } from "vitest";
import type { PluginItem } from "@prismshadow/penguin-server/api";
import { setActiveStrings, zh } from "../src/lib/strings";
import { en } from "../src/lib/strings-en";
import {
  CHARTS,
  NOTES_KIT,
  openAgentPlugins,
  pluginRow,
  searchPlugins,
  subPageButton,
} from "./helpers/agent-plugins";
import { click, unmountAll, waitFor } from "./helpers/dom";

const GOAL: PluginItem = {
  ...NOTES_KIT,
  name: "goal",
  title: "Goal mode",
  package: "@penguinharness/goal",
  icon: { url: "/api/plugins/goal/icon?rev=1", tint: true },
};

/** The Charts plugin as a third party's, so nothing but the fallback can stand for it. */
const THEIRS: PluginItem = { ...CHARTS, package: "@acme/charts" };

const iconOf = (el: Element) =>
  el.querySelector<HTMLImageElement>(".pk-app-icon > img")?.getAttribute("src") ?? null;

beforeEach(() => setActiveStrings(en));
afterEach(async () => {
  await unmountAll();
  localStorage.clear();
  setActiveStrings(zh);
});

it("draws a plugin as the market does, and one with no picture by the one fallback", async () => {
  await openAgentPlugins({ library: [THEIRS, GOAL] });
  expect(iconOf(pluginRow("Charts"))).toMatch(/default\.svg/);
  await searchPlugins("goal");
  expect(iconOf(pluginRow("Goal mode"))).toMatch(/@penguinharness--goal\.svg/);
  expect(document.querySelector(".lucide-puzzle")).toBeNull();
});

it("draws the plugin a Skill came with on its chip, and an app as the App Center does", async () => {
  await openAgentPlugins({ library: [THEIRS, GOAL] });
  await click(subPageButton(en.agentPlugins.subPages.skills));
  const chip = () =>
    document.querySelector(`button[aria-label="${en.agentPlugins.partSource("Charts")}"]`);
  await waitFor(() => chip() !== null);
  expect(iconOf(chip()!)).toMatch(/default\.svg/);
  expect(document.querySelector(".lucide-puzzle")).toBeNull();

  await click(subPageButton(en.agentPlugins.subPages.workbenches));
  await waitFor(() => document.body.textContent?.includes("Board") === true);
  const rows = [...document.querySelectorAll('[role="listitem"]')].filter((row) =>
    /Board|Todo/.test(row.textContent ?? ""),
  );
  expect(rows.length).toBeGreaterThan(0);
  for (const row of rows) expect(iconOf(row)).toMatch(/default\.svg/);
});
