// @vitest-environment jsdom
/**
 * The By Project rows (storage-breakdown.tsx ProjectBreakdown), round d7 W1-04:
 *
 * - The other users' Projects row has no bar, so its label spans the name and bar columns and
 *   reads whole ('2 Projects of other users' was cut beside an empty bar slot at 768).
 * - Every row with a bar keeps one fixed bar track, so the bars of all rows start at one x; the
 *   track tops out at 10rem, which leaves the name column room for 'PenguinHarness demo' at 768.
 */
import "@prismshadow/penguin-web/test/plugin-host";
import { afterEach, expect, it } from "vitest";
import { createElement as h } from "react";
import type { StorageUsage } from "../../src/types";
import { ProjectBreakdown } from "../../src/web/storage-breakdown";
import { LocaleProvider } from "@prismshadow/penguin-web/internal";
import { S } from "../../src/web/strings";
import { mount, unmountAll } from "@prismshadow/penguin-web/test-helpers/dom";

const GB = 1024 ** 3;
const ZERO = {
  traces: 0,
  agentState: 0,
  workspaces: 0,
  scratchpads: 0,
  caches: 0,
  logs: 0,
  plugins: 0,
  other: 0,
};
const project = (projectId: string, bytes: number) => ({
  projectId,
  name: projectId,
  path: `/srv/penguin/${projectId}`,
  bytes,
  categories: { ...ZERO, traces: bytes },
  agents: [],
});
const USAGE: StorageUsage = {
  measuredAt: "2026-11-19T08:00:00.000Z",
  measuring: false,
  bytes: 4 * GB,
  categories: { ...ZERO, traces: 4 * GB },
  projects: [project("PenguinHarness demo", 2 * GB), project("Website", 1 * GB)],
  server: {
    root: "/srv/penguin",
    bytes: 5 * GB,
    categories: { ...ZERO, traces: 5 * GB },
    otherProjects: { count: 2, bytes: 1 * GB },
    entries: [],
  },
};

afterEach(unmountAll);

it("lets the other users' row span the bar column, and keeps one bar track on every other row", async () => {
  const { container } = await mount(
    h(LocaleProvider, null, h(ProjectBreakdown, { usage: USAGE, waiting: false, kept: new Map() })),
  );
  const rows = [...container.querySelectorAll<HTMLElement>("div.grid")];
  const others = rows.find((r) => r.textContent?.includes(S.storage.otherProjects(2)))!;
  expect(others.children).toHaveLength(2);
  expect(others.firstElementChild!.className).toContain("@md:col-span-2");
  const projects = rows.filter((r) => r !== others);
  expect(projects).toHaveLength(2);
  for (const row of projects) {
    expect(row.children).toHaveLength(3);
    expect(row.className).toContain("@md:grid-cols-[minmax(8rem,1fr)_minmax(4rem,10rem)_4.5rem]");
  }
});
