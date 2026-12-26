// @vitest-environment jsdom
/**
 * The conversations under way in the search palette (web-app/palette/shell-palette.tsx): with
 * nothing typed those that wait for the person come first, then those that run, each with its state
 * in a word. Which they are is settled as the panel opens: a run that ends keeps its place, and its
 * word goes; so does one of another Project that is no longer among the latest there.
 */
import { act, createElement } from "react";
import { afterEach, expect, it, vi } from "vitest";
import type { SessionInfo } from "@prismshadow/penguin-server/api";
import type { PaletteQuery, PaletteSourceResult } from "../src/lib/palette/palette-types";
import { S } from "../src/lib/strings";
import { mount, unmountAll } from "./helpers/dom";

const { agent, list, far } = vi.hoisted(() => {
  const agent = { agentId: "writer", name: "Writer" };
  return {
    agent,
    list: { sessions: [] as unknown[], loading: true },
    /** Another Project's latest conversations: the last opening's, and the server's answer. */
    far: {
      project: { projectId: "far", name: "Far", agents: [agent] },
      remembered: [] as unknown[],
      now: [] as unknown[],
      answer: null as null | (() => void),
    },
  };
});
function session(title: string, day: number, more: Partial<SessionInfo> = {}): SessionInfo {
  const at = `2026-12-${day}T09:00:00.000Z`;
  return {
    sessionId: title,
    projectId: "here",
    agentId: agent.agentId,
    provider: "custom",
    modelId: "m",
    workspace: "/w",
    approvalMode: "allow-all",
    sandbox: { mode: "danger-full-access", network: "open" },
    createdAt: at,
    lastActiveAt: at,
    status: "idle",
    pendingApprovalCount: 0,
    pendingFollowUpCount: 0,
    hasTrace: true,
    archived: false,
    title,
    ...more,
  };
}

const PROJECT = { projectId: "here", name: "here" };
vi.mock("../src/state/project", async (original) => ({
  ...(await original<object>()),
  useProject: () => ({
    projects: [PROJECT, far.project],
    currentProject: PROJECT,
    agents: [agent],
  }),
}));
vi.mock("../src/web-app/palette/other-projects", async (original) => {
  const others = [far.project];
  return {
    ...(await original<object>()),
    useOtherProjects: () => ({ others, pending: false }),
    rememberedLatest: () => far.remembered,
    rememberedAgents: () => [agent],
    readLatest: () =>
      new Promise((go) => {
        far.answer = () => go([{ agentId: agent.agentId, ok: true, sessions: far.now }]);
      }),
  };
});
vi.mock("../src/state/sessions", async (original) => ({
  ...(await original<object>()),
  useSessions: () => ({ ...list }),
}));
import { useUnderWay } from "../src/web-app/palette/shell-palette";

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
function Reader() {
  now = useUnderWay(QUERY, ACTIONS);
  return null;
}
const said = () => now.items.map((i) => `${i.title}: ${i.state?.label ?? "-"}`);
afterEach(async () => {
  await unmountAll();
  Object.assign(list, { sessions: [], loading: true });
  Object.assign(far, { remembered: [], now: [], answer: null });
});

it("lists those that wait for the person, then those that run, and keeps them in place", async () => {
  const { rerender } = await mount(createElement(Reader));
  expect(said()).toEqual([]);
  const read = session("Read", 22);
  const running = session("Running", 21, { status: "running" });
  const asks = session("Asks", 19, { status: "running", pendingApprovalCount: 1 });
  const packs = session("Packs", 20, { status: "compacting" });
  Object.assign(list, { sessions: [read, running, asks, packs], loading: false });
  await act(async () => rerender(createElement(Reader)));
  expect(said()).toEqual([
    `Asks: ${S.chat.runWaiting}`,
    `Running: ${S.chat.statusRunning}`,
    `Packs: ${S.chat.statusCompacting}`,
  ]);
  // Answered and done meanwhile, and another one begins.
  list.sessions = [
    { ...read, status: "running" },
    { ...running, status: "idle" },
    { ...asks, pendingApprovalCount: 0 },
    packs,
  ];
  await act(async () => rerender(createElement(Reader)));
  expect(said()).toEqual([
    `Asks: ${S.chat.statusRunning}`,
    "Running: -",
    `Packs: ${S.chat.statusCompacting}`,
  ]);
});

it("leaves out what the place does not take in, and what the sidebar does not list", async () => {
  Object.assign(list, {
    sessions: [
      session("Runs", 21, { status: "running" }),
      session("Archived", 20, { status: "running", archived: true }),
    ],
    loading: false,
  });
  await mount(createElement(Reader));
  expect(said()).toEqual([`Runs: ${S.chat.statusRunning}`]);
});

it("keeps the place of another Project's that is no longer among the latest there", async () => {
  const there = (title: string, day: number, more: Partial<SessionInfo> = {}) =>
    session(title, day, { projectId: "far", status: "running", ...more });
  far.remembered = [there("First", 21), there("Second", 20)];
  far.now = [there("Third", 22), there("Second", 20)];
  Object.assign(list, { sessions: [], loading: false });
  await mount(createElement(Reader));
  expect(said()).toEqual([`First: ${S.chat.statusRunning}`, `Second: ${S.chat.statusRunning}`]);
  await vi.waitFor(() => expect(far.answer).not.toBeNull());
  await act(async () => far.answer!());
  expect(said().filter((s) => !s.startsWith("Third"))).toEqual([
    "First: -",
    `Second: ${S.chat.statusRunning}`,
  ]);
});
