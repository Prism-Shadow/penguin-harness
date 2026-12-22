/**
 * What a long Session takes from its host: counted, never timed. A run's milliseconds belong to
 * the benchmark (bench/run.mjs); what is here is a leak or a doubled effort, and is the same number
 * on every machine.
 *
 * - Given a Session of twelve turns with a command each, the provider serves all of them over one
 *   connection, and every command starts one process.
 * - Given one stop signal for the whole run, the turns do not pile listeners on it, and none is
 *   left when the run has returned.
 * - Given the same run, its Trace holds every complete record the host was given, once and in the
 *   order it was given.
 * - Given a turn that starts four subagents, each child asks the provider only for its own turns,
 *   and the stop signal is as free of listeners afterwards.
 */
import { getEventListeners } from "node:events";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { beforeAll, describe, expect, it } from "vitest";

import {
  createAgent,
  DEFAULT_AGENT_ID,
  DEFAULT_PROJECT_ID,
  isCompleteModelMessage,
  isEventMessage,
  saveProjectConfig,
  userText,
} from "../src/index.js";
import type { AmspRecord } from "../src/index.js";
import { findLatestTraceFile, readTrace } from "../src/trace/index.js";
import { tracesDir } from "../src/state/paths.js";
import { startMmspServer, textReply } from "./fixtures/mmsp-server.js";
import type { MmspReply, MmspRequest } from "./fixtures/mmsp-server.js";

const TURNS = 12;

const bucket = (text: number) => ({ text, image: 0, video: 0, audio: 0, tool: 0 });
const USAGE = {
  prompt_tokens: bucket(4),
  cached_tokens: bucket(0),
  response_tokens: bucket(1),
  thoughts_tokens: bucket(0),
};

/** A reply of tool calls. */
const callsReply = (calls: { name: string; args: Record<string, unknown> }[]): MmspReply => ({
  events: [
    ...calls.map(({ name, args }, i) => ({
      role: "assistant",
      event_type: "delta",
      content_items: [
        {
          type: "tool_call.done",
          name,
          tool_call_id: `call-${i}`,
          arguments: JSON.stringify(args),
        },
      ],
      usage_metadata: null,
      finish_reason: null,
    })),
    {
      role: "assistant",
      event_type: "stop",
      content_items: [],
      usage_metadata: USAGE,
      finish_reason: "tool_call",
    },
  ],
});

const promptOf = (request: MmspRequest): string =>
  request.messages[0]?.content_items.map((item) => item.text ?? "").join("") ?? "";
const repliesSoFar = (request: MmspRequest): number =>
  request.messages.filter((message) => message.role === "assistant").length;

/** One Session on a scripted provider, run once, and everything the scenarios count about it. */
async function runOnce(answer: (request: MmspRequest) => MmspReply) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "penguin-footprint-"));
  const server = await startMmspServer(answer);
  try {
    await saveProjectConfig(root, DEFAULT_PROJECT_ID, {
      default_model: { provider: "scripted", model_id: "scripted-model" },
      providers: {
        scripted: { base_url: server.baseUrl, client_type: "mmsp", api_key: "not-a-key" },
      },
      models: [{ provider: "scripted", model_id: "scripted-model", context_window: 1_000_000 }],
    });
    let processes = 0;
    const agent = await createAgent({
      root,
      confineSpawn: () => (argv) => {
        processes += 1;
        return { argv };
      },
    });
    const session = await agent.createSession({ workspaceDir: root });
    const { signal } = new AbortController();
    const listeners = (): number => getEventListeners(signal, "abort").length;
    const yielded: AmspRecord[] = [];
    const listenersPerTurn: number[] = [];
    const stream = session.run([userText("begin")], { approve: async () => "allow", signal });
    for await (const record of stream) {
      yielded.push(record);
      const { type } = record.payload as { type?: string };
      if (type === "request_begin" && !record.origin?.length) listenersPerTurn.push(listeners());
    }
    const listenersLeft = listeners();
    await session.dispose();
    const traces = tracesDir(root, DEFAULT_PROJECT_ID, DEFAULT_AGENT_ID);
    const trace = await readTrace((await findLatestTraceFile(traces, session.sessionId))!.path);
    return {
      requests: server.requests.length,
      connections: server.connections,
      processes,
      listenersPerTurn,
      listenersLeft,
      yielded,
      trace,
    };
  } finally {
    await server.close();
    await fs.rm(root, { recursive: true, force: true });
  }
}

describe("a Session of twelve turns with a command each", () => {
  let seen: Awaited<ReturnType<typeof runOnce>>;

  beforeAll(async () => {
    seen = await runOnce((request) =>
      repliesSoFar(request) < TURNS
        ? callsReply([{ name: "exec_command", args: { description: "say it", cmd: "echo turn" } }])
        : textReply("done", USAGE),
    );
  });

  it("is served over one provider connection, and starts one process a command", () => {
    expect(seen.requests).toBe(TURNS + 1);
    expect(seen.connections).toBe(1);
    expect(seen.processes).toBe(TURNS);
  });

  it("piles no listeners on the stop signal turn by turn, and leaves none", () => {
    expect(seen.listenersPerTurn).toHaveLength(TURNS + 1);
    expect(Math.max(...seen.listenersPerTurn)).toBeLessThanOrEqual(seen.listenersPerTurn[1]!);
    expect(seen.listenersLeft).toBe(0);
  });

  it("holds each complete record in its Trace once, in the order the host was given them", () => {
    // The Trace also holds the Prompt, which the host typed and is not given back.
    const complete = (records: AmspRecord[]): string[] =>
      records
        .filter((record) => isCompleteModelMessage(record) || isEventMessage(record))
        .map((record) => JSON.stringify(record))
        .filter((line) => !line.includes('"begin"'));
    expect(complete(seen.trace)).toEqual(complete(seen.yielded));
  });
});

describe("a turn that starts four subagents", () => {
  it("asks the provider for each child's own turns only, and leaves the stop signal free", async () => {
    const children = Array.from({ length: 4 }, (_, i) => ({
      name: "run_subagent",
      args: { description: `child ${i}`, prompt: `count ${i}` },
    }));
    const seen = await runOnce((request) => {
      const first = repliesSoFar(request) === 0;
      if (promptOf(request).includes("begin"))
        return first ? callsReply(children) : textReply("done", USAGE);
      return first
        ? callsReply([{ name: "exec_command", args: { description: "count", cmd: "echo 1" } }])
        : textReply("counted", USAGE);
    });

    expect(seen.requests).toBe(2 + 4 * 2);
    expect(seen.processes).toBe(4);
    expect(seen.listenersLeft).toBe(0);
  });
});
