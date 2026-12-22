/**
 * A call that waits for a person and names a path outside the Session's workspace, as the server
 * tells it.
 *
 * - Given such a call, then the `approval_request` names the argument and where it leads (the
 *   replay to a page that connects later is sse-stream.test.ts's).
 * - Given a subagent's call of that kind, then its own stream is told, too.
 * - Given a call whose paths stay inside, then the request says nothing about them.
 */
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { toolCall, userText } from "@prismshadow/penguin-core";
import type { AmspRecord } from "@prismshadow/penguin-core";
import type { RunOpts } from "@prismshadow/penguin-library-platform/session-manager";
import type { ServerEvent } from "../src/api/types.js";
import { adoptSession, fakeSession, uniqueSessionId } from "./fixtures/session.js";
import { createTestApp, makeTempRoot, provisionUser, removeTempRoot, waitFor } from "./helpers.js";
import type { TestApp } from "./helpers.js";

const CHILD = "session-2026-09-01-10-00-00-0000c41d";

describe("a waiting call that names a path outside the workspace", () => {
  let t: TestApp;
  let root: string;
  let workspace: string;
  let sid: string;

  beforeAll(async () => {
    t = await createTestApp();
    await provisionUser(t.app, "owner");
    root = await makeTempRoot();
    workspace = path.join(root, "ws");
  });
  afterAll(async () => {
    await t.cleanup();
    await removeTempRoot(root);
  });
  beforeEach(() => {
    sid = uniqueSessionId();
  });

  /** Runs a Task whose one call writes `file_path`, as `origin`'s own when given, and waits for the question. */
  async function askToWrite(file_path: string, origin?: string[]): Promise<void> {
    const call = toolCall({
      name: "write_file",
      arguments: JSON.stringify({ file_path, content: "x" }),
      toolCallId: "tc-write",
    });
    const session = fakeSession(sid, {
      async *run(_input: AmspRecord[], opts: RunOpts) {
        yield call;
        await opts.approve(origin === undefined ? call : { ...call, origin });
      },
    });
    adoptSession(t.deps, session, {
      projectId: "owner-default_project",
      approvalMode: "always-ask",
      workspace,
    });
    await t.deps.manager.startTask(sid, [userText("go")]);
    await waitFor(() => t.deps.manager.pendingApprovalCount(sid) === 1);
  }

  /** The requests published on a Session's stream from here on. */
  function requestsOn(sessionId: string) {
    const seen: Extract<ServerEvent, { type: "approval_request" }>[] = [];
    t.deps.channels.get(sessionId).subscribe((evt) => {
      if (evt.event !== "server_event") return;
      const ev = JSON.parse(evt.data) as ServerEvent;
      if (ev.type === "approval_request") seen.push(ev);
    });
    return seen;
  }

  /** Answers the call, which ends the Task: an abort would leave a subagent's question standing. */
  const settle = async () => {
    expect(t.deps.manager.decideApproval(sid, "tc-write", "deny")).toBe(true);
    await waitFor(() => t.deps.manager.statusOf(sid) === "idle");
  };

  it("says so in the request, and where it leads", async () => {
    const seen = requestsOn(sid);
    await askToWrite("../notes.md");
    const [outside] = seen[0]!.outside!;
    expect(outside!.argument).toBe("file_path");
    expect(path.basename(outside!.path)).toBe("notes.md");
    expect(path.isAbsolute(outside!.path)).toBe(true);
    await settle();
  });

  it("says so on the subagent's own stream", async () => {
    const seen = requestsOn(CHILD);
    await askToWrite("../notes.md", [CHILD]);
    expect(seen).toHaveLength(1);
    expect(seen[0]!.outside).toEqual(t.deps.manager.pendingApprovals(sid)[0]!.outside);
    expect(seen[0]!.outside).toHaveLength(1);
    await settle();
  });

  it("says nothing about a path inside", async () => {
    const seen = requestsOn(sid);
    await askToWrite("src/notes.md");
    expect(seen).toHaveLength(1);
    expect(seen[0]).not.toHaveProperty("outside");
    await settle();
  });
});
