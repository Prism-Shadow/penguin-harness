/**
 * What a killed server owes a conversation when it is opened again: the report of a background
 * subagent, which the Traces give back, and the messages people sent while the run went on, which
 * the database gives back. Each is there once, and the report, which is about work from before,
 * comes ahead of a message sent again.
 *
 * The killed server is a second App on a copy of the data root, taken while the first still runs:
 * nothing of the first gets to close a Task, to write a report or to return a message.
 *
 * - Given a subagent that finished while its parent's run was busy, and two messages waiting for
 *   that run, when the server is killed and the conversation is opened, then both messages are
 *   offered to the composer in the order they were sent, the report reaches the model, neither
 *   message does, and each message sent again stands once, behind the report.
 * - Given the same, when one of the messages is sent again under its key before anything has loaded
 *   the conversation, then the report and that message are in the transcript once each.
 * - Given a subagent that was still working when the server was killed, then its report says that
 *   the server restarted, and the waiting message is offered beside it.
 */
import { cp, mkdtemp, readdir, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { parseBackgroundTaskDoneMessage } from "@prismshadow/penguin-core";
import type { AmspRecord } from "@prismshadow/penguin-core";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { MessagesResponse, SessionCreateResponse } from "../src/api/types.js";
import { startMmspServer, textReply } from "./fixtures/mmsp-server.js";
import type { MmspRequest, MmspServer } from "./fixtures/mmsp-server.js";
import { apiClient, createTestApp, loginAdmin } from "./helpers.js";
import type { TestApp } from "./helpers.js";

const PROJECT = "default_project";
const text = (n: number) => ({ text: n, image: 0, video: 0, audio: 0, tool: 0 });
const usage = {
  prompt_tokens: text(4),
  cached_tokens: text(0),
  response_tokens: text(4),
  thoughts_tokens: text(0),
};

interface Waiting {
  id: string;
  text: string;
}

/** One server on the data root, and what a page asks it. */
interface Served {
  app: TestApp;
  api: ReturnType<typeof apiClient>;
}

describe("a killed server's report and its waiting messages", () => {
  let model: MmspServer;
  let first: Served;
  let sid: string;
  /** The first server is gone: the model answers from here on. */
  let killed: boolean;
  const ended: Array<() => Promise<unknown>> = [];

  const launchedIn = (request: MmspRequest) =>
    JSON.stringify(request.messages).includes("with subagent_id");

  const serve = async (app: TestApp): Promise<Served> => ({
    app,
    api: apiClient(app.app, (await loginAdmin(app.app)).cookie),
  });

  /**
   * The parent launches the subagent the text names and then never gets its next answer: its run
   * goes on for as long as this server lives.
   */
  const startModel = () => {
    let launched = false;
    return startMmspServer((request) => {
      const last = (request.messages.at(-1)?.content_items ?? [])
        .map((item) => item.text ?? "")
        .join(" ")
        .trim();
      if (last.startsWith("HOLD_")) return { hang: true };
      if (last.startsWith("ECHO_")) return textReply(`The child says ${last}`, usage);
      if (last.startsWith("LAUNCH ") && !launched) {
        launched = true;
        return {
          events: [
            {
              role: "assistant",
              event_type: "delta",
              content_items: [
                {
                  type: "tool_call.done",
                  name: "run_subagent",
                  tool_call_id: "launch",
                  arguments: JSON.stringify({
                    prompt: last.slice("LAUNCH ".length),
                    run_in_background: true,
                  }),
                },
              ],
              usage_metadata: null,
              finish_reason: null,
            },
            {
              role: "assistant",
              event_type: "stop",
              content_items: [],
              usage_metadata: usage,
              finish_reason: "tool_call",
            },
          ],
        };
      }
      if (!killed && launchedIn(request)) return { hang: true };
      return textReply("Understood", usage);
    });
  };

  /** The next process after this one was killed: it finds the disk as it is now. */
  const kill = async (): Promise<Served> => {
    killed = true;
    const root = await mkdtemp(path.join(os.tmpdir(), "penguin-killed-"));
    // The database first: the Trace may be ahead of it after a crash, never behind it.
    const from = first.app.root;
    const database = (await readdir(from)).filter((name) => name.startsWith("web.db"));
    for (const name of database) await cp(path.join(from, name), path.join(root, name));
    const left = [...database, "docs"].map((name) => path.join(from, name));
    await cp(from, root, { recursive: true, filter: (file) => !left.includes(file) });
    const app = await createTestApp({ config: { root, dbPath: path.join(root, "web.db") } });
    ended.push(async () => {
      await app.deps.manager.shutdown();
      await app.cleanup();
      await rm(root, { recursive: true, force: true });
    });
    return serve(app);
  };

  const send = async (at: Served, words: string, more: Record<string, unknown> = {}) => {
    const res = await at.api.post(`/api/sessions/${sid}/tasks`, {
      input: [{ type: "text", text: words }],
      ...more,
    });
    expect(res.status, await res.clone().text()).toBe(202);
  };

  /** What the first event of the Session's stream offers the composer. */
  const offered = async (at: Served): Promise<Waiting[]> => {
    const reader = (await at.api.get(`/api/sessions/${sid}/stream`)).body!.getReader();
    const decoder = new TextDecoder();
    let seen = "";
    for (;;) {
      const line = /^data:.*"task_state".*\n/m.exec(seen);
      if (line !== null) {
        await reader.cancel();
        const state = JSON.parse(line[0].slice("data:".length)) as { returnedSteering?: Waiting[] };
        return state.returnedSteering ?? [];
      }
      const { value, done } = await reader.read();
      if (done) throw new Error(`the stream ended without a state: ${seen}`);
      seen += decoder.decode(value, { stream: true });
    }
  };

  /** The conversation's own user turns, a report by its status and everything else by its words. */
  const turns = async (at: Served): Promise<string[]> => {
    const res = await at.api.get(`/api/sessions/${sid}/messages`);
    const { messages } = (await res.json()) as MessagesResponse;
    return (messages as AmspRecord[])
      .filter((m) => !m.origin?.length && m.type === "model_msg")
      .map((m) => m.payload as { type: string; role?: string; text?: string })
      .filter((p) => p.type === "text" && p.role === "user" && typeof p.text === "string")
      .map((p) => {
        const report = parseBackgroundTaskDoneMessage(p.text!);
        return report === null ? p.text! : `report: ${report.done.status}`;
      });
  };

  const idle = (at: Served) =>
    expect.poll(() => at.app.deps.manager.statusOf(sid), { timeout: 15_000 }).toBe("idle");

  /** The parent runs on with its subagent launched; `prompt` says what the subagent does. */
  const launch = async (prompt: string) => {
    await send(first, `LAUNCH ${prompt}`);
    const manager = first.app.deps.manager;
    await expect.poll(() => manager.subagentsOf(sid).length, { timeout: 15_000 }).toBe(1);
    if (prompt.startsWith("ECHO_")) {
      await expect
        .poll(() => manager.subagentsOf(sid).filter((child) => child.running).length, {
          timeout: 15_000,
        })
        .toBe(0);
    }
    // The parent's second request is under way: from here on it only waits.
    await expect.poll(() => model.requests.some(launchedIn), { timeout: 15_000 }).toBe(true);
  };

  beforeEach(async () => {
    killed = false;
    model = await startModel();
    first = await serve(await createTestApp({ durableDatabase: true }));
    const chosen = { provider: "custom", modelId: "test-model", contextWindow: 100_000 };
    const config = await first.api.put(`/api/projects/${PROJECT}/models`, {
      providers: { custom: { clientType: "mmsp", baseUrl: model.baseUrl, apiKey: "fixture" } },
      models: [chosen],
      defaultModel: chosen,
    });
    expect(config.status, await config.clone().text()).toBe(200);
    const created = await first.api.post(`/api/projects/${PROJECT}/agents/default_agent/sessions`, {
      approvalMode: "allow-all",
    });
    expect(created.status).toBe(201);
    sid = ((await created.json()) as SessionCreateResponse).session.sessionId;
  });
  afterEach(async () => {
    for (const end of ended.splice(0)) await end();
    await first.app.deps.manager.shutdown();
    await first.app.cleanup();
    await model.close();
  });

  it("offers the messages, reports the work, and holds each of them once", async () => {
    await launch("ECHO_42");
    await send(first, "a word for this run", { queueIfBusy: true, messageKey: "draft-1" });
    await send(first, "and one for the next", { queueIfBusy: true, messageKey: "draft-2" });

    const next = await kill();
    expect((await offered(next)).map((m) => m.text)).toEqual([
      "a word for this run",
      "and one for the next",
    ]);

    await next.app.deps.manager.preload(sid);
    await expect
      .poll(() => turns(next), { timeout: 15_000 })
      .toEqual(["LAUNCH ECHO_42", "report: completed"]);
    await idle(next);
    // The report's own run took nothing that a person sent.
    const waiting = await offered(next);
    expect(waiting.map((m) => m.text)).toEqual(["a word for this run", "and one for the next"]);

    await send(next, "a word for this run", { messageKey: "draft-1" });
    await idle(next);
    await send(next, "and one for the next", { messageKey: "draft-2" });
    await idle(next);
    expect(await turns(next)).toEqual([
      "LAUNCH ECHO_42",
      "report: completed",
      "a word for this run",
      "and one for the next",
    ]);
    expect(await offered(next)).toEqual([]);
  }, 60_000);

  it("holds both once where the message is sent before the report has gone out", async () => {
    await launch("ECHO_42");
    await send(first, "a word for this run", { queueIfBusy: true, messageKey: "draft-1" });

    const next = await kill();
    await send(next, "a word for this run", { queueIfBusy: true, messageKey: "draft-1" });

    await expect
      .poll(async () => (await turns(next)).toSorted(), { timeout: 15_000 })
      .toEqual(["LAUNCH ECHO_42", "a word for this run", "report: completed"]);
    await idle(next);
    expect(await turns(next)).toHaveLength(3);
    expect(await offered(next)).toEqual([]);
  }, 60_000);

  it("says of a subagent that was still working that the server restarted", async () => {
    await launch("HOLD_ON");
    await send(first, "a word for this run", { queueIfBusy: true, messageKey: "draft-1" });

    const next = await kill();
    await next.app.deps.manager.preload(sid);
    await expect
      .poll(() => turns(next), { timeout: 15_000 })
      .toEqual(["LAUNCH HOLD_ON", "report: failed"]);
    await idle(next);
    expect((await offered(next)).map((m) => m.text)).toEqual(["a word for this run"]);
  }, 60_000);
});
