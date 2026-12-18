/**
 * Trusted server operator opt-in for Codex session hooks on normal CLI/Web Sessions.
 * Read once at startup from PENGUIN_SESSION_HOOK_GRANTS (absent/empty/invalid = off;
 * exact "review" = log bounded JSON-escaped metadata + reviewId to stderr, never allow;
 * exact comma-separated SHA256 ids = allow matched grants only).
 */
import { createHash } from "node:crypto";
import path from "node:path";
import type { SessionEventConfig, SessionHookGrant } from "@prismshadow/penguin-core";

const SERVICE_IDENTITY = "penguin-server";
const SHA256_HEX = /^[0-9a-f]{64}$/i;
const MAX_FIELD_LEN = 256;
const MAX_LOG_LINES = 64;

function canonicalize(value: unknown, seen = new WeakSet<object>()): unknown {
  if (value === null || typeof value !== "object") return value;
  if (seen.has(value)) throw new TypeError("cyclic value");
  seen.add(value);
  try {
    const toJson = (value as { toJSON?: unknown }).toJSON;
    if (typeof toJson === "function") return canonicalize(toJson.call(value), seen);
    if (Array.isArray(value)) return value.map((item) => canonicalize(item, seen));
    const sorted = Object.create(null) as Record<string, unknown>;
    for (const key of Object.keys(value as Record<string, unknown>).sort()) {
      sorted[key] = canonicalize((value as Record<string, unknown>)[key], seen);
    }
    return sorted;
  } finally {
    seen.delete(value);
  }
}

function serializeHandler(handler: unknown): string | undefined {
  if (handler === null || typeof handler !== "object" || Array.isArray(handler)) return undefined;
  const rec = handler as Record<string, unknown>;
  const nonEmpty = (v: unknown): boolean => typeof v === "string" && v.length > 0;
  if (!nonEmpty(rec.type)) return undefined;
  if (rec.type === "command" && !nonEmpty(rec.command)) return undefined;
  if (rec.type === "mcp_tool" && (!nonEmpty(rec.server) || !nonEmpty(rec.tool))) return undefined;
  try {
    return JSON.stringify(canonicalize(rec));
  } catch {
    return undefined;
  }
}

export function createServerSessionEvents(
  root: string,
  raw: string | undefined,
  write: (line: string) => void = (line) => {
    process.stderr.write(`${line}\n`);
  },
): SessionEventConfig | undefined {
  if (!root.trim() || !raw || raw.trim() === "") return undefined;
  const review = raw === "review";
  const ids = review ? [] : raw.split(",").map((part) => part.trim());
  if (!review && ids.some((id) => !SHA256_HEX.test(id))) return undefined;
  const allowed = review ? null : new Set(ids.map((id) => id.toLowerCase()));
  const dataRoot = path.resolve(root);
  const reviewed = new Set<string>();
  let diagnostics = 0;
  const bound = (s: string): string =>
    s.length > MAX_FIELD_LEN ? `${s.slice(0, MAX_FIELD_LEN - 3)}...` : s;
  const safeJson = (value: unknown): string =>
    JSON.stringify(value).replace(
      /[\u007f-\u009f\u2028-\u202e\u2066-\u2069]/g,
      (ch) => `\\u${ch.charCodeAt(0).toString(16).padStart(4, "0")}`,
    );

  return {
    identity: SERVICE_IDENTITY,
    authorize: (grant: SessionHookGrant): boolean => {
      const handlerJson = serializeHandler(grant.handler);
      const parts = [
        grant.identity,
        grant.hostname,
        dataRoot,
        grant.projectId,
        grant.agentId,
        grant.workspaceDir,
        grant.file,
        grant.event,
        handlerJson,
        grant.digest,
      ];
      if (
        grant.identity !== SERVICE_IDENTITY ||
        parts.some((v) => typeof v !== "string" || v.length === 0)
      ) {
        return false;
      }
      const id = createHash("sha256")
        .update(JSON.stringify(["penguin-session-hook-grant-v1", ...parts]))
        .digest("hex");
      if (review) {
        if (!reviewed.has(id) && reviewed.size < MAX_LOG_LINES) {
          reviewed.add(id);
          write(
            safeJson({
              kind: "session_hook_review",
              reviewId: id,
              identity: bound(grant.identity),
              hostname: bound(grant.hostname),
              dataRoot: bound(dataRoot),
              projectId: bound(grant.projectId),
              agentId: bound(grant.agentId),
              workspaceDir: bound(grant.workspaceDir),
              file: bound(grant.file),
              event: bound(grant.event),
              digest: bound(grant.digest),
            }),
          );
        }
        return false;
      }
      return allowed !== null && allowed.has(id);
    },
    onDiagnostic: (message: string): void => {
      if (diagnostics < MAX_LOG_LINES) {
        diagnostics += 1;
        write(safeJson({ kind: "session_hook_diagnostic", message: bound(message) }));
      }
    },
  };
}
