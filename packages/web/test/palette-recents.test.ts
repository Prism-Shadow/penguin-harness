// @vitest-environment jsdom
/**
 * The conversations the search palette lists with nothing typed (web-app/palette/shell-palette.tsx):
 * this Project's latest first, those of the other Projects after them. Right after the app starts
 * another Project may answer before this one's own list is there. Its rows wait then: the first row
 * is the last conversation, it keeps its place once it is lit, and Enter opens it.
 */
import { act, createElement } from "react";
import { afterEach, expect, it, vi } from "vitest";
import type { SessionInfo } from "@prismshadow/penguin-server/api";
import type { PaletteQuery, PaletteSourceResult } from "../src/lib/palette/palette-types";
import { mount, settle, unmountAll } from "./helpers/dom";

const HERE = "here";
const FAR = "far";
const agent = { agentId: "writer", name: "Writer" };

function session(projectId: string, title: string, lastActiveAt: string): SessionInfo {
  return {
    sessionId: `${projectId}-${title}`,
    projectId,
    agentId: agent.agentId,
    provider: "custom",
    modelId: "m",
    workspace: "/w",
    approvalMode: "allow-all",
    sandbox: { mode: "danger-full-access", network: "open" },
    createdAt: lastActiveAt,
    lastActiveAt,
    status: "idle",
    pendingApprovalCount: 0,
    pendingFollowUpCount: 0,
    hasTrace: true,
    archived: false,
    title,
  };
}
// The other Project's is the newer one, as its rows would be if the two lists were one.
const OWN = session(HERE, "Plan the regatta", "2026-12-20T09:00:00.000Z");
const FARS = session(FAR, "Polish the lamp", "2026-12-21T09:00:00.000Z");

const { list, asked } = vi.hoisted(() => ({
  list: { sessions: [] as unknown[], loading: true },
  /** The Projects whose conversations were asked for, each answered at once. */
  asked: [] as string[],
}));
vi.mock("../src/api/endpoints", async (original) => ({
  ...(await original<object>()),
  listAgents: async () => ({ agents: [agent] }),
  batchSessions: async (projectId: string) => {
    asked.push(projectId);
    return {
      results: [
        {
          ok: true,
          agentId: agent.agentId,
          sessions: projectId === FAR ? [FARS] : [OWN],
          counts: { active: 1 },
        },
      ],
    };
  },
}));
const PROJECTS = [HERE, FAR].map((projectId) => ({ projectId, name: projectId }));
vi.mock("../src/state/project", async (original) => ({
  ...(await original<object>()),
  useProject: () => ({ projects: PROJECTS, currentProject: PROJECTS[0], agents: [agent] }),
}));
vi.mock("../src/state/sessions", async (original) => ({
  ...(await original<object>()),
  useSessions: () => ({
    ...list,
    machineIds: [null],
    workspaceCountsByAgent: new Map(),
    activityWatermarkFor: () => null,
  }),
}));
import { useConversations } from "../src/web-app/palette/shell-palette";

const QUERY: PaletteQuery = {
  text: "",
  tab: "all",
  place: { projectId: null, machine: "all" },
  ready: true,
};
const nothing = () => undefined;
const ACTIONS = {
  openSession: nothing,
  chatWithAgent: nothing,
  openAgent: nothing,
  chatInFolder: nothing,
  go: nothing,
};
let now: PaletteSourceResult;
function Reader({ query }: { query: PaletteQuery }) {
  now = useConversations(query, ACTIONS);
  return null;
}
const titles = () => now.items.map((i) => i.title);
/** The questions wait on a timer first: only what came of it says that they are over. */
const until = async (over: () => boolean) => {
  for (const end = Date.now() + 10_000; !over() && Date.now() < end;) await settle();
  for (let i = 0; i < 3; i++) await settle();
};
afterEach(async () => {
  await unmountAll();
  Object.assign(list, { sessions: [], loading: true });
  asked.length = 0;
});

it("lists none of another Project before this one's own list is there", async () => {
  const { rerender } = await mount(createElement(Reader, { query: QUERY }));
  await until(() => asked.includes(FAR));
  expect(asked).toContain(FAR);
  expect(titles()).toEqual([]);
  expect(now.pending).toBe(true);
  Object.assign(list, { sessions: [OWN], loading: false });
  await act(async () => rerender(createElement(Reader, { query: { ...QUERY } })));
  await until(() => !now.pending);
  expect(titles()).toEqual([OWN.title, FARS.title]);
  expect(now.pending).toBe(false);
});

it("lists another Project's when this one's own list has loaded empty", async () => {
  list.loading = false;
  await mount(createElement(Reader, { query: QUERY }));
  await until(() => !now.pending);
  expect(titles()).toEqual([FARS.title]);
  expect(now.pending).toBe(false);
});
