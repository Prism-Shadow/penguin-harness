/**
 * What one read of the tree asks the server for. The page reads again every few seconds, so the
 * route may only ask for what the tree shows.
 *
 * - Given Agents with apps, when the tree is read, then no app is listed (that compiles and starts
 *   each one) and no full Agent card is read (that reads every plugin): it takes the apps the
 *   server already knows, and the Agents' names.
 * - A Session an app opened still shows under that app, by the app's name and its Agent's.
 */
import { Hono } from "hono";
import { expect, it } from "vitest";
import type { AppEnv } from "@prismshadow/penguin-server/plugin";
import { TaskManagerModule } from "../src/server/module.js";
import type { TaskTreeResponse } from "../src/types.js";

it("reads the tree without starting an app or reading a full Agent card", async () => {
  const costly: string[] = [];
  const module = new TaskManagerModule();
  Object.assign(module, {
    clock: { now: () => new Date("2026-12-24T08:00:00.000Z") },
    log: { line: () => {} },
    config: { get: () => ({}) },
    access: { listProjects: async () => [{ projectId: "p", name: "Demo", ownerUserId: "u" }] },
    agents: {
      listAgents: async () => {
        costly.push("listAgents");
        return [{ agentId: "docs", name: "Docs" }];
      },
      agentNames: async () => [{ agentId: "docs", name: "Docs" }],
    },
    workbenches: {
      list: async () => {
        costly.push("workbenches.list");
        return [{ id: "tickets", name: "Tickets", pageId: "page-a" }];
      },
      known: () => [{ id: "tickets", name: "Tickets", pageId: "page-a" }],
    },
    sessionService: {
      listSessions: async () => ({
        sessions: [
          {
            sessionId: "s-1",
            projectId: "p",
            agentId: "docs",
            title: "Sort the tickets",
            status: "running",
            source: "page-a",
            createdAt: "2026-12-24T07:00:00.000Z",
            lastActiveAt: "2026-12-24T07:30:00.000Z",
          },
        ],
      }),
    },
    sessionsRepo: { listByAgent: () => [], findById: () => null },
    sessions: {
      listToolCalls: () => [],
      subagentsOf: () => [],
      pendingApprovals: () => [],
      listProcesses: () => [],
    },
    usageStore: { groupsByModel: () => [] },
    usageQueries: { costBySession: async () => ({ bySession: new Map(), unpriced: false }) },
  });
  module.setup({} as Parameters<TaskManagerModule["setup"]>[0]);
  const app = new Hono<AppEnv>()
    .use(async (c, next) => {
      c.set("user", { userId: "u" } as AppEnv["Variables"]["user"]);
      await next();
    })
    .route("/", module.routes);

  const res = await app.request("/");
  expect(res.status).toBe(200);
  const tree = (await res.json()) as TaskTreeResponse;
  expect(tree.users[0]?.apps).toMatchObject([
    {
      pageId: "page-a",
      workbenchName: "Tickets",
      agentName: "Docs",
      sessions: [{ sessionId: "s-1" }],
    },
  ]);
  expect(costly).toEqual([]);
});
