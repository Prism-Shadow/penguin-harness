/**
 * Who is refused a Session's trace routes, and how (the sessions library's readableSession,
 * as the trace domain's route groups resolve it). A hub reads its machines as their admin,
 * checks a Session still exists, and drops its copy of a Session the machine says does not
 * exist, so a refusal must not read as a deletion.
 *
 * - Given an admin without access to a Session (the identity a hub reads a machine as), its
 *   history, the machine leg — window and fill alike — and `trace-body` answer 403
 *   `session_forbidden`. (The Session's own `GET /api/sessions/:id` refusal is the same
 *   rule read through the platform's session door, which this package does not mount.)
 * - Given an ordinary user without access, they answer 404 `session_not_found`: a Session's
 *   existence is not revealed to someone who may not read it.
 * - Given a Session that does not exist, an admin is answered 404 `session_not_found`.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { sessionMeta, toolCallOutput, userText } from "@prismshadow/penguin-core";
import { encodeBodyRef } from "@prismshadow/penguin-core/interfaces";
import { writeTraceFile } from "./helpers.js";
import { makeTraceApp, sessionRow, uniqueSessionId, uniqueUser, USER_HEADER } from "./route-app.js";
import type { TraceApp } from "./route-app.js";

const AGENT = "default_agent";

describe("refusals on a Session's routes", () => {
  let t: TraceApp;
  const sid = uniqueSessionId();
  let ref: string;

  beforeAll(async () => {
    t = await makeTraceApp({
      users: [uniqueUser("admin"), uniqueUser("keeper"), uniqueUser("stranger")],
    });
    const project = "keeper-hist";
    t.access.grant("keeper", project);
    t.sessions.insert(sessionRow(sid, { projectId: project }));
    await writeTraceFile(t.root, project, AGENT, "2026-09-01", sid, 1, [
      sessionMeta({
        session_id: sid,
        provider: "custom",
        model_id: "m1",
        model_context_window: 10_000,
        system_prompt: "sp",
        agent_state: "/tmp/a",
        workspace: "/tmp/w",
        source: "user",
      }),
      userText("q"),
      toolCallOutput({ output: "o".repeat(40_000), toolCallId: "t", status: "completed" }),
    ]);
    ref = encodeBodyRef(
      { agentId: AGENT, sessionId: sid, fileIndex: 1, ordinal: 2 },
      "payload.output",
    );
  });
  afterAll(async () => {
    await t.removeRoot();
  });

  const get = (path: string, user: string) =>
    t.app.request(path, { headers: { [USER_HEADER]: user } });

  const codeOf = async (res: Response) =>
    ((await res.json()) as { error: { code: string } }).error.code;

  it("an admin without access is refused with 403 session_forbidden on the Session, its history, window, fill and body", async () => {
    for (const path of [
      `/api/sessions/${sid}/messages?tailLimit=1`,
      `/api/sessions/${sid}/history-lines?tailLimit=1`,
      `/api/sessions/${sid}/history-lines?fill=only`,
      `/api/sessions/${sid}/trace-body?ref=${ref}`,
    ]) {
      const res = await get(path, "admin");
      expect(res.status).toBe(403);
      expect(await codeOf(res)).toBe("session_forbidden");
    }
  });

  it("an ordinary user without access is told 404, the Session's existence unrevealed", async () => {
    for (const path of [
      `/api/sessions/${sid}/messages?tailLimit=1`,
      `/api/sessions/${sid}/history-lines?tailLimit=1`,
    ]) {
      const res = await get(path, "stranger");
      expect(res.status).toBe(404);
      expect(await codeOf(res)).toBe("session_not_found");
    }
  });

  it("a Session that does not exist is 404 session_not_found, to an admin too", async () => {
    const gone = uniqueSessionId();
    for (const path of [
      `/api/sessions/${gone}/messages?tailLimit=1`,
      `/api/sessions/${gone}/history-lines?tailLimit=1`,
    ]) {
      const res = await get(path, "admin");
      expect(res.status).toBe(404);
      expect(await codeOf(res)).toBe("session_not_found");
    }
  });
});
