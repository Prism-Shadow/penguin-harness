import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import type { AmspRecord } from "@prismshadow/amsp/records";
import {
  computeSessionContentSha256,
  computeSessionMetadataSha256,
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

export async function openStack(
  now: () => Date = () => NOW,
  extra: {
    masterKey?: Buffer;
    ssrfPolicy?: SsrfPolicy;
    adapterClient?: AdapterClient;
    proofKeys?: ProofKeyStore;
    experimentDrivers?: Partial<ExperimentDrivers>;
  } = {},
) {
  const dir = await mkdtemp(path.join(tmpdir(), "rsi-server-"));
  const db = openRsiDatabase(":memory:");
  const repo = new RsiRepo(db);
  const blobs = new RsiBlobStore(dir);
  const ingest = new RsiIngestService({ repo, blobs, now });
  const eventBus = new RunEventBus();
  const app = createRsiApp({
    repo,
    ingest,
    adminToken: ADMIN,
    dataDir: dir,
    eventBus,
    now,
    ...extra,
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
