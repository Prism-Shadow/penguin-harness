/**
 * `penguin session subagents` against the real server: this checkout's CLI, run as an Agent's
 * shell runs it (PENGUIN_API_URL / PENGUIN_API_TOKEN / PENGUIN_SESSION_ID), over a real listener
 * in front of the App, whose Sessions run on a stand-in model.
 *
 * - Given a parent with one background subagent still mid-Task and one that finished, when the
 *   agent runs the command with no id inside the parent, then it lists both with the running one
 *   running and the finished one idle, each with the subagent_id the parent was handed.
 * - Given a subagent whose Trace a crash left with its Task open, when the server comes back,
 *   then the command shows it idle, not running.
 */
import { execFile } from "node:child_process";
import fs from "node:fs";
import type { Server as HttpServer } from "node:http";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { serve } from "@hono/node-server";
import { expect, it } from "vitest";
import type { AmspRecord } from "@prismshadow/penguin-core";
import { offeredCli } from "../src/services/cli-shim.js";
import { apiClient, createTestApp, loginAdmin, restartTestApp } from "./helpers.js";
import type { TestApp } from "./helpers.js";
import { startMmspServer, textReply } from "./fixtures/mmsp-server.js";
import type { MmspServer } from "./fixtures/mmsp-server.js";

const project = "default_project";
const agent = "default_agent";
const text = (n: number) => ({ text: n, image: 0, video: 0, audio: 0, tool: 0 });
const usage = {
  prompt_tokens: text(4),
  cached_tokens: text(0),
  response_tokens: text(4),
  thoughts_tokens: text(0),
};

/** This checkout's CLI, as a dev server running from source offers it. */
const cli = offeredCli({
  explicitEntry: undefined,
  moduleDir: path.dirname(fileURLToPath(import.meta.url)),
  runsFromSource: true,
  electron: false,
});

interface Row {
  sessionId: string;
  subagentId: string;
  running: boolean;
  taskBeganAt?: string;
  lastTaskEnd?: string;
}

/**
 * The model: a parent text named in `pending` answers with that tool call; a child asked
 * `HOLD_…` never answers; a child asked `ECHO_…` echoes; anything else answers "Done".
 */
function startModel(pending: Map<string, { name: string; args: Record<string, unknown> }>) {
  return startMmspServer((request) => {
    const last = request.messages.at(-1);
    const texts = (last?.content_items.map((item) => item.text ?? "").join(" ") ?? "").trim();
    const tool = pending.get(texts);
    if (tool && request.config.tools) {
      pending.delete(texts);
      return {
        events: [
          {
            role: "assistant",
            event_type: "delta",
            content_items: [
              {
                type: "tool_call.done",
                name: tool.name,
                tool_call_id: texts,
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
    if (texts.startsWith("ECHO_")) return textReply("Child says " + texts, usage);
    return textReply("Done", usage);
  });
}

/** The App behind a real listener on an ephemeral port. */
async function listen(t: TestApp): Promise<{ url: string; close: () => Promise<void> }> {
  let port = 0;
  const node = await new Promise<ReturnType<typeof serve>>((resolve) => {
    const s = serve({ fetch: t.app.fetch, hostname: "127.0.0.1", port: 0 }, (info) => {
      port = info.port;
      resolve(s);
    });
  });
  const server = node as unknown as HttpServer;
  return {
    // The canonical App host, as control-env injection names it: the API is not served on
    // 127.0.0.1, which is the preview host.
    url: `http://localhost:${port}`,
    close: async () => {
      server.closeAllConnections();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
}

/** Runs `penguin session subagents --json` as a tool subprocess of `sessionId` runs it. */
async function subagentsAsAgent(t: TestApp, sessionId: string, home: string): Promise<Row[]> {
  const listener = await listen(t);
  try {
    const { stdout } = await promisify(execFile)(
      process.execPath,
      [...cli.execArgs, cli.entry!, "session", "subagents", "--json"],
      {
        env: {
          PATH: process.env.PATH ?? "",
          HOME: home,
          PENGUIN_HOME: home,
          PENGUIN_LANG: "en",
          FORCE_COLOR: "0",
          PENGUIN_API_URL: listener.url,
          PENGUIN_API_TOKEN: t.deps.authService.localApiToken()!,
          PENGUIN_PROJECT_ID: project,
          PENGUIN_AGENT_ID: agent,
          PENGUIN_SESSION_ID: sessionId,
        },
        timeout: 60_000,
      },
    );
    return JSON.parse(stdout) as Row[];
  } finally {
    await listener.close();
  }
}

type Payload = { type: string; output?: string };

/** The subagent_ids run_subagent notes handed the parent, in order. */
function handles(records: readonly AmspRecord[]): string[] {
  return records
    .filter((r) => r.type === "model_msg" && !r.origin?.length)
    .map((r) => r.payload as Payload)
    .filter((p) => p.type === "tool_call_output")
    .map((p) => /with subagent_id ([\w-]+)/.exec(p.output ?? "")?.[1])
    .filter((h): h is string => !!h);
}

async function scenario(provider: MmspServer) {
  const state = { host: await createTestApp({ durableDatabase: true }) };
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

it.skipIf(cli.entry === null)(
  "an agent sees its running subagent running and its finished one idle",
  async () => {
    const pending = new Map<string, { name: string; args: Record<string, unknown> }>();
    const provider = await startModel(pending);
    const s = await scenario(provider);
    const home = fs.mkdtempSync(path.join(os.tmpdir(), "penguin-cli-subagents-"));
    try {
      const parent = await s.newSession();
      pending.set("LAUNCH_HELD", {
        name: "run_subagent",
        args: { prompt: "HOLD_THE_CHILD", run_in_background: true },
      });
      await s.send(parent, "LAUNCH_HELD");
      await expect.poll(() => s.status(parent), { timeout: 10000 }).toBe("idle");
      pending.set("LAUNCH_ECHO", {
        name: "run_subagent",
        args: { prompt: "ECHO_AND_FINISH" },
      });
      await s.send(parent, "LAUNCH_ECHO");
      await expect.poll(() => s.status(parent), { timeout: 10000 }).toBe("idle");
      const [held, echoed] = handles(await s.trace(parent));

      const rows = await subagentsAsAgent(s.host, parent, home);
      // Newest first: the finished child, then the one still holding.
      expect(rows.map((r) => [r.subagentId, r.running])).toEqual([
        [echoed, false],
        [held, true],
      ]);
      expect(rows[0]!.lastTaskEnd).toBeDefined();
      expect(rows[1]!.taskBeganAt).toBeDefined();
      expect(rows[1]!.lastTaskEnd).toBeUndefined();
    } finally {
      await s.cleanup();
      await provider.close();
      fs.rmSync(home, { recursive: true, force: true });
    }
  },
  120_000,
);

it.skipIf(cli.entry === null)(
  "a subagent a crash left mid-Task reads idle once the server is back",
  async () => {
    const pending = new Map<string, { name: string; args: Record<string, unknown> }>();
    const provider = await startModel(pending);
    const s = await scenario(provider);
    const home = fs.mkdtempSync(path.join(os.tmpdir(), "penguin-cli-subagents-"));
    try {
      const parent = await s.newSession();
      pending.set("LAUNCH_HELD", {
        name: "run_subagent",
        args: { prompt: "HOLD_THE_CHILD", run_in_background: true },
      });
      await s.send(parent, "LAUNCH_HELD");
      await expect.poll(() => s.status(parent), { timeout: 10000 }).toBe("idle");
      const [child] = await s.host.deps.traceService.ownedSubagents(
        s.host.deps.sessionsRepo.findById(parent)!,
      );
      expect((await subagentsAsAgent(s.host, parent, home)).map((r) => r.running)).toEqual([true]);

      // A crash: the server goes down without closing the child's Task. The graceful stop
      // writes the closing records, so they are cut from the child's Trace afterwards.
      await s.restart();
      crashTruncate(s.host.root, child!.sessionId);
      await s.restart();

      const rows = await subagentsAsAgent(s.host, parent, home);
      expect(rows.map((r) => [r.sessionId, r.running])).toEqual([[child!.sessionId, false]]);
    } finally {
      await s.cleanup();
      await provider.close();
      fs.rmSync(home, { recursive: true, force: true });
    }
  },
  120_000,
);

/**
 * Cuts a Session's Trace back to what a crash mid-request leaves: nothing after the last
 * `request_begin` of its last Task (a graceful stop writes the request's end, the abort and the
 * task end after it).
 */
function crashTruncate(root: string, sessionId: string): void {
  const dir = path.join(root, "projects", project, "agents", agent, "traces");
  const files = fs
    .readdirSync(dir, { recursive: true, encoding: "utf8" })
    .filter((f) => path.basename(f).startsWith(sessionId) && f.endsWith(".jsonl"))
    .sort();
  const file = path.join(dir, files.at(-1)!);
  const lines = fs.readFileSync(file, "utf8").trimEnd().split("\n");
  const kinds = lines.map((line) => {
    const record = JSON.parse(line) as AmspRecord;
    return record.origin?.length ? "" : ((record.payload as { type?: string }).type ?? "");
  });
  const begun = kinds.lastIndexOf("task_begin");
  expect(begun).toBeGreaterThanOrEqual(0);
  const request = kinds.lastIndexOf("request_begin");
  const keep = Math.max(begun, request) + 1;
  expect(kinds.slice(keep)).toContain("task_end");
  fs.writeFileSync(file, lines.slice(0, keep).join("\n") + "\n");
}
