/**
 * What a Trace says about a run that ended early: who ended it.
 *
 * - Given an answer still going, when the server shuts down, then the Trace names the shutdown as
 *   the cause, in the Session's own records and in a subagent's it was waiting for, and nobody is
 *   said to have stopped it.
 * - Given an answer still going, when the person stops it, then the Trace says they stopped it.
 */
import type { AmspRecord } from "@prismshadow/penguin-core";
import { expect, it } from "vitest";
import { apiClient, createTestApp, loginAdmin, restartTestApp } from "./helpers.js";
import { startMmspServer } from "./fixtures/mmsp-server.js";
import type { MmspResponse } from "./fixtures/mmsp-server.js";

const project = "default_project";
const agent = "default_agent";
const text = (n: number) => ({ text: n, image: 0, video: 0, audio: 0, tool: 0 });

/** The model's answer that starts a subagent and waits for it. */
const runSubagent: MmspResponse = {
  events: [
    {
      role: "assistant",
      event_type: "delta",
      content_items: [
        {
          type: "tool_call.done",
          name: "run_subagent",
          tool_call_id: "child",
          arguments: JSON.stringify({ prompt: "HOLD_CHILD" }),
        },
      ],
      usage_metadata: null,
      finish_reason: null,
    },
    {
      role: "assistant",
      event_type: "stop",
      content_items: [],
      usage_metadata: {
        prompt_tokens: text(4),
        cached_tokens: text(0),
        response_tokens: text(4),
        thoughts_tokens: text(0),
      },
      finish_reason: "tool_call",
    },
  ],
};

/** Why a Session's own runs were cut short, in order. */
const abortCodes = (records: readonly AmspRecord[]): (string | undefined)[] =>
  records
    .filter((record) => record.type === "event_msg" && !record.origin?.length)
    .map((record) => record.payload as { type: string; error_code?: string })
    .filter((payload) => payload.type === "abort")
    .map((payload) => payload.error_code);

/** An App whose model answers `LAUNCH` with a subagent and everything else with silence. */
async function scenario() {
  let held = 0;
  const provider = await startMmspServer((request) => {
    const said = JSON.stringify(request.messages.at(-1));
    if (said.includes("LAUNCH") && request.config.tools) return runSubagent;
    // The title is asked for beside the answer: only the held answer itself counts.
    if (said.includes("HOLD") && request.config.tools) held += 1;
    return { hang: true };
  });
  const app = await createTestApp({ durableDatabase: true });
  const client = apiClient(app.app, (await loginAdmin(app.app)).cookie);
  const model = { provider: "custom", modelId: "test-model", contextWindow: 100000 };
  const config = await client.put(`/api/projects/${project}/models`, {
    providers: { custom: { clientType: "mmsp", baseUrl: provider.baseUrl, apiKey: "fixture" } },
    models: [model],
    defaultModel: model,
  });
  expect(config.status, await config.clone().text()).toBe(200);
  const created = await client.post(`/api/projects/${project}/agents/${agent}/sessions`, {
    approvalMode: "allow-all",
  });
  const { sessionId } = ((await created.json()) as { session: { sessionId: string } }).session;
  return {
    app,
    client,
    provider,
    sessionId,
    /** Sends a message and waits until the model has been asked and stays silent. */
    async ask(words: string) {
      const res = await client.post(`/api/sessions/${sessionId}/tasks`, {
        input: [{ type: "text", text: words }],
      });
      expect(res.status, await res.clone().text()).toBeLessThan(300);
      await expect.poll(() => held, { timeout: 10_000 }).toBeGreaterThan(0);
    },
  };
}

it("names the shutdown, in the Session and in the subagent it waited for", async () => {
  const s = await scenario();
  let app = s.app;
  try {
    await s.ask("LAUNCH");
    app = await restartTestApp(app);
    const { traceService, sessionsRepo } = app.deps;
    const [child] = await traceService.ownedSubagents(sessionsRepo.findById(s.sessionId)!);
    expect(abortCodes(await traceService.readMessages(project, agent, s.sessionId))).toEqual([
      "server_shutdown",
    ]);
    expect(abortCodes(await traceService.readMessages(project, agent, child!.sessionId))).toEqual([
      "server_shutdown",
    ]);
  } finally {
    await app.cleanup();
    await s.provider.close();
  }
}, 45_000);

it("says the person stopped it when they did", async () => {
  const s = await scenario();
  try {
    await s.ask("HOLD");
    expect((await s.client.post(`/api/sessions/${s.sessionId}/abort`, {})).status).toBe(202);
    await expect
      .poll(
        async () =>
          abortCodes(await s.app.deps.traceService.readMessages(project, agent, s.sessionId)),
        { timeout: 10_000 },
      )
      .toEqual(["user_abort"]);
  } finally {
    await s.app.cleanup();
    await s.provider.close();
  }
}, 45_000);
