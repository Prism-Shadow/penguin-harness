/**
 * Whose machine a run is told it is on (`RuntimeSession.ownMachine`), which decides whether a hook
 * may look at files beyond the Workspace. The server runs under one account of the system, so its
 * files are only those of the person at the keyboard where nobody else can sign in.
 *
 * - With one account, a message that person sends says so, and one that waited in the queue too.
 * - A run nobody signed in started (the local API token) does not, and neither does one that
 *   somebody else steered.
 * - From the moment there is a second account nobody's run does, the first account's included.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { approvalDecision, assistantText, toolCall } from "@prismshadow/penguin-core";
import type { AmspRecord, ApproveFn } from "@prismshadow/penguin-core";
import type { RuntimeSession } from "@prismshadow/penguin-library-platform/session-manager";
import { ADMIN_USER_ID } from "@prismshadow/penguin-library-principal";
import { adoptSession, fakeSession, uniqueSessionId } from "./fixtures/session.js";
import { apiClient, createTestApp, provisionUser, tokenClient, waitFor } from "./helpers.js";
import type { TestApp } from "./helpers.js";

describe("whose machine a run is told it is on", () => {
  let t: TestApp;
  let owner: ReturnType<typeof apiClient>;
  let SID: string;
  let session: RuntimeSession;
  /** What the runtime was told, read as each run began and as it ended. */
  let told: Array<[boolean, boolean]>;

  beforeEach(async () => {
    t = await createTestApp();
    owner = apiClient(t.app, (await provisionUser(t.app, ADMIN_USER_ID)).cookie);
    SID = uniqueSessionId();
    told = [];
    session = fakeSession(SID, {
      steer: () => true,
      // Parks on one approval, so the run lasts until the test decides.
      async *run(_input: AmspRecord[], opts: { approve: ApproveFn; signal: AbortSignal }) {
        const begun = session.ownMachine === true;
        const call = toolCall({ name: "exec_command", arguments: "{}", toolCallId: "tc-m" });
        yield call;
        yield approvalDecision(await opts.approve(call), "tc-m");
        told.push([begun, session.ownMachine === true]);
        yield assistantText("done");
      },
    });
    adoptSession(t.deps, session, { projectId: "default_project", approvalMode: "always-ask" });
  });
  afterEach(() => t.cleanup());

  const send = (as: ReturnType<typeof apiClient>, extra: Record<string, unknown> = {}) =>
    as.post(`/api/sessions/${SID}/tasks`, { input: [{ type: "text", text: "go" }], ...extra });
  const parked = () => waitFor(() => t.deps.manager.pendingApprovalCount(SID) === 1);
  async function finish(): Promise<void> {
    await parked();
    const ended = told.length;
    t.deps.manager.decideApproval(SID, "tc-m", "allow");
    await waitFor(() => told.length === ended + 1);
  }
  const idle = () => waitFor(() => t.deps.manager.statusOf(SID) === "idle");

  it("is the only account's, for what that person sends and for what they queued", async () => {
    expect((await send(owner)).status).toBe(202);
    await parked();
    await send(owner, { queueIfBusy: true });
    await finish();
    await finish();
    await idle();
    expect(told).toEqual([
      [true, true],
      [true, true],
    ]);
  });

  it("is nobody's for a run the local API token started, also right after the owner's", async () => {
    await send(owner);
    await finish();
    await idle();
    const local = tokenClient(t.app, t.deps.authService.localApiToken()!);
    expect((await send(local)).status).toBe(202);
    await finish();
    await idle();
    expect(told).toEqual([
      [true, true],
      [false, false],
    ]);
  });

  it("is nobody's any more once something else steered the owner's run", async () => {
    await send(owner);
    await parked();
    await send(tokenClient(t.app, t.deps.authService.localApiToken()!), { steerIfBusy: true });
    await finish();
    expect(told).toEqual([[true, false]]);
  });

  it("is nobody's as soon as there is a second account", async () => {
    await provisionUser(t.app, "second");
    await send(owner);
    await finish();
    expect(told).toEqual([[false, false]]);
  });
});
