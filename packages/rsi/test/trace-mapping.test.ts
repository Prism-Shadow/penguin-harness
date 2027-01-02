/**
 * The host-side trace mapping: resolving an evaluation's cells back to their Sessions.
 *
 * - Given a two-case, two-run matrix, When the caller resolves each cell through the host's
 *   per-evaluate mapping, Then every cell names a distinct Session whose trace carries that
 *   case's prompt and output, and the record itself copies no trace or session id.
 * - Given a judge that throws after the rollout opened a Session, When the matrix voids, Then
 *   each failed cell still resolves to its Session and the host can still read its trace.
 * - Given concurrent and repeated evaluations of one candidate, When each call builds its own
 *   mapping, Then the Session sets are disjoint and no call reads another call's numbering.
 */
import { describe, expect, it } from "vitest";
import { CandidateTree, evaluate } from "../src/index.js";
import type { EvaluatorPort, RolloutPort } from "../src/index.js";
import { syntheticBenchmark, syntheticEvaluator } from "./synthetic.js";

interface HostMessage {
  role: string;
  text: string;
}

function fakeHost() {
  let next = 0;
  const traces = new Map<string, HostMessage[]>();
  return {
    createSession(): string {
      const id = `session-${++next}`;
      traces.set(id, []);
      return id;
    },
    append(id: string, message: HostMessage): void {
      traces.get(id)!.push(message);
    },
    read(id: string): HostMessage[] | null {
      return traces.get(id) ?? null;
    },
  };
}

/** One rollout port plus its own session map — built fresh for each evaluate call. */
function tracedRollout(host: ReturnType<typeof fakeHost>) {
  const sessions = new Map<string, string>();
  const rollout: RolloutPort = {
    async run(input) {
      const sessionId = host.createSession();
      sessions.set(`${input.case.id}#${input.run_index}`, sessionId);
      const output = input.files["AGENTS.md"] ?? "";
      host.append(sessionId, { role: "user", text: input.case.prompt });
      host.append(sessionId, { role: "assistant", text: output });
      return {
        output,
        cost_usd: 0.001 * output.length,
        duration_ms: 10,
        tokens: { input: 100, output: 20 },
        session_id: sessionId,
      };
    },
  };
  return { rollout, sessions };
}

const explodingEvaluator: EvaluatorPort = {
  async judge() {
    throw new Error("judge exploded: RSI-DIAG-SECRET");
  },
};

describe("the host trace mapping", () => {
  it("resolves every cell of a complete matrix to its own Session and trace", async () => {
    const host = fakeHost();
    const tree = new CandidateTree({ "AGENTS.md": "RSI-OK" });
    const { rollout, sessions } = tracedRollout(host);
    const record = await evaluate({
      benchmark: syntheticBenchmark,
      candidate: tree.current(),
      rollout,
      evaluator: syntheticEvaluator(),
      runs_per_case: 2,
    });
    expect(record.metrics!.score).toBe(50);
    const seen = new Set<string>();
    for (const entry of record.per_case) {
      const prompt = syntheticBenchmark.cases.find((c) => c.id === entry.case_id)!.prompt;
      for (let runIndex = 0; runIndex < entry.scores.length; runIndex++) {
        const sessionId = sessions.get(`${entry.case_id}#${runIndex}`)!;
        expect(sessionId).toBeTruthy();
        expect(seen.has(sessionId)).toBe(false);
        seen.add(sessionId);
        const trace = host.read(sessionId)!;
        expect(trace.some((m) => m.text === prompt)).toBe(true);
        expect(trace.some((m) => m.role === "assistant" && m.text === "RSI-OK")).toBe(true);
      }
    }
    expect(seen.size).toBe(4);
    // No trace or session id is copied into the evaluation record.
    expect(JSON.stringify(record)).not.toContain("session-");
  });

  it("keeps a failed run resolvable to the Session it opened before the judge threw", async () => {
    const host = fakeHost();
    const tree = new CandidateTree({ "AGENTS.md": "RSI-OK" });
    const { rollout, sessions } = tracedRollout(host);
    const record = await evaluate({
      benchmark: syntheticBenchmark,
      candidate: tree.current(),
      rollout,
      evaluator: explodingEvaluator,
      runs_per_case: 2,
    });
    expect(record.metrics).toBeNull();
    expect(record.failure_code).toBe("evaluation_failed");
    expect(record.failed_runs).toHaveLength(4);
    for (const failed of record.failed_runs) {
      const sessionId = sessions.get(`${failed.case_id}#${failed.run_index}`)!;
      expect(sessionId).toBeTruthy();
      const trace = host.read(sessionId);
      expect(trace).not.toBeNull();
      expect(trace!.length).toBeGreaterThan(0);
      expect(failed.reason).toContain("RSI-DIAG-SECRET");
    }
    expect(JSON.stringify(record)).not.toContain("session-");
  });

  it("gives concurrent and repeated evaluations independent, non-crossing numbering", async () => {
    const host = fakeHost();
    const tree = new CandidateTree({ "AGENTS.md": "RSI-OK" });
    const left = tracedRollout(host);
    const right = tracedRollout(host);
    const [leftRecord, rightRecord] = await Promise.all([
      evaluate({
        benchmark: syntheticBenchmark,
        candidate: tree.current(),
        rollout: left.rollout,
        evaluator: syntheticEvaluator(),
        runs_per_case: 2,
      }),
      evaluate({
        benchmark: syntheticBenchmark,
        candidate: tree.current(),
        rollout: right.rollout,
        evaluator: syntheticEvaluator(),
        runs_per_case: 2,
      }),
    ]);
    const leftIds = new Set(left.sessions.values());
    const rightIds = new Set(right.sessions.values());
    expect(leftIds.size).toBe(4);
    expect(rightIds.size).toBe(4);
    for (const id of leftIds) expect(rightIds.has(id)).toBe(false);
    expect(leftRecord.evaluation_id).toBe(rightRecord.evaluation_id);
    // Each call resolves its own cells to its own Sessions, never the other call's.
    for (const entry of leftRecord.per_case) {
      for (let runIndex = 0; runIndex < entry.scores.length; runIndex++) {
        const id = left.sessions.get(`${entry.case_id}#${runIndex}`)!;
        expect(leftIds.has(id)).toBe(true);
        expect(rightIds.has(id)).toBe(false);
      }
    }
    // A duplicate evaluation of the same candidate gets a third, independent mapping.
    const again = tracedRollout(host);
    await evaluate({
      benchmark: syntheticBenchmark,
      candidate: tree.current(),
      rollout: again.rollout,
      evaluator: syntheticEvaluator(),
      runs_per_case: 2,
    });
    for (const id of again.sessions.values()) {
      expect(leftIds.has(id)).toBe(false);
      expect(rightIds.has(id)).toBe(false);
    }
  });
});
