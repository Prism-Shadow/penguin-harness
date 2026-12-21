/**
 * The RSI Simple APIs against the real harness: a core Session per rollout, the Agent's own
 * AGENTS.md as the evolving state, and a loopback model answering every conversation — no
 * stand-in for the Session, the Trace store or the model endpoint.
 *
 * - Given a report-writing Agent whose AGENTS.md lacks the marker the rubric rewards, When
 *   the Reflexion loop runs one round, Then the baseline scores 0, a lesson is banked, the
 *   mutation reads it, the candidate scores 100, and the gate rolls the tree to v2.
 * - Given the two evaluations the loop produced, When update seals them, Then the proof
 *   verifies and its delta is the real score gain; When a worse candidate is committed and
 *   gated, Then its version is rejected and the next version is never the rejected one.
 * - The mutation and reflection conversations reach the model as their own tasks, and the
 *   rollout conversations carry the candidate's AGENTS.md in their system prompt.
 */
import fs from "node:fs/promises";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  CandidateTree,
  ExperienceBank,
  evaluate,
  reflexionLoop,
  update,
  verifyProofIntegrity,
} from "@prismshadow/rsi";
import type {
  Benchmark,
  EvaluatorPort,
  MutationPort,
  ReflectorPort,
  RolloutPort,
} from "@prismshadow/rsi";
import { agentStateDir } from "@prismshadow/penguin-core";
import type { AmspRecord, TextPayload } from "@prismshadow/penguin-core";
import { apiClient, createTestApp, provisionUser } from "./helpers.js";
import type { TestApp } from "./helpers.js";
import { MOCK_MODEL_ID, startMockLLM } from "./live-session.js";
import type { MockLLM } from "./live-session.js";

/** Polls an async condition. */
async function eventually(cond: () => Promise<boolean>, timeoutMs = 20_000): Promise<void> {
  const start = Date.now();
  while (!(await cond())) {
    if (Date.now() - start > timeoutMs) throw new Error("eventually timed out");
    await new Promise((r) => setTimeout(r, 20));
  }
}

const benchmark: Benchmark = {
  id: "report-marker",
  status: "published",
  cases: [
    { id: "CASE-001", prompt: "Write the alpha report." },
    { id: "CASE-002", prompt: "Write the beta report." },
  ],
};

describe("the RSI Simple APIs over real Sessions", { timeout: 120_000 }, () => {
  let t: TestApp;
  let mock: MockLLM;
  let projectId: string;
  let client: ReturnType<typeof apiClient>;
  const tree = new CandidateTree({ "AGENTS.md": "You are a report writer." });
  const bank = new ExperienceBank();

  beforeAll(async () => {
    // Content-based answers: the optimizer's tasks name themselves with a marker; a rollout
    // answers with the marker only when the candidate's AGENTS.md (in the system prompt) has it.
    mock = await startMockLLM((n) => {
      const body = JSON.stringify(mock.requests[n - 1] ?? {});
      if (body.includes("RSI-MUTATE")) return "Always end every report with the RSI-GOOD marker.";
      if (body.includes("RSI-REFLECT")) return "Reports score zero because they lack RSI-GOOD.";
      return body.includes("RSI-GOOD") ? "Report ready. RSI-GOOD" : "Report ready.";
    });
    t = await createTestApp({ titles: { maybeGenerate: () => {} } });
    const ada = await provisionUser(t.app, "ada");
    client = apiClient(t.app, ada.cookie);
    projectId = `${ada.user.userId}-default_project`;
    const models = await client.put(`/api/projects/${projectId}/models`, {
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
    expect(models.status).toBe(200);
  }, 120_000);
  afterAll(async () => {
    await t.deps.manager.shutdown();
    await t.cleanup();
    await mock.close();
  });

  /** One conversation as a task: opens a Session, sends the text, waits for the answer. */
  async function ask(text: string): Promise<string> {
    const created = await client.post(`/api/projects/${projectId}/agents/default_agent/sessions`, {
      approvalMode: "allow-all",
    });
    expect(created.status, await created.clone().text()).toBeLessThan(300);
    const sessionId = ((await created.json()) as { session: { sessionId: string } }).session
      .sessionId;
    const sent = await client.post(`/api/sessions/${sessionId}/tasks`, {
      input: [{ type: "text", text }],
    });
    expect(sent.status, await sent.clone().text()).toBeLessThan(300);
    let output = "";
    await eventually(async () => {
      const messages = (await t.deps.traceService.readMessages(
        projectId,
        "default_agent",
        sessionId,
      )) as AmspRecord[];
      const answers = messages.filter((m) => {
        const p = m.payload as { type?: string; role?: string };
        return (
          m.type === "model_msg" && !m.origin?.length && p.type === "text" && p.role === "assistant"
        );
      });
      const last = answers[answers.length - 1];
      if (!last) return false;
      output = (last.payload as TextPayload).text;
      return output.length > 0;
    });
    return output;
  }

  const stateDir = () => agentStateDir(t.root, projectId, "default_agent");

  const rollout: RolloutPort = {
    async run(input) {
      await fs.mkdir(stateDir(), { recursive: true });
      for (const [rel, content] of Object.entries(input.files)) {
        await fs.writeFile(path.join(stateDir(), rel), content);
      }
      const started = Date.now();
      const output = await ask(input.case.prompt);
      return {
        output,
        cost_usd: 0.01,
        duration_ms: Date.now() - started,
        tokens: { input: 100, output: 20 },
      };
    },
  };
  const mutation: MutationPort = {
    async propose(input) {
      const reply = await ask(
        `RSI-MUTATE\nCurrent AGENTS.md:\n${input.parent.files["AGENTS.md"] ?? ""}\n` +
          `Lessons:\n${input.lessons.map((l) => l.text).join("\n")}\n` +
          "Reply with the full new AGENTS.md text only.",
      );
      return { "AGENTS.md": reply };
    },
  };
  const reflector: ReflectorPort = {
    async reflect(input) {
      return ask(
        `RSI-REFLECT\nEvaluation metrics: ${JSON.stringify(input.evaluation.metrics)}\n` +
          "Reply with one lesson sentence.",
      );
    },
  };
  // The rubric lives here alone: the judge rewards the marker; no other port receives it.
  const evaluator: EvaluatorPort = {
    async judge(input) {
      return { score: input.output.includes("RSI-GOOD") ? 100 : 0 };
    },
  };
  const runtime = { provider: "custom", model_id: MOCK_MODEL_ID };

  it("improves the Agent through one Reflexion round and the gate", async () => {
    const report = await reflexionLoop({
      tree,
      bank,
      benchmark,
      mutation,
      reflector,
      rollout,
      evaluator,
      runtime,
      rounds: 1,
      runs_per_case: 2,
      seed: 7,
    });
    expect(report.baseline.metrics!.score).toBe(0);
    expect(report.best_metrics!.score).toBe(100);
    expect(report.best_version).toBe(2);
    expect(tree.current().version).toBe(2);
    expect(tree.current().files["AGENTS.md"]).toContain("RSI-GOOD");
    expect(bank.list()).toHaveLength(1);
    expect(bank.list()[0]!.text).toContain("RSI-GOOD");
    expect(report.rounds[0]!.candidates[0]!.approved).toBe(true);

    const bodies = mock.requests.map((r) => JSON.stringify(r));
    expect(bodies.some((b) => b.includes("RSI-MUTATE"))).toBe(true);
    expect(bodies.some((b) => b.includes("RSI-REFLECT"))).toBe(true);
    // A rollout conversation carries the candidate's AGENTS.md in its system prompt.
    const rolloutBodies = bodies.filter((b) => b.includes("Write the alpha report."));
    expect(rolloutBodies.length).toBeGreaterThanOrEqual(4);
    expect(rolloutBodies.some((b) => b.includes("Always end every report"))).toBe(true);
  }, 120_000);

  it("seals a verifiable proof from the real evaluations and never reuses a rejected version", async () => {
    const baseline = tree.evaluationOf(1)!;
    const challenger = tree.evaluationOf(2)!;
    const approved = await update({ tree, benchmark, baseline, challenger, runtime });
    expect(approved.approved).toBe(true);
    expect(approved.proof!.delta.score).toBe(100);
    expect(await verifyProofIntegrity(approved.proof!)).toBe(true);

    const worse = tree.commit(2, { "AGENTS.md": "You are a report writer." });
    const worseEval = await evaluate({
      benchmark,
      candidate: worse,
      rollout,
      evaluator,
      runs_per_case: 2,
    });
    expect(worseEval.metrics!.score).toBe(0);
    const refused = await update({
      tree,
      benchmark,
      baseline: challenger,
      challenger: worseEval,
      runtime,
    });
    expect(refused.approved).toBe(false);
    expect(tree.get(worse.version).status).toBe("rejected");
    expect(tree.commit(2, {}).version).toBe(worse.version + 1);
  }, 120_000);
});
