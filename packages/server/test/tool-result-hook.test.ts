/**
 * A `tool_result` hook end to end: a hook package written by hand, a real Session on a loopback
 * model, a real command. The script is the one the docs show (Agent Loop, "Tool-result hooks").
 *
 * - The model reads the hook's text; the Trace keeps the tool's own beside it.
 * - A Session resumed from that Trace sends the model the same bytes, without running the hook.
 */
import fs from "node:fs/promises";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  createAgent,
  hooksDir,
  saveProjectConfig,
  tracesDir,
  userText,
} from "@prismshadow/penguin-core";
import type { Session } from "@prismshadow/penguin-core";
import { makeTempRoot } from "./helpers.js";
import { MOCK_MODEL_ID, requestText, startMockLLM } from "./live-session.js";
import type { MockLLM } from "./live-session.js";

const P = "test_project";
const A = "test_agent";
const DOCS = new URL("../../docs/content/agent-loop.en.md", import.meta.url);

/** The example package's script, as the docs print it. */
async function docsScript(): Promise<string> {
  const page = await fs.readFile(DOCS, "utf8");
  return /```js\n(\/\/ trim-tests\.mjs[\s\S]*?)```/.exec(page)![1]!;
}

describe("a tool_result hook", () => {
  let root: string;
  let mock: MockLLM;
  beforeEach(async () => {
    root = await makeTempRoot();
    mock = await startMockLLM((n) =>
      n === 1
        ? { toolUse: { id: "call_1", name: "exec_command", input: { cmd: "node test.mjs" } } }
        : "One test fails.",
    );
  });
  afterEach(async () => {
    await mock.close();
    await fs.rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  });

  async function say(session: Session, text: string): Promise<void> {
    for await (const _ of session.run([userText(text)], { approve: async () => "allow" })) {
      // Only what the model is sent and what the Trace holds matter here.
    }
  }

  it("trims what the model reads, keeps the original in the Trace, and resumes on the same bytes", async () => {
    const model = { provider: "custom", model_id: MOCK_MODEL_ID };
    await saveProjectConfig(root, P, {
      default_model: model,
      models: [{ ...model, context_window: 200000, api_key: "fixture", base_url: mock.url }],
    });
    const agent = await createAgent({ root, projectId: P, agentId: A });
    const hook = path.join(hooksDir(root, P, A), "trim-tests");
    await fs.mkdir(hook, { recursive: true });
    await fs.writeFile(
      path.join(hook, "hooks.json"),
      JSON.stringify({ tool_result: [{ command: "trim-tests.mjs", timeout: 30 }] }),
    );
    await fs.writeFile(path.join(hook, "trim-tests.mjs"), await docsScript());
    const workspace = path.join(root, "workspace");
    await fs.mkdir(workspace);
    await fs.writeFile(
      path.join(workspace, "test.mjs"),
      'for (let i = 0; i < 40; i++) console.log("ok " + i + " - passes");\n' +
        'console.log("not ok 40 - adds up");\nconsole.log("# fail 1");\n',
    );

    const session = await agent.createSession({ workspaceDir: workspace });
    await say(session, "Run the tests.");
    const sent = mock.requests[1]!.messages!;
    expect(requestText({ messages: sent })).toContain("not ok 40 - adds up");
    expect(requestText({ messages: sent })).not.toContain("ok 7 - passes");
    session.dispose();

    const files = await fs.readdir(tracesDir(root, P, A), { recursive: true });
    const trace = files.find((f) => f.endsWith(".jsonl"))!;
    const records = (await fs.readFile(path.join(tracesDir(root, P, A), trace), "utf8"))
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line).payload);
    const kept = records.find((p) => p.type === "tool_call_output");
    expect(kept.output).toContain("ok 7 - passes");
    const event = records.find((p) => p.type === "hook");
    expect(event).toMatchObject({ hook: "tool_result", name: "trim-tests" });
    expect(event.output.result).toContain("not ok 40 - adds up");

    // Gone from disk: were it run again on resume, the text could not be the same.
    await fs.rm(hook, { recursive: true });
    const resumed = await agent.resumeSession({ sessionId: session.sessionId });
    await say(resumed, "Fix it.");
    resumed.dispose();
    expect(JSON.stringify(mock.requests[2]!.messages!.slice(0, 2))).toBe(
      JSON.stringify(sent.slice(0, 2)),
    );
    const resultOf = (messages: unknown[]) =>
      (messages as Array<{ content: Array<{ type: string; content?: unknown }> }>)
        .flatMap((m) => (Array.isArray(m.content) ? m.content : []))
        .find((block) => block.type === "tool_result")?.content;
    expect(resultOf(sent)).toBeDefined();
    expect(resultOf(mock.requests[2]!.messages!)).toEqual(resultOf(sent));
  });
});
