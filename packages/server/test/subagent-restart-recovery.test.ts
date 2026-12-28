/**
 * A subagent is recoverable from Traces alone: a server restart loses nothing the parent
 * needs to go on.
 *
 * - Given a background subagent still running when the server restarts, when the parent is next
 *   loaded, then it receives the completion report the restart cut off (interrupted because the
 *   server restarted, with how to continue), the child's Trace records the shutdown as the abort's
 *   cause, the report is in its Trace, and a later restart does not report it again.
 * - Given a background subagent that finished while its report still waited to be delivered,
 *   when the server restarts and the parent is next loaded, then the report arrives with the
 *   child's answer.
 * - Given a parent and its foreground subagent both mid-run, when the server shuts down, then both
 *   Traces record the abort as a server shutdown, not a user's stop.
 * - Given a background subagent, then the parent's subagent listing reads it running while its
 *   own last Task is open and stopped once that Task closes, from its Trace alone, and lists it
 *   under the exact `subagent_id` the parent's model was handed.
 * - Given a child whose Task a crash left open (no closing record at all), when the restarted
 *   server first lists the parent's subagents, then it closes that Task with one abort naming
 *   the shutdown, lists the child stopped, and writes nothing more on later reads or loads.
 * - Given a foreground subagent that finished and handed back its `subagent_id`, when the server
 *   restarts, then a follow-up on that id continues the same child Session, and no interruption
 *   is reported for a child the parent already knew had finished.
 */
import type { AmspRecord } from "@prismshadow/penguin-core";
import { parseBackgroundTaskDoneMessage } from "@prismshadow/penguin-core";
import fs from "node:fs/promises";
import path from "node:path";
import { expect, it } from "vitest";
import { apiClient, createTestApp, loginAdmin, restartTestApp } from "./helpers.js";
import type { TestApp } from "./helpers.js";
import { startMmspServer, textReply } from "./fixtures/mmsp-server.js";
import type { MmspServer } from "./fixtures/mmsp-server.js";

const project = "default_project";
const agent = "default_agent";
/** One MMSP usage bucket of `n` text Tokens (MMSP 0.6.0 splits every bucket by modality). */
const text = (n: number) => ({ text: n, image: 0, video: 0, audio: 0, tool: 0 });
const usage = {
  prompt_tokens: text(4),
  cached_tokens: text(0),
  response_tokens: text(4),
  thoughts_tokens: text(0),
};

type Payload = { type: string; role?: string; text?: string; output?: string };

function payloads(records: readonly AmspRecord[]): Payload[] {
  return records
    .filter((record) => record.type === "model_msg" && !record.origin?.length)
    .map((record) => record.payload as Payload);
}

/** The subagent completion notices in a parent's own records. */
function notices(records: readonly AmspRecord[]) {
  return payloads(records)
    .filter((p) => p.type === "text" && p.role === "user" && typeof p.text === "string")
    .map((p) => parseBackgroundTaskDoneMessage(p.text!))
    .filter((n) => n !== null && n.done.kind === "subagent")
    .map((n) => n!);
}

/**
 * The model: a parent user text named in `pending` answers with that tool call; a child asked
 * `HOLD_…` never answers; a child asked `ECHO_…` echoes; a parent whose history holds
 * `STALL_AFTER_LAUNCH` never answers its next request (its run stays in flight); a completion
 * notice is acknowledged; everything else answers "Done".
 */
async function startModel(
  pending: Map<string, { name: string; args: Record<string, unknown> }>,
  opts?: { gateEchoUntilStalled?: boolean },
) {
  let releaseEcho: (() => void) | null = null;
  const stalled = new Promise<void>((resolve) => {
    releaseEcho = resolve;
  });
  const server = await startMmspServer(async (request) => {
    const last = request.messages.at(-1);
    const texts = (last?.content_items.map((item) => item.text ?? "").join(" ") ?? "").trim();
    if (texts.includes("background_task_done")) return textReply("Noted the report", usage);
    for (const [key, tool] of pending) {
      if (texts !== key || !request.config.tools) continue;
      pending.delete(key);
      return {
        events: [
          {
            role: "assistant",
            event_type: "delta",
            content_items: [
              {
                type: "tool_call.done",
                name: tool.name,
                tool_call_id: key,
                arguments: JSON.stringify(tool.args),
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
    if (texts.startsWith("HOLD_")) return { hang: true };
    if (texts.startsWith("ECHO_")) {
      if (opts?.gateEchoUntilStalled) await stalled;
      return textReply("Child says " + texts, usage);
    }
    const postStallLaunch =
      !!request.config.tools &&
      request.messages.some((m) =>
        m.content_items.some(
          (item) => item.type === "tool_result.done" && item.tool_call_id === "STALL_AFTER_LAUNCH",
        ),
      );
    if (postStallLaunch) {
      releaseEcho?.();
      return { hang: true };
    }
    return textReply("Done", usage);
  });
  return {
    ...server,
    close: async () => {
      releaseEcho?.();
      await server.close();
    },
  };
}

/** One App on a durable database, with the model configured and helpers that survive restarts. */
async function scenario(provider: MmspServer) {
  const state = { host: (await createTestApp({ durableDatabase: true })) as TestApp };
  let client = apiClient(state.host.app, (await loginAdmin(state.host.app)).cookie);
  const model = { provider: "custom", modelId: "test-model", contextWindow: 100000 };
  const config = await client.put("/api/projects/" + project + "/models", {
    providers: { custom: { clientType: "mmsp", baseUrl: provider.baseUrl, apiKey: "fixture" } },
    models: [model],
    defaultModel: model,
  });
  expect(config.status, await config.clone().text()).toBe(200);
  return {
    get host() {
      return state.host;
    },
    async newSession(): Promise<string> {
      const created = await client.post(
        "/api/projects/" + project + "/agents/" + agent + "/sessions",
        { approvalMode: "allow-all" },
      );
      expect(created.status, await created.clone().text()).toBe(201);
      return ((await created.json()) as { session: { sessionId: string } }).session.sessionId;
    },
    async send(sessionId: string, input: string) {
      const res = await client.post("/api/sessions/" + sessionId + "/tasks", {
        input: [{ type: "text", text: input }],
      });
      expect(res.status, await res.clone().text()).toBeLessThan(300);
    },
    /** The parent's subagent listing, as the panel and the CLI read it. */
    async listed(sessionId: string) {
      const res = await client.get("/api/sessions/" + sessionId + "/subagents");
      expect(res.status, await res.clone().text()).toBe(200);
      return (
        (await res.json()) as {
          items: Array<{
            sessionId: string;
            subagentId?: string;
            running?: boolean;
            taskBeganAt?: string;
            lastTaskEnd?: string;
          }>;
        }
      ).items;
    },
    status: (sessionId: string) => state.host.deps.manager.statusOf(sessionId),
    trace: (sessionId: string) =>
      state.host.deps.traceService.readMessages(project, agent, sessionId),
    async restart() {
      state.host = await restartTestApp(state.host);
      client = apiClient(state.host.app, (await loginAdmin(state.host.app)).cookie);
    },
    cleanup: () => state.host.cleanup(),
  };
}

/** The causes of the abort events in a Session's own records. */
function abortCodes(records: readonly AmspRecord[]): (string | undefined)[] {
  return records
    .filter((record) => record.type === "event_msg" && !record.origin?.length)
    .map((record) => record.payload as { type: string; error_code?: string })
    .filter((p) => p.type === "abort")
    .map((p) => p.error_code);
}

/** The handle a run_subagent note handed the parent. */
function handleIn(records: readonly AmspRecord[]): string {
  const handle = payloads(records)
    .filter((p) => p.type === "tool_call_output")
    .map((p) => /with subagent_id ([\w-]+);/.exec(p.output ?? "")?.[1])
    .find((h): h is string => !!h);
  expect(handle).toBeDefined();
  return handle!;
}

it("reports a background subagent interrupted by a restart to its parent, once", async () => {
  const pending = new Map<string, { name: string; args: Record<string, unknown> }>();
  const provider = await startModel(pending);
  const s = await scenario(provider);
  try {
    const parent = await s.newSession();
    pending.set("LAUNCH_HELD", {
      name: "run_subagent",
      args: { prompt: "HOLD_THE_CHILD", run_in_background: true },
    });
    await s.send(parent, "LAUNCH_HELD");
    await expect.poll(() => s.status(parent), { timeout: 10000 }).toBe("idle");
    await expect
      .poll(() => s.host.deps.manager.subagentsOf(parent).filter((c) => c.running).length)
      .toBe(1);
    const handle = handleIn(await s.trace(parent));
    expect(notices(await s.trace(parent))).toEqual([]);

    await s.restart();
    await s.host.deps.manager.preload(parent);
    await expect
      .poll(async () => notices(await s.trace(parent)).map((n) => [n.done.id, n.done.status]), {
        timeout: 10000,
      })
      .toEqual([[handle, "failed"]]);
    const [report] = notices(await s.trace(parent));
    expect(report!.done.detail).toContain("the server restarted before it finished");
    expect(report!.done.detail).toContain("input_subagent");
    const [child] = await s.host.deps.traceService.ownedSubagents(
      s.host.deps.sessionsRepo.findById(parent)!,
    );
    expect(abortCodes(await s.trace(child!.sessionId))).toEqual(["server_shutdown"]);
    expect(report!.rest).toContain("HOLD_THE_CHILD");
    // The notice woke the idle parent, as a live completion would have.
    await expect
      .poll(async () =>
        payloads(await s.trace(parent)).some(
          (p) => p.role === "assistant" && p.text === "Noted the report",
        ),
      )
      .toBe(true);
    await expect.poll(() => s.status(parent), { timeout: 10000 }).toBe("idle");

    // Delivered means written: the next load finds nothing owed.
    await s.restart();
    await s.send(parent, "PING_AFTER_SECOND_RESTART");
    await expect
      .poll(async () =>
        payloads(await s.trace(parent)).some(
          (p) => p.role === "user" && p.text === "PING_AFTER_SECOND_RESTART",
        ),
      )
      .toBe(true);
    await expect.poll(() => s.status(parent), { timeout: 10000 }).toBe("idle");
    expect(notices(await s.trace(parent))).toHaveLength(1);
  } finally {
    await s.cleanup();
    await provider.close();
  }
}, 45000);

/** A Session's Trace files under the App's data root. */
async function traceFiles(root: string, sessionId: string): Promise<string[]> {
  const entries = await fs.readdir(root, { recursive: true });
  return entries
    .filter((entry) => path.basename(entry).startsWith(sessionId + "_") && entry.endsWith(".jsonl"))
    .map((entry) => path.join(root, entry));
}

it("lists a child running while its own Task is open, and closes a crash-left Task once", async () => {
  const pending = new Map<string, { name: string; args: Record<string, unknown> }>();
  const provider = await startModel(pending);
  const s = await scenario(provider);
  try {
    const parent = await s.newSession();
    pending.set("LAUNCH_HELD_AND_ECHO", {
      name: "run_subagent",
      args: { prompt: "HOLD_THE_LISTED_CHILD", run_in_background: true },
    });
    await s.send(parent, "LAUNCH_HELD_AND_ECHO");
    await expect.poll(() => s.status(parent), { timeout: 10000 }).toBe("idle");
    pending.set("LAUNCH_ECHO", {
      name: "run_subagent",
      args: { prompt: "ECHO_LISTED", run_in_background: true },
    });
    await s.send(parent, "LAUNCH_ECHO");
    // A background child appears in the listing as soon as its launch pointer lands, before its
    // own Trace writes `task_begin` (`running: false, lastTaskEnd: undefined`) and before the
    // parent's `tool_call_output` attaches `subagentId`; wait until both children are named and
    // the echo child has actually finished its Task, then assert on that exact snapshot.
    let listed: Awaited<ReturnType<typeof s.listed>> = [];
    await expect
      .poll(
        async () => {
          listed = await s.listed(parent);
          return listed.map((c) => ({
            running: c.running,
            ended: typeof c.lastTaskEnd === "string",
            named: typeof c.subagentId === "string",
          }));
        },
        { timeout: 10000 },
      )
      .toEqual([
        { running: false, ended: true, named: true },
        { running: true, ended: false, named: true },
      ]);
    const [finished, held] = listed;
    // Each child is listed under the exact subagent_id its launch handed the parent's model.
    const handed = payloads(await s.trace(parent))
      .filter((p) => p.type === "tool_call_output")
      .map((p) => {
        const match = /with subagent_id ([\w-]+);.*Session ID: ([\w-]+)/.exec(p.output ?? "");
        return match ? ([match[2]!, match[1]!] as const) : null;
      })
      .filter((pair): pair is readonly [string, string] => pair !== null);
    expect(handed).toHaveLength(2);
    expect([
      [held!.sessionId, held!.subagentId],
      [finished!.sessionId, finished!.subagentId],
    ]).toEqual(handed);
    expect(typeof finished!.lastTaskEnd).toBe("string");
    expect(typeof held!.taskBeganAt).toBe("string");
    expect(held!.lastTaskEnd).toBeUndefined();
    expect(abortCodes(await s.trace(finished!.sessionId))).toEqual([]);
    expect(
      payloads(await s.trace(finished!.sessionId)).some(
        (p) => p.role === "assistant" && p.text === "Child says ECHO_LISTED",
      ),
    ).toBe(true);

    // A crash: the process exits with the held child mid-Task, and nothing closes it. (The
    // graceful restart writes the close; removing it leaves the Trace a kill -9 leaves.)
    await s.restart();
    const [file] = await traceFiles(s.host.root, held!.sessionId);
    const kept = (await fs.readFile(file!, "utf8"))
      .split("\n")
      .filter((line) => !/"type":"(abort|task_end)"/.test(line));
    await fs.writeFile(file!, kept.join("\n"));
    expect(abortCodes(await s.trace(held!.sessionId))).toEqual([]);

    const afterCrash = await s.listed(parent);
    expect(afterCrash.map((c) => [c.sessionId, c.subagentId, c.running])).toEqual([
      [finished!.sessionId, finished!.subagentId, false],
      [held!.sessionId, held!.subagentId, false],
    ]);
    expect(abortCodes(await s.trace(held!.sessionId))).toEqual(["server_shutdown"]);
    // Written once: another listing, the parent's load and its recovered report add none.
    await s.listed(parent);
    await s.host.deps.manager.preload(parent);
    const interrupted = async () =>
      notices(await s.trace(parent)).filter((n) => n.done.status === "failed");
    await expect
      .poll(async () => (await interrupted()).map((n) => n.done.id), { timeout: 10000 })
      .toEqual([held!.subagentId]);
    await expect.poll(() => s.status(parent), { timeout: 10000 }).toBe("idle");
    expect((await interrupted()).map((n) => n.done.id)).toEqual([held!.subagentId]);
    expect(abortCodes(await s.trace(held!.sessionId))).toEqual(["server_shutdown"]);
    expect((await interrupted())[0]!.done.detail).toContain(
      "the server restarted before it finished",
    );
  } finally {
    await s.cleanup();
    await provider.close();
  }
}, 45000);

it("delivers after a restart the report of a background subagent that finished before it", async () => {
  const pending = new Map<string, { name: string; args: Record<string, unknown> }>();
  // Release the echo child only once the parent's post-launch request has entered the stall branch
  // so the child cannot finish before the parent's post-tool boundary and get delivered pre-restart.
  const provider = await startModel(pending, { gateEchoUntilStalled: true });
  const s = await scenario(provider);
  try {
    const parent = await s.newSession();
    pending.set("STALL_AFTER_LAUNCH", {
      name: "run_subagent",
      args: { prompt: "ECHO_FINISHED_42", run_in_background: true },
    });
    await s.send(parent, "STALL_AFTER_LAUNCH");
    // The child answers and settles while the parent's next request hangs: its report waits
    // in the parent's queue for a boundary that never comes before the restart.
    await expect
      .poll(async () => JSON.stringify(await s.trace(parent)), { timeout: 10000 })
      .toContain("Child says ECHO_FINISHED_42");
    await expect
      .poll(() => s.host.deps.manager.subagentsOf(parent).filter((c) => c.running).length)
      .toBe(0);
    expect(s.status(parent)).toBe("running");
    const handle = handleIn(await s.trace(parent));
    expect(notices(await s.trace(parent))).toEqual([]);

    await s.restart();
    await s.host.deps.manager.preload(parent);
    await expect
      .poll(async () => notices(await s.trace(parent)).map((n) => [n.done.id, n.done.status]), {
        timeout: 10000,
      })
      .toEqual([[handle, "completed"]]);
    expect(notices(await s.trace(parent))[0]!.rest).toContain("Child says ECHO_FINISHED_42");
  } finally {
    await s.cleanup();
    await provider.close();
  }
}, 45000);

it("records a shutdown as the abort cause of a parent and its foreground subagent cut off mid-run", async () => {
  const pending = new Map<string, { name: string; args: Record<string, unknown> }>();
  const provider = await startModel(pending);
  const s = await scenario(provider);
  try {
    const parent = await s.newSession();
    pending.set("SPAWN_HELD_FOREGROUND", {
      name: "run_subagent",
      args: { prompt: "HOLD_IN_THE_WINDOW", yield_time_ms: 60000 },
    });
    await s.send(parent, "SPAWN_HELD_FOREGROUND");
    await expect
      .poll(() => s.host.deps.manager.subagentsOf(parent).filter((c) => c.running).length, {
        timeout: 10000,
      })
      .toBe(1);
    expect(s.status(parent)).toBe("running");
    const [child] = s.host.deps.manager.subagentsOf(parent);

    await s.restart();
    expect(abortCodes(await s.trace(parent))).toEqual(["server_shutdown"]);
    expect(abortCodes(await s.trace(child!.sessionId))).toEqual(["server_shutdown"]);
  } finally {
    await s.cleanup();
    await provider.close();
  }
}, 45000);

it("continues the same foreground subagent by its subagent_id after a restart", async () => {
  const pending = new Map<string, { name: string; args: Record<string, unknown> }>();
  const provider = await startModel(pending);
  const s = await scenario(provider);
  try {
    const parent = await s.newSession();
    pending.set("SPAWN_FOREGROUND", { name: "run_subagent", args: { prompt: "ECHO_FIRST_ROUND" } });
    await s.send(parent, "SPAWN_FOREGROUND");
    await expect.poll(() => s.status(parent), { timeout: 10000 }).toBe("idle");
    const before = await s.host.deps.traceService.ownedSubagents(
      s.host.deps.sessionsRepo.findById(parent)!,
    );
    expect(before).toHaveLength(1);
    const child = before[0]!.sessionId;
    const outputs = payloads(await s.trace(parent)).filter((p) => p.type === "tool_call_output");
    const idle = /\[subagent idle with subagent_id ([\w-]+);/.exec(outputs.at(-1)?.output ?? "");
    expect(idle?.[1]).toBe(child.slice(-8));

    await s.restart();
    pending.set("FOLLOW_UP_FOREGROUND", {
      name: "input_subagent",
      args: { subagent_id: idle![1], prompt: "ECHO_SECOND_ROUND", yield_time_ms: 5000 },
    });
    await s.send(parent, "FOLLOW_UP_FOREGROUND");
    await expect
      .poll(
        async () =>
          payloads(await s.trace(child))
            .filter((p) => p.role === "assistant" && p.text?.startsWith("Child says"))
            .map((p) => p.text),
        { timeout: 10000 },
      )
      .toEqual(["Child says ECHO_FIRST_ROUND", "Child says ECHO_SECOND_ROUND"]);
    await expect.poll(() => s.status(parent), { timeout: 10000 }).toBe("idle");
    const after = await s.host.deps.traceService.ownedSubagents(
      s.host.deps.sessionsRepo.findById(parent)!,
    );
    expect(after.map((c) => c.sessionId)).toEqual([child]);
    // The parent knew the first round had finished: nothing was recovered for it.
    expect(notices(await s.trace(parent)).filter((n) => n.done.status !== "completed")).toEqual([]);
  } finally {
    await s.cleanup();
    await provider.close();
  }
}, 45000);
