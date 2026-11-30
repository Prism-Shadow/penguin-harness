/**
 * The RSI API's Project routes (`/api/projects/:projectId/rsi`): where a person connects a
 * harness, issues its tokens, reads what it pushed, and decides what a Benchmark may rely on.
 * Ordinary signed-in routes; bodies and answers use the protocol's `snake_case`.
 *
 *   GET    /sources                                         member  the Project's sources
 *   POST   /sources                                         owner   register (or update) a source
 *   DELETE /sources/:sourceId                               owner   with its tokens and Sessions
 *   GET    /sources/:sourceId/tokens                        member  never the secret or its hash
 *   POST   /sources/:sourceId/tokens                        owner   the secret is in this answer only
 *   DELETE /sources/:sourceId/tokens/:tokenId               owner   revoke
 *   GET    /sessions                                        member  stored Sessions, newest first
 *   POST   /sessions/import                                 member  an in-process `traces.pull`
 *   GET    /sessions/:sourceId/:sessionId                   member  latest revision with its records
 *   GET    /sessions/:sourceId/:sessionId/revisions         member  every revision, with its pins
 *   GET    /sessions/:sourceId/:sessionId/revisions/:rev    member  one revision with its records
 *   POST   /sessions/:sourceId/:sessionId/revisions/:rev/pin  member  freeze it for a Benchmark
 *   DELETE /pins/:pinId                                     member  release a pin
 *   DELETE /sessions/:sourceId/:sessionId/revisions/:rev    owner   409 while pinned or latest
 *
 * Owner means the Project owner: exposing the Project to an outside harness, and deleting what
 * it pushed, are Project-level decisions. The writes that mint, revoke or remove a credential
 * also refuse the local API token every tool subprocess holds (`requireHuman`).
 */
import { randomBytes } from "node:crypto";
import type { Context } from "hono";
import { Hono } from "hono";
import { isValidId } from "@prismshadow/penguin-core";
import { DOMAIN_NAMES, RsiError } from "@prismshadow/rsi-protocol";
import type {
  AccessLevel,
  ConnectionMode,
  HarnessCapabilities,
  HarnessType,
  VisibilityMap,
} from "@prismshadow/rsi-protocol";
import type {
  RsiRevisionPinRow,
  RsiRevisionRow,
  RsiSessionRow,
  RsiSourceRow,
  RsiStore,
  RsiTokenRole,
  RsiTokenRow,
} from "@prismshadow/penguin-library-rsi";
import type { Access } from "@prismshadow/penguin-library-project";
import type { AppEnv } from "../auth/middleware.js";
import { requireHuman } from "../auth/middleware.js";
import { HttpError, badRequest } from "../http/errors.js";
import {
  parseNonNegativeInt,
  readJson,
  requireEnum,
  requireString,
  requireValidId,
  optionalString,
} from "../http/validate.js";
import type { AgentConfig } from "../mechanisms/agents.js";
import { generateRsiToken } from "./keys.js";
import type { RsiIngest } from "./ingest.js";

export interface RsiAdminDeps {
  store: RsiStore;
  ingest: RsiIngest;
  access: Pick<Access, "requireProjectAccess" | "requireProjectOwner">;
  agentConfig: Pick<AgentConfig, "exists">;
  now: () => Date;
}

const HARNESS_TYPES: readonly HarnessType[] = [
  "codex",
  "claude_code",
  "opencode",
  "penguin",
  "custom",
];
const ACCESS_LEVELS: readonly AccessLevel[] = ["white_box", "gray_box", "black_box"];
const CONNECTION_MODES: readonly ConnectionMode[] = ["push", "pull"];
const TOKEN_ROLES: readonly RsiTokenRole[] = ["ingest", "control"];
const DOMAIN_STATES = ["available", "partial", "unavailable", "unknown"] as const;

/** What a token of each role may be granted; a role's default is its first entry. */
const SCOPES: Record<RsiTokenRole, readonly string[]> = {
  ingest: ["traces:push"],
  control: ["control:read", "hooks:read", "hooks:manage", "skills:write", "eval:run"],
};

const SOURCE_ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;
const MAX_PAGE = 200;

type Obj = Record<string, unknown>;
const isObject = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);

// ---- Views: snake_case, and never a token's hash --------------------------------------------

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

// ---- Body checks ----------------------------------------------------------------------------

function booleans(obj: unknown, keys: readonly string[], where: string): Obj {
  if (!isObject(obj)) throw badRequest(`${where} must be an object.`);
  for (const key of keys) {
    if (typeof obj[key] !== "boolean") throw badRequest(`${where}.${key} must be a boolean.`);
  }
  return obj;
}

function strings(v: unknown, where: string): string[] {
  if (!Array.isArray(v) || !v.every((s) => typeof s === "string" && s !== "" && s.length <= 128)) {
    throw badRequest(`${where} must be an array of non-empty strings.`);
  }
  return v as string[];
}

/** A source that has said nothing yet can push traces and nothing else. */
const DEFAULT_CAPABILITIES: HarnessCapabilities = {
  traces: { list: false, pull: false, push: true, source_replay: false },
  skills: {
    pull: false,
    push: false,
    rollback: false,
    needs_manual_approval: false,
    scopes: [],
    writable: false,
  },
  hooks: { install: false, events: [] },
  eval: { run: false },
};

function capabilitiesOf(v: unknown): HarnessCapabilities {
  if (v === undefined) return DEFAULT_CAPABILITIES;
  if (!isObject(v)) throw badRequest("capabilities must be an object.");
  const traces = booleans(
    v.traces,
    ["list", "pull", "push", "source_replay"],
    "capabilities.traces",
  );
  const skills = booleans(
    v.skills,
    ["pull", "push", "rollback", "needs_manual_approval", "writable"],
    "capabilities.skills",
  );
  const hooks = booleans(v.hooks, ["install"], "capabilities.hooks");
  const evaluation = booleans(v.eval, ["run"], "capabilities.eval");
  return {
    traces,
    skills: { ...skills, scopes: strings(skills.scopes, "capabilities.skills.scopes") },
    hooks: { ...hooks, events: strings(hooks.events, "capabilities.hooks.events") },
    eval: evaluation,
  } as unknown as HarnessCapabilities;
}

function visibilityOf(v: unknown): VisibilityMap {
  const map = {} as VisibilityMap;
  if (v === undefined) {
    for (const domain of DOMAIN_NAMES) map[domain] = "unknown";
    return map;
  }
  if (!isObject(v)) throw badRequest("default_visibility must be an object.");
  for (const domain of DOMAIN_NAMES) map[domain] = requireEnum(v, domain, DOMAIN_STATES, domain);
  return map;
}

function connectionModesOf(v: unknown): ConnectionMode[] {
  if (v === undefined) return ["push"];
  const modes = strings(v, "connection_modes");
  if (modes.length === 0 || !modes.every((m) => CONNECTION_MODES.includes(m as ConnectionMode))) {
    throw badRequest("connection_modes must list push and/or pull.");
  }
  return [...new Set(modes)] as ConnectionMode[];
}

function endpointUrlOf(v: string | undefined): string | null {
  if (v === undefined) return null;
  let url: URL;
  try {
    url = new URL(v);
  } catch {
    throw badRequest("endpoint_url must be an absolute http(s) URL.");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw badRequest("endpoint_url must be an absolute http(s) URL.");
  }
  return url.toString();
}

/** A failure of the shared merge, as the ordinary error this signed-in route's callers read. */
function asHttpError(err: unknown): unknown {
  if (!(err instanceof RsiError)) return err;
  const details: Record<string, string> = {};
  for (const [k, v] of Object.entries(err.details ?? {})) {
    details[k] = typeof v === "string" ? v : JSON.stringify(v);
  }
  return new HttpError(err.status, err.code, err.message, undefined, details);
}

export function rsiAdminRoutes(deps: RsiAdminDeps): Hono<AppEnv> {
  const app = new Hono<AppEnv>();
  const { store } = deps;

  /** The path's Project, once the caller may reach it (`owner` for the writes only the owner makes). */
  const projectOf = (c: Context<AppEnv>, owner = false): string => {
    const projectId = requireValidId(c, "projectId");
    if (owner) deps.access.requireProjectOwner(c.var.user.userId, projectId);
    else deps.access.requireProjectAccess(c.var.user.userId, projectId);
    return projectId;
  };

  /** A source of this Project; any other id is the one 404, which says nothing about whose it is. */
  const sourceOf = (projectId: string, sourceId: string): RsiSourceRow => {
    const source = store.getSource(sourceId);
    if (source === null || source.projectId !== projectId) {
      throw new HttpError(404, "source_not_found", "This Project has no source with that id.");
    }
    return source;
  };

  const revisionOf = (c: Context<AppEnv>, projectId: string): RsiRevisionRow => {
    const source = sourceOf(projectId, c.req.param("sourceId")!);
    const revision = parseNonNegativeInt(c.req.param("revision")!);
    if (revision === null || revision < 1) throw badRequest("revision must be a positive integer.");
    const row = store.getRevision(source.sourceId, c.req.param("sessionId")!, revision);
    if (row === null) throw new HttpError(404, "revision_not_found", "No such revision stored.");
    return row;
  };

  const recordsOf = async (row: RsiRevisionRow) => {
    const records = await deps.ingest.readSessionRecords(row.blobSha256);
    if (records === null) {
      throw new HttpError(500, "records_missing", "The stored records of this revision are gone.");
    }
    return records;
  };

  /** A pin of this Project's, found through its Sessions: the store reads pins by revision. */
  const pinOf = (projectId: string, pinId: string): RsiRevisionPinRow | null => {
    for (let offset = 0; ; offset += MAX_PAGE) {
      const { items } = store.listSessionsByProject(projectId, { limit: MAX_PAGE, offset });
      for (const session of items) {
        for (const rev of store.listRevisions(session.sourceId, session.sessionId)) {
          const pin = store
            .listPinsByRevision(session.sourceId, session.sessionId, rev.revision)
            .find((p) => p.pinId === pinId);
          if (pin !== undefined) return pin;
        }
      }
      if (items.length < MAX_PAGE) return null;
    }
  };

  // ---- Sources and tokens -------------------------------------------------------------------

  app.get("/sources", (c) => {
    const projectId = projectOf(c);
    return c.json({ sources: store.listSourcesByProject(projectId).map(sourceView) });
  });

  app.post("/sources", async (c) => {
    requireHuman(c);
    const projectId = projectOf(c, true);
    const body = await readJson(c);
    const sourceId = requireString(body, "source_id", { maxLen: 128 });
    if (!SOURCE_ID.test(sourceId)) {
      throw badRequest("source_id may use letters, digits, '.', '_', ':' and '-' only.");
    }
    const existing = store.getSource(sourceId);
    if (existing !== null && existing.projectId !== projectId) {
      throw new HttpError(409, "source_id_taken", "That source_id belongs to another Project.");
    }
    const agentId = optionalString(body, "agent_id", { maxLen: 128 }) ?? null;
    if (
      agentId !== null &&
      (!isValidId(agentId) || !(await deps.agentConfig.exists(projectId, agentId)))
    ) {
      throw badRequest("agent_id names no Agent of this Project.");
    }
    const now = deps.now().toISOString();
    const row: RsiSourceRow = {
      sourceId,
      projectId,
      agentId,
      harnessType: requireEnum(body, "harness_type", HARNESS_TYPES),
      harnessVersion: optionalString(body, "harness_version", { maxLen: 128 }) ?? null,
      accessLevel:
        body.access_level === undefined
          ? "black_box"
          : requireEnum(body, "access_level", ACCESS_LEVELS),
      connectionModes: connectionModesOf(body.connection_modes),
      capabilities: capabilitiesOf(body.capabilities),
      defaultVisibility: visibilityOf(body.default_visibility),
      endpointUrl: endpointUrlOf(optionalString(body, "endpoint_url", { maxLen: 2048 })),
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    };
    return c.json({ source: sourceView(store.upsertSource(row)) }, existing === null ? 201 : 200);
  });

  app.delete("/sources/:sourceId", async (c) => {
    requireHuman(c);
    const projectId = projectOf(c, true);
    const source = sourceOf(projectId, c.req.param("sourceId"));
    const result = store.deleteSource(source.sourceId);
    if (!result.ok) {
      throw new HttpError(409, "revision_pinned", "A Benchmark pins a revision of this source.");
    }
    await deps.ingest.deleteUnreferencedBlobs(result.unreferencedBlobs);
    return c.body(null, 204);
  });

  app.get("/sources/:sourceId/tokens", (c) => {
    const projectId = projectOf(c);
    const source = sourceOf(projectId, c.req.param("sourceId"));
    return c.json({ tokens: store.listTokensBySource(source.sourceId).map(tokenView) });
  });

  app.post("/sources/:sourceId/tokens", async (c) => {
    requireHuman(c);
    const projectId = projectOf(c, true);
    const source = sourceOf(projectId, c.req.param("sourceId"));
    const body = await readJson(c);
    const role = requireEnum(body, "role", TOKEN_ROLES);
    const name = requireString(body, "name", { maxLen: 64 }).trim();
    if (name === "") throw badRequest("name must be 1-64 characters.");
    const allowed = SCOPES[role];
    const scopes = body.scopes === undefined ? [allowed[0]!] : strings(body.scopes, "scopes");
    if (scopes.length === 0 || !scopes.every((s) => allowed.includes(s))) {
      throw badRequest(`A ${role} token's scopes are among ${allowed.join(", ")}.`);
    }
    let expiresAt: string | null = null;
    if (body.expires_at !== undefined && body.expires_at !== null) {
      const at = Date.parse(requireString(body, "expires_at"));
      if (Number.isNaN(at) || at <= deps.now().getTime()) {
        throw badRequest("expires_at must be a future ISO 8601 time.");
      }
      expiresAt = new Date(at).toISOString();
    }
    const minted = generateRsiToken(role);
    const row: RsiTokenRow = {
      tokenId: minted.tokenId,
      sourceId: source.sourceId,
      projectId,
      role,
      scopes: [...new Set(scopes)],
      prefix: minted.prefix,
      name,
      createdBy: c.var.user.userId,
      createdAt: deps.now().toISOString(),
      expiresAt,
      revokedAt: null,
      lastUsedAt: null,
    };
    store.insertToken({ ...row, tokenHash: minted.tokenHash });
    return c.json({ token: tokenView(row), secret: minted.secret }, 201);
  });

  app.delete("/sources/:sourceId/tokens/:tokenId", (c) => {
    requireHuman(c);
    const projectId = projectOf(c, true);
    const source = sourceOf(projectId, c.req.param("sourceId"));
    const tokenId = c.req.param("tokenId");
    if (!store.listTokensBySource(source.sourceId).some((t) => t.tokenId === tokenId)) {
      throw new HttpError(404, "token_not_found", "This source has no token with that id.");
    }
    store.revokeToken(tokenId, deps.now().toISOString());
    return c.body(null, 204);
  });

  // ---- Sessions and revisions ---------------------------------------------------------------

  app.get("/sessions", (c) => {
    const projectId = projectOf(c);
    const rawLimit = c.req.query("limit");
    const rawOffset = c.req.query("offset");
    const limit = rawLimit === undefined ? 50 : parseNonNegativeInt(rawLimit);
    const offset = rawOffset === undefined ? 0 : parseNonNegativeInt(rawOffset);
    if (limit === null || limit < 1 || limit > MAX_PAGE) {
      throw badRequest(`limit must be an integer between 1 and ${MAX_PAGE}.`);
    }
    if (offset === null) throw badRequest("offset must be a non-negative integer.");
    const sourceId = c.req.query("source_id");
    const { items, total } = store.listSessionsByProject(projectId, {
      ...(sourceId !== undefined ? { sourceId } : {}),
      limit,
      offset,
    });
    return c.json({ sessions: items.map(sessionView), total, limit, offset });
  });

  // The platform's own `traces.pull`, already fetched: the body is what a push would carry, and
  // it takes the push's exact path (arbiter, blob store, commit).
  app.post("/sessions/import", async (c) => {
    const projectId = projectOf(c);
    const body = await readJson(c);
    const source = sourceOf(projectId, requireString(body, "source_id", { maxLen: 128 }));
    try {
      return c.json(await deps.ingest.ingestPush(source, body));
    } catch (err) {
      throw asHttpError(err);
    }
  });

  app.get("/sessions/:sourceId/:sessionId", async (c) => {
    const projectId = projectOf(c);
    const source = sourceOf(projectId, c.req.param("sourceId"));
    const session = store.getSession(source.sourceId, c.req.param("sessionId"));
    if (session === null) throw new HttpError(404, "session_not_found", "No such Session stored.");
    const latest = store.getRevision(session.sourceId, session.sessionId, session.storedRevision)!;
    return c.json({
      session: sessionView(session),
      revision: revisionView(latest),
      records: await recordsOf(latest),
    });
  });

  app.get("/sessions/:sourceId/:sessionId/revisions", (c) => {
    const projectId = projectOf(c);
    const source = sourceOf(projectId, c.req.param("sourceId"));
    const sessionId = c.req.param("sessionId");
    if (store.getSession(source.sourceId, sessionId) === null) {
      throw new HttpError(404, "session_not_found", "No such Session stored.");
    }
    const revisions = store.listRevisions(source.sourceId, sessionId).map((r) => ({
      ...revisionView(r),
      pins: store.listPinsByRevision(source.sourceId, sessionId, r.revision).map(pinView),
    }));
    return c.json({ revisions });
  });

  app.get("/sessions/:sourceId/:sessionId/revisions/:revision", async (c) => {
    const row = revisionOf(c, projectOf(c));
    return c.json({ revision: revisionView(row), records: await recordsOf(row) });
  });

  app.post("/sessions/:sourceId/:sessionId/revisions/:revision/pin", async (c) => {
    const projectId = projectOf(c);
    const row = revisionOf(c, projectId);
    const body = await readJson(c);
    const pin: RsiRevisionPinRow = {
      pinId: randomBytes(12).toString("base64url"),
      sourceId: row.sourceId,
      sessionId: row.sessionId,
      revision: row.revision,
      contentSha256: row.contentSha256,
      benchmarkId: requireString(body, "benchmark_id", { maxLen: 128 }),
      createdAt: deps.now().toISOString(),
    };
    if (!store.pinRevision(pin)) {
      throw new HttpError(404, "revision_not_found", "No such revision stored.");
    }
    return c.json({ pin: pinView(pin) }, 201);
  });

  app.delete("/pins/:pinId", (c) => {
    const projectId = projectOf(c);
    const pin = pinOf(projectId, c.req.param("pinId"));
    if (pin === null || !store.unpinRevision(pin.pinId)) {
      throw new HttpError(404, "pin_not_found", "This Project has no pin with that id.");
    }
    return c.body(null, 204);
  });

  app.delete("/sessions/:sourceId/:sessionId/revisions/:revision", async (c) => {
    requireHuman(c);
    const row = revisionOf(c, projectOf(c, true));
    const result = store.purgeRevision(row.sourceId, row.sessionId, row.revision);
    if (!result.ok) {
      if (result.reason === "pinned") {
        throw new HttpError(
          409,
          "revision_pinned",
          "A Benchmark pins this revision; release it first.",
        );
      }
      if (result.reason === "is_latest") {
        throw new HttpError(409, "revision_is_latest", "The latest revision of a Session is kept.");
      }
      throw new HttpError(404, "revision_not_found", "No such revision stored.");
    }
    if (!result.blobStillReferenced) await deps.ingest.deleteUnreferencedBlobs([result.blobSha256]);
    return c.body(null, 204);
  });

  return app;
}
