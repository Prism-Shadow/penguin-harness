/**
 * What a person sent and no run has recorded outlives the server: the message is in the database
 * before the sender hears that it was taken, and after a restart the Session's stream hands it
 * back to the composer. Nothing is sent by itself, because the run it was for is over.
 *
 * The Session is a real core Session talking to the suite's loopback model endpoint. A server that
 * stops is `restartTestApp`; one that dies is a second App on a copy of the data root, taken while
 * the first still runs, which is what a killed process leaves on the disk.
 *
 * - Given an answer in progress, with one message queued for the running Task and two for the next
 *   ones, images and files included, when the server stops and starts again, the stream's snapshot
 *   names all three in the order they were sent, the model is asked nothing, and each comes back
 *   whole when the composer takes it. After that it is gone, through another restart too.
 * - Given a page that is open while the server closes, it is handed nothing by that one, whose line is
 *   about to go; the next one offers all of them at once, in order.
 * - Given a message that came back, reading it leaves it there with its files, for a page that goes
 *   away before it has it; it goes when the composer says that it has it.
 * - Given the same queue and a server that dies, the messages come back just the same.
 * - Given a queued message whose Task had begun its request when the server died, nothing comes
 *   back: the transcript holds it, once.
 * - Given a message a run was given and never recorded, it comes back; given one the Trace holds,
 *   as a Task's input or as delivered steering, it does not.
 * - Given a disk with no room left while messages are delivered or taken back, none of them comes
 *   back; their rows go as soon as there is room. A Task's input does not come back either when the
 *   server ends before there is room.
 * - Given steering that was delivered on a full disk, and a server that ended there, it is known by
 *   its record in the Trace; the same words sent again, or a part of them, come back. So does a
 *   follow-up that waits with the same words, however the server ended.
 * - Given a Trace the disk refuses, a message its run was given stays in the database until it is
 *   saved: it comes back when the server dies before that, and does not afterwards.
 * - Given a Trace that cannot be read, no message is offered and none is dropped: the open page has
 *   those that come back as soon as it can be, with the Session loaded meanwhile or not, and the
 *   next server has them when that never was.
 * - Given a message that nobody takes back, the Trace is asked about it once, not each time somebody
 *   opens the conversation; and with a long conversation since, in few steps.
 * - Given a message that starts a run which does not get to its first request (an MCP server is
 *   slow to connect), and a server that dies, it comes back, with what was queued behind it. Given
 *   it was sent under a key, the next server says under that key that the message arrived, until
 *   the composer has taken it; sent again under the same key instead, it is not handed back as
 *   well.
 * - Given a message that starts a run at once, its row is written once and says so: a big picture
 *   in it is not copied a second time while the sender waits.
 * - Given several runs stopped before their first request, one after the other, and a server that
 *   dies while the next one waits, only that one comes back: the others are in the transcript.
 * - Given a run that throws before it has recorded its message (a file stands where the message's
 *   picture should go), the message comes back at once and is no longer in the transcript. It
 *   stays there to be taken while the next message runs, and over a restart. Two that wait come back
 *   in their order, and one behind them that can run does.
 * - Given such a run after one that was stopped, only the message that nothing recorded comes back,
 *   also when the record of the other waits for the disk.
 * - Given a message one member of a Project sent, whether its run was stopped or the server was, it
 *   is there for that member to take back and for no other, and its sender still hears that it
 *   arrived.
 * - Given a message the harness queued for itself, it is nobody's to take back.
 * - Given a Session that is deleted, its queued messages go with it.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { copyFileSync } from "node:fs";
import { chmod, cp, mkdir, mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {
  findLatestTraceFile,
  sessionScratchpadDir,
  settleTrace,
  tracesDir,
  userText,
} from "@prismshadow/penguin-core";
import type {
  MessagesResponse,
  SentMessageResponse,
  SessionCreateResponse,
} from "../src/api/types.js";
import { encodeCursor, initialScanState } from "@prismshadow/penguin-library-trace/message-window";
import { TraceService } from "../src/services/trace-service.js";
import {
  apiClient,
  createTestApp,
  loginAdmin,
  loginUser,
  provisionUser,
  restartTestApp,
  waitFor,
} from "./helpers.js";
import type { TestApp } from "./helpers.js";
import { MOCK_MODEL_ID, requestText, startMockLLM, userTexts } from "./live-session.js";
import type { MockLLM } from "./live-session.js";

const PROJECT = "default_project";
const PNG = "data:image/png;base64,iVBORw0KGgo=";
const NOTES = `data:text/plain;base64,${Buffer.from("my notes").toString("base64")}`;

interface Waiting {
  id: string;
  text: string;
  images: number;
  files: number;
}
interface Snapshot {
  state: string;
  queued: number;
  pendingSteering?: Waiting[];
  pendingFollowUps?: Waiting[];
  returnedSteering?: Waiting[];
}

describe("messages no run has recorded, across the end of the server", () => {
  let t: TestApp;
  let api: ReturnType<typeof apiClient>;
  let mock: MockLLM;
  let sid: string;
  /** Lets the n-th answer of the model go on. */
  let answer: Array<() => void>;
  const options = { titles: { maybeGenerate: () => {} } };
  const also: Array<() => Promise<unknown>> = [];

  const signIn = async () => {
    api = apiClient(t.app, (await loginAdmin(t.app)).cookie);
  };
  const restart = async () => {
    t = await restartTestApp(t, options);
    await signIn();
  };
  /** The next process after this one was killed: it finds the disk as it is now. */
  const afterCrash = async (): Promise<{ app: TestApp; api: ReturnType<typeof apiClient> }> => {
    const root = await mkdtemp(path.join(os.tmpdir(), "penguin-queued-"));
    // The database first: the copy takes a while, and the Trace may be ahead of the database, as
    // after a crash, but never behind it. In one step, and with nothing left in the -wal: a
    // checkpoint between the two files would lose its rows in the copy.
    t.deps.db.exec("PRAGMA wal_checkpoint(TRUNCATE)");
    const database = (await readdir(t.root)).filter((name) => name.startsWith("web.db"));
    for (const name of database) copyFileSync(path.join(t.root, name), path.join(root, name));
    // Without the reference documents, which a server that has just started is still writing.
    const left = [...database, "docs"].map((name) => path.join(t.root, name));
    await cp(t.root, root, { recursive: true, filter: (from) => !left.includes(from) });
    const app = await createTestApp({
      ...options,
      config: { root, dbPath: path.join(root, "web.db") },
    });
    also.push(async () => {
      await app.deps.manager.shutdown();
      await app.cleanup();
      // Something of the stopped server can still write its last file.
      await rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    });
    return { app, api: apiClient(app.app, (await loginAdmin(app.app)).cookie) };
  };
  /** The Session's stream as a page that opens it now has it: its states, one after the other. */
  const watch = async (client = api) => {
    const reader = (await client.get(`/api/sessions/${sid}/stream`)).body!.getReader();
    const decoder = new TextDecoder();
    let seen = "";
    return {
      next: async (): Promise<Snapshot> => {
        for (;;) {
          const line = /^data:.*"task_state".*\n/m.exec(seen);
          if (line !== null) {
            seen = seen.slice(line.index + line[0].length);
            return JSON.parse(line[0].slice("data:".length)) as Snapshot;
          }
          const { value, done } = await reader.read();
          if (done) throw new Error(`the stream ended without a state: ${seen}`);
          seen += decoder.decode(value, { stream: true });
        }
      },
      close: () => reader.cancel(),
    };
  };
  /** The first event of the Session's stream: what a page that opens it is told. */
  const snapshot = async (client = api): Promise<Snapshot> => {
    const stream = await watch(client);
    const first = await stream.next();
    await stream.close();
    return first;
  };
  const send = async (text: string, more: Record<string, unknown> = {}) => {
    const res = await api.post(`/api/sessions/${sid}/tasks`, {
      input: [{ type: "text", text }],
      ...more,
    });
    expect(res.status, await res.clone().text()).toBe(202);
  };
  const steer = async (body: Record<string, unknown>) => {
    const res = await api.post(`/api/sessions/${sid}/steer`, body);
    expect(res.status, await res.clone().text()).toBe(202);
  };
  const takeBack = async (id: string, client = api) => {
    const res = await client.delete(`/api/sessions/${sid}/steer/${id}`);
    return { status: res.status, body: (await res.json()) as Record<string, unknown> };
  };
  const transcript = async (client = api) => {
    const res = await client.get(`/api/sessions/${sid}/messages`);
    return userTexts(((await res.json()) as MessagesResponse).messages).map((m) => m.text);
  };

  beforeEach(async () => {
    const gates: Array<Promise<void>> = [];
    answer = [];
    for (let i = 0; i < 6; i += 1) {
      gates.push(new Promise<void>((resolve) => answer.push(resolve)));
    }
    mock = await startMockLLM(
      (n) => `reply ${n}`,
      (n) => gates[n - 1],
    );
    t = await createTestApp({ ...options, durableDatabase: true });
    await signIn();
    const models = await api.put(`/api/projects/${PROJECT}/models`, {
      defaultModel: { provider: "custom", modelId: MOCK_MODEL_ID },
      models: [
        {
          provider: "custom",
          modelId: MOCK_MODEL_ID,
          apiKey: "sk-mock",
          baseUrl: mock.url,
          contextWindow: 200_000,
        },
      ],
    });
    expect(models.status, await models.text()).toBe(200);
    const created = await api.post(`/api/projects/${PROJECT}/agents/default_agent/sessions`, {});
    expect(created.status).toBe(201);
    sid = ((await created.json()) as SessionCreateResponse).session.sessionId;
    await send("the first question");
    await waitFor(() => mock.requests.length === 1, 15_000);
  });
  afterEach(async () => {
    for (const go of answer) go();
    for (const end of also.splice(0)) await end();
    await t.deps.manager.shutdown();
    await t.cleanup();
    await mock.close();
  });

  it("a stopped server hands them back in order, whole and once, and sends none of them", async () => {
    await steer({
      text: "for this Task",
      images: [PNG],
      files: [{ fileName: "notes.txt", dataUrl: NOTES }],
    });
    await send("the next one", { queueIfBusy: true });
    await send("and the one after", { queueIfBusy: true });
    expect(await snapshot()).toMatchObject({ state: "running", queued: 2 });

    await restart();

    const back = await snapshot();
    expect(back).toMatchObject({ state: "idle", queued: 0 });
    expect(back.returnedSteering).toEqual([
      { id: expect.any(String), text: "for this Task", images: 1, files: 1 },
      { id: expect.any(String), text: "the next one", images: 0, files: 0 },
      { id: expect.any(String), text: "and the one after", images: 0, files: 0 },
    ]);
    const [first, second, third] = back.returnedSteering!;
    expect(await takeBack(first!.id)).toEqual({
      status: 200,
      body: {
        text: "for this Task",
        images: [PNG],
        files: [{ fileName: "notes.txt", dataUrl: NOTES }],
      },
    });
    expect((await takeBack(first!.id)).status).toBe(409);
    expect(await takeBack(second!.id)).toMatchObject({
      status: 200,
      body: { text: "the next one" },
    });
    expect((await snapshot()).returnedSteering).toEqual([third]);

    // The person goes on: the message still waiting is not sent along, and stays to be taken.
    answer[1]!();
    await send("a new question");
    await waitFor(() => t.deps.manager.statusOf(sid) === "idle", 15_000);
    expect(mock.requests).toHaveLength(2);
    expect(requestText(mock.requests[1]!)).toContain("a new question");
    expect(requestText(mock.requests[1]!)).not.toContain("and the one after");
    expect((await snapshot()).returnedSteering).toEqual([third]);

    await restart();
    expect((await snapshot()).returnedSteering).toEqual([third]);
    expect((await takeBack(third!.id)).status).toBe(200);
    await restart();
    expect((await snapshot()).returnedSteering).toBeUndefined();
    expect(mock.requests).toHaveLength(2);
  });

  it("a server that is closing hands back none of them, and the next one all in order", async () => {
    await send("the next one", { queueIfBusy: true });
    await steer({ text: "for this Task" });
    const page = await watch();
    await t.deps.manager.shutdown();
    let last = await page.next();
    while (last.state !== "idle") last = await page.next();
    expect(last.returnedSteering).toBeUndefined();
    expect(last.pendingSteering).toMatchObject([{ text: "for this Task" }]);
    expect(last.pendingFollowUps).toMatchObject([{ text: "the next one" }]);
    await page.close();

    await restart();
    const back = (await snapshot()).returnedSteering ?? [];
    expect(back.map((message) => message.text)).toEqual(["the next one", "for this Task"]);
  });

  it("one that came back can be read before it is taken, and is there until it is", async () => {
    await steer({
      text: "for this Task",
      images: [PNG],
      files: [{ fileName: "notes.txt", dataUrl: NOTES }],
    });
    const waiting = (await snapshot()).pendingSteering![0]!.id;
    expect((await api.get(`/api/sessions/${sid}/steer/${waiting}`)).status).toBe(409);
    await restart();
    const [back] = (await snapshot()).returnedSteering!;
    const one = `/api/sessions/${sid}/steer/${back!.id}`;

    for (const page of ["one that closes while it reads", "the next one"]) {
      const res = await api.get(one);
      expect(res.status, page).toBe(200);
      expect(await res.json(), page).toEqual({
        text: "for this Task",
        images: [PNG],
        files: [{ fileName: "notes.txt", dataUrl: NOTES }],
      });
      expect((await snapshot()).returnedSteering, page).toEqual([back]);
    }

    expect((await api.delete(`${one}?read=1`)).status).toBe(204);
    expect((await snapshot()).returnedSteering).toBeUndefined();
    expect((await api.get(one)).status).toBe(409);
  });

  it("one page at a time takes one that came back, and the next only when that one has gone", async () => {
    await steer({ text: "for this Task" });
    await restart();
    const [back] = (await snapshot()).returnedSteering!;
    const one = `/api/sessions/${sid}/steer/${back!.id}`;
    const ask = async (page: string) => {
      const res = await api.get(`${one}?page=${page}`);
      return res.status === 200
        ? 200
        : ((await res.json()) as { error: { code: string } }).error.code;
    };

    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      expect(await ask("desktop")).toBe(200);
      expect(await ask("phone")).toBe("being_taken");
      // The first page again, after a reload.
      expect(await ask("desktop")).toBe(200);
      vi.setSystemTime(Date.now() + 3 * 60_000);
      expect(await ask("phone")).toBe(200);
      expect(await ask("desktop")).toBe("being_taken");
    } finally {
      vi.useRealTimers();
    }
    // A server that starts anew knows of no page that is at it, and the next one does not wait.
    await restart();
    expect(await ask("desktop")).toBe(200);
    expect((await api.delete(`${one}?read=1`)).status).toBe(204);
    expect(await ask("desktop")).toBe("not_pending");
  });

  it("a server that dies leaves them on the disk", async () => {
    await steer({ text: "for this Task" });
    await send("the next one", { queueIfBusy: true });

    const next = await afterCrash();

    expect((await snapshot(next.api)).returnedSteering).toMatchObject([
      { text: "for this Task" },
      { text: "the next one" },
    ]);
    expect(next.app.deps.manager.statusOf(sid)).toBe("idle");
    expect(mock.requests).toHaveLength(1);
  });

  it("a queued message whose Task has begun is in the transcript and does not come back", async () => {
    await send("the next one", { queueIfBusy: true });
    answer[0]!();
    await waitFor(() => mock.requests.length === 2, 15_000);

    const next = await afterCrash();

    expect((await snapshot(next.api)).returnedSteering).toBeUndefined();
    expect(await transcript(next.api)).toEqual(["the first question", "the next one"]);
  });

  it("the Trace decides about a message a run was given", async () => {
    await steer({ text: "delivered steering" });
    await send("a recorded input", { queueIfBusy: true });
    // As they are once a run has them: the time it was given them is on their rows.
    const rows = () =>
      t.deps.db.prepare("SELECT * FROM queued_messages ORDER BY seq").all() as Array<
        Record<string, string>
      >;
    const kept = rows();
    expect(kept).toHaveLength(2);
    const given = new Date().toISOString();
    // The first Task goes on for the steering; the input then becomes a Task of its own.
    for (const go of answer) go();
    await waitFor(() => mock.requests.length === 3, 15_000);
    await waitFor(() => t.deps.manager.statusOf(sid) === "idle", 15_000);
    expect(await transcript()).toEqual([
      "the first question",
      expect.stringContaining("delivered steering"),
      "a recorded input",
    ]);
    expect(rows()).toEqual([]);

    // The server died before it could take the two rows away, and with a third nothing recorded.
    await t.deps.manager.shutdown();
    const put = t.deps.db.prepare(
      "INSERT INTO queued_messages (id, session_id, recall, sent_at, taken_at) VALUES (?, ?, ?, ?, ?)",
    );
    for (const row of kept) put.run(row.id!, sid, row.recall!, row.sent_at!, given);
    // Sent at a time that no record bears: `given` can fall into the millisecond of one.
    const sent = new Date(Date.parse(given) - 60_000).toISOString();
    put.run("lost", sid, '{"text":"never recorded","images":[],"files":[]}', sent, given);
    await restart();

    expect((await snapshot()).returnedSteering).toMatchObject([{ text: "never recorded" }]);
    expect(rows()).toMatchObject([{ id: "lost", taken_at: null }]);
  });

  /** From now on the rows of kept messages can't be changed, as on a disk without room; the result undoes it. */
  const noRoom = () => {
    for (const change of ["UPDATE", "DELETE"])
      t.deps.db.exec(
        `CREATE TEMP TRIGGER full_${change} BEFORE ${change} ON queued_messages
         BEGIN SELECT RAISE(ABORT, 'database or disk is full'); END`,
      );
    return () => t.deps.db.exec("DROP TRIGGER full_UPDATE; DROP TRIGGER full_DELETE");
  };
  const texts = () =>
    t.deps.db
      .prepare("SELECT json_extract(recall, '$.text') AS text FROM queued_messages ORDER BY seq")
      .all()
      .map((row) => row.text);

  it("messages delivered or taken back while the disk was full don't come back", async () => {
    await steer({ text: "delivered steering" });
    await send("a recorded input", { queueIfBusy: true });
    await send("taken back by hand", { queueIfBusy: true });
    const roomAgain = noRoom();
    const byHand = (await snapshot()).pendingFollowUps![1]!;
    expect((await api.delete(`/api/sessions/${sid}/follow-ups/${byHand.id}`)).status).toBe(200);
    for (const go of answer) go();
    await waitFor(() => mock.requests.length === 3, 15_000);
    await waitFor(() => t.deps.manager.statusOf(sid) === "idle", 15_000);
    expect(texts()).toHaveLength(3);
    t.deps.manager.sweepIdle(Date.now() + 86_400_000);
    expect((await snapshot()).returnedSteering).toBeUndefined();

    roomAgain();
    await send("another message");
    await waitFor(() => t.deps.manager.statusOf(sid) === "idle", 15_000);
    expect(texts()).toEqual([]);
    await restart();
    expect((await snapshot()).returnedSteering).toBeUndefined();
  });

  it("steering delivered on a full disk doesn't come back after the server ended there", async () => {
    await steer({ text: "go on" });
    noRoom();
    for (const go of answer) go();
    await waitFor(() => mock.requests.length === 2, 15_000);
    await waitFor(() => t.deps.manager.statusOf(sid) === "idle", 15_000);
    expect(texts()).toEqual(["go on"]);
    // Kept too, and never delivered: the same words again, and a part of them.
    const add = t.deps.db.prepare(
      "INSERT INTO queued_messages (id, session_id, recall, sent_at, taken_at) VALUES (?, ?, ?, ?, ?)",
    );
    const { sent_at } = t.deps.db.prepare("SELECT sent_at FROM queued_messages").get()!;
    for (const [id, text] of [
      ["again", "go on"],
      ["part", "go"],
    ])
      add.run(id!, sid, JSON.stringify({ text, images: [], files: [] }), sent_at!, "steering");
    await restart();
    expect((await snapshot()).returnedSteering).toMatchObject([
      { id: "again", text: "go on" },
      { id: "part", text: "go" },
    ]);
  });

  it("a recording without words, delivered on a full disk, doesn't come back either", async () => {
    await steer({ audio: ["data:audio/wav;base64,UklGRi1XQVZF"] });
    noRoom();
    for (const go of answer) go();
    await waitFor(() => mock.requests.length === 2, 15_000);
    await waitFor(() => t.deps.manager.statusOf(sid) === "idle", 15_000);
    expect(texts()).toHaveLength(1);
    await restart();
    expect((await snapshot()).returnedSteering).toBeUndefined();
  });

  it("a waiting follow-up comes back though steering with the same words was delivered", async () => {
    await send("go on", { queueIfBusy: true });
    await send("go on", { queueIfBusy: true });
    await steer({ text: "go on" });
    answer[0]!();
    await waitFor(() => mock.requests.length === 2, 15_000);

    const next = await afterCrash();

    expect((await snapshot(next.api)).returnedSteering).toMatchObject([
      { text: "go on" },
      { text: "go on" },
    ]);
  });

  it("steering a stopped run left comes back though the same words were delivered", async () => {
    await steer({ text: "go on" });
    answer[0]!();
    await waitFor(() => mock.requests.length === 2, 15_000);
    await steer({ text: "go on" });
    await restart();
    expect((await snapshot()).returnedSteering).toMatchObject([{ text: "go on" }]);
  });

  it("a server that ends with changes it could not write makes them once there is room", async () => {
    await send("taken back by hand", { queueIfBusy: true });
    const roomAgain = noRoom();
    const byHand = (await snapshot()).pendingFollowUps![0]!;
    expect((await api.delete(`/api/sessions/${sid}/follow-ups/${byHand.id}`)).status).toBe(200);
    roomAgain();
    await restart();
    expect(texts()).toEqual([]);
  });

  it("a Task's input the Trace holds doesn't come back after an end on a full disk", async () => {
    await send("a recorded input", { queueIfBusy: true });
    await send("never begun", { queueIfBusy: true });
    noRoom();
    answer[0]!();
    await waitFor(() => mock.requests.length === 2, 15_000);

    const next = await afterCrash();

    expect(await transcript(next.api)).toEqual(["the first question", "a recorded input"]);
    expect((await snapshot(next.api)).returnedSteering).toMatchObject([{ text: "never begun" }]);
  });

  it.skipIf(process.platform === "win32" || process.getuid?.() === 0)(
    "a message whose record the disk refuses is kept until it is saved",
    async () => {
      vi.spyOn(process.stderr, "write").mockImplementation(() => true);
      await send("the next one", { queueIfBusy: true });
      const traces = tracesDir(t.root, PROJECT, "default_agent");
      const file = (await findLatestTraceFile(traces, sid))!.path;
      await chmod(file, 0o444);
      answer[0]!();
      await waitFor(() => mock.requests.length === 2, 15_000);
      expect(t.deps.manager.unsavedOf(sid)).toMatchObject({ reason: "no_permission" });
      expect(texts()).toEqual(["the next one"]);

      const next = await afterCrash();
      // The next server can write again; what the one before it held in memory is gone.
      await chmod(path.join(next.app.deps.config.root, path.relative(t.root, file)), 0o644);
      expect(await transcript(next.api)).toEqual(["the first question"]);
      expect((await snapshot(next.api)).returnedSteering).toMatchObject([{ text: "the next one" }]);

      await chmod(file, 0o644);
      expect(await settleTrace(traces, sid)).toBe(true);
      for (const go of answer) go();
      await waitFor(() => t.deps.manager.statusOf(sid) === "idle", 15_000);
      expect((await snapshot()).returnedSteering).toBeUndefined();
      await send("another message");
      await waitFor(() => t.deps.manager.statusOf(sid) === "idle", 15_000);
      expect(texts()).toEqual([]);
      await restart();
      expect((await snapshot()).returnedSteering).toBeUndefined();
      expect(await transcript()).toEqual(["the first question", "the next one", "another message"]);
    },
  );

  /** The first state of an open page that names messages which came back. */
  const comeBack = async (page: { next: () => Promise<Snapshot> }) => {
    let state = await page.next();
    while (state.returnedSteering === undefined) state = await page.next();
    return state.returnedSteering;
  };

  it("offers a message the Trace holds at no time, and the other once the Trace can be read", async () => {
    await send("a recorded input", { queueIfBusy: true });
    await send("never begun", { queueIfBusy: true });
    noRoom();
    answer[0]!();
    await waitFor(() => mock.requests.length === 2, 15_000);
    const next = await afterCrash();
    const read = vi.spyOn(TraceService.prototype, "readMessagesPage");
    read.mockRejectedValueOnce(new Error("the file is held"));

    const page = await watch(next.api);
    expect((await page.next()).returnedSteering).toBeUndefined();
    expect(await comeBack(page)).toMatchObject([{ text: "never begun" }]);
    await page.close();
    expect(await transcript(next.api)).toEqual(["the first question", "a recorded input"]);
  }, 20_000);

  it("a message stays undecided while the Trace can't be read, through a run and a restart", async () => {
    answer.forEach((go) => go());
    await waitFor(() => t.deps.manager.statusOf(sid) === "idle", 15_000);
    await t.deps.manager.shutdown();
    // Given to a run that recorded nothing: its picture alone, and words that never began.
    const put = t.deps.db.prepare(
      "INSERT INTO queued_messages (id, session_id, recall, sent_at, taken_at) VALUES (?, ?, ?, ?, ?)",
    );
    const at = new Date().toISOString();
    put.run("alone", sid, `{"text":"","images":["${PNG}"],"files":[]}`, `${at}-`, at);
    put.run("words", sid, '{"text":"waiting","images":[],"files":[]}', `${at}-`, null);
    const both = [{ id: "alone" }, { id: "words" }];
    const refuse = () =>
      vi
        .spyOn(TraceService.prototype, "readMessagesPage")
        .mockRejectedValue(new Error("the file is held"));

    refuse();
    await restart();
    expect((await snapshot()).returnedSteering).toBeUndefined();
    const one = `/api/sessions/${sid}/steer/words`;
    expect((await api.get(one)).status).toBe(503);
    expect((await api.delete(`${one}?read=1`)).status).toBe(503);

    // The next server cannot read it either, until after a run.
    await restart();
    const page = await watch();
    // Not in the millisecond of that look.
    await new Promise((go) => setTimeout(go, 5));
    await send("another message");
    await waitFor(() => t.deps.manager.statusOf(sid) === "idle", 15_000);
    expect((await snapshot()).returnedSteering).toBeUndefined();
    vi.mocked(TraceService.prototype.readMessagesPage).mockRestore();
    expect(await comeBack(page)).toMatchObject(both);
    await page.close();
    expect((await api.delete(`${one}?read=1`)).status).toBe(204);
    expect((await snapshot()).returnedSteering).toMatchObject([{ id: "alone" }]);
  }, 30_000);

  it("the Trace is asked once about a message that nobody takes back", async () => {
    await send("still waiting", { queueIfBusy: true });
    await restart();
    const read = vi.spyOn(TraceService.prototype, "readMessagesPage");
    for (let i = 0; i < 3; i += 1)
      expect((await snapshot()).returnedSteering).toMatchObject([{ text: "still waiting" }]);
    expect(read).toHaveBeenCalledTimes(1);
  });

  it("a long conversation since the message was sent is looked through in few steps", async () => {
    await send("still waiting", { queueIfBusy: true });
    await restart();
    const later = { ...userText("later"), timestamp: "2999-01-01T00:00:00.000Z" };
    let turns = 1500;
    const read = vi
      .spyOn(TraceService.prototype, "readMessagesPage")
      .mockImplementation(async (_project, _agent, _session, { limit }) => {
        turns -= limit;
        const before = turns > 0 ? { before: encodeCursor({ fileIndex: 1, ordinal: 1 }) } : {};
        return { messages: [later], prior: initialScanState().totals, units: limit, ...before };
      });
    expect((await snapshot()).returnedSteering).toMatchObject([{ text: "still waiting" }]);
    expect(turns).toBeLessThanOrEqual(0);
    expect(read.mock.calls.length).toBeLessThan(8);
  });

  /** A Session of an Agent whose MCP server never answers: its run waits before the first request. */
  const besideSlowTools = async () => {
    const config = `/api/projects/${PROJECT}/agents/default_agent/config`;
    const slow = { command: "/bin/sleep", args: ["600"], connectTimeoutMs: 600_000 };
    const put = await api.put(config, {
      config: { mcpServers: [{ name: "slow", config: slow }] },
    });
    expect(put.status, await put.text()).toBe(200);
    const made = await api.post(`/api/projects/${PROJECT}/agents/default_agent/sessions`, {});
    sid = ((await made.json()) as SessionCreateResponse).session.sessionId;
  };
  const sent = async (key: string, client: typeof api) => {
    const res = await client.get(`/api/sessions/${sid}/sent/${key}`);
    return (await res.json()) as SentMessageResponse;
  };

  it("a message whose run had not begun when the server died comes back", async () => {
    await besideSlowTools();
    await send("the first words", { messageKey: "draft-1" });
    await send("and more", { queueIfBusy: true, messageKey: "draft-2" });

    const next = await afterCrash();

    expect(await transcript(next.api)).toEqual([]);
    const back = (await snapshot(next.api)).returnedSteering!;
    expect(back).toMatchObject([{ text: "the first words" }, { text: "and more" }]);
    for (const key of ["draft-1", "draft-2"]) {
      expect(await sent(key, next.api)).toMatchObject({ taken: { sessionId: sid } });
    }
    expect((await takeBack(back[0]!.id, next.api)).body).toMatchObject({ text: "the first words" });
    expect((await sent("draft-1", next.api)).taken).toBeUndefined();

    // A sender that heard nothing sends the other one again: it is one message all the same.
    const again = await next.api.post(`/api/sessions/${sid}/tasks`, {
      input: [{ type: "text", text: "and more" }],
      messageKey: "draft-2",
    });
    expect(again.status).toBe(202);
    expect((await snapshot(next.api)).returnedSteering).toBeUndefined();
    expect(mock.requests).toHaveLength(1);
  });

  it("a message that starts a run is written once, as given to it", async () => {
    await besideSlowTools();
    const roomAgain = noRoom();
    await send("the first words");
    const row = t.deps.db.prepare("SELECT taken_at FROM queued_messages WHERE session_id = ?");
    expect(row.get(sid)).toEqual({ taken_at: expect.any(String) });
    roomAgain();
  });

  it("messages whose runs were stopped before a request stay sent, however many there are", async () => {
    await besideSlowTools();
    const stopped = ["alpha", "beta", "gamma", "delta"];
    const connecting = async () => {
      const res = await api.get(`/api/sessions/${sid}/messages`);
      const { messages } = (await res.json()) as MessagesResponse;
      return messages.filter((m) => "type" in m.payload && m.payload.type === "mcp_connect_begin");
    };
    for (const [before, text] of stopped.entries()) {
      await send(text);
      // Each run gets as far as waiting for the server: Tasks of their own, not one run of words.
      while ((await connecting()).length === before) await new Promise((go) => setTimeout(go, 20));
      expect((await api.post(`/api/sessions/${sid}/abort`, {})).status).toBeLessThan(300);
      await waitFor(() => t.deps.manager.statusOf(sid) === "idle", 15_000);
    }
    await send("epsilon");

    const next = await afterCrash();

    expect(await transcript(next.api)).toEqual(stopped);
    expect((await snapshot(next.api)).returnedSteering).toMatchObject([{ text: "epsilon" }]);
  });

  /** From now on no picture can be saved in this Session: a run that is given one throws. */
  const noPictures = async () => {
    const folder = sessionScratchpadDir(t.root, PROJECT, "default_agent", sid);
    await rm(folder, { recursive: true, force: true });
    await mkdir(path.dirname(folder), { recursive: true });
    await writeFile(folder, "in the way");
  };
  const picture = (text: string) => ({
    input: [
      { type: "text", text },
      { type: "image_url", imageUrl: PNG },
    ],
  });
  const idle = () => waitFor(() => t.deps.manager.statusOf(sid) === "idle", 15_000);

  it("a message whose run threw before it was recorded comes back, and stays until it is taken", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    for (const go of answer) go();
    await idle();
    await noPictures();
    await send("", picture("look at this"));
    await idle();

    const lost = [{ text: "look at this", images: 1 }];
    expect((await snapshot()).returnedSteering).toMatchObject(lost);
    expect(await transcript()).toEqual(["the first question"]);

    await send("the next one");
    await waitFor(() => mock.requests.length === 2, 15_000);
    await idle();
    expect((await snapshot()).returnedSteering).toMatchObject(lost);
    expect(await transcript()).toEqual(["the first question", "the next one"]);

    await restart();
    const [back] = (await snapshot()).returnedSteering!;
    expect(await takeBack(back!.id)).toMatchObject({
      status: 200,
      body: { text: "look at this", images: [PNG] },
    });
    await restart();
    expect((await snapshot()).returnedSteering).toBeUndefined();
    expect(await transcript()).toEqual(["the first question", "the next one"]);
  });

  it("two that waited and could not be recorded come back in order, and the third one runs", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    await noPictures();
    await send("", { ...picture("one"), queueIfBusy: true });
    await send("", { ...picture("two"), queueIfBusy: true });
    await send("three", { queueIfBusy: true });
    for (const go of answer) go();
    await waitFor(() => mock.requests.length === 2, 15_000);
    await idle();

    expect((await snapshot()).returnedSteering).toMatchObject([{ text: "one" }, { text: "two" }]);
    expect(await transcript()).toEqual(["the first question", "three"]);
    await restart();
    expect((await snapshot()).returnedSteering).toMatchObject([{ text: "one" }, { text: "two" }]);
  });

  it.skipIf(process.platform === "win32" || process.getuid?.() === 0).each([
    ["in the Trace", false],
    ["waiting for the disk", true],
  ])("a run that throws gives back no message whose record is %s", async (_, refused) => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(process.stderr, "write").mockImplementation(() => true);
    await besideSlowTools();
    const traces = tracesDir(t.root, PROJECT, "default_agent");
    await send("stopped");
    await waitFor(() => t.deps.manager.pendingBootstrap(sid).length > 0, 15_000);
    const file = (await findLatestTraceFile(traces, sid))!.path;
    if (refused) await chmod(file, 0o444);
    expect((await api.post(`/api/sessions/${sid}/abort`, {})).status).toBeLessThan(300);
    await idle();
    expect(t.deps.manager.unsavedOf(sid) !== undefined).toBe(refused);

    await noPictures();
    await send("", picture("never recorded"));
    await idle();
    expect((await snapshot()).returnedSteering).toMatchObject([{ text: "never recorded" }]);
    expect(texts()).toEqual(refused ? ["stopped", "never recorded"] : ["never recorded"]);

    await chmod(file, 0o644);
    expect(await settleTrace(traces, sid)).toBe(true);
    await restart();
    expect((await snapshot()).returnedSteering).toMatchObject([{ text: "never recorded" }]);
    expect(await transcript()).toEqual(["stopped"]);
  });

  it("they come back to the person who sent them, and to nobody else of the Project", async () => {
    let anna = apiClient(t.app, (await provisionUser(t.app, "anna")).cookie);
    const added = await api.post(`/api/projects/${PROJECT}/members`, { userId: "anna" });
    expect(added.status, await added.text()).toBeLessThan(300);
    const one = (id: string) => `/api/sessions/${sid}/steer/${id}`;
    const words = async (client: typeof api, id: string) =>
      ((await (await client.get(one(id))).json()) as { text?: string }).text;

    // Her steering, and somebody else stops the run. What becomes of it is told to her page alone.
    const steered = await anna.post(`/api/sessions/${sid}/steer`, { text: "anna steers" });
    expect(steered.status).toBe(202);
    const pages = [await watch(anna), await watch(api)];
    expect((await api.post(`/api/sessions/${sid}/abort`, {})).status).toBeLessThan(300);
    const [toAnna, toTheOther] = await Promise.all(
      pages.map(async (page) => {
        for (;;) {
          const state = await page.next();
          if (state.state === "idle") return state;
        }
      }),
    );
    await Promise.all(pages.map((page) => page.close()));
    const [stopped] = toAnna!.returnedSteering!;
    expect(stopped!.text).toBe("anna steers");
    expect(toTheOther).toMatchObject({ state: "idle" });
    expect(toTheOther).not.toHaveProperty("returnedSteering");
    expect((await api.get(one(stopped!.id))).status).toBe(409);
    expect((await api.delete(one(stopped!.id))).status).toBe(409);
    expect(await words(anna, stopped!.id)).toBe("anna steers");

    // Her follow-up, and the server ends.
    await send("the admin's question");
    await waitFor(() => mock.requests.length === 2, 15_000);
    const queued = await anna.post(`/api/sessions/${sid}/tasks`, {
      input: [{ type: "text", text: "anna asks" }],
      queueIfBusy: true,
      messageKey: "hers",
    });
    expect(queued.status).toBe(202);
    await send("the admin asks", { queueIfBusy: true });
    await restart();
    anna = apiClient(t.app, (await loginUser(t.app, "anna", "password-123")).cookie);

    const [his, ...notHis] = (await snapshot()).returnedSteering!;
    const [, hers] = (await snapshot(anna)).returnedSteering!;
    expect(notHis).toEqual([]);
    expect([hers!.text, his!.text]).toEqual(["anna asks", "the admin asks"]);
    expect((await api.get(one(hers!.id))).status).toBe(409);
    expect((await api.delete(one(hers!.id))).status).toBe(409);
    expect((await anna.get(one(his!.id))).status).toBe(409);
    expect(await sent("hers", anna)).toMatchObject({ taken: { sessionId: sid } });
    expect(await words(anna, hers!.id)).toBe("anna asks");
    expect(await takeBack(his!.id)).toMatchObject({
      status: 200,
      body: { text: "the admin asks" },
    });
    expect(await takeBack(hers!.id, anna)).toMatchObject({ status: 200 });
  });

  it("what the harness queued for itself is not handed to anybody", async () => {
    await t.deps.manager.startTask(sid, [userText("a schedule's prompt", "server")], {
      queueIfBusy: true,
    });
    await restart();
    expect((await snapshot()).returnedSteering).toBeUndefined();
  });

  it("they go with their Session", async () => {
    await send("the next one", { queueIfBusy: true });
    await restart();
    expect((await api.delete(`/api/sessions/${sid}`)).status).toBeLessThan(300);
    expect(t.deps.db.prepare("SELECT * FROM queued_messages").all()).toEqual([]);
  });
});
