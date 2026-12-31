/**
 * What a person sent and no run has recorded outlives the server: the message is in the database
 * before the sender hears that it was taken, and after a restart the Session's stream hands it
 * back to the composer. Nothing is sent by itself, because the run it was for is over.
 *
 * The Session is a real core Session talking to the suite's loopback model endpoint. A server that
 * stops is `restartTestApp`; one that dies is a second App on a copy of the data root, taken while
 * the first still runs, which is what a killed process leaves on the disk.
 *
 * - Given one message for the running Task and two for the next ones, images and files included,
 *   when the server stops and starts again, all three are offered in the order they were sent, the
 *   model is asked nothing, and each goes once it is taken, for good. The closing server offers none.
 * - Given two pages that ask, the messages are one page's for a minute, and then the other's.
 * - Given a server that dies, a message whose Task had begun its request is in the transcript and
 *   does not come back; those that waited, or whose run had not got to a request, do.
 * - Given a run stopped before its first request, its message stays sent.
 * - Given a disk with no room, delivered messages don't come back though their rows stay, and one
 *   that waits is not given back twice: taking it is refused.
 * - Given a Trace the disk refuses, a message stays in the database until it is saved.
 * - Given a Trace that cannot be read, nothing is offered and nothing dropped until it can be.
 * - Given a run that throws before it has recorded its message, the message comes back at once, is
 *   no longer in the transcript, and the one behind it runs.
 * - Given a message one member of a Project sent, no other member is given it.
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
  tracesDir,
  userText,
} from "@prismshadow/penguin-core";
import type {
  MessagesResponse,
  ReturnedMessagesResponse,
  SessionCreateResponse,
} from "../src/api/types.js";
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
  const read = async (client = api) =>
    (await (await client.get(`/api/sessions/${sid}/returned`)).json()) as ReturnedMessagesResponse;
  const offered = async (client = api) =>
    ((await snapshot(client)).returnedSteering ?? []).map((message) => message.text);
  const idle = () => waitFor(() => t.deps.manager.statusOf(sid) === "idle", 15_000);
  const goOn = () => answer.forEach((go) => go());
  const rows = () =>
    t.deps.db
      .prepare("SELECT json_extract(recall, '$.text') AS text FROM queued_messages ORDER BY seq")
      .all()
      .map((row) => row.text);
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
    const page = await watch();
    await t.deps.manager.shutdown();
    let last = await page.next();
    while (last.state !== "idle") last = await page.next();
    expect(last.returnedSteering).toBeUndefined();
    await page.close();

    await restart();
    const back = await snapshot();
    expect(back).toMatchObject({ state: "idle", queued: 0 });
    expect(back.returnedSteering).toEqual([
      { id: expect.any(String), text: "for this Task", images: 1, files: 1 },
      { id: expect.any(String), text: "the next one", images: 0, files: 0 },
      { id: expect.any(String), text: "and the one after", images: 0, files: 0 },
    ]);
    const whole = { images: [PNG], files: [{ fileName: "notes.txt", dataUrl: NOTES }] };
    const { messages } = await read();
    expect(messages).toMatchObject([
      { text: "for this Task", ...whole },
      { text: "the next one" },
      { text: "and the one after" },
    ]);
    const [first, second, third] = messages;
    expect(await takeBack(first!.id)).toMatchObject({ status: 200, body: whole });
    expect((await takeBack(first!.id)).status).toBe(409);
    expect((await takeBack(second!.id)).status).toBe(200);

    // The person goes on: the message still waiting is not sent along, and stays to be taken.
    goOn();
    await send("a new question");
    await idle();
    expect(requestText(mock.requests[1]!)).not.toContain("and the one after");
    await restart();
    expect(await offered()).toEqual(["and the one after"]);
    expect((await takeBack(third!.id)).status).toBe(200);
    await restart();
    expect(await offered()).toEqual([]);
    expect(mock.requests).toHaveLength(2);
  });

  it("one page at a time is given them", async () => {
    await steer({ text: "for this Task" });
    await restart();
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      expect((await read()).messages).toHaveLength(1);
      expect(await read()).toEqual({ messages: [], later: true });
      vi.setSystemTime(Date.now() + 61_000);
      expect((await read()).messages).toHaveLength(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it("a server that dies leaves what waited, and what a Task began with is sent", async () => {
    await send("the next one", { queueIfBusy: true });
    await send("and more", { queueIfBusy: true });
    const before = await afterCrash();
    expect(await offered(before.api)).toEqual(["the next one", "and more"]);

    answer[0]!();
    await waitFor(() => mock.requests.length === 2, 15_000);
    const after = await afterCrash();
    expect(await offered(after.api)).toEqual(["and more"]);
    expect(await transcript(after.api)).toEqual(["the first question", "the next one"]);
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

  it("before its first request a message comes back after a crash, and stays sent after a stop", async () => {
    await besideSlowTools();
    await send("stopped");
    await waitFor(() => t.deps.manager.pendingBootstrap(sid).length > 0, 15_000);
    expect(await offered((await afterCrash()).api)).toEqual(["stopped"]);

    expect((await api.post(`/api/sessions/${sid}/abort`, {})).status).toBeLessThan(300);
    await idle();
    await restart();
    expect(await offered()).toEqual([]);
    expect(await transcript()).toEqual(["stopped"]);
  });

  it("on a full disk sent messages don't come back, and a waiting one can't be taken", async () => {
    await steer({ text: "delivered steering" });
    await send("a recorded input", { queueIfBusy: true });
    t.deps.db.exec(
      `CREATE TEMP TRIGGER full BEFORE DELETE ON queued_messages
       BEGIN SELECT RAISE(ABORT, 'database or disk is full'); END`,
    );
    const { pendingFollowUps } = await snapshot();
    const taken = await api.delete(`/api/sessions/${sid}/follow-ups/${pendingFollowUps![0]!.id}`);
    expect(taken.status).toBeGreaterThanOrEqual(500);
    goOn();
    await waitFor(() => mock.requests.length === 3, 15_000);
    await idle();
    expect(rows()).toEqual(["delivered steering", "a recorded input"]);

    await restart();
    expect(await offered()).toEqual([]);
    expect(rows()).toEqual([]);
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
      // The open conversation has it, though the file does not.
      expect(await transcript()).toEqual(["the first question", "the next one"]);

      const next = await afterCrash();
      // The next server can write again; what the one before it held in memory is gone.
      await chmod(path.join(next.app.deps.config.root, path.relative(t.root, file)), 0o644);
      expect(await transcript(next.api)).toEqual(["the first question"]);
      expect(await offered(next.api)).toEqual(["the next one"]);

      await chmod(file, 0o644);
      goOn();
      await waitFor(() => t.deps.manager.unsavedOf(sid) === undefined, 15_000);
      await idle();
      await restart();
      expect(await offered()).toEqual([]);
      expect(await transcript()).toEqual(["the first question", "the next one"]);
    },
  );

  it("nothing is offered while the Trace can't be read", async () => {
    await send("the next one", { queueIfBusy: true });
    await restart();
    vi.spyOn(TraceService.prototype, "recordedMessages").mockRejectedValueOnce(new Error("held"));
    expect(await offered()).toEqual([]);
    expect(await offered()).toEqual(["the next one"]);
  });

  it("a message whose run threw before it was recorded comes back, and the next one runs", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    // No picture can be saved in this Session: a run that is given one throws.
    const folder = sessionScratchpadDir(t.root, PROJECT, "default_agent", sid);
    await rm(folder, { recursive: true, force: true });
    await mkdir(path.dirname(folder), { recursive: true });
    await writeFile(folder, "in the way");
    for (const text of ["one", "two"])
      await send("", {
        input: [
          { type: "text", text },
          { type: "image_url", imageUrl: PNG },
        ],
        queueIfBusy: true,
      });
    await send("three", { queueIfBusy: true });
    goOn();
    await waitFor(() => mock.requests.length === 2, 15_000);
    await idle();

    expect(await offered()).toEqual(["one", "two"]);
    expect(await transcript()).toEqual(["the first question", "three"]);
    await restart();
    expect((await read()).messages).toMatchObject([
      { text: "one", images: [PNG] },
      { text: "two", images: [PNG] },
    ]);
  });

  it("they come back to the person who sent them, and to nobody else of the Project", async () => {
    let anna = apiClient(t.app, (await provisionUser(t.app, "anna")).cookie);
    const added = await api.post(`/api/projects/${PROJECT}/members`, { userId: "anna" });
    expect(added.status, await added.text()).toBeLessThan(300);
    await anna.post(`/api/sessions/${sid}/steer`, { text: "anna steers" });
    await send("the admin asks", { queueIfBusy: true });
    // Somebody else stops the run; then the server ends.
    expect((await api.post(`/api/sessions/${sid}/abort`, {})).status).toBeLessThan(300);
    await waitFor(() => mock.requests.length === 2, 15_000);
    expect((await read()).messages).toEqual([]);
    const [hers] = (await read(anna)).messages;
    expect(hers).toMatchObject({ text: "anna steers" });
    expect((await takeBack(hers!.id)).status).toBe(409);

    await restart();
    anna = apiClient(t.app, (await loginUser(t.app, "anna", "password-123")).cookie);
    expect((await read()).messages).toEqual([]);
    expect((await takeBack(hers!.id)).status).toBe(409);
    expect((await read(anna)).messages).toMatchObject([{ text: "anna steers" }]);
    expect((await takeBack(hers!.id, anna)).status).toBe(200);
  });

  it("what the harness queued for itself is nobody's, and the others go with their Session", async () => {
    const prompt = [userText("a schedule's prompt", "server")];
    await t.deps.manager.startTask(sid, prompt, { queueIfBusy: true });
    await send("the next one", { queueIfBusy: true });
    await restart();
    expect(await offered()).toEqual(["the next one"]);
    expect((await api.delete(`/api/sessions/${sid}`)).status).toBeLessThan(300);
    expect(rows()).toEqual([]);
  });
});
