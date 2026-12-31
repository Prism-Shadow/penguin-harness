/**
 * Work a Session sends to a subagent that another runtime drives (SessionManager's hosted access),
 * and what the sender is told of its end.
 *
 * - Given its prompt waits behind a person's Task, when a person sends it on at once, takes it
 *   back, or deletes the Session, then the sender hears the end of its own prompt: the answer, or
 *   that it was stopped.
 * - Given the Session that holds the subagent is deleted, then the sender hears that its prompt
 *   was stopped; given the server shuts down, then it hears nothing.
 * - Given the sender aborts while the subagent's Session still loads, then the prompt runs and the
 *   sender hears its end.
 * - Given the run breaks before its Task begins, then the sender hears that it failed.
 * - Given either happens while the sender's call still waits, then the call itself says so.
 * - Given two prompts of one sender, when it stops the first, then it hears only of the second.
 * - Given two senders, then each hears of its own prompt.
 */
import { afterEach, beforeEach, expect, it } from "vitest";
import {
  abortEvent,
  assistantText,
  requestBegin,
  requestEnd,
  taskBegin,
  taskEnd,
  userText,
  withOrigin,
  type AmspRecord,
  type HostedRoundEnd,
  type HostedSubagentAccess,
} from "@prismshadow/penguin-core";
import { wire } from "@prismshadow/penguin-core/kernel";
import { openDatabase } from "@prismshadow/penguin-library-db";
import { SESSION_SCHEMA } from "@prismshadow/penguin-library-session";
import { SessionsRepo } from "@prismshadow/penguin-library-session/repos/sessions";
import { ChannelHub } from "@prismshadow/penguin-library-session/runtime/channel";
import { SessionSources } from "@prismshadow/penguin-library-session/runtime/session-sources";
import { SessionManager, type RuntimeSession } from "../src/session-manager.js";
import { fakeSession, sessionRow, uniqueSessionId } from "./fixtures/session.js";
import { waitFor } from "./helpers.js";

const gate = () => {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => (resolve = done));
  return { promise, resolve };
};

let db: ReturnType<typeof openDatabase>;
let sessions: SessionsRepo;
let channels: ChannelHub;
let sources: SessionSources;
let manager: SessionManager;
/** What the senders heard, in order: `<prompt>: <status> <answer>`. */
let heard: string[];
let load: (id: string) => Promise<RuntimeSession>;
const busySenders: { resolve: () => void }[] = [];

beforeEach(() => {
  db = openDatabase(":memory:", [SESSION_SCHEMA]);
  sessions = wire(SessionsRepo, { db });
  channels = new ChannelHub();
  sources = new SessionSources();
  heard = [];
  load = async (id) => fakeSession(id);
  manager = new SessionManager({
    sessions,
    channels,
    sources,
    access: { canAccess: () => true },
    loader: { load: (row) => load(row.sessionId) },
    recorder: { record: async () => {} },
    log: () => {},
  });
});

afterEach(async () => {
  for (const busy of busySenders.splice(0)) busy.resolve();
  await manager.shutdown();
  channels.dispose();
  db.close();
});

/** A Session at work for a person, and the way it sends to a subagent's Session. */
async function sender() {
  const row = sessionRow(uniqueSessionId());
  sessions.insert(row);
  let resolve!: Parameters<NonNullable<RuntimeSession["setSubagentResolver"]>>[0];
  const busy = gate();
  busySenders.push(busy);
  manager.adopt(
    row,
    fakeSession(row.sessionId, {
      setSubagentResolver: (resolver) => (resolve = resolver),
      async *run() {
        await busy.promise;
      },
    }),
  );
  await manager.startTask(row.sessionId, [userText("go")], { driver: "kin" });
  const access = async (id: string, options: { prompt: string; abort: boolean }, yieldMs = 5) => {
    const { hosted } = (await resolve(id)) as { hosted: HostedSubagentAccess };
    return hosted.access({ ...options, yieldMs });
  };
  return {
    async send(id: string, prompt: string) {
      const { ended } = await access(id, { prompt, abort: false });
      void ended!.then((end: HostedRoundEnd | null) =>
        heard.push(`${prompt}: ${end === null ? "nothing" : `${end.status} ${end.text}`.trim()}`),
      );
      // Not the promise itself, which an async function would wait for.
      return { ended: ended! };
    },
    /** Sends and waits for the end, as a call with time to spare does. */
    ask: (id: string, prompt: string) => access(id, { prompt, abort: false }, 60_000),
    stop: (id: string) => access(id, { prompt: "", abort: true }),
  };
}

/** A subagent's Session with a runtime of its own; each of its runs waits for a word. */
function subagent(run?: RuntimeSession["run"]) {
  const row = sessionRow(uniqueSessionId());
  sessions.insert(row);
  sources.set(row.sessionId, "subagent");
  const runs: { resolve: () => void }[] = [];
  manager.adopt(
    row,
    fakeSession(row.sessionId, {
      run:
        run ??
        async function* (input: AmspRecord[], opts) {
          const go = gate();
          runs.push(go);
          const { signal } = opts!;
          const stopped = new Promise<void>((done) =>
            signal!.addEventListener("abort", () => done(), { once: true }),
          );
          yield taskBegin();
          yield requestBegin();
          await Promise.race([go.promise, stopped]);
          if (signal!.aborted) yield abortEvent();
          else {
            yield assistantText(`Done: ${(input[0]!.payload as { text: string }).text}`);
            yield requestEnd("completed");
          }
          yield taskEnd();
        },
    }),
  );
  const id = row.sessionId;
  return {
    id,
    /** Waits for the run with this number and lets it answer. */
    async answer(n: number) {
      await waitFor(() => runs.length >= n);
      runs[n - 1]!.resolve();
    },
    working: (n: number) => waitFor(() => runs.length >= n),
    waiting: () => manager.pendingFollowUpsOf(id)[0]!.id,
    rest: () => waitFor(() => manager.statusOf(id) === "idle"),
  };
}

it("tells the end of a prompt that a person sent on at once", async () => {
  const child = subagent();
  await manager.startTask(child.id, [userText("a person's")]);
  const { send } = await sender();
  const { ended } = await send(child.id, "ours");
  manager.interruptQueued(child.id, { followUpId: child.waiting() });
  await child.working(2);
  expect(heard).toEqual([]);
  await child.answer(2);
  await ended;
  expect(heard).toEqual(["ours: completed Done: ours"]);
});

it("tells that a prompt was stopped when a person takes it back", async () => {
  const child = subagent();
  await manager.startTask(child.id, [userText("a person's")]);
  const { send } = await sender();
  const { ended } = await send(child.id, "ours");
  manager.recallFollowUp(child.id, child.waiting());
  await ended;
  await child.answer(1);
  await child.rest();
  expect(heard).toEqual(["ours: stopped"]);
});

it.each(["at work", "waiting"])("tells that a prompt %s was stopped by a deletion", async (how) => {
  const child = subagent();
  if (how === "waiting") await manager.startTask(child.id, [userText("a person's")]);
  const { send } = await sender();
  const { ended } = await send(child.id, "ours");
  await Promise.all(manager.beginSessionDeletion(child.id));
  await ended;
  expect(heard).toEqual(["ours: stopped"]);
});

it("tells that a prompt was stopped when the Session that holds the subagent is deleted", async () => {
  const [parent, child] = [sessionRow(uniqueSessionId()), sessionRow(uniqueSessionId())];
  for (const row of [parent, child]) sessions.insert(row);
  sources.set(child.sessionId, "subagent");
  let forward!: (record: AmspRecord) => void;
  let running = false;
  manager.adopt(
    parent,
    fakeSession(parent.sessionId, {
      onBackgroundMessage: (listener) => void (forward = listener),
      listBackgroundSubagents: () => [{ sessionId: child.sessionId, running }] as never,
      sendToBackgroundSubagent: async () => {
        running = true;
        for (const record of [taskBegin(), requestBegin()])
          forward(withOrigin(record, child.sessionId));
        return "started";
      },
    }),
  );
  const { send } = await sender();
  const { ended } = await send(child.sessionId, "ours");
  await Promise.all(manager.beginSessionDeletion(parent.sessionId));
  await ended;
  expect(heard).toEqual(["ours: stopped"]);
});

it("tells nothing when the server shuts down", async () => {
  const child = subagent();
  const { send } = await sender();
  const { ended } = await send(child.id, "ours");
  await manager.shutdown(100);
  await ended;
  expect(heard).toEqual(["ours: nothing"]);
});

it("tells the end of a prompt whose sender aborted while the Session still loaded", async () => {
  const row = sessionRow(uniqueSessionId());
  const [loading, go] = [gate(), gate()];
  sessions.insert(row);
  sources.set(row.sessionId, "subagent");
  load = async (id) => {
    await loading.promise;
    return fakeSession(id, {
      async *run() {
        yield taskBegin();
        yield requestBegin();
        await go.promise;
        yield assistantText("Done");
        yield requestEnd("completed");
        yield taskEnd();
      },
    });
  };
  const { send, stop } = await sender();
  const sent = send(row.sessionId, "ours");
  expect((await stop(row.sessionId)).action).toContain("nothing to abort");
  loading.resolve();
  const { ended } = await sent;
  go.resolve();
  await ended;
  expect(heard).toEqual(["ours: completed Done"]);
});

it("tells that a run failed which broke before its Task began", async () => {
  const go = gate();
  // eslint-disable-next-line require-yield
  const child = subagent(async function* () {
    await go.promise;
    throw new Error("no space left on device");
  });
  const { send } = await sender();
  const { ended } = await send(child.id, "ours");
  go.resolve();
  expect(await ended).toMatchObject({ status: "failed", text: "" });
});

it("says in the call itself that its prompt was taken back or broke", async () => {
  const child = subagent();
  await manager.startTask(child.id, [userText("a person's")]);
  const { ask } = await sender();
  const taken = ask(child.id, "ours");
  await waitFor(() => manager.pendingFollowUpCount(child.id) === 1);
  manager.recallFollowUp(child.id, child.waiting());
  const { action, ended } = await taken;
  expect(action).toContain("stopped before it finished");
  expect(ended).toBeUndefined();

  // eslint-disable-next-line require-yield
  const broken = subagent(async function* () {
    throw new Error("no space left on device");
  });
  expect((await ask(broken.id, "ours")).action).toContain("subagent failed");
});

it("tells a sender that stops its first prompt only of its second", async () => {
  const child = subagent();
  const { send, stop } = await sender();
  const [first, second] = [await send(child.id, "one"), await send(child.id, "two")];
  await stop(child.id);
  await first.ended;
  await child.answer(2);
  await second.ended;
  expect(heard).toEqual(["one: nothing", "two: completed Done: two"]);
});

it("tells two senders each of its own prompt", async () => {
  const child = subagent();
  const [a, b] = [await sender(), await sender()];
  const first = await a.send(child.id, "a");
  const second = await b.send(child.id, "b");
  await child.answer(1);
  await first.ended;
  expect(heard).toEqual(["a: completed Done: a"]);
  await child.answer(2);
  await second.ended;
  expect(heard).toEqual(["a: completed Done: a", "b: completed Done: b"]);
});
