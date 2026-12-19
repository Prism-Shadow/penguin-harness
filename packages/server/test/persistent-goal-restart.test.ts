/**
 * A persistent goal at rest across a server restart, on the full App (its real TraceService,
 * which recovers background subagent reports when a Session loads again).
 *
 * - Given a goal resting on a background subagent, when the server restarts, the goal still
 *   reads `resting`; the user's next message is answered with the subagent's recovered outcome
 *   in front of the model, and the goal goes on to end on its own instead of as `aborted`.
 * - Given a goal resting on a background command, when the server restarts, the command is
 *   gone: the goal reads `aborted`, and the user's next message ends it and runs as an ordinary
 *   Task.
 */
import fs from "node:fs/promises";
import path from "node:path";
import { afterEach, expect, it } from "vitest";
import {
  installPlugin,
  libraryPlugin,
  saveProjectConfig,
  sessionScratchpadDir,
} from "@prismshadow/penguin-core";
import { apiClient, createTestApp, loginAdmin, restartTestApp } from "./helpers.js";
import type { TestApp } from "./helpers.js";
import { MOCK_MODEL_ID, requestText, startMockLLM } from "./live-session.js";
import type { MockLLM, MockReply } from "./live-session.js";

const PROJECT = "default_project";
const AGENT = "default_agent";
/** Marks the subagent's prompt, so its requests are told apart from the goal's Session. */
const REVIEW = "REVIEW-CANDIDATE";

/** Polls an async condition until it holds. */
async function until(cond: () => Promise<boolean>, timeoutMs = 20_000): Promise<void> {
  const start = Date.now();
  while (!(await cond())) {
    if (Date.now() - start > timeoutMs) throw new Error("until timed out");
    await new Promise((r) => setTimeout(r, 50));
  }
}

/** Titles are not generated: their requests would take the scripted model's answers. */
const NO_TITLES = { maybeGenerate: () => {} };

let host: TestApp | null = null;
let mock: MockLLM | null = null;
afterEach(async () => {
  await host?.cleanup();
  await mock?.close();
  host = null;
  mock = null;
});

/**
 * The scripted model: the subagent's requests hang until the server stops them; the goal
 * Session's n-th request answers `script[n]` and writes its `status` to the goal file.
 */
async function setup(script: Array<{ reply: MockReply; status?: string }>) {
  let main = 0;
  let goalFile = "";
  const served = new Map<number, { status?: string; child?: boolean }>();
  mock = await startMockLLM(
    (n) => {
      const first = (mock!.requests[n - 1]?.messages?.[0] ?? {}) as {
        content?: Array<{ text?: string }>;
      };
      if ((first.content ?? []).some((c) => c.text?.includes(REVIEW))) {
        served.set(n, { child: true });
        return "Reviewing.";
      }
      const step = script[main++];
      served.set(n, step?.status ? { status: step.status } : {});
      return step?.reply ?? `reply ${n}`;
    },
    (n) => {
      const { status, child } = served.get(n) ?? {};
      // A child's answer never finishes: only the server stopping can end its round.
      if (child) return new Promise<void>(() => {});
      if (!status) return undefined;
      return fs
        .readFile(goalFile, "utf8")
        .then((text) =>
          fs.writeFile(goalFile, JSON.stringify({ ...JSON.parse(text), status }, null, 2)),
        );
    },
  );
  host = await createTestApp({ durableDatabase: true, titles: NO_TITLES });
  await saveProjectConfig(host.root, PROJECT, {
    default_model: { provider: "custom", model_id: MOCK_MODEL_ID },
    models: [
      {
        provider: "custom",
        model_id: MOCK_MODEL_ID,
        context_window: 200_000,
        api_key: "sk-mock",
        base_url: mock.url,
      },
    ],
  });
  await installPlugin(host.root, PROJECT, AGENT, libraryPlugin("goal")!);
  const client = apiClient(host.app, (await loginAdmin(host.app)).cookie);
  const created = await client.post(`/api/projects/${PROJECT}/agents/${AGENT}/sessions`, {
    approvalMode: "allow-all",
  });
  expect(created.status, await created.clone().text()).toBe(201);
  const sessionId = ((await created.json()) as { session: { sessionId: string } }).session
    .sessionId;
  goalFile = path.join(sessionScratchpadDir(host.root, PROJECT, AGENT, sessionId), "GOAL.json");
  return { client, sessionId, goalFile: () => goalFile };
}

type Client = ReturnType<typeof apiClient>;
const goalOf = async (client: Client, sessionId: string) =>
  (
    (await (await client.get(`/api/sessions/${sessionId}/goal`)).json()) as {
      goal: { status: string; rounds: number };
    }
  ).goal;
const statusOf = async (client: Client, sessionId: string) =>
  (
    (await (await client.get(`/api/sessions/${sessionId}`)).json()) as {
      session: { status: string };
    }
  ).session.status;

async function startPersistentGoal(client: Client, sessionId: string): Promise<void> {
  const res = await client.post(`/api/sessions/${sessionId}/tasks`, {
    input: [{ type: "text", text: "Improve validation accuracy." }],
    goal: { budget: -1, persistent: true, timeLimit: 3600 },
  });
  expect(res.status, await res.clone().text()).toBeLessThan(300);
  await until(async () => (await goalOf(client, sessionId)).status === "resting");
}

async function restart(): Promise<Client> {
  host = await restartTestApp(host!, { titles: NO_TITLES });
  return apiClient(host.app, (await loginAdmin(host.app)).cookie);
}

it(
  "a rest on a subagent survives a restart: the recovered outcome reaches the model",
  { timeout: 60_000 },
  async () => {
    const { client, sessionId, goalFile } = await setup([
      {
        reply: {
          toolUse: {
            id: "toolu_review",
            name: "run_subagent",
            input: { prompt: `${REVIEW}: review candidate A`, run_in_background: true },
          },
        },
      },
      { reply: "Waiting for the review.", status: "resting" },
      // After the restart: the user's message, answered with the recovered outcome in view.
      { reply: "The review was cut off by a restart; I will rerun it." },
      { reply: "Reran the review; done.", status: "complete" },
    ]);
    await startPersistentGoal(client, sessionId);

    const after = await restart();
    expect((await goalOf(after, sessionId)).status).toBe("resting");

    const sent = await after.post(`/api/sessions/${sessionId}/tasks`, {
      input: [{ type: "text", text: "How is it going?" }],
    });
    expect(sent.status, await sent.clone().text()).toBeLessThan(300);
    await until(async () => JSON.parse(await fs.readFile(goalFile(), "utf8")).ended === true);
    await until(async () => (await statusOf(after, sessionId)) === "idle");
    const goal = JSON.parse(await fs.readFile(goalFile(), "utf8")) as Record<string, unknown>;
    expect(goal).toMatchObject({ status: "complete", ended: true });
    const answered = mock!.requests
      .map((r) => requestText(r))
      .find((text) => text.includes("How is it going?"));
    expect(answered).toContain("[background_task_done]");
  },
);

it(
  "a rest on a command does not survive a restart: the next message ends it as aborted",
  { timeout: 60_000 },
  async () => {
    const { client, sessionId, goalFile } = await setup([
      {
        reply: {
          toolUse: {
            id: "toolu_eval",
            name: "exec_command",
            input: { cmd: "sleep 600", run_in_background: true },
          },
        },
      },
      { reply: "Waiting for the evaluation.", status: "resting" },
      { reply: "Hello." },
    ]);
    await startPersistentGoal(client, sessionId);

    const after = await restart();
    expect((await goalOf(after, sessionId)).status).toBe("aborted");

    const sent = await after.post(`/api/sessions/${sessionId}/tasks`, {
      input: [{ type: "text", text: "hello" }],
    });
    expect(sent.status, await sent.clone().text()).toBeLessThan(300);
    await until(async () => (await statusOf(after, sessionId)) === "idle");
    expect(JSON.parse(await fs.readFile(goalFile(), "utf8"))).toMatchObject({
      status: "aborted",
      ended: true,
      round: 1,
    });
  },
);
