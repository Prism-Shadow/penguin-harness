/**
 * Finding the trace for a run: a host-side mapping from an evaluation's cells to Sessions.
 *
 * The primitives never copy a Trace into the evaluation record. The rollout port drives the
 * real Session, so it knows the session_id; the host records which (case, run) cell produced
 * which Session, and the caller resolves a cell back to its trace through that mapping.
 *
 * The mapping is created fresh for each evaluate call (one tracedRollout() per call), so
 * repeated or concurrent evaluations of the same candidate never cross-number: each call
 * owns its own (case_id, run_index) -> session_id map. A failed run that already opened a
 * Session stays resolvable, because the rollout records the mapping before the judge runs.
 *
 * Run after building the package:
 *   pnpm --filter @prismshadow/rsi build
 *   node packages/rsi/examples/trace-mapping.mjs
 */
import assert from "node:assert/strict";
import { CandidateTree, evaluate } from "../dist/index.js";

const benchmark = {
  id: "synthetic-report",
  status: "published",
  cases: [
    { id: "CASE-001", prompt: "Write the alpha report." },
    { id: "CASE-002", prompt: "Write the beta report." },
  ],
};

/** A stand-in for the host's Session + Trace store: unique ids, append-only messages. */
function fakeHost() {
  let next = 0;
  const traces = new Map();
  return {
    createSession() {
      const id = `session-${++next}`;
      traces.set(id, []);
      return id;
    },
    append(id, message) {
      traces.get(id).push(message);
    },
    read(id) {
      return traces.get(id) ?? null;
    },
  };
}

/**
 * One rollout port plus its own session map. Call this once per evaluate() so each
 * evaluation numbers its cells independently. The key is the cell's coordinate.
 */
function tracedRollout(host) {
  const sessions = new Map();
  const rollout = {
    async run(input) {
      const sessionId = host.createSession();
      // Record the mapping before anything can fail: a later judge error still leaves
      // this cell resolvable to the Session that ran it.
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

/** The caller's resolution: a record's cell coordinate -> its Session -> its trace. */
function traceFor(host, sessions, caseId, runIndex) {
  const sessionId = sessions.get(`${caseId}#${runIndex}`) ?? null;
  return { sessionId, trace: sessionId ? host.read(sessionId) : null };
}

const evaluator = {
  async judge(input) {
    const good = input.case_id === "CASE-001" ? "RSI-GOOD-A" : "RSI-GOOD-B";
    return { score: input.output.includes(good) ? 100 : input.output.includes("RSI-OK") ? 50 : 0 };
  },
};

const host = fakeHost();
const tree = new CandidateTree({ "AGENTS.md": "RSI-OK" });

// 1. A complete two-case, two-run matrix: every cell resolves to its own Session and trace.
const complete = tracedRollout(host);
const record = await evaluate({
  benchmark,
  candidate: tree.current(),
  rollout: complete.rollout,
  evaluator,
  runs_per_case: 2,
});
assert.equal(record.metrics.score, 50);
const seen = new Set();
for (const entry of record.per_case) {
  for (let runIndex = 0; runIndex < entry.scores.length; runIndex++) {
    const { sessionId, trace } = traceFor(host, complete.sessions, entry.case_id, runIndex);
    assert.ok(sessionId, "every cell has a Session");
    assert.ok(!seen.has(sessionId), "each cell is a distinct Session");
    seen.add(sessionId);
    assert.ok(
      trace.some((m) => m.text === benchmark.cases.find((c) => c.id === entry.case_id).prompt),
    );
    assert.ok(trace.some((m) => m.role === "assistant" && m.text === "RSI-OK"));
  }
}
// The record carries no trace and no session id — the mapping lives with the host.
assert.ok(!JSON.stringify(record).includes("session-"));
console.log(
  `complete matrix: ${seen.size} cells -> ${seen.size} distinct Sessions, traces readable`,
);

// 2. A judge that throws after the Session was created: the failed cell still resolves.
const failing = tracedRollout(host);
const voidRecord = await evaluate({
  benchmark,
  candidate: tree.current(),
  rollout: failing.rollout,
  evaluator: {
    async judge() {
      throw new Error("judge exploded: RSI-DIAG-SECRET");
    },
  },
  runs_per_case: 2,
});
assert.equal(voidRecord.metrics, null);
assert.equal(voidRecord.failed_runs.length, 4);
for (const failed of voidRecord.failed_runs) {
  const { sessionId, trace } = traceFor(host, failing.sessions, failed.case_id, failed.run_index);
  assert.ok(sessionId, "a failed run with a created Session stays resolvable");
  assert.ok(trace && trace.length > 0, "its trace is still readable from the host");
  // The raw diagnostic stays in the record for the host; it is not in the trace mapping.
  assert.ok(failed.reason.includes("RSI-DIAG-SECRET"));
}
console.log(
  `void matrix: ${voidRecord.failed_runs.length} failed cells still resolve to their Sessions`,
);

// 3. Concurrent and repeated evaluations keep their own numbering (fresh map per call).
const left = tracedRollout(host);
const right = tracedRollout(host);
const [leftRecord, rightRecord] = await Promise.all([
  evaluate({
    benchmark,
    candidate: tree.current(),
    rollout: left.rollout,
    evaluator,
    runs_per_case: 2,
  }),
  evaluate({
    benchmark,
    candidate: tree.current(),
    rollout: right.rollout,
    evaluator,
    runs_per_case: 2,
  }),
]);
const leftIds = new Set(left.sessions.values());
const rightIds = new Set(right.sessions.values());
assert.equal(leftIds.size, 4);
assert.equal(rightIds.size, 4);
for (const id of leftIds) assert.ok(!rightIds.has(id), "concurrent calls never share a Session");
assert.equal(leftRecord.evaluation_id, rightRecord.evaluation_id, "same candidate, same metrics");
// A duplicate evaluation of the same candidate gets a third, independent mapping.
const again = tracedRollout(host);
await evaluate({
  benchmark,
  candidate: tree.current(),
  rollout: again.rollout,
  evaluator,
  runs_per_case: 2,
});
for (const id of again.sessions.values()) {
  assert.ok(
    !leftIds.has(id) && !rightIds.has(id),
    "a repeated call never reuses another call's Session",
  );
}
console.log("concurrent + duplicate evaluations: three independent mappings, no cross-numbering");
