import { randomBytes } from "node:crypto";
import type { Context, MiddlewareHandler } from "hono";
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import { RsiError } from "@prismshadow/rsi-protocol";
import { SsrfError, type SsrfPolicy } from "../client/ssrf.js";
import { ProofKeyStore } from "../proof/key-store.js";
import type { RsiIngestService } from "../service/ingest.js";
import {
  CONSOLE_SCOPES,
  DEFAULT_WORKBENCH_CONSOLE_SCOPES,
  generateRsiToken,
  tokensEqual,
} from "../service/keys.js";
import { parseShortStrings } from "../service/validate.js";
import type { RsiRepo } from "../store/repo.js";
import type {
  RsiRevisionPinRow,
  RsiRevisionRow,
  RsiSourceRow,
  RsiTokenRow,
} from "../store/types.js";
import { SESSIONS_IMPORT_MAX_BYTES } from "./edge.js";
import { bearerToken } from "./gate.js";
import {
  auditLogView,
  MAX_PAGE,
  NAME_ID_PATTERN,
  nameId,
  parseNonNegativeInt,
  pinView,
  readJsonObject,
  recordAudit,
  requireEnum,
  requireString,
  revisionView,
  sessionView,
  SOURCE_ID_PATTERN,
  sourceIdValue,
  sourceView,
  tokenView,
  upsertValidatedSource,
} from "./shared.js";

export interface AdminDeps {
  repo: RsiRepo;
  ingest: Pick<RsiIngestService, "ingestPush" | "readSessionRecords" | "deleteUnreferencedBlobs">;
  adminToken: string;
  masterKey?: Buffer;
  ssrfPolicy?: SsrfPolicy;
  proofKeys?: ProofKeyStore;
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

type SourceTokenRole = "ingest" | "control";
const SOURCE_TOKEN_ROLES: readonly SourceTokenRole[] = ["ingest", "control"];
const SOURCE_SCOPES: Record<SourceTokenRole, readonly string[]> = {
  ingest: ["traces:push"],
  control: ["control:read", "hooks:read", "hooks:manage", "skills:write", "eval:run"],
};

function fail(status: number, code: string, message: string): never {
  throw new AdminError(status, code, message);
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
  const masterKey = deps.masterKey ?? randomBytes(32);
  const ssrfPolicy: SsrfPolicy = deps.ssrfPolicy ?? {};
  const proofKeys = deps.proofKeys ?? ProofKeyStore.createEphemeral(deps.now);

  app.onError((err, c) => {
    if (err instanceof AdminError) {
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
    if (revision === null || revision < 1) {
      fail(400, "invalid_request", "revision must be a positive integer.");
    }
    const row = repo.getRevision(source.sourceId, c.req.param("sessionId") ?? "", revision);
    if (row === null) fail(404, "revision_not_found", "No such revision stored.");
    return row;
  };

  const recordsOf = async (row: RsiRevisionRow) => {
    const records = await deps.ingest.readSessionRecords(row.blobSha256);
    if (records === null) {
      fail(500, "records_missing", "The stored records of this revision are gone.");
    }
    return records;
  };

  const parseExpiresAt = (raw: unknown): string | null => {
    if (raw === undefined || raw === null) return null;
    if (typeof raw !== "string" || raw === "" || raw.length > 512) {
      fail(400, "invalid_request", "expires_at must be a future ISO 8601 time.");
    }
    const at = Date.parse(raw);
    if (Number.isNaN(at) || at <= deps.now().getTime()) {
      fail(400, "invalid_request", "expires_at must be a future ISO 8601 time.");
    }
    return new Date(at).toISOString();
  };

  app.get("/sources", (c) => {
    const projectId = c.req.query("project_id");
    if (projectId !== undefined && !NAME_ID_PATTERN.test(projectId)) {
      fail(400, "invalid_request", "project_id may use letters, digits, '_' and '-' only.");
    }
    return c.json({ sources: repo.listSources(projectId).map(sourceView) });
  });

  app.post("/sources", async (c) => {
    const body = await readJsonObject(c, fail);
    const sourceId = sourceIdValue(requireString(body, "source_id", fail, 128), fail);
    const projectId = nameId(requireString(body, "project_id", fail, 128), "project_id", fail);
    const existing = repo.getSource(sourceId);
    if (existing !== null && existing.projectId !== projectId) {
      fail(409, "source_id_taken", "That source_id belongs to another Project.");
    }
    const agentId =
      body.agent_id === undefined
        ? (existing?.agentId ?? null)
        : body.agent_id === null
          ? null
          : nameId(requireString(body, "agent_id", fail, 128), "agent_id", fail);

    const stored = upsertValidatedSource({
      repo,
      sourceId,
      projectId,
      agentId,
      existing,
      body,
      masterKey,
      ssrfPolicy,
      nowIso: deps.now().toISOString(),
      makeError: (status, code, message) => new AdminError(status, code, message),
      fail,
    });
    recordAudit(repo, deps.now, {
      projectId: stored.projectId,
      sourceId: stored.sourceId,
      actor: "admin",
      tokenId: null,
      action: "source.upsert",
      proofSha256: null,
      backupId: null,
      result: existing === null ? "created" : "updated",
      details: { has_control_token: stored.controlTokenEnc !== null },
    });
    return c.json({ source: sourceView(stored) }, existing === null ? 201 : 200);
  });

  app.delete("/sources/:sourceId", async (c) => {
    const source = sourceOf(c.req.param("sourceId") ?? "");
    const result = repo.deleteSource(source.sourceId);
    if (!result.ok) fail(409, "revision_pinned", "A Benchmark pins a revision of this source.");
    await deps.ingest.deleteUnreferencedBlobs(result.unreferencedBlobs);
    recordAudit(repo, deps.now, {
      projectId: source.projectId,
      sourceId: source.sourceId,
      actor: "admin",
      tokenId: null,
      action: "source.delete",
      proofSha256: null,
      backupId: null,
      result: "deleted",
      details: null,
    });
    return c.body(null, 204);
  });

  app.get("/sources/:sourceId/tokens", (c) => {
    const source = sourceOf(c.req.param("sourceId") ?? "");
    return c.json({ tokens: repo.listTokensBySource(source.sourceId).map(tokenView) });
  });

  app.post("/sources/:sourceId/tokens", async (c) => {
    const source = sourceOf(c.req.param("sourceId") ?? "");
    const body = await readJsonObject(c, fail);
    const role = requireEnum(body, "role", SOURCE_TOKEN_ROLES, fail);
    const name = requireString(body, "name", fail, 64).trim();
    if (name === "") fail(400, "invalid_request", "name must be 1-64 characters.");
    const allowed = SOURCE_SCOPES[role];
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
    const expiresAt = parseExpiresAt(body.expires_at);
    const minted = generateRsiToken(role);
    const row: RsiTokenRow = {
      tokenId: minted.tokenId,
      sourceId: source.sourceId,
      projectId: source.projectId,
      agentId: source.agentId,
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
    recordAudit(repo, deps.now, {
      projectId: source.projectId,
      sourceId: source.sourceId,
      actor: "admin",
      tokenId: row.tokenId,
      action: "token.issue",
      proofSha256: null,
      backupId: null,
      result: "issued",
      details: { role, scopes: row.scopes },
    });
    return c.json({ token: tokenView(row), secret: minted.secret }, 201);
  });

  app.delete("/sources/:sourceId/tokens/:tokenId", (c) => {
    const source = sourceOf(c.req.param("sourceId") ?? "");
    const tokenId = c.req.param("tokenId") ?? "";
    if (!repo.listTokensBySource(source.sourceId).some((t) => t.tokenId === tokenId)) {
      fail(404, "token_not_found", "This source has no token with that id.");
    }
    const revoked = repo.revokeToken(tokenId, deps.now().toISOString());
    if (revoked) {
      recordAudit(repo, deps.now, {
        projectId: source.projectId,
        sourceId: source.sourceId,
        actor: "admin",
        tokenId,
        action: "token.revoke",
        proofSha256: null,
        backupId: null,
        result: "revoked",
        details: null,
      });
    }
    return c.body(null, 204);
  });

  app.get("/console-tokens", (c) => {
    const projectId = c.req.query("project_id");
    if (projectId !== undefined && !NAME_ID_PATTERN.test(projectId)) {
      fail(400, "invalid_request", "project_id may use letters, digits, '_' and '-' only.");
    }
    return c.json({ tokens: repo.listConsoleTokens(projectId).map(tokenView) });
  });

  app.post("/console-tokens", async (c) => {
    const body = await readJsonObject(c, fail);
    const projectId = nameId(requireString(body, "project_id", fail, 128), "project_id", fail);
    const agentId =
      body.agent_id === undefined || body.agent_id === null
        ? null
        : nameId(requireString(body, "agent_id", fail, 128), "agent_id", fail);
    const name = requireString(body, "name", fail, 64).trim();
    if (name === "") fail(400, "invalid_request", "name must be 1-64 characters.");
    const scopes =
      body.scopes === undefined
        ? [...DEFAULT_WORKBENCH_CONSOLE_SCOPES]
        : parseShortStrings(
            body.scopes,
            "scopes",
            (message) => new AdminError(400, "invalid_request", message),
          );
    if (
      scopes.length === 0 ||
      !scopes.every((s) => (CONSOLE_SCOPES as readonly string[]).includes(s))
    ) {
      fail(
        400,
        "invalid_request",
        `A console token's scopes are among ${CONSOLE_SCOPES.join(", ")}.`,
      );
    }
    const expiresAt = parseExpiresAt(body.expires_at);
    const minted = generateRsiToken("console");
    const row: RsiTokenRow = {
      tokenId: minted.tokenId,
      sourceId: null,
      projectId,
      agentId,
      role: "console",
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
    recordAudit(repo, deps.now, {
      projectId,
      sourceId: null,
      actor: "admin",
      tokenId: row.tokenId,
      action: "token.issue",
      proofSha256: null,
      backupId: null,
      result: "issued",
      details: { role: "console", agent_id: agentId, scopes: row.scopes },
    });
    return c.json({ token: tokenView(row), secret: minted.secret }, 201);
  });

  app.delete("/console-tokens/:tokenId", (c) => {
    const tokenId = c.req.param("tokenId") ?? "";
    const token = repo.getToken(tokenId);
    if (token === null || token.role !== "console") {
      fail(404, "token_not_found", "No console token with that id.");
    }
    const revoked = repo.revokeToken(tokenId, deps.now().toISOString());
    if (revoked) {
      recordAudit(repo, deps.now, {
        projectId: token.projectId,
        sourceId: null,
        actor: "admin",
        tokenId,
        action: "token.revoke",
        proofSha256: null,
        backupId: null,
        result: "revoked",
        details: { role: "console" },
      });
    }
    return c.body(null, 204);
  });

  app.get("/proof-keys", (c) => {
    return c.json({ keys: proofKeys.listPublicKeys() });
  });

  app.post("/proof-keys/rotate", async (c) => {
    let customKeyId: string | undefined;
    const contentType = c.req.header("content-type");
    if (contentType !== undefined && contentType !== "") {
      const body = await readJsonObject(c, fail);
      if (body.key_id !== undefined) customKeyId = requireString(body, "key_id", fail, 128);
    }
    let rotated;
    try {
      rotated = proofKeys.rotateKey(customKeyId);
    } catch (err) {
      fail(400, "invalid_request", err instanceof Error ? err.message : String(err));
    }
    recordAudit(repo, deps.now, {
      projectId: "_global",
      sourceId: null,
      actor: "admin",
      tokenId: null,
      action: "proof_key.rotate",
      proofSha256: null,
      backupId: null,
      result: "rotated",
      details: { key_id: rotated.keyId },
    });
    return c.json(
      {
        key: {
          key_id: rotated.keyId,
          alg: "ed25519",
          public_key: rotated.publicKeyBase64Url,
          public_key_pem: rotated.publicKeyPem,
          active: true,
        },
        keys: proofKeys.listPublicKeys(),
      },
      201,
    );
  });

  app.get("/audit-logs", (c) => {
    const projectId = c.req.query("project_id");
    const sourceId = c.req.query("source_id");
    if (projectId !== undefined && !NAME_ID_PATTERN.test(projectId)) {
      fail(400, "invalid_request", "project_id may use letters, digits, '_' and '-' only.");
    }
    if (sourceId !== undefined && !SOURCE_ID_PATTERN.test(sourceId)) {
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
    const page = repo.listAuditLogs({
      ...(projectId !== undefined ? { projectId } : {}),
      ...(sourceId !== undefined ? { sourceId } : {}),
      limit,
      offset,
    });
    return c.json({
      audit_logs: page.items.map(auditLogView),
      total: page.total,
      limit,
      offset,
    });
  });

  app.get("/sessions", (c) => {
    const projectId = c.req.query("project_id");
    const sourceId = c.req.query("source_id");
    if (projectId !== undefined && !NAME_ID_PATTERN.test(projectId)) {
      fail(400, "invalid_request", "project_id may use letters, digits, '_' and '-' only.");
    }
    if (sourceId !== undefined && !SOURCE_ID_PATTERN.test(sourceId)) {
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
      const body = await readJsonObject(c, fail);
      const source = sourceOf(requireString(body, "source_id", fail, 128));
      return c.json(await deps.ingest.ingestPush(source, body));
    },
  );

  app.get("/sessions/:sourceId/:sessionId", async (c) => {
    const source = sourceOf(c.req.param("sourceId") ?? "");
    const session = repo.getSession(source.sourceId, c.req.param("sessionId") ?? "");
    if (session === null) fail(404, "session_not_found", "No such Session stored.");
    const latest = repo.getRevision(session.sourceId, session.sessionId, session.storedRevision);
    if (latest === null) {
      fail(500, "records_missing", "The stored revision of this Session is gone.");
    }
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
    const body = await readJsonObject(c, fail);
    const pin: RsiRevisionPinRow = {
      pinId: randomBytes(12).toString("base64url"),
      sourceId: row.sourceId,
      sessionId: row.sessionId,
      revision: row.revision,
      contentSha256: row.contentSha256,
      benchmarkId: requireString(body, "benchmark_id", fail, 128),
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
