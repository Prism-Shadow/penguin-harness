/**
 * Experiment-engine run boundaries:
 * - POST /experiments rejects runs_per_case outside 2..50, both for an explicit body value and for
 *   a Benchmark manifest default above the cap.
 * - propose treats only a skill_not_found pull failure as an absent baseline; every other pull
 *   failure fails the stage and the run with its original error code.
 */
import { RsiError } from "@prismshadow/rsi-protocol";
import type { Hono } from "hono";
import { describe, expect, it } from "vitest";
import type { AdapterClient } from "../src/client/adapter-client.js";
import { admin, NOW, openStack } from "./helpers.js";

function bearer(token: string, json = false): Record<string, string> {
  return {
    authorization: `Bearer ${token}`,
    ...(json ? { "content-type": "application/json" } : {}),
  };
}

async function readSse(
  res: Response,
): Promise<Array<{ id: string; event: string; data: Record<string, unknown> }>> {
  const text = await res.text();
  const events: Array<{ id: string; event: string; data: Record<string, unknown> }> = [];
  for (const block of text.split("\n\n")) {
    const trimmed = block.trim();
    if (trimmed === "") continue;
    let id = "";
    let event = "";
    let data = "{}";
    for (const line of trimmed.split("\n")) {
      if (line.startsWith("id:")) id = line.slice(3).trim();
      else if (line.startsWith("event:")) event = line.slice(6).trim();
      else if (line.startsWith("data:")) data = line.slice(5).trim();
    }
    events.push({ id, event, data: JSON.parse(data) as Record<string, unknown> });
  }
  return events;
}

async function bootstrap(
  app: Hono,
  opts: {
    sourceId: string;
    benchmarkId: string;
    benchmarkRuns?: number;
    connectionModes?: string[];
    endpointUrl?: string;
  },
): Promise<{ token: string }> {
  const sourceRes = await admin(app, "/admin/v1/sources", {
    method: "POST",
    body: JSON.stringify({
      source_id: opts.sourceId,
      project_id: "p1",
      harness_type: "codex",
      access_level: "white_box",
      connection_modes: opts.connectionModes ?? ["push"],
      ...(opts.endpointUrl !== undefined ? { endpoint_url: opts.endpointUrl } : {}),
    }),
  });
  expect(sourceRes.status).toBe(201);

  const tokenRes = await admin(app, "/admin/v1/console-tokens", {
    method: "POST",
    body: JSON.stringify({ project_id: "p1", name: `${opts.sourceId}-console` }),
  });
  expect(tokenRes.status).toBe(201);
  const token = ((await tokenRes.json()) as { secret: string }).secret;

  const importRes = await app.request("/console/v1/benchmarks/import", {
    method: "POST",
    headers: bearer(token, true),
    body: JSON.stringify({
      format: "official",
      benchmark_id: opts.benchmarkId,
      files: [
        {
          rel_path: "benchmark_config.toml",
          content: `id = "${opts.benchmarkId}"\ntitle = "Boundary Bench"\nstatus = "published"\nruns = ${opts.benchmarkRuns ?? 2}\n`,
        },
        { rel_path: "CASE-001-a/statement/README.md", content: "Task A\n" },
        { rel_path: "CASE-001-a/rubric/README.md", content: "100 pts: A\n" },
        { rel_path: "CASE-002-b/statement/README.md", content: "Task B\n" },
        { rel_path: "CASE-002-b/rubric/README.md", content: "100 pts: B\n" },
      ],
    }),
  });
  expect(importRes.status).toBe(201);
  return { token };
}

function createExperiment(
  app: Hono,
  token: string,
  body: Record<string, unknown>,
): Promise<Response> {
  return Promise.resolve(
    app.request("/console/v1/experiments", {
      method: "POST",
      headers: bearer(token, true),
      body: JSON.stringify(body),
    }),
  );
}

async function startAutoRun(app: Hono, token: string, expId: string): Promise<string> {
  const runRes = await app.request(`/console/v1/experiments/${expId}/rounds/1/stages/auto/run`, {
    method: "POST",
    headers: bearer(token),
  });
  expect(runRes.status).toBe(202);
  return ((await runRes.json()) as { run_id: string }).run_id;
}

const RUNS_PER_CASE_ERROR = {
  error: {
    code: "invalid_request",
    message: "runs_per_case must be an integer from 2 to 50.",
  },
};

describe("experiment run boundaries", () => {
  it("rejects an explicit runs_per_case above 50", async () => {
    const stack = await openStack(() => NOW);
    try {
      const { token } = await bootstrap(stack.app, {
        sourceId: "src-cap",
        benchmarkId: "bench-cap",
      });
      const res = await createExperiment(stack.app, token, {
        source_id: "src-cap",
        benchmark_id: "bench-cap",
        skill_name: "cap-helper",
        runs_per_case: 51,
      });
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual(RUNS_PER_CASE_ERROR);
      expect(stack.repo.listExperiments({ projectId: "p1" })).toHaveLength(0);
    } finally {
      await stack.close();
    }
  });

  it("rejects a benchmark manifest default runs above 50 when the body omits runs_per_case", async () => {
    const stack = await openStack(() => NOW);
    try {
      const { token } = await bootstrap(stack.app, {
        sourceId: "src-manifest-cap",
        benchmarkId: "bench-manifest-cap",
        benchmarkRuns: 51,
      });
      const res = await createExperiment(stack.app, token, {
        source_id: "src-manifest-cap",
        benchmark_id: "bench-manifest-cap",
        skill_name: "manifest-cap-helper",
      });
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual(RUNS_PER_CASE_ERROR);
      expect(stack.repo.listExperiments({ projectId: "p1" })).toHaveLength(0);
    } finally {
      await stack.close();
    }
  });

  it("fails the propose stage and run when the baseline pull fails with source_unavailable", async () => {
    const adapterClient = {
      async pullSkills() {
        throw new RsiError("source_unavailable", "adapter unreachable", { phase: "skills" });
      },
    } as unknown as AdapterClient;
    const stack = await openStack(() => NOW, { adapterClient });
    try {
      const { token } = await bootstrap(stack.app, {
        sourceId: "src-pull-down",
        benchmarkId: "bench-pull-down",
        connectionModes: ["push", "pull"],
        endpointUrl: "https://adapter.example.invalid",
      });
      const expRes = await createExperiment(stack.app, token, {
        source_id: "src-pull-down",
        benchmark_id: "bench-pull-down",
        skill_name: "pull-down-helper",
        runs_per_case: 2,
      });
      expect(expRes.status).toBe(201);
      const expId = ((await expRes.json()) as { experiment: { exp_id: string } }).experiment.exp_id;

      const runId = await startAutoRun(stack.app, token, expId);
      const events = await readSse(
        await stack.app.request(`/console/v1/runs/${runId}/events`, { headers: bearer(token) }),
      );
      expect(events.at(-1)?.event).toBe("run.failed");
      expect(events.at(-1)?.data).toMatchObject({ code: "source_unavailable" });

      const [run] = stack.repo.listExperimentRuns(expId);
      expect(run?.status).toBe("failed");
      expect(run?.error).toMatchObject({ code: "source_unavailable" });

      const ovRes = await stack.app.request(`/console/v1/experiments/${expId}`, {
        headers: bearer(token),
      });
      const ovJson = (await ovRes.json()) as {
        experiment: {
          rounds: Array<{ stages: Record<string, { status: string }> }>;
        };
      };
      expect(ovJson.experiment.rounds[0]?.stages.propose).toMatchObject({ status: "failed" });
    } finally {
      await stack.close();
    }
  });

  it("treats skill_not_found on the baseline pull as an absent baseline", async () => {
    // The adapter pull contract may report a missing skill with skill_not_found; this repo's
    // closed RsiErrorCode union has no such entry, so synthesize the instance the engine sees.
    const pullError = new RsiError("source_unavailable", "skill not found", { phase: "skills" });
    (pullError as unknown as { code: string }).code = "skill_not_found";
    const adapterClient = {
      async pullSkills() {
        throw pullError;
      },
    } as unknown as AdapterClient;
    const stack = await openStack(() => NOW, { adapterClient });
    try {
      const { token } = await bootstrap(stack.app, {
        sourceId: "src-skill-absent",
        benchmarkId: "bench-skill-absent",
        connectionModes: ["push", "pull"],
        endpointUrl: "https://adapter.example.invalid",
      });
      const expRes = await createExperiment(stack.app, token, {
        source_id: "src-skill-absent",
        benchmark_id: "bench-skill-absent",
        skill_name: "absent-helper",
        runs_per_case: 2,
      });
      expect(expRes.status).toBe(201);
      const expId = ((await expRes.json()) as { experiment: { exp_id: string } }).experiment.exp_id;

      const runId = await startAutoRun(stack.app, token, expId);
      const events = await readSse(
        await stack.app.request(`/console/v1/runs/${runId}/events`, { headers: bearer(token) }),
      );
      expect(events.at(-1)?.event).toBe("run.completed");

      const bundleRes = await stack.app.request(
        `/console/v1/experiments/${expId}/rounds/1/proof-bundle`,
        { method: "POST", headers: bearer(token) },
      );
      expect(bundleRes.status).toBe(200);
      expect(await bundleRes.json()).toMatchObject({
        base_hashes: { "absent-helper": "absent" },
      });
    } finally {
      await stack.close();
    }
  });
});
