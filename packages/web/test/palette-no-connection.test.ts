// @vitest-environment jsdom
/**
 * A search in the palette that could not be asked for (web-app/palette/shell-palette.tsx) is not
 * one that found nothing: without a connection, as after a fault of the server's, the source can be
 * asked again. What the server refuses, for a Project or folder that is gone, is an answer.
 */
import { createElement } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { ApiError } from "../src/api/client";
import type { PaletteQuery, PaletteSourceResult } from "../src/lib/palette/palette-types";
import { mount, unmountAll } from "./helpers/dom";

const { PROJECT, agent, list, asked } = vi.hoisted(() => ({
  PROJECT: { projectId: "here", name: "here" },
  agent: { agentId: "writer", name: "Writer" },
  list: {
    sessions: [],
    loading: false,
    machineIds: [],
    workspaceCountsByAgent: new Map(),
    activityWatermarkFor: () => null,
  },
  asked: { fails: null as unknown },
}));
vi.mock("../src/api/endpoints", async (original) => ({
  ...(await original<object>()),
  batchSessions: () => Promise.reject(asked.fails),
}));
vi.mock("../src/state/project", async (original) => ({
  ...(await original<object>()),
  useProject: () => ({ projects: [PROJECT], currentProject: PROJECT, agents: [agent] }),
}));
vi.mock("../src/web-app/palette/other-projects", async (original) => ({
  ...(await original<object>()),
  useOtherProjects: () => ({ others: [], pending: false }),
}));
vi.mock("../src/state/sessions", async (original) => ({
  ...(await original<object>()),
  useSessions: () => list,
}));
import { useConversations } from "../src/web-app/palette/shell-palette";

const QUERY: PaletteQuery = {
  text: "quay",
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
  now = useConversations(QUERY, ACTIONS);
  return null;
}
afterEach(unmountAll);

it.each([
  ["no connection", new ApiError(0, "network_error", "no connection"), true],
  ["a fault of the server's", new ApiError(500, "internal", "it broke"), true],
  ["a refusal", new ApiError(404, "project_not_found", "it is gone"), false],
])("after %s", async (_what, fails, again) => {
  asked.fails = fails;
  await mount(createElement(Reader));
  expect(now.pending).toBe(true);
  await vi.waitFor(() => expect(now.pending).toBe(false));
  expect(now.items).toEqual([]);
  expect(now.retry !== undefined).toBe(again);
});
