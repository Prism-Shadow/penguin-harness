/**
 * The Agent API's public routes, `/api/amsp/v1` — mounted in front of the cookie gate, since an
 * external program has no cookie: the key, when there is one, is all it presents.
 *
 *   GET  /agents/:projectId/:agentId                  the Agent's name and description
 *   POST /agents/:projectId/:agentId/runs             one run, streamed (run-stream.ts)
 *   GET  /sessions/:sessionId                         an API Session's state and model
 *   GET  /sessions/:sessionId/stream                  the Session stream (session-stream.ts)
 *   GET  /sessions/:sessionId/messages                its history (services/session-history.ts)
 *   GET  /sessions/:sessionId/trace-image             an image a history page references
 *   GET  /sessions/:sessionId/approvals               the calls waiting on a decision (approvals.ts)
 *   POST /sessions/:sessionId/tasks                   a run that does not hold the connection
 *   POST /sessions/:sessionId/abort                   202 interrupted / 204 nothing running
 *   POST /sessions/:sessionId/approvals/:toolCallId   answer a pending approval
 *   *    anything else                                404 not_found (JSON, never the SPA)
 *
 * The Session routes serve the same handlers as the Web App's `/api/sessions/:sessionId/…`, for
 * an API Session of the key's Agent; a history page's image references point at this prefix.
 * What this group writes never names a `penguin-file:` scratchpad reference: a full read, a live
 * tail and every stream frame carry `…/trace-image?name=` URLs in its place.
 *
 * CORS (cors.ts): a preflight is always answered; `Access-Control-Allow-Origin: *` goes only on
 * requests that carry `Authorization`, the global 413/415 refusals included. The `/api/*` CSRF
 * guard (JSON-only writes) stays in force; nothing here reads a cookie.
 *
 * One route of the family sits behind the cookie gate instead: the API tab's Try it,
 * `POST /api/projects/:projectId/agents/:agentId/api/try` (try-route.ts), the runs route's
 * handler for the Project owner's sign-in in place of a key.
 */
import { Hono } from "hono";
import type { AgentResponse, SessionResponse, TaskResponse } from "@prismshadow/amsp";
import type { AppEnv } from "@prismshadow/penguin-library-auth/middleware";
import { HttpError } from "@prismshadow/penguin-library-http/errors";
import { readJson, requireEnum } from "../http/validate.js";
import { DEFAULT_API_CONCURRENT_RUNS } from "@prismshadow/penguin-library-agent-api/agent-api";
import type { AgentConfig } from "@prismshadow/penguin-library-agent/contract";
import type { Settings } from "@prismshadow/penguin-library-setting";
import { toAttachmentLimits } from "@prismshadow/penguin-library-setting/attachment-limits";
import {
  sessionMessages,
  sessionTraceImage,
} from "@prismshadow/penguin-library-trace/session-history";
import type { SessionHistoryDeps } from "@prismshadow/penguin-library-trace/session-history";
import { reserveStart } from "./admission.js";
import { pendingApprovals } from "./approvals.js";
import type { ApprovalsDeps } from "./approvals.js";
import { AMSP_PREFIX, amspCors } from "./cors.js";
import { amspGate, requireAgentApiOn, requireApiSession } from "./gate.js";
import type { AmspEnv, AmspGateDeps } from "./gate.js";
import { parseRunInput } from "./run-input.js";
import { runStream } from "./run-stream.js";
import type { RunStreamDeps } from "./run-stream.js";
import { amspSessionStream } from "./session-stream.js";
import { sessionStreamOf } from "../http/sse.js";

export interface AmspRouteDeps
  extends
    Omit<AmspGateDeps, "settings" | "agentConfig">,
    Omit<RunStreamDeps, "settings" | "manager"> {
  settings: Pick<Settings, "getAgentApiEnabled" | "getAttachmentLimitsMb">;
  agentConfig: Pick<AgentConfig, "exists" | "readCardMeta">;
  traceService: SessionHistoryDeps["traceService"];
  manager: RunStreamDeps["manager"] &
    SessionHistoryDeps["manager"] &
    ApprovalsDeps["manager"] & {
      decideApproval(sessionId: string, toolCallId: string, decision: "allow" | "deny"): boolean;
      endQuiescenceWaits(sessionId: string): boolean;
      replaySessionAfter: Parameters<typeof sessionStreamOf>[0]["replaySessionAfter"];
    };
}

/** Where this group serves a Session's routes: a history page's image references point here. */
const SESSIONS_BASE = `${AMSP_PREFIX}/sessions`;

export function amspRoutes(deps: AmspRouteDeps): Hono<AppEnv> {
  const app = new Hono<AmspEnv>();

  app.use("*", amspCors);

  app.use("*", amspGate(AMSP_PREFIX, deps));

  app.get("/agents/:projectId/:agentId", async (c) => {
    const { projectId, agentId } = c.var.amsp;
    const meta = await deps.agentConfig.readCardMeta(projectId, agentId);
    const body: AgentResponse = {
      agent: {
        id: `${projectId}/${agentId}`,
        ...(meta.name !== undefined ? { name: meta.name } : {}),
        ...(meta.description !== undefined ? { description: meta.description } : {}),
      },
    };
    return c.json(body);
  });

  app.post("/agents/:projectId/:agentId/runs", (c) => runStream(c, deps, SESSIONS_BASE));

  app.get("/sessions/:sessionId", (c) => {
    const { projectId, agentId, session } = c.var.amsp;
    const row = session!;
    const body: SessionResponse = {
      session: {
        id: row.sessionId,
        agent: `${projectId}/${agentId}`,
        status: deps.manager.statusOf(row.sessionId),
        provider: row.provider,
        model_id: row.modelId,
        created_at: row.createdAt,
        last_active_at: row.lastActiveAt,
      },
    };
    return c.json(body);
  });

  app.get("/sessions/:sessionId/stream", (c) =>
    amspSessionStream(
      c,
      sessionStreamOf(deps.manager, c.var.amsp.session!.sessionId),
      { sessionId: c.var.amsp.session!.sessionId, imageBase: SESSIONS_BASE },
      {
        authorize: () => {
          requireAgentApiOn(deps.settings);
          requireApiSession(deps, c.var.amsp.session!.sessionId, c.req.header("authorization"));
        },
      },
    ),
  );

  // No `penguin-file:` reference leaves this door: an API client has no scratchpad.
  app.get("/sessions/:sessionId/messages", (c) =>
    sessionMessages(c, deps, c.var.amsp.session!, SESSIONS_BASE, true),
  );

  app.get("/sessions/:sessionId/trace-image", (c) =>
    sessionTraceImage(c, deps, c.var.amsp.session!),
  );

  app.get("/sessions/:sessionId/approvals", (c) =>
    pendingApprovals(c, deps, c.var.amsp.session!.sessionId),
  );

  // A run on the Session that does not hold the connection: read it on the Session stream.
  // Admission is the runs route's (409 when busy, never queued; 429 at the Agent's limit), and
  // it takes the same `input`. A goal is not offered here.
  app.post("/sessions/:sessionId/tasks", async (c) => {
    const { projectId, agentId, keyId, session } = c.var.amsp;
    const sessionId = session!.sessionId;
    const body = await readJson(c);
    const input = parseRunInput(
      body.input,
      toAttachmentLimits(deps.settings.getAttachmentLimitsMb()).totalBytes,
    );
    const limit =
      deps.agentApi.get(projectId, agentId)?.maxConcurrentRuns ?? DEFAULT_API_CONCURRENT_RUNS;
    const slot = reserveStart(deps, projectId, agentId, sessionId, limit);
    try {
      if (keyId !== null) deps.agentApi.touchKey(keyId, deps.now().toISOString());
      await deps.manager.startTask(sessionId, input);
    } finally {
      slot.release();
    }
    return c.json({ session_id: sessionId } satisfies TaskResponse, 202);
  });

  app.post("/sessions/:sessionId/abort", (c) => {
    const sessionId = c.var.amsp.session!.sessionId;
    // Pending approvals are denied first, then the run is signalled; a run stream stays open
    // until it ends with [DONE], the run's records saying it was aborted. A run waiting on an
    // idle Session for owed background reports ends at once instead, with its last Task's
    // answer; the background work is not stopped (05 「一次性调用方等到静默」).
    const stopped = deps.manager.abortTask(sessionId);
    const waitEnded = deps.manager.endQuiescenceWaits(sessionId);
    return c.body(null, stopped || waitEnded ? 202 : 204);
  });

  app.post("/sessions/:sessionId/approvals/:toolCallId", async (c) => {
    const sessionId = c.var.amsp.session!.sessionId;
    const toolCallId = c.req.param("toolCallId");
    const body = await readJson(c);
    const decision = requireEnum(body, "decision", ["allow", "deny"] as const);
    // The same registry the Web App's approval card answers: whichever answer comes first wins.
    if (!deps.manager.decideApproval(sessionId, toolCallId, decision)) {
      throw new HttpError(
        404,
        "approval_not_found",
        "No pending approval for this tool call (already decided, or unknown).",
      );
    }
    return c.body(null, 204);
  });

  // The group owns its prefix: an unknown path is a JSON 404, never the SPA or the cookie gate's 401.
  app.all("/*", () => {
    throw new HttpError(404, "not_found", "Not found.");
  });

  return app as unknown as Hono<AppEnv>;
}
