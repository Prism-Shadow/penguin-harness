/**
 * Background work of a runtime the manager has replaced (a save made it stale), at the manager's
 * own edges; the whole way through a real App is the server suite's
 * background-reports-after-save.test.ts.
 *
 * - Given such work still running, then the Session is not quiescent: a caller that takes a single
 *   answer waits for its report too.
 * - Given a report for an idle Session whose runtime is stale, then it starts one Task, on the
 *   runtime loaded for it.
 * - Given that this load fails, then the report starts its Task on the runtime there is.
 * - Given that the Session or its Agent is deleted, or the App shuts down, during this load, then
 *   no Task starts.
 */
import type { BackgroundTaskDoneEvent } from "@prismshadow/penguin-core";
import { userText } from "@prismshadow/penguin-core";
import { wire } from "@prismshadow/penguin-core/kernel";
import { openDatabase } from "@prismshadow/penguin-library-db";
import type { Db } from "@prismshadow/penguin-library-db";
import type { ModelScopeAuth } from "@prismshadow/penguin-library-model/modelscope-auth-service";
import { SessionsRepo } from "@prismshadow/penguin-library-session/repos/sessions";
import { ChannelHub } from "@prismshadow/penguin-library-session/runtime/channel";
import { SessionSources } from "@prismshadow/penguin-library-session/runtime/session-sources";
import { afterEach, beforeEach, expect, it } from "vitest";
import { SessionManager } from "../src/session-manager.js";
import type { RuntimeSession } from "../src/session-manager.js";
import { fakeSession, sessionRow } from "./fixtures/session.js";

const ROW = sessionRow("session-with-background-work");
const REPORT: BackgroundTaskDoneEvent = {
  kind: "command",
  id: "proc_1",
  label: "build",
  status: "completed",
  detail: "exit code 0",
  output: "",
};

/** A runtime with core's report queue, and one background command `finish` ends. */
function runtimeWith(command: "running" | "none") {
  const queue: BackgroundTaskDoneEvent[] = [];
  const ran: string[] = [];
  let running = command === "running";
  let signal = () => {};
  let successor: ((event: BackgroundTaskDoneEvent) => void) | null = null;
  const report = (event: BackgroundTaskDoneEvent): void => {
    if (successor) return successor(event);
    queue.push(event);
    signal();
  };
  const session: RuntimeSession = fakeSession(ROW.sessionId, {
    listBackgroundCommands: () => [
      { processId: "proc_1", command: "build", running } as ReturnType<
        NonNullable<RuntimeSession["listBackgroundCommands"]>
      >[number],
    ],
    onBackgroundNotice: (listener) => (signal = listener),
    hasPendingBackgroundNotices: () => queue.length > 0,
    hasOutstandingBackgroundWork: () => running || queue.length > 0,
    takeBackgroundNotices: () => queue.splice(0).map((event) => userText(event.id)),
    queueBackgroundNotice: report,
    redirectBackgroundNotices: (to) => {
      successor = to;
      for (const event of queue.splice(0)) to(event);
    },
    async *run(input) {
      ran.push(...input.map((record) => (record.payload as { text: string }).text));
    },
  });
  const finish = (): void => {
    running = false;
    report(REPORT);
  };
  return { session, ran, finish };
}

let db: Db;
let channels: ChannelHub;
let manager: SessionManager;
let load: () => Promise<RuntimeSession>;
/** How many of the next looks at the provider's key find it due and renew it. */
let keyRenewals: number;
let first: ReturnType<typeof runtimeWith>;
let second: ReturnType<typeof runtimeWith>;

beforeEach(() => {
  db = openDatabase(":memory:");
  channels = new ChannelHub();
  const sessions = wire(SessionsRepo, { db });
  sessions.insert(ROW);
  first = runtimeWith("running");
  second = runtimeWith("none");
  load = async () => second.session;
  keyRenewals = 0;
  manager = new SessionManager({
    sessions,
    channels,
    sources: new SessionSources(),
    loader: { load: () => load() },
    recorder: { record: async () => {} },
    modelScopeAuth: {
      ensureFresh: async () => ({ changed: keyRenewals-- > 0 }),
    } as Partial<ModelScopeAuth> as ModelScopeAuth,
    log: () => {},
  });
  manager.adopt(ROW, first.session);
});
afterEach(async () => {
  await manager.shutdown();
  channels.dispose();
  db.close();
});

/** Every step already under way for the Session has ended: its lock is free again. */
const settled = () => manager.preload(ROW.sessionId).catch(() => undefined);

it("a Session owes the report of a replaced runtime's work until it was delivered", async () => {
  manager.invalidateProjectRuntimes(ROW.projectId);
  await manager.preload(ROW.sessionId);
  expect(manager.isQuiescent(ROW.sessionId)).toBe(false);

  first.finish();
  expect(manager.isQuiescent(ROW.sessionId)).toBe(false);
  await expect.poll(() => manager.isQuiescent(ROW.sessionId)).toBe(true);
  expect(second.ran).toEqual(["proc_1"]);
});

it.each([
  ["a save made stale", () => manager.invalidateProjectRuntimes(ROW.projectId)],
  ["whose provider key is renewed just then", () => (keyRenewals = 1)],
])("a report for a runtime %s starts one Task, on the runtime loaded for it", async (_name, go) => {
  go();
  first.finish();
  await expect.poll(() => second.ran).toEqual(["proc_1"]);
  await settled();
  expect([first.ran, second.ran]).toEqual([[], ["proc_1"]]);
});

it("a report whose runtime cannot be rebuilt starts its Task on the one there is", async () => {
  load = async () => {
    throw new Error("the saved settings do not load");
  };
  manager.invalidateProjectRuntimes(ROW.projectId);
  first.finish();
  await expect.poll(() => first.ran).toEqual(["proc_1"]);
});

it.each([
  ["its Session is deleted", () => manager.beginSessionDeletion(ROW.sessionId)],
  ["its Agent is deleted", () => manager.beginAgentDeletion(ROW.projectId, ROW.agentId)],
  ["the App shuts down", () => [manager.shutdown()]],
])("a report starts no Task when %s during the load", async (_name, remove) => {
  let loaded!: () => void;
  const gate = new Promise<void>((resolve) => (loaded = resolve));
  let loading = false;
  load = async () => {
    loading = true;
    await gate;
    return second.session;
  };
  manager.invalidateProjectRuntimes(ROW.projectId);
  first.finish();
  await expect.poll(() => loading).toBe(true);
  const removed = Promise.allSettled(remove());
  loaded();
  await removed;
  await settled();
  expect([first.ran, second.ran]).toEqual([[], []]);
});
