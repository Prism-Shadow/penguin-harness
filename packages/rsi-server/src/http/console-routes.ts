import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import {
  RsiError,
  type EvalEnvironment,
  type GatePolicy,
  type ProofRuntime,
} from "@prismshadow/rsi-protocol";
import { BenchmarkError } from "../benchmarks/format.js";
import type { BenchmarkStore } from "../benchmarks/store.js";
import type { AdapterClient } from "../client/adapter-client.js";
import { SsrfError, type SsrfPolicy } from "../client/ssrf.js";
import type { ExperimentEngine } from "../experiments/engine.js";
import { formatSseEvent, type RunEventBus, type RunEventRecord } from "../experiments/events.js";
import type { ProofKeyStore } from "../proof/key-store.js";
import type { RsiIngestService } from "../service/ingest.js";
import { parseShortStrings } from "../service/validate.js";
import type { RsiRepo } from "../store/repo.js";
import type { RsiRevisionRow, RsiSourceRow } from "../store/types.js";
import {
  assertConsoleSourceAccess,
  ConsoleError,
  requireConsoleAuth,
  type ConsoleEnv,
} from "./console-auth.js";
import {
  MAX_PAGE,
  NAME_ID_PATTERN,
  errorCodeOf,
  nameId,
  parseNonNegativeInt,
  pinView,
  readJsonObject,
  recordAudit,
  requireEnum,
  requireString,
  revisionView,
  sessionView,
  sourceIdValue,
  sourceView,
  upsertValidatedSource,
} from "./shared.js";

export interface ConsoleDeps {
  repo: RsiRepo;
  ingest: Pick<RsiIngestService, "readSessionRecords" | "deleteUnreferencedBlobs">;
  adapterClient: AdapterClient;
  benchmarks: BenchmarkStore;
  experiments: ExperimentEngine;
  proofKeys: ProofKeyStore;
  eventBus: RunEventBus;
  masterKey: Buffer;
  ssrfPolicy: SsrfPolicy;
  now: () => Date;
}

const EVAL_ENVIRONMENTS: readonly EvalEnvironment[] = ["target_harness", "platform_mirror"];
const GATE_POLICIES: readonly GatePolicy[] = ["score_strict", "pareto"];
const ROLLOUT_STAGES = ["canary", "full"] as const;
const JSON_BODY_LIMIT_BYTES = 2 * 1024 * 1024;
const limitJsonBody = bodyLimit({
  maxSize: JSON_BODY_LIMIT_BYTES,
  onError: () => {
    throw new ConsoleError(413, "payload_too_large", "The request body must not exceed 2 MiB.");
  },
});

function fail(status: number, code: string, message: string): never {
  throw new ConsoleError(status, code, message);
}

export function consoleRoutes(deps: ConsoleDeps): Hono<ConsoleEnv> {
  const app = new Hono<ConsoleEnv>();
  const { repo } = deps;
  const gateDeps = {
    findTokenByHash: (hash: string) => repo.findTokenByHash(hash),
    touchToken: (tokenId: string, at: string) => repo.touchToken(tokenId, at),
    now: deps.now,
  };

  app.onError((err, c) => {
    if (err instanceof ConsoleError || err instanceof BenchmarkError) {
      return c.json(
        { error: { code: err.code, message: err.message } },
        err.status as ContentfulStatusCode,
      );
    }
    if (err instanceof SsrfError) {
      return c.json({ error: { code: err.code, message: err.message } }, 400);
    }
    if (err instanceof RsiError) {
      return c.json(
        {
          error: {
            code: err.code,
            message: err.message,
            ...(err.details ? { details: err.details } : {}),
          },
        },
        err.status as ContentfulStatusCode,
      );
    }
    const text = err instanceof Error ? (err.stack ?? err.message) : String(err);
    console.error(`[rsi-server] Unhandled exception under /console/v1: ${text}`);
    return c.json({ error: { code: "internal", message: "Internal error." } }, 500);
  });

  const recordsOf = async (row: RsiRevisionRow) => {
    const records = await deps.ingest.readSessionRecords(row.blobSha256);
    if (records === null) {
      fail(500, "records_missing", "The stored records of this revision are gone.");
    }
    return records;
  };

  app.get("/session", requireConsoleAuth(gateDeps, { scope: "experiment:read" }), (c) => {
    const auth = c.get("consoleAuth");
    return c.json({
      token_id: auth.token.tokenId,
      project_id: auth.projectId,
      agent_id: auth.agentId,
      scopes: [...auth.scopes],
      proof_keys: deps.proofKeys.listPublicKeys(),
      features: { experiment_stages: deps.experiments.stageAvailability() },
    });
  });

  app.get("/sources", requireConsoleAuth(gateDeps, { scope: "experiment:read" }), (c) => {
    const auth = c.get("consoleAuth");
    const sources = repo.listSources({
      projectId: auth.projectId,
      ...(auth.agentId !== null ? { agentId: auth.agentId } : {}),
    });
    return c.json({ sources: sources.map(sourceView) });
  });

  app.put(
    "/sources/:sourceId",
    limitJsonBody,
    requireConsoleAuth(gateDeps, { scope: "sources:manage" }),
    async (c) => {
      const auth = c.get("consoleAuth");
      const sourceId = sourceIdValue(c.req.param("sourceId") ?? "", fail);
      const body = await readJsonObject(c, fail);
      if (body.project_id !== undefined) {
        const reqProjectId = nameId(
          requireString(body, "project_id", fail, 128),
          "project_id",
          fail,
        );
        if (reqProjectId !== auth.projectId) {
          fail(
            403,
            "permission_denied",
            "This console token cannot manage sources in another Project.",
          );
        }
      }
      const existing = repo.getSource(sourceId);
      if (existing !== null) {
        if (existing.projectId !== auth.projectId) {
          fail(409, "source_id_taken", "That source_id belongs to another Project.");
        }
        if (auth.agentId !== null && existing.agentId !== auth.agentId) {
          fail(403, "permission_denied", "This console token is bound to another Agent.");
        }
      }

      let agentId: string | null;
      if (auth.agentId !== null) {
        if (body.agent_id !== undefined) {
          if (body.agent_id === null) {
            fail(403, "permission_denied", "An agent-bound console token cannot clear agent_id.");
          }
          const reqAgent = nameId(requireString(body, "agent_id", fail, 128), "agent_id", fail);
          if (reqAgent !== auth.agentId) {
            fail(403, "permission_denied", "This console token is bound to another Agent.");
          }
        }
        agentId = auth.agentId;
      } else {
        agentId =
          body.agent_id === undefined
            ? (existing?.agentId ?? null)
            : body.agent_id === null
              ? null
              : nameId(requireString(body, "agent_id", fail, 128), "agent_id", fail);
      }

      const stored = upsertValidatedSource({
        repo,
        sourceId,
        projectId: auth.projectId,
        agentId,
        existing,
        body,
        masterKey: deps.masterKey,
        ssrfPolicy: deps.ssrfPolicy,
        nowIso: deps.now().toISOString(),
        makeError: (status, code, message) => new ConsoleError(status, code, message),
        fail,
      });
      recordAudit(repo, deps.now, {
        projectId: auth.projectId,
        sourceId: stored.sourceId,
        actor: auth.actor,
        tokenId: auth.token.tokenId,
        action: "source.upsert",
        proofSha256: null,
        backupId: null,
        result: existing === null ? "created" : "updated",
        details: { has_control_token: stored.controlTokenEnc !== null },
      });
      return c.json({ source: sourceView(stored) }, existing === null ? 201 : 200);
    },
  );

  app.delete(
    "/sources/:sourceId",
    requireConsoleAuth(gateDeps, { scope: "sources:manage" }),
    async (c) => {
      const auth = c.get("consoleAuth");
      const sourceId = sourceIdValue(c.req.param("sourceId") ?? "", fail);
      const source = repo.getSource(sourceId);
      assertConsoleSourceAccess(auth, source);
      const result = repo.deleteSource(source.sourceId);
      if (!result.ok) fail(409, "revision_pinned", "A Benchmark pins a revision of this source.");
      await deps.ingest.deleteUnreferencedBlobs(result.unreferencedBlobs);
      recordAudit(repo, deps.now, {
        projectId: auth.projectId,
        sourceId: source.sourceId,
        actor: auth.actor,
        tokenId: auth.token.tokenId,
        action: "source.delete",
        proofSha256: null,
        backupId: null,
        result: "deleted",
        details: null,
      });
      return c.body(null, 204);
    },
  );

  app.get(
    "/sources/:sourceId/health",
    requireConsoleAuth(gateDeps, { scope: "experiment:read" }),
    async (c) => {
      const auth = c.get("consoleAuth");
      const source = repo.getSource(c.req.param("sourceId") ?? "");
      assertConsoleSourceAccess(auth, source);
      return c.json(await checkSourceHealth(source, deps.adapterClient, repo));
    },
  );

  app.post(
    "/sources/:sourceId/skills/rollback",
    limitJsonBody,
    requireConsoleAuth(gateDeps, {
      scope: "skills:rollback",
      onDenied: ({ token }) => {
        recordAudit(repo, deps.now, {
          projectId: token.projectId,
          sourceId: null,
          actor: `token:${token.tokenId}`,
          tokenId: token.tokenId,
          action: "skill.rollback",
          proofSha256: null,
          backupId: null,
          result: "denied",
          details: { code: "permission_denied", scope: "skills:rollback" },
        });
      },
    }),
    async (c) => {
      const auth = c.get("consoleAuth");
      const source = repo.getSource(sourceIdValue(c.req.param("sourceId") ?? "", fail));
      assertConsoleSourceAccess(auth, source);
      if (!source.connectionModes.includes("pull")) {
        recordAudit(repo, deps.now, {
          projectId: auth.projectId,
          sourceId: source.sourceId,
          actor: auth.actor,
          tokenId: auth.token.tokenId,
          action: "skill.rollback",
          proofSha256: null,
          backupId: null,
          result: "denied",
          details: { code: "push_only_source" },
        });
        fail(
          409,
          "push_only_source",
          "This source is push-only; run rollback directly on the host adapter.",
        );
      }
      let backupId: string;
      let expected: Record<string, string>;
      let names: string[] | undefined;
      try {
        const body = await readJsonObject(c, fail);
        backupId = requireString(body, "backup_id", fail, 256);
        expected = requireStringMap(body, "expected_current_hashes");
        names =
          body.names === undefined
            ? undefined
            : parseShortStrings(
                body.names,
                "names",
                (message) => new ConsoleError(400, "invalid_request", message),
              );
      } catch (err) {
        recordAudit(repo, deps.now, {
          projectId: auth.projectId,
          sourceId: source.sourceId,
          actor: auth.actor,
          tokenId: auth.token.tokenId,
          action: "skill.rollback",
          proofSha256: null,
          backupId: null,
          result: "denied",
          details: { code: errorCodeOf(err) },
        });
        throw err;
      }
      let res: Awaited<ReturnType<AdapterClient["rollbackSkills"]>>;
      try {
        res = await deps.adapterClient.rollbackSkills(source, {
          ...(source.agentId !== null ? { agent_id: source.agentId } : {}),
          backup_id: backupId,
          expected_current_hashes: expected,
          ...(names !== undefined ? { names } : {}),
        });
      } catch (err) {
        recordAudit(repo, deps.now, {
          projectId: auth.projectId,
          sourceId: source.sourceId,
          actor: auth.actor,
          tokenId: auth.token.tokenId,
          action: "skill.rollback",
          proofSha256: null,
          backupId,
          result: "failed",
          details: { code: errorCodeOf(err) },
        });
        throw err;
      }
      recordAudit(repo, deps.now, {
        projectId: auth.projectId,
        sourceId: source.sourceId,
        actor: auth.actor,
        tokenId: auth.token.tokenId,
        action: "skill.rollback",
        proofSha256: null,
        backupId,
        result: "rolled_back",
        details: { restored: res.restored, removed: res.removed },
      });
      return c.json(res);
    },
  );

  app.get("/sessions", requireConsoleAuth(gateDeps, { scope: "experiment:read" }), (c) => {
    const auth = c.get("consoleAuth");
    const sourceId = c.req.query("source_id");
    if (sourceId !== undefined) {
      sourceIdValue(sourceId, fail);
      const source = repo.getSource(sourceId);
      assertConsoleSourceAccess(auth, source);
    }
    const rawLimit = c.req.query("limit");
    const rawOffset = c.req.query("offset");
    const limit = rawLimit === undefined ? 50 : parseNonNegativeInt(rawLimit);
    const offset = rawOffset === undefined ? 0 : parseNonNegativeInt(rawOffset);
    if (limit === null || limit < 1 || limit > MAX_PAGE) {
      fail(400, "invalid_request", `limit must be an integer between 1 and ${MAX_PAGE}.`);
    }
    if (offset === null) fail(400, "invalid_request", "offset must be a non-negative integer.");
    const page = repo.listSessions({
      projectId: auth.projectId,
      ...(sourceId !== undefined ? { sourceId } : {}),
      ...(auth.agentId !== null ? { agentId: auth.agentId } : {}),
      limit,
      offset,
    });
    return c.json({ sessions: page.items.map(sessionView), total: page.total, limit, offset });
  });

  app.get(
    "/sessions/:sourceId/:sessionId",
    requireConsoleAuth(gateDeps, { scope: "experiment:read" }),
    async (c) => {
      const auth = c.get("consoleAuth");
      const source = repo.getSource(sourceIdValue(c.req.param("sourceId") ?? "", fail));
      assertConsoleSourceAccess(auth, source);
      const session = repo.getSession(source.sourceId, c.req.param("sessionId") ?? "");
      if (session === null) fail(404, "session_not_found", "No such Session stored.");
      const latest = repo.getRevision(session.sourceId, session.sessionId, session.storedRevision);
      if (latest === null)
        fail(500, "records_missing", "The stored revision of this Session is gone.");
      return c.json({
        session: sessionView(session),
        revision: revisionView(latest),
        records: await recordsOf(latest),
      });
    },
  );

  app.get(
    "/sessions/:sourceId/:sessionId/revisions",
    requireConsoleAuth(gateDeps, { scope: "experiment:read" }),
    (c) => {
      const auth = c.get("consoleAuth");
      const source = repo.getSource(sourceIdValue(c.req.param("sourceId") ?? "", fail));
      assertConsoleSourceAccess(auth, source);
      const sessionId = c.req.param("sessionId") ?? "";
      if (repo.getSession(source.sourceId, sessionId) === null) {
        fail(404, "session_not_found", "No such Session stored.");
      }
      const revisions = repo.listRevisions(source.sourceId, sessionId).map((r) => ({
        ...revisionView(r),
        pins: repo.listPinsByRevision(source.sourceId, sessionId, r.revision).map(pinView),
      }));
      return c.json({ revisions });
    },
  );

  app.get("/benchmarks", requireConsoleAuth(gateDeps, { scope: "experiment:read" }), async (c) => {
    const auth = c.get("consoleAuth");
    return c.json({ benchmarks: await deps.benchmarks.listBenchmarks(auth.projectId) });
  });

  app.post(
    "/benchmarks/import",
    requireConsoleAuth(gateDeps, { scope: "experiment:run" }),
    bodyLimit({
      maxSize: 16 * 1024 * 1024,
      onError: () => {
        throw new ConsoleError(
          413,
          "payload_too_large",
          "The request body must not exceed 16 MiB.",
        );
      },
    }),
    async (c) => {
      const auth = c.get("consoleAuth");
      const body = await readJsonObject(c, fail);
      const summary = await deps.benchmarks.importBenchmark(
        auth.projectId,
        body,
        deps.now().toISOString(),
        repo.hasExperimentsForBenchmark.bind(repo),
      );
      recordAudit(repo, deps.now, {
        projectId: auth.projectId,
        sourceId: null,
        actor: auth.actor,
        tokenId: auth.token.tokenId,
        action: "benchmark.import",
        proofSha256: null,
        backupId: null,
        result: "imported",
        details: { benchmark_id: summary.benchmark_id, content_sha256: summary.content_sha256 },
      });
      return c.json({ benchmark: summary }, 201);
    },
  );

  app.get(
    "/benchmarks/:benchmarkId",
    requireConsoleAuth(gateDeps, { scope: "experiment:read" }),
    async (c) => {
      const auth = c.get("consoleAuth");
      const detail = await deps.benchmarks.getBenchmarkDetail(
        auth.projectId,
        c.req.param("benchmarkId") ?? "",
      );
      return c.json({ benchmark: detail });
    },
  );

  app.get(
    "/benchmarks/:benchmarkId/cases/:caseId",
    requireConsoleAuth(gateDeps, { scope: "experiment:read" }),
    async (c) => {
      const auth = c.get("consoleAuth");
      const benchmarkId = c.req.param("benchmarkId") ?? "";
      const caseId = c.req.param("caseId") ?? "";
      const detail = await deps.benchmarks.getCaseDetail(auth.projectId, benchmarkId, caseId);
      const expId = c.req.query("exp_id");
      if (expId === undefined || expId === "") {
        return c.json(detail);
      }
      const roundRaw = c.req.query("round");
      let round: number | undefined;
      if (roundRaw !== undefined && roundRaw !== "") {
        if (!/^\d+$/.test(roundRaw)) {
          fail(400, "invalid_request", "round must be a positive integer.");
        }
        const n = Number(roundRaw);
        if (!Number.isSafeInteger(n) || n < 1) {
          fail(400, "invalid_request", "round must be a positive integer.");
        }
        round = n;
      }
      const splitRaw = c.req.query("split");
      let split: "diagnostic" | "holdout" | undefined;
      if (splitRaw !== undefined && splitRaw !== "") {
        if (splitRaw !== "diagnostic" && splitRaw !== "holdout") {
          fail(400, "invalid_request", 'split must be "diagnostic" or "holdout".');
        }
        split = splitRaw;
      }
      const sideRaw = c.req.query("side");
      let side: "baseline" | "candidate" | undefined;
      if (sideRaw !== undefined && sideRaw !== "") {
        if (sideRaw !== "baseline" && sideRaw !== "candidate") {
          fail(400, "invalid_request", 'side must be "baseline" or "candidate".');
        }
        side = sideRaw;
      }
      const runIndexRaw = c.req.query("run_index");
      let runIndex: number | undefined;
      if (runIndexRaw !== undefined && runIndexRaw !== "") {
        const parsed = parseNonNegativeInt(runIndexRaw);
        if (parsed === null) {
          fail(400, "invalid_request", "run_index must be a non-negative integer.");
        }
        runIndex = parsed;
      }
      const workspace_diff = deps.experiments.getCaseRunDiff(auth, expId, benchmarkId, caseId, {
        ...(round !== undefined ? { round } : {}),
        ...(split !== undefined ? { split } : {}),
        ...(side !== undefined ? { side } : {}),
        ...(runIndex !== undefined ? { runIndex } : {}),
      });
      return c.json({ ...detail, workspace_diff });
    },
  );

  app.get("/experiments", requireConsoleAuth(gateDeps, { scope: "experiment:read" }), (c) => {
    const auth = c.get("consoleAuth");
    return c.json({ experiments: deps.experiments.listExperiments(auth) });
  });

  app.post(
    "/experiments",
    limitJsonBody,
    requireConsoleAuth(gateDeps, { scope: "experiment:run" }),
    async (c) => {
      const auth = c.get("consoleAuth");
      const body = await readJsonObject(c, fail);
      const sourceId = sourceIdValue(requireString(body, "source_id", fail, 128), fail);
      const benchmarkId = requireString(body, "benchmark_id", fail, 128);
      const skillName = nameId(requireString(body, "skill_name", fail, 128), "skill_name", fail);
      const evalEnv =
        body.eval_environment === undefined
          ? undefined
          : requireEnum(body, "eval_environment", EVAL_ENVIRONMENTS, fail);
      const gatePolicy =
        body.gate_policy === undefined
          ? undefined
          : requireEnum(body, "gate_policy", GATE_POLICIES, fail);
      const runsPerCase =
        body.runs_per_case === undefined
          ? undefined
          : typeof body.runs_per_case === "number"
            ? body.runs_per_case
            : fail(400, "invalid_request", "runs_per_case must be an integer.");
      const runtime = parseRuntime(body.runtime);
      const created = await deps.experiments.createExperiment(auth, {
        source_id: sourceId,
        benchmark_id: benchmarkId,
        skill_name: skillName,
        ...(evalEnv !== undefined ? { eval_environment: evalEnv } : {}),
        ...(gatePolicy !== undefined ? { gate_policy: gatePolicy } : {}),
        ...(runsPerCase !== undefined ? { runs_per_case: runsPerCase } : {}),
        ...(runtime !== undefined ? { runtime } : {}),
      });
      return c.json({ experiment: created }, 201);
    },
  );

  app.get(
    "/experiments/:expId",
    requireConsoleAuth(gateDeps, { scope: "experiment:read" }),
    async (c) => {
      const auth = c.get("consoleAuth");
      const { etag, overview } = await deps.experiments.getExperimentOverview(
        auth,
        c.req.param("expId") ?? "",
      );
      const ifNoneMatch = c.req.header("if-none-match");
      if (ifNoneMatch !== undefined && ifNoneMatch.trim() === etag) {
        return c.body(null, 304, { etag });
      }
      return c.json({ experiment: { ...overview, etag } }, 200, { etag });
    },
  );

  app.patch(
    "/experiments/:expId/split",
    limitJsonBody,
    requireConsoleAuth(gateDeps, { scope: "experiment:run" }),
    async (c) => {
      const auth = c.get("consoleAuth");
      const body = await readJsonObject(c, fail);
      const split = await deps.experiments.updateSplit(auth, c.req.param("expId") ?? "", {
        diagnostic: body.diagnostic,
        holdout: body.holdout,
      });
      return c.json({ split });
    },
  );

  app.post(
    "/experiments/:expId/rounds/next",
    requireConsoleAuth(gateDeps, { scope: "experiment:run" }),
    async (c) => {
      const auth = c.get("consoleAuth");
      const experiment = await deps.experiments.startNextRound(auth, c.req.param("expId") ?? "");
      return c.json({ experiment });
    },
  );

  app.post(
    "/experiments/:expId/rounds/:round/stages/:stage/run",
    requireConsoleAuth(gateDeps, { scope: "experiment:run" }),
    async (c) => {
      const auth = c.get("consoleAuth");
      const round = parseNonNegativeInt(c.req.param("round") ?? "");
      if (round === null || round < 1) {
        fail(400, "invalid_request", "round must be a positive integer.");
      }
      const queued = await deps.experiments.startStageRun(
        auth,
        c.req.param("expId") ?? "",
        round,
        c.req.param("stage") ?? "",
      );
      return c.json(queued, 202);
    },
  );

  app.get(
    "/runs/:runId/events",
    requireConsoleAuth(gateDeps, { scope: "experiment:read" }),
    (c) => {
      const auth = c.get("consoleAuth");
      const runId = c.req.param("runId") ?? "";
      const { run, events } = deps.experiments.getRunForSubscriber(auth, runId);
      const lastHeader = c.req.header("last-event-id");
      const afterSeq =
        lastHeader !== undefined && /^\d+$/.test(lastHeader.trim()) ? Number(lastHeader.trim()) : 0;

      const encoder = new TextEncoder();
      let unsubscribe: (() => void) | undefined;
      const stream = new ReadableStream<Uint8Array>({
        start(controller) {
          let closed = false;
          const safeClose = () => {
            if (closed) return;
            closed = true;
            try {
              controller.close();
            } catch {
              // Stream already closed by client.
            }
          };
          unsubscribe = deps.eventBus.subscribe({
            runId,
            initialEvents: events as readonly RunEventRecord[],
            alreadyTerminal: run.status === "completed" || run.status === "failed",
            afterSeq,
            onEvent: (ev) => {
              if (closed) return;
              try {
                controller.enqueue(encoder.encode(formatSseEvent(ev)));
              } catch {
                closed = true;
                unsubscribe?.();
              }
            },
            onClose: safeClose,
          });
        },
        cancel() {
          unsubscribe?.();
        },
      });

      return new Response(stream, {
        status: 200,
        headers: {
          "content-type": "text/event-stream; charset=utf-8",
          "cache-control": "no-cache",
          connection: "keep-alive",
        },
      });
    },
  );

  app.post(
    "/experiments/:expId/rounds/:round/deploy",
    limitJsonBody,
    requireConsoleAuth(gateDeps, {
      scope: "skills:deploy_approved",
      onDenied: ({ token }) => {
        recordAudit(repo, deps.now, {
          projectId: token.projectId,
          sourceId: null,
          actor: `token:${token.tokenId}`,
          tokenId: token.tokenId,
          action: "experiment.deploy",
          proofSha256: null,
          backupId: null,
          result: "denied",
          details: { code: "permission_denied", scope: "skills:deploy_approved" },
        });
      },
    }),
    async (c) => {
      const auth = c.get("consoleAuth");
      const round = parseNonNegativeInt(c.req.param("round") ?? "");
      if (round === null || round < 1) {
        fail(400, "invalid_request", "round must be a positive integer.");
      }
      const expId = c.req.param("expId") ?? "";
      let parsed: {
        candidateHash: string;
        rolloutStage?: "canary" | "full";
        requestId?: string;
        override?: ReturnType<typeof parseDeployOverride>;
      };
      try {
        const body = await readJsonObject(c, fail);
        parsed = {
          candidateHash: requireString(body, "candidate_hash", fail, 128),
          ...(body.rollout_stage === undefined
            ? {}
            : { rolloutStage: requireEnum(body, "rollout_stage", ROLLOUT_STAGES, fail) }),
          ...(body.request_id === undefined
            ? {}
            : { requestId: requireString(body, "request_id", fail, 256) }),
          ...(body.override === undefined ? {} : { override: parseDeployOverride(body.override) }),
        };
      } catch (err) {
        recordAudit(repo, deps.now, {
          projectId: auth.projectId,
          sourceId: null,
          actor: auth.actor,
          tokenId: auth.token.tokenId,
          action: "experiment.deploy",
          proofSha256: null,
          backupId: null,
          result: "denied",
          details: { exp_id: expId, round, code: errorCodeOf(err) },
        });
        throw err;
      }

      const res = await deps.experiments.deployRound(auth, expId, round, {
        candidate_hash: parsed.candidateHash,
        ...(parsed.rolloutStage !== undefined ? { rollout_stage: parsed.rolloutStage } : {}),
        ...(parsed.requestId !== undefined ? { request_id: parsed.requestId } : {}),
        ...(parsed.override !== undefined ? { override: parsed.override } : {}),
      });
      return c.json(res);
    },
  );

  app.post(
    "/experiments/:expId/rounds/:round/proof-bundle",
    requireConsoleAuth(gateDeps, { scope: "experiment:read" }),
    async (c) => {
      const auth = c.get("consoleAuth");
      const round = parseNonNegativeInt(c.req.param("round") ?? "");
      if (round === null || round < 1) {
        fail(400, "invalid_request", "round must be a positive integer.");
      }
      const bundle = await deps.experiments.exportProofBundle(
        auth,
        c.req.param("expId") ?? "",
        round,
      );
      return c.json(bundle);
    },
  );

  app.all("*", (c) => {
    const queryProject = c.req.query("project_id");
    if (queryProject !== undefined && !NAME_ID_PATTERN.test(queryProject)) {
      fail(400, "invalid_request", "project_id is invalid.");
    }
    fail(404, "not_found", "No such console endpoint.");
  });

  return app;
}

function requireStringMap(body: Record<string, unknown>, key: string): Record<string, string> {
  const val = body[key];
  if (
    typeof val !== "object" ||
    val === null ||
    Array.isArray(val) ||
    !Object.values(val).every((item) => typeof item === "string")
  ) {
    fail(400, "invalid_request", `${key} must be an object of strings.`);
  }
  return val as Record<string, string>;
}

function parseRuntime(raw: unknown): Partial<ProofRuntime> | undefined {
  if (raw === undefined) return undefined;
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    fail(400, "invalid_request", "runtime must be a JSON object.");
  }
  const obj = raw as Record<string, unknown>;
  const out: Partial<ProofRuntime> = {};
  if (obj.provider !== undefined) out.provider = requireString(obj, "provider", fail, 128);
  if (obj.model_id !== undefined) out.model_id = requireString(obj, "model_id", fail, 128);
  if (obj.thinking !== undefined) out.thinking = requireString(obj, "thinking", fail, 64);
  return out;
}

function parseDeployOverride(
  raw: unknown,
): { reason: string; acknowledged_regressions?: string[] } | undefined {
  if (raw === undefined || raw === null) return undefined;
  if (typeof raw !== "object" || Array.isArray(raw)) {
    fail(400, "invalid_request", "override must be an object with a non-empty reason.");
  }
  const obj = raw as Record<string, unknown>;
  const reason = requireString(obj, "reason", fail, 1000).trim();
  if (reason === "") fail(400, "invalid_request", "override.reason cannot be blank.");
  const acknowledged =
    obj.acknowledged_regressions === undefined
      ? undefined
      : parseShortStrings(
          obj.acknowledged_regressions,
          "override.acknowledged_regressions",
          (message) => new ConsoleError(400, "invalid_request", message),
        );
  return {
    reason,
    ...(acknowledged !== undefined ? { acknowledged_regressions: acknowledged } : {}),
  };
}

async function checkSourceHealth(
  source: RsiSourceRow,
  adapterClient: AdapterClient,
  repo: RsiRepo,
) {
  if (!source.connectionModes.includes("pull")) {
    const latest = repo.listSessions({ sourceId: source.sourceId, limit: 1, offset: 0 }).items[0];
    return {
      ok: true,
      mode: "push" as const,
      last_synced_at: latest?.updatedAt ?? null,
      sync_state: latest?.syncState ?? null,
    };
  }
  if (source.endpointUrl === null) {
    return {
      ok: false,
      mode: "pull" as const,
      error: {
        code: "source_unavailable",
        message: "Source is configured for pull but has no endpoint_url.",
      },
    };
  }
  const [infoRes, skillsRes] = await Promise.allSettled([
    adapterClient.getInfo(source),
    adapterClient.pullSkills(source, {}),
  ]);
  if (infoRes.status === "rejected") {
    return healthError("pull", infoRes.reason);
  }
  const info = infoRes.value;
  if (skillsRes.status === "rejected") {
    return { ...healthError("pull", skillsRes.reason), info };
  }
  return {
    ok: true,
    mode: "pull" as const,
    info,
    active_skills: skillsRes.value.skills.slice(0, 50).map((skill) => ({
      name: skill.name,
      content_sha256: skill.content_sha256,
    })),
  };
}

function healthError(mode: "pull", err: unknown) {
  const code =
    err instanceof RsiError || err instanceof SsrfError ? err.code : "source_unavailable";
  const message = err instanceof Error ? err.message : String(err);
  return { ok: false, mode, error: { code, message } };
}
