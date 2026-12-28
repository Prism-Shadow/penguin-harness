/**
 * A call that waits for a person and names a path outside the Session's workspace, as the server
 * tells it.
 *
 * - Given such a call, then the `approval_request` names the argument and where it leads (the
 *   replay to a page that connects later is sse-stream.test.ts's).
 * - Given a subagent's call of that kind, then its own stream is told, too.
 * - Given a call whose paths stay inside, then the request says nothing about them.
 * - Given a path that comes to lead outside while the question stands, when the call is allowed,
 *   then it does not run and is asked again, saying so; allowed once more, it runs. So does a call
 *   whose question was put twice while it stood (a subagent's that moves to the background): each
 *   of the two takes the second look, and the person is asked once.
 * - Given a program that lists the waiting calls, then it is told the same, and nothing about a
 *   call whose paths stay inside.
 * - Given a disk that takes its time, when the run is stopped during the look before the question
 *   or the one after the answer, then nothing more is asked and the call is not allowed.
 */
import fs from "node:fs/promises";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { toolCall, userText } from "@prismshadow/penguin-core";
import type { AmspRecord } from "@prismshadow/penguin-core";
import type { RunOpts } from "@prismshadow/penguin-library-platform/session-manager";
import type { ApprovalsResponse } from "@prismshadow/amsp";
import type { ServerEvent } from "../src/api/types.js";
import { adoptSession, fakeSession, uniqueSessionId } from "./fixtures/session.js";
import {
  apiClient,
  createTestApp,
  makeTempRoot,
  provisionUser,
  removeTempRoot,
  waitFor,
} from "./helpers.js";
import type { TestApp } from "./helpers.js";

const CHILD = "session-2026-09-01-10-00-00-0000c41d";

describe("a waiting call that names a path outside the workspace", () => {
  let t: TestApp;
  let root: string;
  let workspace: string;
  let sid: string;
  let decisions: string[] | null;
  let owner: ReturnType<typeof apiClient>;

  beforeAll(async () => {
    t = await createTestApp();
    owner = apiClient(t.app, (await provisionUser(t.app, "owner")).cookie);
    root = await makeTempRoot();
    workspace = path.join(root, "ws");
  });
  afterAll(async () => {
    await t.cleanup();
    await removeTempRoot(root);
  });
  beforeEach(() => {
    sid = uniqueSessionId();
    decisions = null;
  });

  /**
   * Runs a Task whose one call writes `file_path`, as `origin`'s own when given, and waits for the
   * question. It is put `times` times.
   */
  async function askToWrite(file_path: string, origin?: string[], times = 1): Promise<void> {
    await startWriting(file_path, origin, times);
    await waitFor(() => t.deps.manager.pendingApprovalCount(sid) === 1);
  }

  /** The same without waiting for the question. */
  async function startWriting(file_path: string, origin?: string[], times = 1): Promise<void> {
    const call = toolCall({
      name: "write_file",
      arguments: JSON.stringify({ file_path, content: "x" }),
      toolCallId: "tc-write",
    });
    const session = fakeSession(sid, {
      async *run(_input: AmspRecord[], opts: RunOpts) {
        yield call;
        const asked = origin === undefined ? call : { ...call, origin };
        decisions = await Promise.all(Array.from({ length: times }, () => opts.approve(asked)));
      },
    });
    adoptSession(t.deps, session, {
      projectId: "owner-default_project",
      approvalMode: "always-ask",
      workspace,
    });
    await t.deps.manager.startTask(sid, [userText("go")]);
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

  it("says so in the list a program reads", async () => {
    const listed = async () => {
      const res = await owner.get(`/api/sessions/${sid}/approvals`);
      expect(res.status).toBe(200);
      return ((await res.json()) as ApprovalsResponse).approvals;
    };
    await askToWrite("../notes.md");
    const { outside } = t.deps.manager.pendingApprovals(sid)[0]!;
    expect(outside).toHaveLength(1);
    expect((await listed())[0]!.outside).toEqual(outside);
    await settle();
    sid = uniqueSessionId();
    await askToWrite("src/notes.md");
    expect((await listed())[0]).not.toHaveProperty("outside");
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

  it.each([
    ["the path", 1, undefined],
    ["the path of a question put twice", 2, [CHILD]],
  ])("asks again when %s has come to lead outside since", async (_what, times, origin) => {
    const seen = requestsOn(sid);
    const folder = `later-${times}`;
    await askToWrite(`${folder}/notes.md`, origin, times);
    expect(seen[0]).not.toHaveProperty("outside");
    const elsewhere = path.join(root, `elsewhere-${times}`);
    await fs.mkdir(elsewhere);
    await fs.mkdir(workspace, { recursive: true });
    await fs.symlink(elsewhere, path.join(workspace, folder));

    expect(t.deps.manager.decideApproval(sid, "tc-write", "allow", seen[0]!.id)).toBe(true);
    await waitFor(() => seen.length === 2);
    expect(decisions).toBeNull();
    const leads = path.join(await fs.realpath(elsewhere), "notes.md");
    expect(seen[1]!.outside).toEqual([{ argument: "file_path", path: leads, moved: true }]);
    expect(t.deps.manager.pendingApprovalCount(sid)).toBe(1);

    // Told where it leads, the person can still allow it.
    expect(t.deps.manager.decideApproval(sid, "tc-write", "allow", seen[1]!.id)).toBe(true);
    await waitFor(() => t.deps.manager.statusOf(sid) === "idle");
    expect(decisions).toEqual(Array.from({ length: times }, () => "allow"));
    expect(seen).toHaveLength(2);
  });

  it.each([
    ["before the question", false],
    ["after the answer", true],
  ])("lets nothing run, and asks nothing, when stopped during the look %s", async (_when, asks) => {
    const seen = requestsOn(sid);
    if (asks) await askToWrite("src/notes.md");
    // From here on the disk answers about the workspace when the test lets it.
    const held: (() => void)[] = [];
    const real = fs.realpath;
    const disk = vi.spyOn(fs, "realpath").mockImplementation((async (at: string) => {
      if (at.startsWith(workspace)) await new Promise<void>((go) => held.push(go));
      return real(at);
    }) as typeof fs.realpath);
    try {
      if (asks) t.deps.manager.decideApproval(sid, "tc-write", "allow", seen[0]!.id);
      else await startWriting("src/notes.md");
      await waitFor(() => held.length > 0);
      expect(decisions).toBeNull();
      expect(t.deps.manager.abortTask(sid)).toBe(true);
    } finally {
      disk.mockRestore();
      for (const go of held) go();
    }
    await waitFor(() => t.deps.manager.statusOf(sid) === "idle");
    expect(decisions).toEqual(["deny"]);
    expect(seen).toHaveLength(asks ? 1 : 0);
    expect(t.deps.manager.pendingApprovalCount(sid)).toBe(0);
  });
});
