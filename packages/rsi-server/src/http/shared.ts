import { randomBytes } from "node:crypto";
import type { Context } from "hono";
import {
  ACCESS_LEVELS,
  DOMAIN_NAMES,
  HARNESS_TYPES,
  RsiError,
  type VisibilityMap,
} from "@prismshadow/rsi-protocol";
import { validateAdapterUrl, type SsrfPolicy } from "../client/ssrf.js";
import { encryptControlToken } from "../service/crypto.js";
import {
  DEFAULT_CAPABILITIES,
  isObject,
  parseCapabilities,
  parseConnectionModes,
  parseVisibility,
  type Obj,
} from "../service/validate.js";
import type { RsiRepo } from "../store/repo.js";
import type {
  RsiAuditLogRow,
  RsiRevisionPinRow,
  RsiRevisionRow,
  RsiSessionRow,
  RsiSourceRow,
  RsiTokenRow,
} from "../store/types.js";
import { ConsoleError } from "./console-auth.js";
import { isJsonContentType } from "./edge.js";

export const SOURCE_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;
export const NAME_ID_PATTERN = /^[A-Za-z0-9_-]{1,128}$/;
export const MAX_PAGE = 200;

export type FailFn = (status: number, code: string, message: string) => never;

export const sourceView = (s: RsiSourceRow) => ({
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
  has_control_token: s.controlTokenEnc !== null && s.controlTokenEnc !== undefined,
  created_at: s.createdAt,
  updated_at: s.updatedAt,
});

export const tokenView = (t: RsiTokenRow) => ({
  token_id: t.tokenId,
  source_id: t.sourceId,
  project_id: t.projectId,
  agent_id: t.agentId ?? null,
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

export const sessionView = (s: RsiSessionRow) => ({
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

export const revisionView = (r: RsiRevisionRow) => ({
  source_id: r.sourceId,
  session_id: r.sessionId,
  revision: r.revision,
  content_sha256: r.contentSha256,
  metadata_sha256: r.metadataSha256,
  header: r.header,
  record_count: r.recordCount,
  created_at: r.createdAt,
});

export const pinView = (p: RsiRevisionPinRow) => ({
  pin_id: p.pinId,
  source_id: p.sourceId,
  session_id: p.sessionId,
  revision: p.revision,
  content_sha256: p.contentSha256,
  benchmark_id: p.benchmarkId,
  created_at: p.createdAt,
});

export const auditLogView = (a: RsiAuditLogRow) => ({
  audit_id: a.auditId,
  project_id: a.projectId,
  source_id: a.sourceId,
  actor: a.actor,
  token_id: a.tokenId,
  action: a.action,
  proof_sha256: a.proofSha256,
  backup_id: a.backupId,
  result: a.result,
  details: a.details,
  created_at: a.createdAt,
});

export function defaultVisibility(): VisibilityMap {
  const map = {} as VisibilityMap;
  for (const domain of DOMAIN_NAMES) map[domain] = "unknown";
  return map;
}

export function requireString(body: Obj, key: string, fail: FailFn, maxLen = 512): string {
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

export function requireEnum<T extends string>(
  body: Obj,
  key: string,
  values: readonly T[],
  fail: FailFn,
): T {
  const v = body[key];
  if (typeof v !== "string" || !values.includes(v as T)) {
    fail(400, "invalid_request", `${key} must be one of ${values.join(", ")}.`);
  }
  return v as T;
}

export function parseNonNegativeInt(v: string): number | null {
  if (!/^\d+$/.test(v)) return null;
  const n = Number(v);
  return Number.isSafeInteger(n) ? n : null;
}

export function nameId(value: string, key: string, fail: FailFn): string {
  if (!NAME_ID_PATTERN.test(value)) {
    fail(400, "invalid_request", `${key} may use letters, digits, "_" and "-" only.`);
  }
  return value;
}

export function sourceIdValue(value: string, fail: FailFn): string {
  if (!SOURCE_ID_PATTERN.test(value)) {
    fail(400, "invalid_request", "source_id may use letters, digits, '.', '_', ':' and '-' only.");
  }
  return value;
}

export async function readJsonObject(c: Context, fail: FailFn): Promise<Obj> {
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

export function upsertValidatedSource(args: {
  repo: RsiRepo;
  sourceId: string;
  projectId: string;
  agentId: string | null;
  existing: RsiSourceRow | null;
  body: Obj;
  masterKey: Buffer;
  ssrfPolicy: SsrfPolicy;
  nowIso: string;
  makeError: (status: number, code: string, message: string) => Error;
  fail: FailFn;
}): RsiSourceRow {
  const {
    repo,
    sourceId,
    projectId,
    agentId,
    existing,
    body,
    masterKey,
    ssrfPolicy,
    nowIso,
    fail,
  } = args;

  const harnessVersion =
    body.harness_version === undefined
      ? (existing?.harnessVersion ?? null)
      : body.harness_version === null
        ? null
        : requireString(body, "harness_version", fail, 128);

  const endpointUrl =
    body.endpoint_url === undefined
      ? (existing?.endpointUrl ?? null)
      : body.endpoint_url === null
        ? null
        : validateAdapterUrl(
            requireString(body, "endpoint_url", fail, 2048),
            ssrfPolicy,
          ).toString();

  let controlTokenEnc = existing?.controlTokenEnc ?? null;
  if (body.control_token !== undefined) {
    if (body.control_token === null) {
      controlTokenEnc = null;
    } else {
      const plaintext = requireString(body, "control_token", fail, 2048).trim();
      if (plaintext === "") fail(400, "invalid_request", "control_token must not be blank.");
      controlTokenEnc = encryptControlToken(masterKey, sourceId, plaintext);
    }
  }

  const stored = repo.upsertSource({
    sourceId,
    projectId,
    agentId,
    harnessType: requireEnum(body, "harness_type", HARNESS_TYPES, fail),
    harnessVersion,
    accessLevel:
      body.access_level === undefined
        ? (existing?.accessLevel ?? "black_box")
        : requireEnum(body, "access_level", ACCESS_LEVELS, fail),
    connectionModes:
      body.connection_modes === undefined
        ? (existing?.connectionModes ?? ["push"])
        : parseConnectionModes(body.connection_modes, "connection_modes", (message) =>
            args.makeError(400, "invalid_request", message),
          ),
    capabilities:
      body.capabilities === undefined
        ? (existing?.capabilities ?? DEFAULT_CAPABILITIES)
        : parseCapabilities(body.capabilities, "capabilities", (message) =>
            args.makeError(400, "invalid_request", message),
          ),
    defaultVisibility:
      body.default_visibility === undefined
        ? (existing?.defaultVisibility ?? defaultVisibility())
        : parseVisibility(body.default_visibility, "default_visibility", (message) =>
            args.makeError(400, "invalid_request", message),
          ),
    endpointUrl,
    controlTokenEnc,
    createdAt: existing?.createdAt ?? nowIso,
    updatedAt: nowIso,
  });
  if (stored.projectId !== projectId) {
    fail(409, "source_id_taken", "That source_id belongs to another Project.");
  }
  return stored;
}

export function recordAudit(
  repo: RsiRepo,
  now: () => Date,
  entry: Omit<RsiAuditLogRow, "auditId" | "createdAt">,
): void {
  repo.insertAuditLog({
    auditId: `aud_${randomBytes(12).toString("base64url")}`,
    createdAt: now().toISOString(),
    ...entry,
  });
}

export function errorCodeOf(err: unknown): string {
  if (err instanceof ConsoleError || err instanceof RsiError) return err.code;
  return "internal";
}
