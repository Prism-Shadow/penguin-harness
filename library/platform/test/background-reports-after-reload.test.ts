/**
 * Background work of a runtime the manager has replaced (a save made it stale), at the manager's
 * own edges; the whole way through a real App is the server suite's
 * background-work-after-save.test.ts.
 *
 * - Given such work still running, then the Session is not quiescent: a caller that takes a single
 *   answer waits for its report too.
 * - Given a report for an idle Session whose runtime is stale, then it starts one Task, on the
 *   runtime loaded for it.
 * - Given that this load fails, then the report starts its Task on the runtime there is, and the log
 *   says why the load failed.
 * - Given that the Session's model was removed and a switch to another one failed, then the work goes
 *   on, and its report waits until the Session has a model to run on.
 * - Given that the Session or its Agent is deleted, or the App shuts down, during this load, then
 *   no Task starts.
 */
import type { DatabaseSync } from "node:sqlite";
import type { TextPayload } from "@prismshadow/penguin-core";
import { Environment, parseBackgroundTaskDoneMessage, toolCall } from "@prismshadow/penguin-core";
import { wire } from "@prismshadow/penguin-core/kernel";
import { openDatabase } from "@prismshadow/penguin-library-db";
import { HttpError } from "@prismshadow/penguin-library-http/errors";
import type { ModelScopeAuth } from "@prismshadow/penguin-library-model/modelscope-auth-service";
import { SessionsRepo } from "@prismshadow/penguin-library-session/repos/sessions";
import { ChannelHub } from "@prismshadow/penguin-library-session/runtime/channel";
import { SessionSources } from "@prismshadow/penguin-library-session/runtime/session-sources";
import { afterEach, beforeEach, expect, it } from "vitest";
import { SessionManager } from "../src/session-manager.js";
import type { RuntimeSession, SessionLoader } from "../src/session-manager.js";
import { sessionOn, sessionRow } from "./fixtures/session.js";

const ROW = sessionRow("session-with-background-work");
/** What the parent's model calls the subagent, and so the report does. */
const CHILD = "00000001";

/** A runtime that notes which reports its Tasks start with; `finish` ends the subagent `launch` starts in it. */
function runtime() {
  const ran: string[] = [];
  let finish!: () => void;
  const finished = new Promise<void>((resolve) => (finish = resolve));
  const environment = new Environment({
    workspaceDir: "/tmp",
    toolConfig: {
      customTools: [{ name: "run_subagent", description: "", permission: "rw" }],
      mcpServers: [],
    },
    services: {
      subagentRunner: {
        spawn: async () => ({
          sessionId: `session-child-${CHILD}`,
          async *run({ signal }) {
            signal?.addEventListener("abort", finish, { once: true });
            await finished;
            return null;
          },
          dispose() {},
        }),
      },
    },
  });
  const session = sessionOn(environment, ROW.sessionId, {
    async *run(input) {
      for (const { payload } of input)
        ran.push(parseBackgroundTaskDoneMessage((payload as TextPayload).text)!.done.id);
      return null;
    },
  });
  const launch = async (): Promise<void> => {
    const args = JSON.stringify({ prompt: "work", run_in_background: true });
    const call = toolCall({ name: "run_subagent", toolCallId: "launch", arguments: args });
    for await (const record of environment.executeTool({ toolCall: call })) void record;
  };
  return { session, ran, launch, finish };
}

let db: DatabaseSync;
let channels: ChannelHub;
let manager: SessionManager;
let load: SessionLoader["load"];
let log: string[];
/** How many of the next looks at the provider's key find it due and renew it. */
let keyRenewals: number;
let first: ReturnType<typeof runtime>;
let second: ReturnType<typeof runtime>;

beforeEach(async () => {
  db = openDatabase(":memory:");
  channels = new ChannelHub();
  const sessions = wire(SessionsRepo, { db });
  sessions.insert(ROW);
  first = runtime();
  second = runtime();
  load = async () => second.session;
  log = [];
  keyRenewals = 0;
  manager = new SessionManager({
    sessions,
    channels,
    sources: new SessionSources(),
    loader: { load: (row, opts) => load(row, opts) },
    recorder: { record: async () => {} },
    modelScopeAuth: {
      ensureFresh: async () => ({ changed: keyRenewals-- > 0 }),
    } as Partial<ModelScopeAuth> as ModelScopeAuth,
    log: (line) => log.push(line),
  });
  manager.adopt(ROW, first.session);
  await first.launch();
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
  expect(second.ran).toEqual([CHILD]);
});

it.each([
  ["a save made stale", () => manager.invalidateProjectRuntimes(ROW.projectId)],
  ["whose provider key is renewed just then", () => (keyRenewals = 1)],
])("a report for a runtime %s starts one Task, on the runtime loaded for it", async (_name, go) => {
  go();
  first.finish();
  await expect.poll(() => second.ran).toEqual([CHILD]);
  await settled();
  expect([first.ran, second.ran]).toEqual([[], [CHILD]]);
});

it("a report whose runtime cannot be rebuilt starts its Task on the one there is", async () => {
  load = async () => {
    throw new Error("the saved settings do not load");
  };
  manager.invalidateProjectRuntimes(ROW.projectId);
  first.finish();
  await expect.poll(() => first.ran).toEqual([CHILD]);
  expect(log.filter((line) => line.includes("the saved settings do not load"))).toHaveLength(1);
});

it("the work outlasts a failed switch off a removed model, and its report waits for a model", async () => {
  const unmoved = runtime();
  unmoved.session.switchModel = async function* () {
    throw new Error("the target refused");
  };
  load = async (_row, opts) => {
    if (opts?.switchTo) return unmoved.session;
    throw new HttpError(409, "session_unrecoverable", "The Session's model is gone.");
  };
  manager.invalidateProjectRuntimes(ROW.projectId);
  await expect(
    manager.startSwitch(ROW.sessionId, { provider: "custom", modelId: "m2" }),
  ).rejects.toThrow("the target refused");
  expect(manager.subagentsOf(ROW.sessionId)).toMatchObject([{ running: true }]);

  first.finish();
  await expect.poll(() => unmoved.session.hasPendingBackgroundNotices!()).toBe(true);
  await settled();
  expect([first.ran, unmoved.ran]).toEqual([[], []]);

  load = async () => second.session;
  await manager.preload(ROW.sessionId);
  await expect.poll(() => second.ran).toEqual([CHILD]);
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
