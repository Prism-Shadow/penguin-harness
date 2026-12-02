/**
 * Session API helpers shared by the server-backed commands (run / chat / the `session`
 * group / schedule). DTO shapes come from `@prismshadow/penguin-server/cli`
 * (type-only — nothing of the server is loaded at runtime).
 */
import path from "node:path";
import type {
  Connection,
  MessagesResponse,
  ModelRefDto,
  ModelsResponse,
  SessionCreateResponse,
  SessionInfo,
  SessionResponse,
  SessionsResponse,
  Messages,
} from "@prismshadow/penguin-server/cli";
import {
  getSessionInfo,
  isStandardSessionId,
  listAgentSessions,
  resolveProjectId,
  resolveSessionRef,
  ServerClient,
  shellQuoteServerOrigin,
} from "@prismshadow/penguin-server/cli";
import type { AmspRecord } from "@prismshadow/penguin-core";

import { dim } from "./render.js";

const enc = encodeURIComponent;

/**
 * `--workspace` resolution: the flag (resolved against the CLI's cwd — the server and
 * the CLI share the machine in the default flow, so a relative path means "relative to
 * where I am"), else `fallback` — the CLI's cwd historically, or the calling session's
 * Workspace when the CLI runs inside a harness agent (see callerSessionContext).
 */
export function resolveWorkspace(flag: string | undefined, fallback = process.cwd()): string {
  return flag === undefined || flag.trim() === "" ? fallback : path.resolve(flag);
}

/**
 * The calling session's live values, when this CLI runs inside a harness agent
 * (server-driven sessions inject PENGUIN_SESSION_ID into tool subprocesses): a session
 * created here defaults each UNSPECIFIED field to the caller's — workspace, the model
 * pair, approval mode and thinking level — the same inheritance `run_subagent` applies
 * to spawned children, so the two surfaces read as one convention. Per field the
 * precedence is explicit flag > caller value > the plain fallback. Null outside an
 * agent; a failed lookup warns (dim, stderr) and falls back to the plain defaults.
 */
export async function callerSessionContext(
  client: ServerClient,
  t: Messages,
  opts?: { projectId?: string; enforceProject?: boolean },
): Promise<SessionInfo | null> {
  const sessionId = process.env.PENGUIN_SESSION_ID || "";
  if (sessionId === "") return null;
  try {
    if (!isStandardSessionId(sessionId) || opts?.enforceProject === true) {
      client.bindSessionProject(sessionId, opts?.projectId ?? resolveProjectId(undefined));
    }
    return await getSessionInfo(client, sessionId);
  } catch {
    process.stderr.write(`${dim(t.client.callerDefaultsFailed(sessionId))}\n`);
    return null;
  }
}

export interface CreateSessionArgs {
  projectId: string;
  agentId: string;
  workspace?: string;
  modelId?: string;
  provider?: string;
  approvalMode?: string;
  /** `cli` for a Session `penguin run` creates; absent (`penguin chat`) is a person's conversation, `user`. */
  source?: "cli";
}

/** POST .../sessions with the CLI's client hint. */
export async function createServerSession(
  client: ServerClient,
  args: CreateSessionArgs,
): Promise<SessionInfo> {
  const { projectId, agentId, ...body } = args;
  const res = await client.request<SessionCreateResponse>(
    "POST",
    `/api/projects/${enc(projectId)}/agents/${enc(agentId)}/sessions`,
    { ...body, client: "cli" },
  );
  client.bindSessionProject(res.session.sessionId, projectId);
  return res.session;
}

/**
 * The Project's default model (`defaultModel` of GET models): what a Session created without a
 * model runs on. A read only — nothing is created. Null when the Project has none (a new Project
 * starts with none); undefined when it cannot be read, and the caller then names it generically.
 */
export async function projectDefaultModel(
  client: ServerClient,
  projectId: string,
): Promise<ModelRefDto | null | undefined> {
  try {
    const res = await client.request<ModelsResponse>(
      "GET",
      `/api/projects/${enc(projectId)}/models`,
    );
    return res.defaultModel ?? null;
  } catch {
    return undefined;
  }
}

/** PATCHes the Session's thinking level: the pin core applies from the Session's next LLM request. */
export async function pinThinkingLevel(
  client: ServerClient,
  sessionId: string,
  level: string,
): Promise<void> {
  await client.request("PATCH", `/api/sessions/${enc(sessionId)}`, { thinkingLevel: level });
}

/**
 * The longest manual title the server accepts (`PATCH /api/sessions/:id`, which the Web
 * App's "Rename chat" calls too). The server is the authority; checking here first means a
 * bad title costs no request and leaves no unnamed Session behind.
 */
export const SESSION_TITLE_MAX = 120;

/**
 * A `--title` value as the server will store it — runs of whitespace collapsed to one
 * space, then trimmed — or null when the result is empty or longer than
 * SESSION_TITLE_MAX, after printing the error and setting a non-zero exit code. Control
 * and bidi-override characters are left for the server to refuse.
 */
export function checkSessionTitle(raw: string, t: Messages): string | null {
  const title = raw.replace(/\s+/g, " ").trim();
  if (title.length > 0 && title.length <= SESSION_TITLE_MAX) return title;
  process.stderr.write(`${t.error(t.common.titleInvalid(title.length, SESSION_TITLE_MAX))}\n`);
  process.exitCode = 1;
  return null;
}

/**
 * PATCHes the Session's title — the manual rename the Web App's "Rename chat" does, which
 * the auto-title generator never overwrites. The PATCH response re-reads the row, so the
 * returned SessionInfo already carries the title as stored (no follow-up GET).
 */
export async function renameSession(
  client: ServerClient,
  sessionId: string,
  title: string,
): Promise<SessionInfo> {
  const res = await client.request<SessionResponse>("PATCH", `/api/sessions/${enc(sessionId)}`, {
    title,
  });
  return res.session;
}

export { getSessionInfo };

const SCOPE_ID_RE = /^[A-Za-z0-9_-]+$/;

function formatScopeIdFlag(flag: "--project-id" | "--agent-id", raw: string): string | null {
  const trimmed = raw.trim();
  if (!SCOPE_ID_RE.test(trimmed)) return null;
  return trimmed.startsWith("-") ? `${flag}=${trimmed}` : `${flag} ${trimmed}`;
}

/**
 * Formats validated `--project-id` / `--agent-id` (`[A-Za-z0-9_-]+` only, so an unvalidated
 * string like `QA$stage` can never trigger PowerShell interpolation) and normalized `--server`
 * flags for copy-pastable CLI hints.
 */
export function sessionScopeFlags(opts: {
  projectId?: unknown;
  agentId?: unknown;
  server?: string;
}): string {
  const parts: string[] = [];
  if (typeof opts.projectId === "string") {
    const flag = formatScopeIdFlag("--project-id", opts.projectId);
    if (flag !== null) parts.push(flag);
  }
  if (typeof opts.agentId === "string") {
    const flag = formatScopeIdFlag("--agent-id", opts.agentId);
    if (flag !== null) parts.push(flag);
  }
  if (typeof opts.server === "string" && opts.server !== "") {
    const quoted = shellQuoteServerOrigin(opts.server);
    if (quoted !== null) parts.push(`--server ${quoted}`);
  }
  return parts.join(" ");
}

/** Whether a command invocation selected a project explicitly via `--project-id` or `PENGUIN_PROJECT_ID`. */
export function hasExplicitProjectScope(opts: { projectId?: unknown }): boolean {
  return opts.projectId !== undefined || Boolean(process.env.PENGUIN_PROJECT_ID?.trim());
}

/**
 * Computes the scope flags to carry forward on `[still running]` and `chat --resume` hints,
 * retaining scope chosen via `--project-id` / `PENGUIN_PROJECT_ID`, `--agent-id` /
 * `PENGUIN_AGENT_ID`, and `--server` / `PENGUIN_API_URL` (`!conn.fromRoot`). When `conn.fromRoot`
 * is true, `--server` is intentionally omitted because `<root>/api-token` authentication requires
 * the same data root (`PENGUIN_HOME`), and `session`/`chat` carry no `--root` flag.
 */
export function activeSessionScopeFlags(
  opts: { projectId?: unknown; agentId?: unknown },
  conn: Pick<Connection, "baseUrl" | "fromRoot">,
  resolved: { projectId: string; agentId?: string; boundProject?: string },
): string {
  const hasProject =
    hasExplicitProjectScope(opts) ||
    (resolved.boundProject !== undefined && resolved.boundProject !== "default_project");
  const hasAgent =
    resolved.agentId !== undefined &&
    (opts.agentId !== undefined || Boolean(process.env.PENGUIN_AGENT_ID?.trim()));
  return sessionScopeFlags({
    ...(hasProject ? { projectId: resolved.boundProject ?? resolved.projectId } : {}),
    ...(hasAgent ? { agentId: resolved.agentId } : {}),
    ...(!conn.fromRoot ? { server: conn.baseUrl } : {}),
  });
}

/**
 * The session `session log` / `input` / `rename` act on: an explicit reference (full id or
 * unique fragment) resolves as everywhere else, and omitting it means the agent's most
 * recently active user-facing session — the same default `chat --resume` carries, off
 * `listAgentSessions` (activity-ordered, internal `subagent` and `company` sessions excluded).
 * (`rename` passes PENGUIN_SESSION_ID as the reference when it is set.)
 * The chosen id is announced on stderr as a dim `[latest]` line so the target is never
 * ambiguous and `--json` on stdout stays parseable.
 *
 * Returns null when the agent has no sessions at all, after printing one line pointing
 * at `penguin run` / `penguin chat` and setting a non-zero exit code.
 */
export async function resolveSessionTarget(
  client: ServerClient,
  args: { ref: string | undefined; projectId: string; agentId: string },
  t: Messages,
): Promise<string | null> {
  const { ref, projectId, agentId } = args;
  if (ref !== undefined) return await resolveSessionRef(client, projectId, ref, t);
  const latest = (await listAgentSessions(client, projectId, agentId))[0];
  if (latest === undefined) {
    process.stderr.write(`${t.error(t.client.noSessionsYet(agentId, projectId))}\n`);
    process.exitCode = 1;
    return null;
  }
  process.stderr.write(`${dim(t.client.latestSession(latest.sessionId))}\n`);
  return latest.sessionId;
}

/** GET /messages — full history messages (rendered through renderHistory). */
export async function getSessionMessages(
  client: ServerClient,
  sessionId: string,
): Promise<AmspRecord[]> {
  const res = await client.request<MessagesResponse>(
    "GET",
    `/api/sessions/${enc(sessionId)}/messages`,
  );
  // MessagesResponse messages are records plus an optional tracePosition tag the
  // renderer ignores.
  return res.messages as unknown as AmspRecord[];
}
