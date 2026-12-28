/**
 * The palette leads to the current Agent's scheduled tasks, which are no page of their own: by the
 * words people use for them, in either language, whichever the app speaks.
 */
import { afterEach, expect, it, vi } from "vitest";
import type { AgentSummary } from "@prismshadow/penguin-server/api";
import { matchItems } from "../src/lib/palette/palette-match";
import { setActiveStrings, zh } from "../src/lib/strings";
import { en } from "../src/lib/strings-en";
import { schedulesItem } from "../src/web-app/palette/shell-palette";

const agent = { agentId: "helper", displayName: "Helper" } as unknown as AgentSummary;
afterEach(() => setActiveStrings(zh));

it.each([
  ["Chinese", zh],
  ["English", en],
])("is found in %s and opens the Agent's tasks", (_, strings) => {
  setActiveStrings(strings);
  const go = vi.fn();
  const item = schedulesItem(agent, go);
  for (const words of ["schedule", "Scheduled", "cron", "定时", "定时任务", "计划"])
    expect(matchItems([item], words), words).toEqual([item]);
  expect(matchItems([item], "terminal")).toEqual([]);
  expect(item.title).toContain(strings.agent.tabSchedules);
  item.run();
  expect(go).toHaveBeenCalledWith("/agents/helper?tab=schedules");
});
