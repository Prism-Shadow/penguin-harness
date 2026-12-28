/**
 * A stop hook that wanted to be asked again is asked although the server went down in between, and
 * the subagents of the Task it opens work in the folder it names. The real app, a real Session, a
 * hook package on disk and a loopback model.
 *
 * - Given a hook that asked for a later time, when the server restarts, that time passes and
 *   somebody opens the Session, then the hook is asked, its `continue` runs as a Task, and the
 *   subagent started there has the named folder of the scratchpad as its Workspace.
 */
import { sessionScratchpadDir } from "@prismshadow/penguin-core";
import type { AmspRecord } from "@prismshadow/penguin-core";
import fs from "node:fs/promises";
import path from "node:path";
import { expect, it } from "vitest";
import { apiClient, createTestApp, loginAdmin, restartTestApp } from "./helpers.js";
import { MOCK_MODEL_ID, startMockLLM } from "./live-session.js";

const project = "default_project";
const agent = "default_agent";
const titles = { maybeGenerate: () => {} };

/** Asks for a minute's time; asked again, it makes a folder and has a subagent started there. */
const FLOW = `
import fs from "node:fs";
import path from "node:path";
let raw = "";
process.stdin.on("data", (chunk) => (raw += chunk));
process.stdin.on("end", () => {
  const { wake, session_id } = JSON.parse(raw);
  const agentDir = path.resolve(import.meta.dirname, "../../..");
  const dir = path.join(agentDir, "scratchpad", session_id, "folder");
  if (!wake) {
    if (!fs.existsSync(dir)) process.stdout.write(JSON.stringify({ wake_after_s: 60 }));
    return;
  }
  fs.mkdirSync(dir, { recursive: true });
  const answer = { decision: "continue", input: "Start the subagent.", subagent_workspace: dir };
  process.stdout.write(JSON.stringify(answer));
});
`;

const texts = (records: readonly AmspRecord[]) =>
  records.map((r) => (r.payload as { text?: string }).text).filter(Boolean);

it("goes on after a restart, once somebody opens the Session", async () => {
  const mock = await startMockLLM((n) =>
    n === 2
      ? {
          toolUse: {
            id: "toolu_sub",
            name: "run_subagent",
            input: { description: "Look", prompt: "Look around" },
          },
        }
      : `reply ${n}`,
  );
  let t = await createTestApp({ durableDatabase: true, titles });
  try {
    let client = apiClient(t.app, (await loginAdmin(t.app)).cookie);
    const model = { provider: "custom", modelId: MOCK_MODEL_ID };
    const models = await client.put(`/api/projects/${project}/models`, {
      defaultModel: model,
      models: [{ ...model, apiKey: "sk-mock", baseUrl: mock.url, contextWindow: 200_000 }],
    });
    expect(models.status, await models.text()).toBe(200);
    const agentDir = path.dirname(
      path.dirname(sessionScratchpadDir(t.root, project, agent, "any")),
    );
    // The package is written by hand, and what runs is the folder: no consent asked.
    const consent = `/api/projects/${project}/agents/${agent}/hook-consent`;
    expect((await client.put(consent, { guarded: false })).status).toBe(200);
    const hook = path.join(agentDir, "agent_state", "hooks", "flow");
    await fs.mkdir(hook, { recursive: true });
    await fs.writeFile(path.join(hook, "flow.mjs"), FLOW);
    await fs.writeFile(
      path.join(hook, "hooks.json"),
      JSON.stringify({ stop: [{ command: "flow.mjs" }] }),
    );
    const created = await client.post(`/api/projects/${project}/agents/${agent}/sessions`, {
      approvalMode: "allow-all",
    });
    const { sessionId } = ((await created.json()) as { session: { sessionId: string } }).session;
    const read = (id: string) => t.deps.traceService.readMessages(project, agent, id);
    await client.post(`/api/sessions/${sessionId}/tasks`, {
      input: [{ type: "text", text: "Hello" }],
    });
    await expect
      .poll(async () => texts(await read(sessionId)), { timeout: 10_000 })
      .toContain("reply 1");
    await expect.poll(() => t.deps.manager.statusOf(sessionId)).toBe("idle");

    // The server goes down; the hook's time passes meanwhile.
    const wish = path.join(
      sessionScratchpadDir(t.root, project, agent, sessionId),
      "hook-wake.json",
    );
    const { hooks } = JSON.parse(await fs.readFile(wish, "utf8")) as { hooks: object };
    const past = Object.fromEntries(Object.keys(hooks).map((name) => [name, "2026-01-01T00:00Z"]));
    t = await restartTestApp(t, { titles });
    await fs.writeFile(wish, JSON.stringify({ hooks: past, in_a_row: 0 }));
    client = apiClient(t.app, (await loginAdmin(t.app)).cookie);
    expect(texts(await read(sessionId))).not.toContain("Start the subagent.");

    const stream = await client.get(`/api/sessions/${sessionId}/stream`);
    try {
      await expect
        .poll(async () => texts(await read(sessionId)), { timeout: 10_000 })
        .toEqual(expect.arrayContaining(["Start the subagent.", "reply 4"]));
    } finally {
      await stream.body?.cancel();
    }
    const [child] = await t.deps.traceService.ownedSubagents(
      t.deps.sessionsRepo.findById(sessionId)!,
    );
    const meta = (await read(child!.sessionId)).find((r) => r.type === "session_meta");
    expect((meta!.payload as { workspace: string }).workspace).toBe(
      await fs.realpath(path.join(path.dirname(wish), "folder")),
    );
  } finally {
    await t.deps.manager.shutdown();
    await t.cleanup();
    await mock.close();
  }
}, 40_000);
