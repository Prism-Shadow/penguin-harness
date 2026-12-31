// @vitest-environment jsdom
/**
 * The conversations the search palette lists with nothing typed (web-app/palette/conversations.tsx):
 * this Project's latest first, also when another Project has answered before, and above them what
 * waits for the person or runs, over every Project. The highlight starts on the last conversation
 * that is not open already.
 */
import { act, createElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SessionInfo } from "@prismshadow/penguin-server/api";
import { forgetOtherProjects } from "../src/web-app/palette/other-projects";
import type { PaletteQuery, PaletteSourceResult } from "../src/lib/palette/palette-types";
import { S } from "../src/lib/strings";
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
/** What the other Project answers with. */
let far: SessionInfo[] = [];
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
          sessions: projectId === FAR ? far : [OWN],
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
import { useConversations, useUnderWay } from "../src/web-app/palette/conversations";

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
let underWay: PaletteSourceResult;
function Reader({ query, openId = null }: { query: PaletteQuery; openId?: string | null }) {
  underWay = useUnderWay(query, ACTIONS);
  now = useConversations(query, ACTIONS, openId);
  return null;
}
const titles = () => now.items.map((i) => i.title);
/** The questions wait on a timer first: only what came of it says that they are over. */
const until = async (over: () => boolean) => {
  for (const end = Date.now() + 10_000; !over() && Date.now() < end;) await settle();
  for (let i = 0; i < 3; i++) await settle();
};
beforeEach(() => {
  far = [FARS];
});
afterEach(async () => {
  await unmountAll();
  Object.assign(list, { sessions: [], loading: true });
  asked.length = 0;
  // Nor does one test begin with what another one learned.
  forgetOtherProjects();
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

describe("what is under way", () => {
  const at = (day: number) => `2026-12-${day}T09:00:00.000Z`;
  const HULL = { ...session(FAR, "Paint the hull", at(18)), status: "running" as const };
  const NETS = { ...session(FAR, "Mend the nets", at(20)), status: "running" as const };
  const SAILS = { ...session(HERE, "Cut the sails", at(19)), status: "running" as const };
  const said = () => underWay.items.map((i) => [i.title, i.state?.label, i.detail]);
  beforeEach(() => {
    far = [
      FARS,
      NETS,
      { ...HULL, pendingApprovalCount: 1 },
      { ...session(FAR, "Old rope", at(19)), status: "running", archived: true },
    ];
    Object.assign(list, { sessions: [OWN, SAILS], loading: false });
  });
  const everyone = [
    ["Paint the hull", S.chat.runWaiting, "far / Writer / w"],
    ["Mend the nets", S.chat.statusRunning, "far / Writer / w"],
    ["Cut the sails", S.chat.statusRunning, "Writer / w"],
  ];

  it("is listed over every Project, what waits for the person first, and asked for once", async () => {
    await mount(createElement(Reader, { query: QUERY }));
    // This Project's are there without asking.
    expect(said()).toEqual([everyone[2]]);
    await until(() => !now.pending && underWay.pending !== true);
    expect(said()).toEqual(everyone);
    // The conversations' own source counts them.
    expect([underWay.total, underWay.of]).toEqual([0, 3]);
    expect(asked.filter((id) => id === FAR)).toHaveLength(1);
  });
});

it("starts on the last conversation that is not open already", async () => {
  const older = session(HERE, "Oil the winch", "2026-12-19T09:00:00.000Z");
  Object.assign(list, { sessions: [OWN, older], loading: false });
  const { rerender } = await mount(
    createElement(Reader, { query: QUERY, openId: older.sessionId }),
  );
  expect(now.start).toBe(`session:${OWN.sessionId}`);
  await act(async () => rerender(createElement(Reader, { query: QUERY, openId: OWN.sessionId })));
  expect(now.start).toBe(`session:${older.sessionId}`);
});
