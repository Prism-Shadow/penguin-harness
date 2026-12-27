/**
 * The modes of a conversation (`SessionInfo.modes`): a list on the Session, set through
 * `PATCH /api/sessions/:id` and applied to every message a person sends.
 *
 * - A mode that is on puts its hook package's context behind each message, with nothing said in
 *   the request; switched off, the next message goes out alone. All are off to begin with.
 * - The hooks of a run are told which modes are on, and one run is told one list: a change
 *   during a run reaches the hooks with the next message, and a message queued before the change
 *   keeps the modes it was sent under.
 * - The list is one for every client: each change is pushed to the accounts of the Project, and
 *   another member reads and changes the same one. Somebody else's Session answers 404.
 * - A mode whose plugin the Agent does not have is refused and nothing is stored; one whose plugin
 *   is removed later stays on the list and adds nothing.
 * - `promptHooks` in a request stands in for the modes, for that message.
 * - A message no person sent takes none; a steered one takes none either.
 */
import fs from "node:fs/promises";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  approvalDecision,
  assistantText,
  hooksDir,
  toolCall,
  userText,
} from "@prismshadow/penguin-core";
import type { AmspRecord, ApproveFn } from "@prismshadow/penguin-core";
import { userChannelKey } from "@prismshadow/penguin-library-session/runtime/channel";
import type { RuntimeSession } from "@prismshadow/penguin-library-platform/session-manager";
import type { ServerEvent, SessionResponse } from "../src/api/types.js";
import { adoptSession, fakeSession, uniqueSessionId } from "./fixtures/session.js";
import { apiClient, createTestApp, provisionUser, waitFor } from "./helpers.js";
import type { TestApp } from "./helpers.js";

const PROJECT = "keeper-default_project";
/** The packages on the Agent's disk: two that answer a message, and one with other hooks only. */
const INSTALLED = ["plan", "review", "watcher"];

const texts = (input: AmspRecord[]): string[] =>
  input.map((m) => (m.payload as { text?: string }).text ?? "");

describe("the modes of a conversation", () => {
  let t: TestApp;
  let api: ReturnType<typeof apiClient>;
  let stranger: ReturnType<typeof apiClient>;
  let SID: string;
  let session: RuntimeSession;
  let runs: string[][];
  /** The modes the runtime was told, read as each run began and as it ended. */
  let told: Array<[string[], string[]]>;
  let steered: string[][];
  /** The packages the Session answers for; a removed plugin leaves it. */
  let answering: Set<string>;

  beforeAll(async () => {
    t = await createTestApp();
    api = apiClient(t.app, (await provisionUser(t.app, "keeper")).cookie);
    stranger = apiClient(t.app, (await provisionUser(t.app, "stranger")).cookie);
    for (const name of INSTALLED) {
      const dir = path.join(hooksDir(t.root, PROJECT, "default_agent"), name);
      await fs.mkdir(dir, { recursive: true });
      await fs.writeFile(path.join(dir, "hooks.json"), JSON.stringify({ name }));
    }
  });
  afterAll(async () => {
    await t.cleanup();
  });

  // Every run parks on one approval, so the Session stays busy until the test decides.
  beforeEach(() => {
    SID = uniqueSessionId();
    runs = [];
    told = [];
    steered = [];
    answering = new Set(["plan", "review"]);
    session = fakeSession(SID, {
      runUserPromptHook: async (name: string, prompt: string) =>
        answering.has(name) ? { context: `${name}: ${prompt}` } : null,
      steer: (input: AmspRecord[]) => {
        steered.push(texts(input));
        return true;
      },
      async *run(input: AmspRecord[], opts: { approve: ApproveFn; signal: AbortSignal }) {
        runs.push(texts(input));
        const begun = [...(session.modes ?? [])];
        const call = toolCall({ name: "exec_command", arguments: "{}", toolCallId: "tc-m" });
        yield call;
        yield approvalDecision(await opts.approve(call), "tc-m");
        told.push([begun, [...(session.modes ?? [])]]);
        yield assistantText("done");
      },
    });
    adoptSession(t.deps, session, { projectId: PROJECT, approvalMode: "always-ask" });
  });

  const send = (text: string, extra: Record<string, unknown> = {}) =>
    api.post(`/api/sessions/${SID}/tasks`, { input: [{ type: "text", text }], ...extra });
  const setModes = (modes: string[], as = api) => as.patch(`/api/sessions/${SID}`, { modes });
  const modesNow = async () =>
    ((await (await api.get(`/api/sessions/${SID}`)).json()) as SessionResponse).session.modes;
  const parked = () => waitFor(() => t.deps.manager.pendingApprovalCount(SID) === 1);
  /** Lets the run in flight finish. */
  async function finish(): Promise<void> {
    await parked();
    const ended = told.length;
    t.deps.manager.decideApproval(SID, "tc-m", "allow");
    await waitFor(() => told.length === ended + 1);
  }
  const settle = async () => {
    await finish();
    await waitFor(() => t.deps.manager.statusOf(SID) === "idle");
  };

  it("are all off to begin with, and act on each message from when they are switched on until they are switched off", async () => {
    expect(await modesNow()).toEqual([]);
    await send("one");
    await settle();

    expect((await setModes(["review", "plan"])).status).toBe(200);
    expect(await modesNow()).toEqual(["plan", "review"]);
    await send("two");
    await settle();
    await send("three");
    await settle();

    await setModes([]);
    await send("four");
    await settle();

    expect(runs).toEqual([
      ["one"],
      ["two", "plan: two", "review: two"],
      ["three", "plan: three", "review: three"],
      ["four"],
    ]);
    expect(told.map(([begun]) => begun)).toEqual([[], ["plan", "review"], ["plan", "review"], []]);
  });

  it("tell every hook of the run, whether or not the mode has something to say to a message", async () => {
    await setModes(["watcher"]);
    await send("go");
    await settle();
    expect(runs).toEqual([["go"]]);
    expect(told).toEqual([[["watcher"], ["watcher"]]]);
  });

  it("changed during a run, reach the hooks with the next message, and leave a message queued before as it was sent", async () => {
    await send("now");
    await parked();
    await send("queued", { queueIfBusy: true });
    await setModes(["plan"]);
    expect(await modesNow()).toEqual(["plan"]);
    await finish();
    await finish();
    await waitFor(() => t.deps.manager.statusOf(SID) === "idle");
    await send("after");
    await settle();

    expect(runs).toEqual([["now"], ["queued"], ["after", "plan: after"]]);
    expect(told).toEqual([
      [[], []],
      [[], []],
      [["plan"], ["plan"]],
    ]);
  });

  it("are pushed to the Project's accounts at each change, and not to anybody else's", async () => {
    const inbox = (userId: string) => {
      const events: ServerEvent[] = [];
      t.deps.channels.get(userChannelKey(userId)).subscribe((evt) => {
        if (evt.event === "server_event") events.push(JSON.parse(evt.data) as ServerEvent);
      });
      return () => events.filter((e) => e.type === "session_modes");
    };
    const own = inbox("keeper");
    const other = inbox("stranger");
    await setModes(["plan"]);
    expect(own()).toEqual([{ type: "session_modes", sessionId: SID, modes: ["plan"] }]);
    expect(other()).toEqual([]);

    expect((await setModes([], stranger)).status).toBe(404);
    expect(await modesNow()).toEqual(["plan"]);
  });

  it("refuse a plugin the Agent does not have, and store nothing", async () => {
    await setModes(["plan"]);
    const res = await setModes(["plan", "missing"]);
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ error: { code: "mode_not_installed" } });
    expect(await modesNow()).toEqual(["plan"]);
    expect((await api.patch(`/api/sessions/${SID}`, { modes: ["../plan"] })).status).toBe(400);
  });

  it("whose plugin has left the Agent add nothing, and the message goes out", async () => {
    await setModes(["plan", "review"]);
    answering.delete("plan");
    expect((await send("go")).status).toBe(202);
    await settle();
    expect(runs).toEqual([["go", "review: go"]]);
  });

  it("give way to the packages a request names, for that message", async () => {
    await setModes(["plan"]);
    await send("one", { promptHooks: ["review"] });
    await settle();
    await send("two", { promptHooks: [] });
    await settle();
    await send("three");
    await settle();
    expect(runs).toEqual([["one", "review: one"], ["two"], ["three", "plan: three"]]);
  });

  it("add nothing to a message steered into a run, nor to one no person sent", async () => {
    await setModes(["plan"]);
    await send("go");
    await parked();
    await send("also this", { steerIfBusy: true });
    expect(steered).toEqual([["also this"]]);
    await settle();

    await t.deps.manager.startTask(SID, [userText("the command ended", "harness")]);
    await settle();
    expect(runs).toEqual([["go", "plan: go"], ["the command ended"]]);
  });
});
