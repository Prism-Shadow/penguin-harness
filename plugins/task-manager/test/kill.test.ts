/**
 * Ending a Session from the Task Manager while calls wait for an approval.
 *
 * - Given the Session's own call and a subagent's under one id (a tool call id is unique within one
 *   Session only), when the Session is ended, then each question is refused by its own id, and the
 *   run is stopped: an answer that names none would be turned away, and the run would go on.
 */
import { Hono } from "hono";
import { expect, it } from "vitest";
import type { AppEnv } from "@prismshadow/penguin-server/plugin";
import { TaskManagerModule } from "../src/server/module.js";

it("refuses each waiting call by its question's id, and stops the run", async () => {
  const calls: unknown[] = [];
  const toolCall = { payload: { tool_call_id: "exec_command" } };
  const module = new TaskManagerModule();
  Object.assign(module, {
    clock: { now: () => new Date(0) },
    access: { canAccess: () => true },
    channels: { get: () => ({ publish: () => {} }) },
    sessionsRepo: {
      findById: (sessionId: string) => ({ sessionId, projectId: "p", agentId: "a" }),
      setListing: () => {},
    },
    sessions: {
      pendingApprovals: () => [
        { id: "own", toolCall },
        { id: "child's", toolCall, origin: ["child"] },
      ],
      decideApproval: (...args: unknown[]) => calls.push(args),
      abortTask: (sessionId: string) => calls.push(["abort", sessionId]),
      listProcesses: () => [],
      subagentsOf: () => [],
    },
  });
  module.setup({} as Parameters<TaskManagerModule["setup"]>[0]);
  const app = new Hono<AppEnv>()
    .use(async (c, next) => {
      c.set("user", { userId: "u" } as AppEnv["Variables"]["user"]);
      await next();
    })
    .route("/", module.routes);

  expect((await app.request("/sessions/s-1/kill", { method: "POST" })).status).toBe(204);
  expect(calls).toEqual([
    ["s-1", "exec_command", "deny", "own"],
    ["s-1", "exec_command", "deny", "child's"],
    ["abort", "s-1"],
  ]);
});
