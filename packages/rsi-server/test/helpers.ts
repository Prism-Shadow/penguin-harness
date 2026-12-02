import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import type { AmspRecord } from "@prismshadow/amsp/records";
import {
  computeSessionContentSha256,
  computeSessionMetadataSha256,
  computeSkillBundleSha256,
  DOMAIN_NAMES,
  type ProofDataCoverage,
  type SessionSnapshot,
  type SnapshotHeader,
  type TracesPushPayload,
  type VisibilityMap,
} from "@prismshadow/rsi-protocol";
import type { Hono } from "hono";
import type { AdapterClient } from "../src/client/adapter-client.js";
import type { SsrfPolicy } from "../src/client/ssrf.js";
import { openRsiDatabase } from "../src/db.js";
import type { ExperimentDrivers } from "../src/experiments/engine.js";
import { RunEventBus } from "../src/experiments/events.js";
import { createRsiApp } from "../src/http/app.js";
import type { ProofKeyStore } from "../src/proof/key-store.js";
import { RsiIngestService } from "../src/service/ingest.js";
import { DEFAULT_CAPABILITIES } from "../src/service/validate.js";
import { RsiBlobStore } from "../src/store/blob-store.js";
import { RsiRepo } from "../src/store/repo.js";
import type { RsiSourceRow } from "../src/store/types.js";

export const ADMIN = "admin-test-token";
export const NOW = new Date("2026-11-30T00:00:00.000Z");

export const AVAILABLE: VisibilityMap = {
  messages: "available",
  tool_calls: "available",
  skill_usage: "available",
  subagents: "available",
  raw_log: "available",
};

export function recordsOf(text: string): AmspRecord[] {
  return [
    {
      timestamp: "2026-11-30T00:00:00.000Z",
      type: "model_msg",
      payload: { type: "text", text },
    },
  ] as unknown as AmspRecord[];
}

export function source(
  sourceId = "src1",
  projectId = "p1",
  over: Partial<RsiSourceRow> = {},
): RsiSourceRow {
  return {
    sourceId,
    projectId,
    agentId: null,
    harnessType: "codex",
    harnessVersion: "0.172.0",
    accessLevel: "gray_box",
    connectionModes: ["push"],
    capabilities: DEFAULT_CAPABILITIES,
    defaultVisibility: { ...AVAILABLE },
    endpointUrl: null,
    createdAt: NOW.toISOString(),
    updatedAt: NOW.toISOString(),
    ...over,
  };
}

type Header = Omit<SnapshotHeader, "content_sha256" | "metadata_sha256">;

export function header(over: Partial<Header> = {}): Header {
  return {
    session_id: "s1",
    source_id: "src1",
    harness_type: "codex",
    started_at: NOW.toISOString(),
    started_at_source: "transcript",
    updated_at: NOW.toISOString(),
    status: "idle",
    revision: 1,
    visibility: { ...AVAILABLE },
    ...over,
  };
}

export function sealedHeader(text: string, over: Partial<Header> = {}): SnapshotHeader {
  const base = header(over);
  const sealed = {
    ...base,
    content_sha256: computeSessionContentSha256(recordsOf(text)),
    metadata_sha256: "",
  } as SnapshotHeader;
  sealed.metadata_sha256 = computeSessionMetadataSha256(sealed);
  return sealed;
}

export function snapshotPush(
  records: AmspRecord[],
  over: Partial<Header> = {},
  extra: { strict?: boolean; connection?: TracesPushPayload["connection"] } = {},
): TracesPushPayload {
  const base = header(over);
  const sealed = {
    ...base,
    content_sha256: computeSessionContentSha256(records),
    metadata_sha256: "",
  } as SnapshotHeader;
  sealed.metadata_sha256 = computeSessionMetadataSha256(sealed);
  const snapshot: SessionSnapshot = { ...sealed, records };
  return {
    mode: "snapshot",
    source_id: base.source_id,
    ...(extra.strict !== undefined ? { strict: extra.strict } : {}),
    ...(extra.connection !== undefined ? { connection: extra.connection } : {}),
    snapshot,
  };
}

export function deltaPush(
  before: AmspRecord[],
  append: AmspRecord[],
  baseRevision: number,
  over: Partial<Header> = {},
): TracesPushPayload {
  const base = header(over);
  const sealed = {
    ...base,
    content_sha256: computeSessionContentSha256([...before, ...append]),
    metadata_sha256: "",
  } as SnapshotHeader;
  sealed.metadata_sha256 = computeSessionMetadataSha256(sealed);
  return {
    mode: "delta",
    source_id: base.source_id,
    base_revision: baseRevision,
    header: sealed,
    append_records: append,
  };
}

function fullCoverage(sessions: number): ProofDataCoverage {
  const full = { available: sessions, partial: 0, unavailable: 0, unknown: 0 };
  const domains = {} as ProofDataCoverage["domains"];
  for (const name of DOMAIN_NAMES) domains[name] = { ...full };
  return { sessions, excluded_sessions: 0, domains };
}

export function fakeExperimentDrivers(): ExperimentDrivers {
  return {
    async evaluateSide({ experiment, round, splitName, side, cases, onCaseDone }) {
      const baselineBase = side === "baseline" ? 60 : Math.min(95, 75 + round * 5);
      const caseScores = cases.map((c, idx) => {
        const runs = Array.from({ length: experiment.runsPerCase }, (_, rIdx) => {
          const score = Math.min(100, baselineBase + ((idx + rIdx) % 5));
          return {
            score,
            cost: 0.005,
            duration_ms: 1200,
            session_id: `eval-${experiment.expId}-r${round}-${splitName}-${side}-${c.case_id}-${rIdx + 1}`,
          };
        });
        const avg = Math.round((runs.reduce((s, r) => s + r.score, 0) / runs.length) * 100) / 100;
        onCaseDone?.(c.case_id, avg);
        return {
          case_id: c.case_id,
          score: avg,
          cost: 0.005,
          duration_ms: 1200,
          runs,
        };
      });
      const avgScore =
        caseScores.length === 0
          ? 0
          : Math.round(
              (caseScores.reduce((acc, item) => acc + item.score, 0) / caseScores.length) * 100,
            ) / 100;
      const totalDuration = caseScores.reduce((acc, item) => acc + item.duration_ms, 0);
      const totalCost = Math.round(caseScores.length * 0.005 * 10000) / 10000;
      return {
        agent_state_version: side === "baseline" ? `r${round}-v0` : `r${round}-v1`,
        case_scores: caseScores,
        metrics: {
          score: avgScore,
          cost_usd: totalCost,
          duration_ms: totalDuration,
          tokens: { input: 200 * cases.length, output: 80 * cases.length },
        },
        data_coverage: fullCoverage(Math.max(1, cases.length)),
        summary_title: `${splitName} ${side} round ${round}`,
      };
    },

    async diagnoseDefects({ baselineEval, round }) {
      const weak = baselineEval.case_scores.filter((c) => c.score < 95).map((c) => c.case_id);
      return {
        clusters: [
          {
            cluster_id: `cluster-r${round}-1`,
            label: "Missing final output verification",
            severity: weak.length > 0 ? "high" : "low",
            case_ids: weak.length > 0 ? weak : baselineEval.case_scores.map((c) => c.case_id),
            evidence_summary: `Analyzed ${baselineEval.case_scores.length} diagnostic cases in round ${round}.`,
          },
        ],
        summary: `Identified ${weak.length} low-scoring cases in round ${round}.`,
      };
    },

    async proposeCandidate({ experiment, round, baseBundle, clusters }) {
      const skillName = experiment.skillName;
      const prevBody =
        baseBundle?.files.find((f) => f.rel_path === "SKILL.md")?.content ??
        `---\nname: ${skillName}\ndescription: Evolved skill\n---\n\n# ${skillName}\n`;
      const addendum = `\n## Round ${round} Refinement\n- Address: ${clusters.map((c) => c.label).join("; ") || "general reliability"}\n`;
      const content = `${prevBody.trimEnd()}\n${addendum}`;
      const rawFiles = [{ rel_path: "SKILL.md", bytes: Buffer.from(content, "utf8") }];
      return {
        skill_bundle: {
          name: skillName,
          kind: "skill",
          content_sha256: computeSkillBundleSha256(rawFiles),
          files: [{ rel_path: "SKILL.md", encoding: "utf8", content }],
        },
        rationale: `Targeted ${clusters.length} diagnostic cluster(s) for round ${round}.`,
      };
    },
  };
}

export async function openStack(
  now: () => Date = () => NOW,
  extra: {
    masterKey?: Buffer;
    ssrfPolicy?: SsrfPolicy;
    adapterClient?: AdapterClient;
    proofKeys?: ProofKeyStore;
    experimentDrivers?: Partial<ExperimentDrivers> | null;
  } = {},
) {
  const dir = await mkdtemp(path.join(tmpdir(), "rsi-server-"));
  const db = openRsiDatabase(":memory:");
  const repo = new RsiRepo(db);
  const blobs = new RsiBlobStore(dir);
  const ingest = new RsiIngestService({ repo, blobs, now });
  const eventBus = new RunEventBus();
  const { experimentDrivers, ...appExtra } = extra;
  const app = createRsiApp({
    repo,
    ingest,
    adminToken: ADMIN,
    dataDir: dir,
    eventBus,
    now,
    ...appExtra,
    ...(experimentDrivers === null
      ? {}
      : { experimentDrivers: { ...fakeExperimentDrivers(), ...experimentDrivers } }),
  });
  return {
    dir,
    db,
    repo,
    blobs,
    ingest,
    eventBus,
    app,
    close: async () => {
      eventBus.closeAll();
      db.close();
      await rm(dir, { recursive: true, force: true });
    },
  };
}

export function admin(
  app: Hono,
  path: string,
  init: RequestInit = {},
  token: string | null = ADMIN,
): Promise<Response> {
  const headers = new Headers(init.headers);
  if (token !== null) headers.set("authorization", `Bearer ${token}`);
  if (init.body !== undefined && !headers.has("content-type")) {
    headers.set("content-type", "application/json");
  }
  return Promise.resolve(app.request(path, { ...init, headers }));
}

export function push(
  app: Hono,
  body: unknown,
  token: string | null,
  headers: Record<string, string> = {},
): Promise<Response> {
  const all = new Headers({ "content-type": "application/json", ...headers });
  if (token !== null) all.set("authorization", `Bearer ${token}`);
  return Promise.resolve(
    app.request("/v1/traces/push", {
      method: "POST",
      headers: all,
      body: typeof body === "string" ? body : JSON.stringify(body),
    }),
  );
}
