/**
 * What `input_subagent` does to a subagent that another Session drives (SessionManager's access
 * for a caller that is not the child's own runtime), over scripted runtime Sessions: a stop ends
 * only when the case says so.
 *
 * - Given a subagent working in its parent, when another Session stops it with a new prompt, then
 *   the prompt starts the next run once the stopped one has ended, and not before.
 * - Given the calling run is itself stopped meanwhile, then the prompt is not sent.
 * - Given the caller's person loses the Project meanwhile, or the subagent is being deleted, then
 *   the prompt is refused.
 * - Given the parent's runtime was replaced meanwhile, then the prompt goes to the child's own
 *   Session: the runtime that drove the stopped run no longer does.
 * - Given a subagent opened as a Session of its own, with a second message of the person waiting,
 *   when another Session stops it with a new prompt, then the waiting message runs and takes the
 *   prompt along; the call does not wait for that run.
 */
import type { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, expect, it } from "vitest";
import { userText } from "@prismshadow/penguin-core";
import type { AmspRecord, HostedSubagentAccess } from "@prismshadow/penguin-core";
import { wire } from "@prismshadow/penguin-core/kernel";
import { openDatabase } from "@prismshadow/penguin-library-db";
import { SessionsRepo } from "@prismshadow/penguin-library-session/repos/sessions";
import { ChannelHub } from "@prismshadow/penguin-library-session/runtime/channel";
import { SessionSources } from "@prismshadow/penguin-library-session/runtime/session-sources";
import type { RuntimeSession } from "../src/session-manager.js";
import { SessionManager } from "../src/session-manager.js";
import { fakeSession, sessionRow } from "./fixtures/session.js";
import { waitFor } from "./helpers.js";

const PARENT = "session-parent";
const CALLER = "session-caller";
const CHILD = "session-child";

let db: DatabaseSync;
let sessions: SessionsRepo;
let channels: ChannelHub;
let manager: SessionManager;
/** Whether the caller's person still reaches the Project. */
let mayAccess: boolean;
/** The child as its parent's runtime drives it, and what that runtime was asked to do. */
let child: { running: boolean; stopAsked: boolean; said: string[] } | undefined;
/** What the child's own Session was given, once it runs as one. */
let ownInputs: string[];
let ownSteering: string[];
let endOwnRun: () => void;
let reach: (address: string) => Promise<{ hosted?: HostedSubagentAccess } | null | undefined>;
let releaseCaller: () => void;

const textOf = (records: AmspRecord[]) =>
  records.map((record) => (record.payload as { text?: string }).text ?? "").join("");

/** The child as a Session of its own: a run goes on until it is stopped or `endOwnRun`. */
const childsOwnSession = () =>
  fakeSession(CHILD, {
    async *run(input: AmspRecord[], opts: { signal: AbortSignal }) {
      ownInputs.push(textOf(input));
      await new Promise<void>((resolve) => {
        endOwnRun = resolve;
        opts.signal.addEventListener("abort", () => resolve(), { once: true });
      });
      yield* [];
    },
    steer: (messages: AmspRecord[]) => {
      ownSteering.push(textOf(messages));
      return true;
    },
  });

/** The parent's runtime, driving `child` when there is one. */
const parentsRuntime = (driven: typeof child): RuntimeSession =>
  fakeSession(PARENT, {
    listBackgroundSubagents: () =>
      driven ? [{ sessionId: CHILD, subagentId: "child", running: driven.running }] : [],
    hasRunningBackgroundSubagents: () => driven?.running === true,
    abortBackgroundSubagentRun: () => {
      if (!driven?.running) return false;
      driven.stopAsked = true;
      return true;
    },
    sendToBackgroundSubagent: async (_id: string, messages: AmspRecord[]) => {
      if (!driven) return "gone";
      driven.said.push(`${driven.running ? "while running" : "at rest"}: ${textOf(messages)}`);
      return driven.running ? "steered" : "started";
    },
  });

beforeEach(async () => {
  mayAccess = true;
  child = undefined;
  ownInputs = [];
  ownSteering = [];
  endOwnRun = () => {};
  db = openDatabase(":memory:");
  sessions = wire(SessionsRepo, { db });
  channels = new ChannelHub();
  const sources = new SessionSources();
  sources.set(CHILD, "subagent");
  for (const id of [PARENT, CALLER, CHILD]) sessions.insert(sessionRow(id));
  manager = new SessionManager({
    sessions,
    channels,
    sources,
    loader: {
      load: async (row) =>
        row.sessionId === CHILD ? childsOwnSession() : parentsRuntime(undefined),
    },
    recorder: { record: async () => {} },
    access: { canAccess: () => mayAccess },
    log: () => {},
  });
  // The caller is in the middle of a run of its own, started by a signed-in person.
  const working = new Promise<void>((resolve) => (releaseCaller = resolve));
  manager.adopt(
    sessions.findById(CALLER)!,
    fakeSession(CALLER, {
      setSubagentResolver: (resolve) => (reach = resolve),
      async *run() {
        await working;
        yield* [];
      },
    }),
  );
  await manager.startTask(CALLER, [userText("Use the subagent")], { driver: "a-person" });
});

afterEach(async () => {
  releaseCaller();
  endOwnRun();
  await manager.shutdown();
  channels.dispose();
  db.close();
});

/** `input_subagent` with `abort` and a prompt, from the caller. */
async function redirect(prompt: string, signal?: AbortSignal) {
  const { hosted } = (await reach(CHILD))!;
  return hosted!.access({ prompt, abort: true, yieldMs: 0, ...(signal ? { signal } : {}) });
}

/** A child working in its parent's runtime. */
function childWorksInParent() {
  const driven = { running: true, stopAsked: false, said: [] as string[] };
  child = driven;
  manager.adopt(sessions.findById(PARENT)!, parentsRuntime(driven));
  return driven;
}

it("sends the prompt once the stopped run has ended, and not before", async () => {
  const driven = childWorksInParent();
  const call = redirect("Look at the tests instead");
  await waitFor(() => driven.stopAsked);
  driven.running = false;
  expect((await call).action).toBe("[subagent current run aborted]");
  expect(driven.said).toEqual(["at rest: Look at the tests instead"]);
});

it("sends nothing when the call is interrupted while the run stops", async () => {
  const driven = childWorksInParent();
  const calling = new AbortController();
  const call = redirect("Look at the tests instead", calling.signal);
  await waitFor(() => driven.stopAsked);
  calling.abort();
  await call;
  driven.running = false;
  expect(driven.said).toEqual([]);
});

it("refuses the prompt when the caller's person loses the Project while the run stops", async () => {
  const driven = childWorksInParent();
  const call = redirect("Look at the tests instead");
  await waitFor(() => driven.stopAsked);
  mayAccess = false;
  driven.running = false;
  await expect(call).rejects.toThrow("The subagent Session is unavailable.");
  expect(driven.said).toEqual([]);
});

it("refuses the prompt when the subagent is being deleted while the run stops", async () => {
  const driven = childWorksInParent();
  const call = redirect("Look at the tests instead");
  await waitFor(() => driven.stopAsked);
  const deleting = manager.beginSessionDeletion(CHILD);
  driven.running = false;
  await expect(call).rejects.toThrow("This Session is being deleted");
  await Promise.all(deleting);
  manager.endSessionDeletion(CHILD);
  expect(driven.said).toEqual([]);
});

it("runs the prompt in the child's own Session when the parent's runtime was replaced", async () => {
  const driven = childWorksInParent();
  manager.invalidateProjectRuntimes("default_project");
  await manager.preload(PARENT);
  const call = redirect("Look at the tests instead");
  await waitFor(() => driven.stopAsked);
  driven.running = false;
  expect((await call).running).toBe(true);
  expect(ownInputs).toEqual(["Look at the tests instead"]);
  expect(driven.said).toEqual([]);
});

it("does not wait for the message a person had queued: that run takes the prompt along", async () => {
  manager.adopt(sessions.findById(CHILD)!, childsOwnSession());
  await manager.startTask(CHILD, [userText("First")]);
  await manager.startTask(CHILD, [userText("Second")], { queueIfBusy: true });
  await waitFor(() => ownInputs.length === 1);
  await redirect("Look at the tests instead");
  await waitFor(() => ownInputs.length === 2);
  expect(ownInputs).toEqual(["First", "Second"]);
  expect(ownSteering).toEqual(["Look at the tests instead"]);
});
