/**
 * A message never runs looser than the permission button showed when it was sent. The button shows
 * a pick the moment it is made, while the change to the Session is still on its way; and another
 * window can have loosened the Session since the page read it. So a message says what its page
 * showed (`noLooserThan`), and the Session is as strict as that before the message reaches a run.
 *
 * - Given a Session on Allow all, a message sent beside "Always ask" finds it on `always-ask`:
 *   whether it starts a Task, waits in the queue, interrupts, starts a goal, steers the run or
 *   goes to a subagent.
 * - Given a Session stricter than what the page showed, the message leaves it as it is.
 * - Given a Session on a mode a newer version wrote, which asks for everything here, a message
 *   never puts it on a looser one, and one that names that mode is taken.
 * - Given a page that showed a sandbox stricter than the Session's, each half of it is held to; a
 *   member's message is not refused over the half that stays above the server's settings.
 * - Given a level this server cannot enforce, or a `noLooserThan` nobody can read, the message is
 *   refused and reaches no run, rather than running looser than shown.
 * - Given a message that says nothing of it (the CLI, an older page), the Session stays as it is.
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { SessionManager } from "@prismshadow/penguin-library-platform/session-manager";
import { sessionRow, uniqueSessionId } from "./fixtures/session.js";
import { apiClient, createTestApp, loginAdmin, provisionUser } from "./helpers.js";
import type { TestApp } from "./helpers.js";

const input = [{ type: "text", text: "list the files" }];
/** Every way a message reaches a run: the path below the Session, and its body. */
const WAYS: Record<string, [path: string, body: object]> = {
  "a Task": ["/tasks", { input }],
  "a message for the queue": ["/tasks", { input, queueIfBusy: true }],
  "an interrupt": ["/tasks", { input, interrupt: true }],
  "a goal": ["/tasks", { input, goal: { budget: -1 } }],
  "a steering message": ["/steer", { text: "list the files" }],
  "a subagent's message": ["/subagents/child-1/message", { text: "list the files" }],
};

describe("a message sent beside a permission button", () => {
  let t: TestApp;
  let member: ReturnType<typeof apiClient>;
  let projectId: string;
  let sessionId: string;
  /** What each message that reached a run found its Session on. */
  let found: { approvalMode: string; mode?: string; network?: string }[];

  beforeAll(async () => {
    t = await createTestApp();
    member = apiClient(t.app, (await provisionUser(t.app, "shown_member")).cookie);
    projectId = "shown_member-p";
    expect((await member.post("/api/projects", { projectId, name: "Shown" })).status).toBe(201);
  });
  afterAll(async () => {
    await t.cleanup();
  });
  beforeEach(() => {
    sessionId = uniqueSessionId();
    found = [];
    const arrives = () => {
      const { approvalMode, sandbox } = t.deps.sessionsRepo.findById(sessionId)!;
      found.push({ approvalMode, mode: sandbox?.mode, network: sandbox?.network });
    };
    const manager: SessionManager = t.deps.manager;
    vi.spyOn(manager, "startTask").mockImplementation(async (id) => {
      arrives();
      return { sessionId: id, queued: false };
    });
    vi.spyOn(manager, "startGoal").mockImplementation(async (id) => {
      arrives();
      return { sessionId: id };
    });
    vi.spyOn(manager, "steer").mockImplementation(arrives);
    vi.spyOn(manager, "sendToSubagent").mockImplementation(async () => {
      arrives();
      return "steered";
    });
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  const session = (over: object = {}) =>
    t.deps.sessionsRepo.insert(
      sessionRow(sessionId, { projectId, approvalMode: "allow-all", ...over }),
    );
  const send = async (way: keyof typeof WAYS, more: object) => {
    const [path, body] = WAYS[way]!;
    return (await member.post(`/api/sessions/${sessionId}${path}`, { ...body, ...more })).status;
  };

  it.each(Object.keys(WAYS))("%s finds the Session on the mode that was shown", async (way) => {
    session();
    expect(await send(way, { noLooserThan: { approvalMode: "always-ask" } })).toBeLessThan(300);
    expect(found).toMatchObject([{ approvalMode: "always-ask" }]);
  });

  it("leaves a Session that is stricter than shown as it is", async () => {
    session({ approvalMode: "always-ask", sandbox: { mode: "read-only", network: "none" } });
    const noLooserThan = {
      approvalMode: "allow-all",
      sandbox: { mode: "danger-full-access", network: "open" },
    };
    expect(await send("a Task", { noLooserThan })).toBe(202);
    expect(found).toEqual([{ approvalMode: "always-ask", mode: "read-only", network: "none" }]);
  });

  it.each([
    ["allow-all", "ask-twice"],
    ["ask-twice", "ask-twice"],
    ["deny-all", "deny-all"],
  ])("a Session on a mode only a newer version knows, shown %s, runs on %s", async (shown, on) => {
    session({ approvalMode: "ask-twice" as "always-ask" });
    expect(await send("a Task", { noLooserThan: { approvalMode: shown } })).toBe(202);
    expect(found).toMatchObject([{ approvalMode: on }]);
  });

  it("holds each half of the sandbox to what was shown, above the settings or not", async () => {
    const admin = apiClient(t.app, (await loginAdmin(t.app)).cookie);
    const settings = (values: object) =>
      admin.put("/api/admin/plugin-config", { name: "sandbox", values });
    expect((await settings({ enabled: true, defaultPreset: "read-only" })).status).toBe(200);
    try {
      // An administrator gave this Session more than the settings do, of both.
      session({ sandbox: { mode: "danger-full-access" } });
      const noLooserThan = { sandbox: { mode: "workspace-write", network: "open" } };
      expect(await send("a Task", { noLooserThan })).toBe(202);
      expect(found).toMatchObject([{ approvalMode: "allow-all", mode: "workspace-write" }]);
      expect(found[0]!.network).toBeUndefined();
    } finally {
      await settings({ enabled: false });
    }
  });

  it("refuses what it cannot hold to, and what it cannot read", async () => {
    session({ sandbox: { mode: "danger-full-access" } });
    const local = { approvalMode: "always-ask", sandbox: { network: "local" } };
    for (const noLooserThan of [local, "always-ask", { approvalMode: "ask" }, { sandbox: {} }]) {
      for (const way of Object.keys(WAYS)) expect(await send(way, { noLooserThan })).toBe(400);
    }
    expect(found).toEqual([]);
  });

  it("leaves the Session as it is for a message that says nothing", async () => {
    session();
    expect(await send("a Task", {})).toBe(202);
    expect(found).toMatchObject([{ approvalMode: "allow-all" }]);
  });
});
