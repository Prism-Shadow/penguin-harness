import { randomBytes } from "node:crypto";
import type { Context, MiddlewareHandler } from "hono";
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import {
  ACCESS_LEVELS,
  DOMAIN_NAMES,
  HARNESS_TYPES,
  RsiError,
  type VisibilityMap,
} from "@prismshadow/rsi-protocol";
import type { RsiIngestService } from "../service/ingest.js";
import { generateRsiToken, tokensEqual } from "../service/keys.js";
import {
  DEFAULT_CAPABILITIES,
  isObject,
  parseCapabilities,
  parseConnectionModes,
  parseShortStrings,
  parseVisibility,
  type Obj,
} from "../service/validate.js";
import type { RsiRepo } from "../store/repo.js";
import type {
  RsiRevisionPinRow,
  RsiRevisionRow,
  RsiSessionRow,
  RsiSourceRow,
  RsiTokenRole,
  RsiTokenRow,
} from "../store/types.js";
import { SESSIONS_IMPORT_MAX_BYTES, isJsonContentType } from "./edge.js";
import { bearerToken } from "./gate.js";

export interface AdminDeps {
  repo: RsiRepo;
  ingest: Pick<RsiIngestService, "ingestPush" | "readSessionRecords" | "deleteUnreferencedBlobs">;
  adminToken: string;
  now: () => Date;
}

export class AdminError extends Error {
  readonly name = "AdminError";

  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

const TOKEN_ROLES: readonly RsiTokenRole[] = ["ingest", "control"];
const SCOPES: Record<RsiTokenRole, readonly string[]> = {
  ingest: ["traces:push"],
  control: ["control:read", "hooks:read", "hooks:manage", "skills:write", "eval:run"],
};
const SOURCE_ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;
const NAME_ID = /^[A-Za-z0-9_-]{1,128}$/;
const MAX_PAGE = 200;

const sourceView = (s: RsiSourceRow) => ({
  source_id: s.sourceId,
  project_id: s.projectId,
  agent_id: s.agentId,
  harness_type: s.harnessType,
  harness_version: s.harnessVersion,
  access_level: s.accessLevel,
  connection_modes: s.connectionModes,
  capabilities: s.capabilities,
  default_visibility: s.defaultVisibility,
  endpoint_url: s.endpointUrl,
  created_at: s.createdAt,
  updated_at: s.updatedAt,
});

const tokenView = (t: RsiTokenRow) => ({
  token_id: t.tokenId,
  source_id: t.sourceId,
  role: t.role,
  scopes: t.scopes,
  prefix: t.prefix,
  name: t.name,
  created_by: t.createdBy,
  created_at: t.createdAt,
  expires_at: t.expiresAt,
  revoked_at: t.revokedAt,
  last_used_at: t.lastUsedAt,
});

const sessionView = (s: RsiSessionRow) => ({
  source_id: s.sourceId,
  session_id: s.sessionId,
  project_id: s.projectId,
  harness_type: s.harnessType,
  harness_version: s.harnessVersion,
  normalization: s.normalization,
  workspace: s.workspace,
  parent_session_id: s.parentSessionId,
  forked_from_id: s.forkedFromId,
  child_sessions: s.childSessions,
  started_at: s.startedAt,
  started_at_source: s.startedAtSource,
  ended_at: s.endedAt,
  status: s.status,
  stored_revision: s.storedRevision,
  sync_state: s.syncState,
  content_sha256: s.contentSha256,
  metadata_sha256: s.metadataSha256,
  visibility: s.visibility,
  gaps: s.gaps,
  active_skills: s.activeSkills,
  skill_evidence: s.skillEvidence,
  integrity: s.integrity,
  raw_path: s.rawPath,
  record_count: s.recordCount,
  updated_at: s.updatedAt,
});

const revisionView = (r: RsiRevisionRow) => ({
  source_id: r.sourceId,
  session_id: r.sessionId,
  revision: r.revision,
  content_sha256: r.contentSha256,
  metadata_sha256: r.metadataSha256,
  header: r.header,
  record_count: r.recordCount,
  created_at: r.createdAt,
});

const pinView = (p: RsiRevisionPinRow) => ({
  pin_id: p.pinId,
  source_id: p.sourceId,
  session_id: p.sessionId,
  revision: p.revision,
  content_sha256: p.contentSha256,
  benchmark_id: p.benchmarkId,
  created_at: p.createdAt,
});

function fail(status: number, code: string, message: string): never {
  throw new AdminError(status, code, message);
}

function defaultVisibility(): VisibilityMap {
  const map = {} as VisibilityMap;
  for (const domain of DOMAIN_NAMES) map[domain] = "unknown";
  return map;
}

function requireString(body: Obj, key: string, maxLen = 512): string {
  const v = body[key];
  if (typeof v !== "string" || v === "" || v.length > maxLen) {
    fail(
      400,
      "invalid_request",
      `${key} must be a non-empty string of at most ${maxLen} characters.`,
    );
  }
  return v;
}

function requireEnum<T extends string>(body: Obj, key: string, values: readonly T[]): T {
  const v = body[key];
  if (typeof v !== "string" || !values.includes(v as T)) {
    fail(400, "invalid_request", `${key} must be one of ${values.join(", ")}.`);
  }
  return v as T;
}

function parseNonNegativeInt(v: string): number | null {
  if (!/^\d+$/.test(v)) return null;
  const n = Number(v);
  return Number.isSafeInteger(n) ? n : null;
}

function endpointUrlOf(v: string): string {
  let url: URL;
  try {
    url = new URL(v);
  } catch {
    fail(400, "invalid_request", "endpoint_url must be an absolute http(s) URL.");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    fail(400, "invalid_request", "endpoint_url must be an absolute http(s) URL.");
  }
  return url.toString();
}

function nameId(value: string, key: string): string {
  if (!NAME_ID.test(value)) {
    fail(400, "invalid_request", `${key} may use letters, digits, "_" and "-" only.`);
  }
  return value;
}

async function readJson(c: Context): Promise<Obj> {
  if (!isJsonContentType(c.req.header("content-type"))) {
    fail(415, "invalid_request", "The body must be application/json.");
  }
  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    fail(400, "invalid_request", "The request body must be valid JSON.");
  }
  if (!isObject(body)) fail(400, "invalid_request", "The request body must be a JSON object.");
  return body;
}

function requireAdmin(adminToken: string): MiddlewareHandler {
  return async (c, next) => {
    const presented = bearerToken(c.req.header("authorization")) ?? "";
    if (!tokensEqual(presented, adminToken)) {
      fail(401, "unauthorized", "A valid admin Bearer token is required.");
    }
    await next();
  };
}

export function adminRoutes(deps: AdminDeps): Hono {
  const app = new Hono();
  const { repo } = deps;
  app.onError((err, c) => {
    if (err instanceof AdminError) {
      return c.json(
        { error: { code: err.code, message: err.message } },
        err.status as ContentfulStatusCode,
      );
    }
    if (err instanceof RsiError) {
      return c.json(
        { error: { code: err.code, message: err.message } },
        err.status as ContentfulStatusCode,
      );
    }
    const text = err instanceof Error ? (err.stack ?? err.message) : String(err);
    console.error(`[rsi-server] Unhandled exception under /admin/v1: ${text}`);
    return c.json({ error: { code: "internal", message: "Internal error." } }, 500);
  });
  app.use("*", requireAdmin(deps.adminToken));

  const sourceOf = (sourceId: string): RsiSourceRow => {
    const source = repo.getSource(sourceId);
    if (source === null) fail(404, "source_not_found", "No source with that id.");
    return source;
  };

  const revisionOf = (c: Context): RsiRevisionRow => {
    const source = sourceOf(c.req.param("sourceId") ?? "");
    const revision = parseNonNegativeInt(c.req.param("revision") ?? "");
    if (revision === null || revision < 1)
      fail(400, "invalid_request", "revision must be a positive integer.");
    const row = repo.getRevision(source.sourceId, c.req.param("sessionId") ?? "", revision);
    if (row === null) fail(404, "revision_not_found", "No such revision stored.");
    return row;
  };

  const recordsOf = async (row: RsiRevisionRow) => {
    const records = await deps.ingest.readSessionRecords(row.blobSha256);
    if (records === null)
      fail(500, "records_missing", "The stored records of this revision are gone.");
    return records;
  };

  app.get("/sources", (c) => {
    const projectId = c.req.query("project_id");
    if (projectId !== undefined && !NAME_ID.test(projectId)) {
      fail(400, "invalid_request", "project_id may use letters, digits, '_' and '-' only.");
    }
    return c.json({ sources: repo.listSources(projectId).map(sourceView) });
  });

  app.post("/sources", async (c) => {
    const body = await readJson(c);
    const sourceId = requireString(body, "source_id", 128);
    if (!SOURCE_ID.test(sourceId)) {
      fail(
        400,
        "invalid_request",
        "source_id may use letters, digits, '.', '_', ':' and '-' only.",
      );
    }
    const projectId = nameId(requireString(body, "project_id", 128), "project_id");
    const existing = repo.getSource(sourceId);
    if (existing !== null && existing.projectId !== projectId) {
      fail(409, "source_id_taken", "That source_id belongs to another Project.");
    }
    const agentId =
      body.agent_id === undefined
        ? (existing?.agentId ?? null)
        : body.agent_id === null
          ? null
          : nameId(requireString(body, "agent_id", 128), "agent_id");
    const harnessVersion =
      body.harness_version === undefined
        ? (existing?.harnessVersion ?? null)
        : body.harness_version === null
          ? null
          : requireString(body, "harness_version", 128);
    const endpointUrl =
      body.endpoint_url === undefined
        ? (existing?.endpointUrl ?? null)
        : body.endpoint_url === null
          ? null
          : endpointUrlOf(requireString(body, "endpoint_url", 2048));
    const now = deps.now().toISOString();
    const stored = repo.upsertSource({
      sourceId,
      projectId,
      agentId,
      harnessType: requireEnum(body, "harness_type", HARNESS_TYPES),
      harnessVersion,
      accessLevel:
        body.access_level === undefined
          ? (existing?.accessLevel ?? "black_box")
          : requireEnum(body, "access_level", ACCESS_LEVELS),
      connectionModes:
        body.connection_modes === undefined
          ? (existing?.connectionModes ?? ["push"])
          : parseConnectionModes(
              body.connection_modes,
              "connection_modes",
              (message) => new AdminError(400, "invalid_request", message),
            ),
      capabilities:
        body.capabilities === undefined
          ? (existing?.capabilities ?? DEFAULT_CAPABILITIES)
          : parseCapabilities(
              body.capabilities,
              "capabilities",
              (message) => new AdminError(400, "invalid_request", message),
            ),
      defaultVisibility:
        body.default_visibility === undefined
          ? (existing?.defaultVisibility ?? defaultVisibility())
          : parseVisibility(
              body.default_visibility,
              "default_visibility",
              (message) => new AdminError(400, "invalid_request", message),
            ),
      endpointUrl,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    });
    if (stored.projectId !== projectId) {
      fail(409, "source_id_taken", "That source_id belongs to another Project.");
    }
    return c.json({ source: sourceView(stored) }, existing === null ? 201 : 200);
  });

  app.delete("/sources/:sourceId", async (c) => {
    const source = sourceOf(c.req.param("sourceId") ?? "");
    const result = repo.deleteSource(source.sourceId);
    if (!result.ok) fail(409, "revision_pinned", "A Benchmark pins a revision of this source.");
    await deps.ingest.deleteUnreferencedBlobs(result.unreferencedBlobs);
    return c.body(null, 204);
  });

  app.get("/sources/:sourceId/tokens", (c) => {
    const source = sourceOf(c.req.param("sourceId") ?? "");
    return c.json({ tokens: repo.listTokensBySource(source.sourceId).map(tokenView) });
  });

  app.post("/sources/:sourceId/tokens", async (c) => {
    const source = sourceOf(c.req.param("sourceId") ?? "");
    const body = await readJson(c);
    const role = requireEnum(body, "role", TOKEN_ROLES);
    const name = requireString(body, "name", 64).trim();
    if (name === "") fail(400, "invalid_request", "name must be 1-64 characters.");
    const allowed = SCOPES[role];
    const scopes =
      body.scopes === undefined
        ? [allowed[0]!]
        : parseShortStrings(
            body.scopes,
            "scopes",
            (message) => new AdminError(400, "invalid_request", message),
          );
    if (scopes.length === 0 || !scopes.every((s) => allowed.includes(s))) {
      fail(400, "invalid_request", `A ${role} token's scopes are among ${allowed.join(", ")}.`);
    }
    let expiresAt: string | null = null;
    if (body.expires_at !== undefined && body.expires_at !== null) {
      const at = Date.parse(requireString(body, "expires_at"));
      if (Number.isNaN(at) || at <= deps.now().getTime()) {
        fail(400, "invalid_request", "expires_at must be a future ISO 8601 time.");
      }
      expiresAt = new Date(at).toISOString();
    }
    const minted = generateRsiToken(role);
    const row: RsiTokenRow = {
      tokenId: minted.tokenId,
      sourceId: source.sourceId,
      projectId: source.projectId,
      role,
      scopes: [...new Set(scopes)],
      prefix: minted.prefix,
      name,
      createdBy: "admin",
      createdAt: deps.now().toISOString(),
      expiresAt,
      revokedAt: null,
      lastUsedAt: null,
    };
    repo.insertToken({ ...row, tokenHash: minted.tokenHash });
    return c.json({ token: tokenView(row), secret: minted.secret }, 201);
  });

  app.delete("/sources/:sourceId/tokens/:tokenId", (c) => {
    const source = sourceOf(c.req.param("sourceId") ?? "");
    const tokenId = c.req.param("tokenId") ?? "";
    if (!repo.listTokensBySource(source.sourceId).some((t) => t.tokenId === tokenId)) {
      fail(404, "token_not_found", "This source has no token with that id.");
    }
    repo.revokeToken(tokenId, deps.now().toISOString());
    return c.body(null, 204);
  });

  app.get("/sessions", (c) => {
    const projectId = c.req.query("project_id");
    const sourceId = c.req.query("source_id");
    if (projectId !== undefined && !NAME_ID.test(projectId)) {
      fail(400, "invalid_request", "project_id may use letters, digits, '_' and '-' only.");
    }
    if (sourceId !== undefined && !SOURCE_ID.test(sourceId)) {
      fail(
        400,
        "invalid_request",
        "source_id may use letters, digits, '.', '_', ':' and '-' only.",
      );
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
      ...(projectId !== undefined ? { projectId } : {}),
      ...(sourceId !== undefined ? { sourceId } : {}),
      limit,
      offset,
    });
    return c.json({ sessions: page.items.map(sessionView), total: page.total, limit, offset });
  });

  app.post(
    "/sessions/import",
    bodyLimit({
      maxSize: SESSIONS_IMPORT_MAX_BYTES,
      onError: () => {
        throw new RsiError("payload_too_large", "Request body exceeds the 68MB limit.", {
          phase: "push_traces",
        });
      },
    }),
    async (c) => {
      const body = await readJson(c);
      const source = sourceOf(requireString(body, "source_id", 128));
      return c.json(await deps.ingest.ingestPush(source, body));
    },
  );

  app.get("/sessions/:sourceId/:sessionId", async (c) => {
    const source = sourceOf(c.req.param("sourceId") ?? "");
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
  });

  app.get("/sessions/:sourceId/:sessionId/revisions", (c) => {
    const source = sourceOf(c.req.param("sourceId") ?? "");
    const sessionId = c.req.param("sessionId") ?? "";
    if (repo.getSession(source.sourceId, sessionId) === null) {
      fail(404, "session_not_found", "No such Session stored.");
    }
    const revisions = repo.listRevisions(source.sourceId, sessionId).map((r) => ({
      ...revisionView(r),
      pins: repo.listPinsByRevision(source.sourceId, sessionId, r.revision).map(pinView),
    }));
    return c.json({ revisions });
  });

  app.get("/sessions/:sourceId/:sessionId/revisions/:revision", async (c) => {
    const row = revisionOf(c);
    return c.json({ revision: revisionView(row), records: await recordsOf(row) });
  });

  app.post("/sessions/:sourceId/:sessionId/revisions/:revision/pin", async (c) => {
    const row = revisionOf(c);
    const body = await readJson(c);
    const pin: RsiRevisionPinRow = {
      pinId: randomBytes(12).toString("base64url"),
      sourceId: row.sourceId,
      sessionId: row.sessionId,
      revision: row.revision,
      contentSha256: row.contentSha256,
      benchmarkId: requireString(body, "benchmark_id", 128),
      createdAt: deps.now().toISOString(),
    };
    if (!repo.pinRevision(pin)) fail(404, "revision_not_found", "No such revision stored.");
    return c.json({ pin: pinView(pin) }, 201);
  });

  app.delete("/pins/:pinId", (c) => {
    if (!repo.unpinRevision(c.req.param("pinId") ?? "")) {
      fail(404, "pin_not_found", "No pin with that id.");
    }
    return c.body(null, 204);
  });

  app.delete("/sessions/:sourceId/:sessionId/revisions/:revision", async (c) => {
    const row = revisionOf(c);
    const result = repo.purgeRevision(row.sourceId, row.sessionId, row.revision);
    if (!result.ok) {
      if (result.reason === "pinned") {
        fail(409, "revision_pinned", "A Benchmark pins this revision; release it first.");
      }
      if (result.reason === "is_latest") {
        fail(409, "revision_is_latest", "The latest revision of a Session is kept.");
      }
      fail(404, "revision_not_found", "No such revision stored.");
    }
    if (!result.blobStillReferenced) await deps.ingest.deleteUnreferencedBlobs([result.blobSha256]);
    return c.body(null, 204);
  });

  app.all("*", () => {
    fail(404, "not_found", "No such admin endpoint.");
  });

  return app;
}
