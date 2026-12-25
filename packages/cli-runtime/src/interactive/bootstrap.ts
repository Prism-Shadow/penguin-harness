/**
 * UI-neutral bootstrap for interactive sessions: connects to the server, resolves project and
 * agent ids, resumes an existing Session (`--resume`) or prepares a lazy `PendingSession` with
 * caller-context inheritance, reads the Project's models, and computes model readiness and
 * banner metadata.
 */
import type {
  Messages,
  ModelsResponse,
  SessionInfo,
  SessionResponse,
} from "@prismshadow/penguin-server/cli";
import {
  connectionLabel,
  listAgentSessions,
  resolveAgentId,
  resolveConnection,
  resolveProjectId,
  resolveSessionRef,
  ServerClient,
} from "@prismshadow/penguin-server/cli";
import { modelReadiness, modelReadinessNotice } from "../model-readiness.js";
import {
  callerSessionContext,
  getSessionInfo,
  pinThinkingLevel,
  projectModels,
  resolveWorkspace,
} from "../server-session.js";
import type { ModelTarget } from "../switch-model-command.js";
import type { InteractiveBannerInfo, InteractiveLaunchOptions, PendingSession } from "./types.js";

export interface InteractiveBootstrap {
  readonly client: ServerClient;
  readonly projectId: string;
  readonly agentId: string;
  /** Raw `--project-id` CLI option (omitted when defaulted; used for copy-pastable resume hints). */
  readonly rawProjectId: string | undefined;
  /** Raw `--agent-id` CLI option (omitted when defaulted; used for copy-pastable resume hints). */
  readonly rawAgentId: string | undefined;
  /** Existing Session when started with `--resume`, null for a lazy fresh chat. */
  readonly session: SessionInfo | null;
  /** Settings the first message will create a Session with (null under `--resume`). */
  readonly pending: PendingSession | null;
  /** Project models read for a fresh chat (undefined on `--resume` or if unreadable). */
  readonly models: ModelsResponse | undefined;
  /**
   * The Project's default model when the fresh chat named no explicit model:
   * - `{ provider, modelId }` when configured,
   * - `null` when the Project has no default model,
   * - `undefined` when unread or not applicable.
   */
  readonly projectDefault: ModelTarget | null | undefined;
  readonly resumed: boolean;
  readonly readinessNotice: string | null;
  readonly banner: InteractiveBannerInfo;
}

export type BootstrapResult =
  { ok: true; bootstrap: InteractiveBootstrap } | { ok: false; reason: "no_session" };

/**
 * Checks whether a pending model target (or the Project's default when `target` is omitted)
 * can run, returning a localized `penguin config` notice when it cannot, or null when ready.
 */
export function checkModelReadinessNotice(
  models: ModelsResponse | undefined,
  target: ModelTarget | undefined,
  projectId: string,
  client: ServerClient,
  t: Messages,
): string | null {
  if (models === undefined) return null;
  return modelReadinessNotice(
    modelReadiness(models, target),
    projectId,
    t,
    client.conn.loopback ? undefined : client.conn.baseUrl,
  );
}

/** Label standing in for the Project's default model when none is configured or it was unreadable. */
export function formatNoModelLabel(
  projectDefault: ModelTarget | null | undefined,
  t: Messages,
): string {
  return projectDefault === null ? t.chatNoDefaultModel() : t.chatProjectDefaultModel();
}

/**
 * Copy-pastable resume command for one Session, preserving explicit `--project-id` /
 * `--agent-id` flags so the command works as-is.
 */
export function formatResumeCommand(
  sessionId: string,
  opts: { projectId?: string; agentId?: string; command?: string } = {},
): string {
  const base = opts.command ?? "penguin chat";
  return (
    `${base} --resume ${sessionId}` +
    (opts.projectId ? ` --project-id ${opts.projectId}` : "") +
    (opts.agentId ? ` --agent-id ${opts.agentId}` : "")
  );
}

/**
 * Connects to the server and prepares initial state for an interactive session without writing
 * any terminal output or creating a new Session on the server.
 */
export async function bootstrapInteractiveSession(
  opts: InteractiveLaunchOptions,
  t: Messages,
): Promise<BootstrapResult> {
  const client = new ServerClient(await resolveConnection({ server: opts.server }, t), t);
  const projectId = resolveProjectId(opts.projectId);
  const agentId = resolveAgentId(opts.agentId);

  let session: SessionInfo | null = null;
  let pending: PendingSession | null = null;
  const resumed = opts.resume !== undefined;

  if (resumed) {
    let sessionId: string | undefined;
    if (typeof opts.resume === "string") {
      sessionId = await resolveSessionRef(client, projectId, opts.resume, t);
    } else {
      // The agent's most recently active Session (the list leads with it).
      sessionId = (await listAgentSessions(client, projectId, agentId))[0]?.sessionId;
    }
    if (!sessionId) return { ok: false, reason: "no_session" };

    let loaded = await getSessionInfo(client, sessionId);
    if (opts.approve !== undefined) {
      const patched = await client.request<Partial<SessionResponse> | undefined>(
        "PATCH",
        `/api/sessions/${loaded.sessionId}`,
        { approvalMode: opts.approvalMode },
      );
      loaded = {
        ...loaded,
        approvalMode:
          patched?.session?.approvalMode ?? (opts.approvalMode as SessionInfo["approvalMode"]),
      };
    }
    // The thinking level is pinned on the Session (PATCH) and core applies it from the next
    // LLM request — `--thinking` under `--resume` pins the existing Session the same way.
    if (opts.thinking) {
      await pinThinkingLevel(client, loaded.sessionId, opts.thinking);
      loaded = { ...loaded, thinkingLevel: opts.thinking };
    }
    session = loaded;
  } else {
    // Inside a harness agent, unspecified fields default to the CALLING session's values
    // (explicit flag > caller value > plain fallback).
    const caller = await callerSessionContext(client, t);
    const thinking = opts.thinking ?? caller?.thinkingLevel;
    pending = {
      workspace: resolveWorkspace(opts.workspace, caller?.workspace),
      ...(opts.modelId
        ? { modelId: opts.modelId, provider: opts.provider }
        : caller
          ? { modelId: caller.modelId, provider: caller.provider }
          : {}),
      ...(opts.approve !== undefined
        ? { approvalMode: opts.approvalMode }
        : caller
          ? { approvalMode: caller.approvalMode }
          : {}),
      ...(thinking ? { thinkingLevel: thinking } : {}),
    };
  }

  // A new chat reads the Project's models (read-only) so the banner names the default model
  // and surfaces any readiness issue before a message is typed.
  const models = pending !== null ? await projectModels(client, projectId) : undefined;
  const projectDefault =
    pending !== null && pending.modelId === undefined
      ? models === undefined
        ? undefined
        : (models.defaultModel ?? null)
      : undefined;

  const readinessNotice =
    pending !== null
      ? checkModelReadinessNotice(
          models,
          pending.modelId !== undefined
            ? { provider: pending.provider ?? "", modelId: pending.modelId }
            : undefined,
          projectId,
          client,
          t,
        )
      : null;

  const modelDisplay =
    session?.modelId ??
    pending?.modelId ??
    projectDefault?.modelId ??
    formatNoModelLabel(projectDefault, t);

  const banner: InteractiveBannerInfo = {
    agentId: session?.agentId ?? agentId,
    workspace: session?.workspace ?? pending?.workspace ?? "",
    modelDisplay,
    connectionLabel: connectionLabel(client.conn),
    readinessNotice,
    isNewConversation: session === null,
  };

  return {
    ok: true,
    bootstrap: {
      client,
      projectId,
      agentId,
      rawProjectId: opts.projectId,
      rawAgentId: opts.agentId,
      session,
      pending,
      models,
      projectDefault,
      resumed,
      readinessNotice,
      banner,
    },
  };
}
