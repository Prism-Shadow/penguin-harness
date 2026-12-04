/**
 * The eval HTTP surface.
 *
 * - A synchronous `POST /v1/eval/run` answers 200 with the result.
 * - An asynchronous one answers 202 with `{ job_id, state: "queued" }`.
 * - `GET /v1/eval/jobs/:job_id` returns the stored job; an unknown id is 404 `job_not_found`.
 * - A body over the 32 MiB eval cap is refused 413 `payload_too_large`.
 * - Without the eval capability both answer 501 after the token check.
 */
import { describe, expect, it } from "vitest";
import {
  RsiError,
  type EvalJob,
  type EvalJobAccepted,
  type EvalRunResult,
  type HarnessCapabilities,
} from "@prismshadow/rsi-protocol";
import { FULL_VISIBILITY } from "../src/config.js";
import { openAdapterDatabase } from "../src/db.js";
import type { HarnessDriver } from "../src/drivers/types.js";
import { createAdapterApp } from "../src/http/app.js";
import { controlCredential } from "../src/http/gate.js";

const TOKEN = "token-eval";
const RESULT: EvalRunResult = {
  status: "completed",
  session_id: "thr_1",
  duration_ms: 12,
  artifacts: [{ rel_path: "out.txt", bytes: 4, sha256: "sha256:00" }],
  candidate_hashes: {},
};
const JOB: EvalJob = {
  job_id: "job-1",
  state: "completed",
  created_at: "2026-12-02T10:00:00.000Z",
  updated_at: "2026-12-02T10:00:01.000Z",
  result: RESULT,
};

function capabilities(evalRun: boolean): HarnessCapabilities {
  return {
    traces: { list: true, pull: true, push: true, source_replay: false },
    skills: {
      pull: true,
      push: true,
      rollback: true,
      needs_manual_approval: false,
      scopes: [],
      writable: true,
    },
    hooks: { install: false, events: [] },
    eval: { run: evalRun },
  };
}

function makeApp(evalRun: boolean) {
  const driver: HarnessDriver = {
    harnessType: "codex",
    capabilities: () => capabilities(evalRun),
    async listTraces() {
      return { sessions: [], page: 1, page_size: 200, has_more: false };
    },
    async pullTrace() {
      throw new RsiError("session_not_found", "none", { phase: "pull_traces" });
    },
    async resolveSkillsDir() {
      return "/tmp/skills";
    },
    async evalRun(body): Promise<EvalRunResult | EvalJobAccepted> {
      const request = body as { async?: boolean };
      return request.async === true ? { job_id: "job-1", state: "queued" } : RESULT;
    },
    async evalJob(jobId): Promise<EvalJob> {
      if (jobId !== "job-1") {
        throw new RsiError("job_not_found", "No such job.", { phase: "eval" });
      }
      return JOB;
    },
  };
  return createAdapterApp({
    driver,
    engine: {
      async pull() {
        throw new Error("unused");
      },
      async push() {
        throw new Error("unused");
      },
      async rollback() {
        throw new Error("unused");
      },
      async reconcile() {
        return { completed: [], aborted: [], failed: [] };
      },
    },
    db: openAdapterDatabase(":memory:"),
    sourceId: "src",
    connectionModes: ["push", "pull"],
    accessLevel: "white_box",
    defaultVisibility: FULL_VISIBILITY,
    tokens: [controlCredential(TOKEN, ["eval:run"])],
  });
}

async function post(app: ReturnType<typeof makeApp>, body: string | Uint8Array): Promise<Response> {
  return await app.request("/v1/eval/run", {
    method: "POST",
    headers: { authorization: `Bearer ${TOKEN}`, "content-type": "application/json" },
    body,
  });
}

async function get(app: ReturnType<typeof makeApp>, route: string): Promise<Response> {
  return await app.request(route, {
    method: "GET",
    headers: { authorization: `Bearer ${TOKEN}` },
  });
}

describe("eval HTTP surface", () => {
  it("returns a synchronous result with 200", async () => {
    const response = await post(makeApp(true), '{"case_id":"c","prompt":"p"}');
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ status: "completed", session_id: "thr_1" });
  });

  it("accepts an asynchronous run with 202 and the job id", async () => {
    const response = await post(makeApp(true), '{"case_id":"c","prompt":"p","async":true}');
    expect(response.status).toBe(202);
    expect(await response.json()).toEqual({ job_id: "job-1", state: "queued" });
  });

  it("serves a job and 404s an unknown one", async () => {
    const app = makeApp(true);
    const found = await get(app, "/v1/eval/jobs/job-1");
    expect(found.status).toBe(200);
    expect(await found.json()).toMatchObject({ job_id: "job-1", state: "completed" });

    const missing = await get(app, "/v1/eval/jobs/job-x");
    expect(missing.status).toBe(404);
    expect(((await missing.json()) as { error: { code: string } }).error.code).toBe(
      "job_not_found",
    );
  });

  it("rejects a body over the 32 MiB eval limit with 413 payload_too_large", async () => {
    const response = await post(makeApp(true), Buffer.alloc(32 * 1024 * 1024 + 1, 0x78));
    expect(response.status).toBe(413);
    const body = (await response.json()) as { error: { code: string; phase: string } };
    expect(body.error.code).toBe("payload_too_large");
    expect(body.error.phase).toBe("eval");
  }, 30_000);

  it("answers 501 when the capability is off", async () => {
    const app = makeApp(false);
    const submitted = await post(app, '{"case_id":"c","prompt":"p"}');
    expect(submitted.status).toBe(501);
    const queried = await get(app, "/v1/eval/jobs/job-1");
    expect(queried.status).toBe(501);
  });
});
