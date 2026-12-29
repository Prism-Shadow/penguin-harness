/**
 * Session HTTP route wire shapes — pure DTO contract for the session domain.
 * Re-exported by `@prismshadow/penguin-server/api` and consumed by `library/platform` and `packages/web`.
 */
import type { AmspRecord, SessionSource, ToolCallPayload } from "@prismshadow/amsp";
import type {
  BackgroundCommandInfo,
  BackgroundSubagentInfo,
  CompactAvailability,
  UnsavedReason,
} from "@prismshadow/penguin-core";
import type {
  ApprovalReason as CoreApprovalReason,
  OutsidePath,
  ThinkingLevelName,
} from "@prismshadow/penguin-core/interfaces";
import type { SkippedPath, SkippedPaths } from "@prismshadow/penguin-library-http/types";

export type MessagingChannel = "feishu" | "telegram" | "qq" | "wechat";

/** Session grouping category: active (normal) vs archived. */
export type SessionCategory = "active" | "archived";

/** Session totals per category. */
export type SessionCategoryCounts = Record<SessionCategory, number>;

export interface ContextToolShare {
  name: string;
  tokens: number;
}

export interface ContextFileShare {
  /**
   * Workspace-relative when the file is inside the Session's Workspace; otherwise absolute, with
   * the home directory shortened to `~`. Spellings that resolve to the same file are one row.
   */
  path: string;
  tokens: number;
  /** How many calls of each file tool named the file in this context. */
  ops: { read: number; edit: number; write: number };
}

export interface SessionContextParts {
  systemPrompt: number;
  toolDefs: number;
  userMessages: number;
  assistantMessages: number;
  toolRequests: number;
  toolResults: number;
  /** Sum of the six parts. */
  total: number;
  /** Tools ranked by the context their traffic occupies, descending; at most five. */
  topTools: ContextToolShare[];
  /** Files ranked by the context their file-tool traffic occupies, descending; at most five. */
  topFiles: ContextFileShare[];
  /**
   * A completed compaction closed the context these figures describe, and the next one has not
   * been written yet: the composition is of what was compacted away, not of what the model now
   * carries. The same state in which the chat page's context ring shows `—`.
   */
  contextClosed: boolean;
}

/**
 * Location of one record in a Session's append-only Trace. It never changes, but for one case: a
 * record that a nearly full disk refused is written later, ahead of those already there.
 */
export interface TracePosition {
  /** Trace shard index (`001` on disk becomes `1`). */
  fileIndex: number;
  /** Zero-based record ordinal within the parsed shard. */
  ordinal: number;
}

// ---------------------------------------------------------------------------
// The session routes' wire shapes — this domain's own contract (moved from the
// server's api/types.ts; the server's api contract re-exports them unchanged).
// ---------------------------------------------------------------------------

/** `GET /api/sessions/:id/context`: the message-derived composition plus where compaction will fire. */
export interface SessionContextResponse extends SessionContextParts {
  /**
   * Occupancy (tokens) at which this Session's next Request triggers context compaction: the
   * Agent's configured `compaction.max_context_length`, capped by what the model's context window
   * leaves room for. Null when compaction is disabled, when the Agent's config could not be read,
   * or when the derived threshold is not below the window — nothing to mark inside the gauge.
   */
  compactionThreshold: number | null;
}

/**
 * GET /api/projects/:projectId/agents/:agentId/sessions. Every query parameter is optional:
 *
 * - `order`: `created` (the default) lists newest creation first; `activity` lists most recent
 *   `lastActiveAt` first, ties broken by `sessionId` descending, both compared as plain strings
 *   (code points, never locale collation) so a client can compute the same order.
 * - `limit` (1–1000) with `offset` (≥ 0): an offset page, in either order. Offsets suit only the
 *   `created` order, which activity never reshuffles.
 * - `before=<lastActiveAt>,<sessionId>` with `limit`: under `order=activity` only, the rows
 *   strictly below that cursor — the key of the last row the client holds. A row that becomes
 *   active between pages moves above the cursor and is not served again, and no other row is
 *   skipped (`session_state` tells the client about the moved one). 400 without
 *   `order=activity`, beside `offset`, without `limit`, or when not a parseable stamp and a
 *   valid id split at the first comma.
 * - `category`, `workspaceGroup`, `excludeOrg=1` filter before paging; `counts=1` adds the
 *   whole-list totals below, which no cursor or offset narrows. A request with `category`,
 *   `workspaceGroup` or `counts=1` leaves every `subagent` and `company` Session out of the page
 *   and the totals (they are in no category); one with none of them serves every row.
 */
export interface SessionsResponse {
  /**
   * The page. With `excludeOrg=1` on the request, the rows an organization owns — its desk
   * and ticket sessions and the sub-sessions they spawned — are left out of it and of every
   * total below, so a caller drawing the user's own conversations is never handed a total
   * for rows it will not be handed. Without the flag every row is served, whichever client
   * created it.
   */
  sessions: SessionInfo[];
  /** Present when the request asked for counts (`counts=1`): totals per category over the full list, not just the returned page. */
  counts?: SessionCategoryCounts;
  /**
   * Present with `counts`: the same totals broken down by Workspace path (only paths
   * with at least one Session appear). The sidebar's workspace grouping decides each
   * group's existence and "More" from its own active share, so a group never advertises
   * content that lives in other Workspaces.
   */
  workspaceCounts?: Record<string, SessionCategoryCounts>;
  /**
   * Present with `counts`: each Workspace path's newest Session (any category), as its
   * `createdAt` — the Workspace picker's "recently used", which counts every Session that
   * worked there.
   */
  workspaceLatest?: Record<string, string>;
  /**
   * Present with `counts`: when an `active` Session of each Workspace path was last worked in
   * (the newest `lastActiveAt`; a path holding none is absent). With `workspaceCounts` this is
   * what lets the sidebar list every Workspace that holds conversations and place the groups by
   * recency before — or without — loading any of their rows; an archived Session does not move a
   * group it is not shown in.
   */
  workspaceLatestActive?: Record<string, string>;
  /**
   * Present with `counts`: the user's own `archived` conversations (`source` `user`) with a run
   * going on, whatever the category, the group or the page asked for. Archiving stops no work,
   * and no list of active Sessions holds them, so what one of them asks would reach nobody.
   */
  archivedAtWork?: SessionInfo[];
}

export interface SessionCreateRequest {
  /** Upstream id of the session's model; always sent together with provider. Omit both for the Project's default Model. */
  modelId?: string;
  /**
   * Provider group for `modelId`. A model reference is always a complete
   * (provider, modelId) pair — the provider is never inferred, so sending one field
   * without the other returns 400 instead of being resolved.
   */
  provider?: string;
  /** Any existing directory on the server; defaults to auto-creating a temporary Workspace. */
  workspace?: string;
  /**
   * Defaults to the mode the Project pins for new chats, then the default sandbox preset's, then
   * allow-all.
   */
  approvalMode?: ApprovalMode;
  /**
   * The default the creator showed the person, who left it as it was. The defaults can change
   * between the two: the Session starts with the stricter of this mode and the default it has by
   * then, so it never asks less than was shown. Ignored when `approvalMode` is named.
   */
  shownApprovalMode?: ApprovalMode;
  /**
   * The Session's sandbox policy; either half omitted takes the server's Sandbox settings.
   * A non-admin may not pick anything looser than those settings (403 `sandbox_forbidden`).
   */
  sandbox?: Partial<SessionSandbox>;
  /**
   * What the sender's page showed of the two: the Session starts with this or stricter, whatever
   * the defaults have become since the page read them. It holds for a value named above too, so
   * a page leaves out the half the person picked.
   */
  noLooserThan?: ShownPermission;
  /**
   * The key of the message this Session is made for (TaskCreateRequest.messageKey). The same
   * request again, when the first got no answer, is answered with the Session made then.
   */
  messageKey?: string;
  /**
   * Creating-client hint stored on the Session row: "cli" when the CLI creates the
   * Session through the API, "org" when the organization runtime opened it (a desk or a
   * ticket session — company mode's own, kept out of development mode's lists whether or
   * not the organization still exists); defaults to "web". A REQUEST may send only "web" or
   * "cli": the runtime writes "org" by calling the service directly, so no caller can claim
   * an organization's provenance for its own Session. Lists serve every row regardless of
   * client unless asked for the user's own rows only (`excludeOrg=1`), which is what
   * development mode's session list asks for.
   */
  client?: "web" | "cli" | "org";
  /**
   * The Session's source, when it is not a person's conversation: only `cli` is accepted from
   * a client (`penguin run` sends it); every other source is the server's own to write, and
   * absent means `user`. The retired `benchmark` is still accepted, as `cli`, until 0.3.0, for
   * an older CLI or Web App that still sends it.
   */
  source?: "cli";
}

export interface SessionCreateResponse {
  session: SessionInfo;
}

export interface SessionForkRequest {
  /** The final root assistant text record of the completed Task to keep. */
  position: TracePosition;
  /** When that record was written (its `timestamp`, ms): a position that has another record by now is refused. */
  atMs?: number;
}

export interface SessionForkResponse {
  session: SessionInfo;
}

/**
 * DELETE /api/sessions/:sessionId when the deletion left files on disk (200; 204 when it left
 * nothing). The Session and its subagent children are deleted either way — gone from every list,
 * their records removed; what is named here are the files of their scratchpads and Traces the
 * operating system would not let the server remove (another user's folder, a file a program holds
 * open), each with the OS's code. They stay until a person removes them.
 */
export type SessionDeleteResponse = SkippedPaths;

export interface SessionPatchRequest {
  /**
   * 409 `approval_follows_parent` on a subagent's Session when it is looser than the mode of the
   * Session that spawned it: a subagent's never is.
   */
  approvalMode?: ApprovalMode;
  /**
   * Change this Session's sandbox policy; applies from its next command. A non-admin may not
   * pick anything looser than the server's Sandbox settings (403 `sandbox_forbidden`).
   */
  sandbox?: Partial<SessionSandbox>;
  /**
   * Pin this Session's thinking level (`none | low | medium | high | xhigh | max`, anything else
   * is a 400). It replaces the Agent-config fallback for this Session and applies from the
   * very next LLM request — soft-limited: a mid-context change is allowed, at the cost of
   * the provider's cached context, which is why the picker advises compacting first. There
   * is no unpin: the picker only offers concrete levels.
   */
  thinkingLevel?: ThinkingLevelName;
  /**
   * `true` archives (clears the keep mark); `false` unarchives and writes the keep mark, so a
   * background Session stays in the sidebar through later runs. Announced as `session_archived`.
   * 409 `session_not_listed` on a `subagent` or `company` Session, which is in no list.
   */
  archived?: boolean;
  /** Manual rename; non-empty string, overrides the auto-generated title. */
  title?: string;
}

/** Goal-mode run state, read from the Session's GOAL.json — the goal plugin's file (the chat page's banner restores from it; a live status on an idle Session reads as `aborted`). */
export interface GoalStateView {
  objective: string;
  status: "active" | "complete" | "blocked" | "budget_limited" | "aborted";
  /** Token budget; -1 = unlimited. */
  budget: number;
  used: number;
  rounds: number;
}

export interface GoalResponse {
  /** The Session's most recent goal run; null if it never ran one. */
  goal: GoalStateView | null;
}

/**
 * `POST /api/sessions/:sessionId/switch-model`: switch this Session to another model in place.
 * The running context is closed on the model it ran on, then the next one opens on the target.
 *
 * - **202** {@link TaskCreateResponse} — the switch streams, the Session status `compacting`.
 *   A context with a completed turn is closed by an ordinary `manual` compaction pair (always
 *   summarize); one without — just compacted, or its first request never finished — has
 *   nothing to summarize and streams no pair. Then come the new context's opener records
 *   and the switch's `session_update`: its `provider` / `model_id` name the model the Session
 *   now runs on, the Session reads report that pair from this record on, and `task_state`
 *   turns idle after the switch. The new context's `session_meta` streams with the next
 *   message, when its Trace file opens.
 *   When the summary cannot be had — the model the Session is on is no longer configured or
 *   has no credential (it is then sent nothing, and no pair streams), or the compaction ends
 *   without a summary — the switch still completes, by Trace handoff: right
 *   after the `session_update` comes a user text that is one whole `[model_switch_from]` block
 *   whose `session` is this Session, naming the Trace file of the context it left. Only a
 *   stopped compaction (`aborted`), or a `fatal` one (the next context could not be opened on the
 *   target; its `error_message` says why), means no switch: no `session_update` follows and the
 *   Session keeps its model and its context.
 * - **200** {@link SessionResponse} — a Session that never ran has no context to close: it
 *   switched inside the request, and nothing is streamed.
 * - **409**, one code per refusal, before any event: `task_in_progress` / `compacting` (busy),
 *   `same_model`, `model_not_configured` (the target is not in the Project config), and
 *   `model_unavailable` (its client cannot be constructed, e.g. no credential). Both are about
 *   the target: a Session whose own model can no longer be reached is loaded for the switch
 *   anyway, and hands its history over.
 */
export interface SessionSwitchModelRequest {
  /** Provider group of the target model. */
  provider: string;
  /** Upstream model_id of the target model. */
  modelId: string;
  /** Wait for an idle boundary if busy. A later confirmed pick replaces the waiting target. */
  whenIdle?: boolean;
}

export interface TaskCreateResponse {
  /** Current actual session_id: a Trace-less invalid Session self-heals and returns a new id; the frontend updates its route accordingly. */
  sessionId: string;
  /** True when `queueIfBusy`, `interrupt` or `steerIfBusy` enqueued the input instead of starting it (absent/false: the task started). */
  queued?: boolean;
  /** True when `steerIfBusy` gave the input to the running Task as steering (no new Task). */
  steered?: boolean;
}

/**
 * GET /api/sessions/:id/sent/:messageKey: whether a message whose answer never came was taken
 * (TaskCreateRequest.messageKey). One that is still being taken in is waited for.
 */
export interface SentMessageResponse {
  /** What it was answered with; absent when no message was taken under this key. */
  taken?: TaskCreateResponse;
  /** For how long (ms) this server has kept every key: it cannot speak for an older message. */
  keptMs: number;
}

/**
 * POST /api/sessions/:id/interrupt: send one waiting message now — the queued follow-up
 * `followUpId` names, or the undelivered steering message `steerId` names (exactly one; 400
 * otherwise). It goes to the head of the follow-up queue and the run is aborted (see
 * TaskCreateRequest.interrupt); a follow-up keeps its id. 202; 409 `follow_up_started` when
 * the follow-up already started, 409 `not_pending` when the steering already reached the model.
 */
export type InterruptRequest = { followUpId: string } | { steerId: string };

/**
 * Mid-run steering (POST /api/sessions/:id/steer): a user message for the **running** Task,
 * delivered by core between turns as a standalone `[user_steering]` user message. 202 on
 * queue; 409 `not_running` when no Task is in progress (the frontend falls back to a normal
 * task POST).
 */
export interface SteerRequest {
  /** Message text (trimmed server-side); may be empty when `images` or `files` carries the message. */
  text: string;
  /**
   * Images sent with the steering message (`data:` or http(s) URLs, same rule as
   * `TaskInputPart.image_url`): written to the Session scratchpad and named by path lines in
   * the `[user_steering]` text, and on a vision model also delivered as user image messages
   * right behind it, exactly as a Prompt's images are. At least one of `text` / `images` /
   * `files` must be non-empty.
   */
  images?: (string | { uploadId: string })[];
  /**
   * File attachments riding the steering message — the same shape, caps and handling as a
   * task input's `{type:"file"}` parts: written into the Session scratchpad and delivered
   * as `[attached file: <path>]` lines on the `[user_steering]` text, so a file-only draft
   * steers exactly like an image-only one instead of falling back to the follow-up queue.
   * An image or a file may name a staged upload (`{ uploadId }`), as a task input's part can.
   */
  files?: ({ fileName: string; dataUrl: string } | { fileName: string; uploadId: string })[];
  /** What the sender's page showed of the Session's permission, as TaskCreateRequest.noLooserThan. */
  noLooserThan?: ShownPermission;
  /** Names the message, as TaskCreateRequest.messageKey. */
  messageKey?: string;
  /** Audio clips riding the steering message — WAV / MP3 data URLs, the rule of a task input's `{type:"audio"}` parts (PRFC-0041). */
  audio?: string[];
}

/**
 * Response of POST /api/sessions/:sessionId/subagents/:childSessionId/message — a user input
 * on the child, whatever its state: `steered` = queued as a mid-run interjection, `started` =
 * began a follow-up run on the idle child, `resumed` = the released child session was revived
 * (resume-session semantics) and the message began its next round. The failure shapes are
 * HTTP statuses instead: 404 when the child's session record does not exist or cannot be
 * revived, 409 when the child cannot take the message right now.
 */
export interface SubagentMessageResponse {
  outcome: "steered" | "started" | "resumed";
}

/**
 * Response of the two recall endpoints — DELETE /api/sessions/:id/steer/:steerId and
 * DELETE /api/sessions/:id/follow-ups/:followUpId: the withdrawn message's original content,
 * for the composer to restore into the input box for editing and resending (#287). File
 * attachments are read back from the Session scratchpad (then deleted from it); one that
 * disappeared meanwhile is omitted rather than failing the recall. 409 when the entry is no
 * longer queued, with a code per endpoint because the reasons read differently to the user:
 * `not_pending` — the steering message already reached the model; `follow_up_started` — the
 * follow-up already auto-started as a task of its own (unknown ids land on the same code).
 *
 * GET /api/sessions/:id/steer/:steerId answers the same about a message no run delivered
 * (`returnedSteering`), and leaves it and its files where they are.
 */
export interface RecalledMessageResponse {
  text: string;
  /** The images as submitted (`data:` / http(s) URLs). */
  images: string[];
  /** The audio clips as submitted (WAV / MP3 data URLs, PRFC-0041); absent = none. */
  audio?: string[];
  /** The file attachments, re-encoded as base64 data URLs (the shape the composer submits them in). */
  files: { fileName: string; dataUrl: string }[];
}

export interface ApprovalDecisionRequest {
  decision: "allow" | "deny";
  /**
   * The question that is answered: the `id` of its `approval_request`. A `tool_call_id` can repeat,
   * so without it the answer is taken only while one single question was ever asked under this
   * one, else 409 `approval_ambiguous`.
   */
  id?: string;
}

/**
 * POST /api/sessions/:sessionId/retry-now — skip the in-progress reconnect backoff and
 * fire the next retry immediately (the "retry now" button on the reconnect countdown).
 * `skipped: false` is the benign "no reconnect wait in progress" case (idle session, or
 * the wait elapsed in a timing race), not an error.
 */
export interface RetryNowResponse {
  skipped: boolean;
}

/**
 * One background command process started by the Session (an exec_command promoted past
 * its yield window). Served from the ACTIVE runtime only: a session whose runtime entry
 * is gone truthfully reports an empty list.
 */
export interface SessionProcessInfo {
  processId: string;
  /** OS pid of the process-group leader; null when the spawn itself failed. */
  pid: number | null;
  cmd: string;
  cwd: string;
  startedAt: string;
  running: boolean;
  /** The service the process serves, when detected: the last local URL its output printed, else an origin probed from its listening ports. */
  serviceUrl?: string;
}

export interface SessionProcessesResponse {
  processes: SessionProcessInfo[];
}

/**
 * One page request inside POST /api/projects/:p/sessions/batch — the same knobs the
 * Agent-level list takes, carried per entry so one call can stand in for a whole sidebar
 * reload (one first page per Agent, plus every other page pair already open).
 */
export interface SessionBatchPageRequest {
  agentId: string;
  /** Rows per page, 1–1000. */
  limit: number;
  /** `activity`: last activity first — the sidebar's order. Omitted: creation order. */
  order?: "created" | "activity";
  /** Rows to skip from the top (default 0). Not beside `before`. */
  offset?: number;
  /**
   * Activity order only: rows strictly below this cursor — the last row of the previous page
   * (`lastActiveAt` + `sessionId`, the pair the list endpoint's `before` param carries).
   */
  before?: { lastActiveAt: string; sessionId: string };
  category?: SessionCategory;
  workspaceGroup?: string;
  /**
   * Totals per category over the Agent's whole list, with the per-Workspace counts and newest
   * stamps beside them (`counts=1` on the Agent-level list).
   */
  withCounts?: boolean;
  /** The user's own rows only: leave an organization's own sessions out of page and totals. */
  excludeOrg?: boolean;
  /**
   * Title search, as the Agent-level list's `search`: rows whose title, id, Workspace or Agent
   * holds it (case-insensitive). The search palette asks every Agent of a Project in one request.
   */
  search?: string;
}

/**
 * One entry's answer. `ok: false` is a real answer about THAT Agent, never about the batch:
 * `absent` is an Agent this server does not host (its rows come from the machine that does),
 * `error` is a failure to answer at all — which the caller must not read as "no rows".
 */
export type SessionBatchResult =
  | ({ agentId: string; ok: true } & SessionsResponse)
  | { agentId: string; ok: false; reason: "absent" | "error" };

export interface SessionsBatchRequest {
  requests: SessionBatchPageRequest[];
}

export interface SessionsBatchResponse {
  /** One entry per requested page, in request order (repeated Agent ids stay repeated). */
  results: SessionBatchResult[];
}

/**
 * GET /api/projects/:p/sessions/archive?workspaceGroup= — what archiving that Workspace group would
 * archive now: its active Sessions, loaded in a list or not.
 */
export interface SessionsArchiveCount {
  count: number;
  /** How many of them are at work (a run, a compaction, background tasks) and wait for no approval. */
  running: number;
  /** How many wait for an approval. */
  waiting: number;
  /** When they were counted (ISO), for the request's `until`. */
  asOf: string;
}

/** POST /api/projects/:p/sessions/archive — archives every active Session of one Workspace group. */
export interface SessionsArchiveRequest {
  /** The group's path, or the merged temporary group's sentinel (`temp`) — the list's `workspaceGroup`. */
  workspaceGroup: string;
  /**
   * The count's `asOf` (ISO) the person agreed to: a Session created or unarchived since is left
   * alone and named in `kept`.
   */
  until?: string;
}

export interface SessionsArchiveResponse {
  /** Sessions this call archived. */
  done: number;
  /** With `until` only, when there are any: the Sessions left alone because they came in since. */
  kept?: string[];
}

/** From packages/server: ApprovalMode (was api/types.ts). The contract names it, so the type lives with the contract. */
export type ApprovalMode = "allow-all" | "deny-all" | "read-only" | "always-ask";

// ---------------------------------------------------------------------------
// Session runtime vocabulary (was api/types.ts's; the ServerEvent names them,
// so the words live with the contract)
// ---------------------------------------------------------------------------

/** The run state a Session's row flips through. */
export type SessionStatus = "idle" | "running" | "compacting";

export interface PendingSteeringInfo {
  /** Server-assigned id, stable for the entry's queued lifetime: the handle DELETE /steer/:steerId recalls it by. */
  id: string;
  /** The message text as accepted (trimmed); may be empty when images/files carry the message. */
  text: string;
  /** Number of images that rode along. */
  images: number;
  /** Audio clips queued for the model, omitted when there are none. */
  audio?: number;
  /** Number of file attachments that rode along. */
  files: number;
}

export interface PendingFollowUpInfo {
  /** Server-assigned id, stable for the entry's queued lifetime: the handle DELETE /follow-ups/:followUpId recalls it by. */
  id: string;
  /** The queued input's text parts, joined; may be empty when images/files carry the message. */
  text: string;
  /** Number of images in the queued input. */
  images: number;
  /** Audio clips queued for the model, omitted when there are none. */
  audio?: number;
  /** Number of file attachments in the queued input. */
  files: number;
  /** An interrupt waiting for the run it aborted to settle: it starts first, and no other interrupt can move it. */
  interrupt?: true;
}

export interface SubagentRuntimeInfo {
  sessionId: string;
  subagentId: string | null;
  running: boolean;
}

export type SessionSandboxMode = "read-only" | "workspace-write" | "danger-full-access";

export type SessionSandboxNetwork = "open" | "local" | "none";

export interface UnavailableSandboxBackend {
  name: string;
  reason: string;
}

export interface SessionSandboxPreset {
  id: string;
  /** The name an administrator gave it, or its declared English name. */
  name: string;
  /** Its declared Chinese name, while it has not been renamed. */
  nameZh?: string;
  /** Whether the composer's menu lists it. */
  enabled: boolean;
  mode: SessionSandboxMode;
  network: SessionSandboxNetwork;
  approvalMode: ApprovalMode;
  /**
   * Response-only: its file mode or network is wider than the server's sandbox settings (the
   * ceiling for non-admins), so a non-admin's pick of it is refused with `403 sandbox_forbidden`.
   * The same comparison as that refusal; absent when it is within them.
   */
  aboveCeiling?: true;
}

export interface SessionSandbox {
  mode: SessionSandboxMode;
  /** `open` = unrestricted, `local` = only the host's localhost, `none` = no network. */
  network: SessionSandboxNetwork;
  /**
   * Response only, ignored in requests: whether a sandbox backend on this server can enforce
   * the `read-only` and `workspace-write` modes. False on a deployment with no backend
   * installed, where either mode would refuse every command: the composer shows them greyed
   * out, saying no backend is installed.
   */
  confinementSupported?: boolean;
  /** Response only, ignored in requests: the same for the `none` network level. */
  noNetworkSupported?: boolean;
  /**
   * Response only, ignored in requests: whether a sandbox backend on this server can enforce
   * the `local` level. When false the composer shows it greyed out, and picking it is refused
   * (400 `sandbox_unsupported`).
   */
  localNetworkSupported?: boolean;
  /** Response only, ignored in requests: whether a backend here can enforce `masksPaths`. */
  maskPathsSupported?: boolean;
  /** Response only, ignored in requests: whether a backend here can close the temporary folders. */
  closedTempSupported?: boolean;
  /**
   * Response only, ignored in requests: true when this policy hides paths (the Sandbox card's
   * masked paths, kept by every pick). Where `maskPathsSupported` is false, every level then
   * refuses every command, and the composer says so.
   */
  masksPaths?: boolean;
  /**
   * Response only, ignored in requests: the names of the sandbox backends in use here, which the
   * composer names when a level is beyond what they enforce. Absent with none in use.
   */
  backendsInUse?: string[];
  /**
   * Response only, ignored in requests: the sandbox backends that are enabled here but failed
   * to load or failed their check (a WSL distro not set up, a wrong program path), each with
   * why. A backend for another platform is not listed. With none mounted and one listed, the
   * composer marks the confining levels unavailable and gives the first one's reason.
   */
  unavailableBackends?: UnavailableSandboxBackend[];
  /**
   * Response only, ignored in requests: the server's sandbox presets (the Sandbox card's table),
   * in table order, disabled rows included. The composer lists the enabled ones and names the
   * Session's level by the first row matching its mode, network and approval mode. A server
   * that does not report it gets the composer's built-in table.
   */
  presets?: SessionSandboxPreset[];
  /**
   * Response only, ignored in requests: true when this Session's policy holds something the
   * presets do not show — masked paths, or the temp directory not writable.
   */
  advanced?: boolean;
  /**
   * Response only, chat defaults only: the approval mode a new Session starts with when its
   * request names none — the Sandbox card's default preset's, while the switch is on. Absent:
   * the server's own fallback (`allow-all`).
   */
  defaultApprovalMode?: ApprovalMode;
  /**
   * Response only, chat defaults only: true when no sandbox backend here can enforce what a new
   * Session starts with, so each of its commands is refused. Absent: they run, or the server is
   * too old to say.
   */
  refusesCommands?: boolean;
  /** Response only, chat defaults only: true when a new Session can't write temporary folders. */
  closedTemp?: boolean;
  /**
   * Response only, ignored in requests: the Sandbox card's switch on this server — whether new
   * Sessions start confined. Off, the composer offers the approval modes alone (a Session keeps
   * its own policy either way). A server that does not report it is read as on.
   */
  switchOn?: boolean;
}

/** A Session's permission as a page showed it at the moment it sent something. */
export interface ShownPermission {
  approvalMode?: ApprovalMode;
  sandbox?: Partial<Pick<SessionSandbox, "mode" | "network">>;
}

/** The approval vocabulary a decision cites (core's type, aliased here so the contract names it). */
/**
 * Why an `approval_request` asks when its approval mode did not send it: a command-policy
 * `ask` rule matched the call (`rule` is its name). Core's own type, the reason its policy
 * wrapper hands the approve callback, carried to the card as it is.
 */
export type ApprovalReason = CoreApprovalReason;

/** Why part of a Session is not on disk, and since when (see SessionInfo.unsaved). */
export interface SessionUnsaved {
  reason: UnsavedReason;
  /** ISO time of the first write the disk refused. */
  since: string;
}

/** The background-task counts of one Session (see SessionInfo.backgroundTasks). */
export interface SessionBackgroundTasks {
  /** Background command sessions whose process is still running. */
  processes: number;
  /** Background subagent sessions (promoted to a `subagent_id`) currently mid-round. */
  subagents: number;
}

/**
 * A complete (provider, modelId) model reference (the agent API contract names it). The
 * definition lives with the session contract (SessionInfo and the runtime port name it); the
 * agent API domain re-exports it unchanged.
 */
export interface ModelRefDto {
  provider: string;
  modelId: string;
}

/** From packages/server (api/types.ts): one Session as the list and the single GET serve it. The contract names it, so the type lives with the contract. */
export interface SessionInfo {
  sessionId: string;
  projectId: string;
  agentId: string;
  /**
   * Provider group of the session's **current** model (paired with `modelId` to form a model
   * reference). It moves with each in-session switch (`POST /api/sessions/:id/switch-model`).
   */
  provider: string;
  /** Last confirmed target while it waits for, or is carrying out, a model handoff. */
  pendingModel?: ModelRefDto;
  /** Single-Session GET: the latest accepted switch that later failed, while its live channel exists. */
  modelSwitchFailure?: ModelRefDto & { id: string };
  /** Upstream model_id of the session's current model (the request id sent to MMSP). */
  modelId: string;
  workspace: string;
  approvalMode: ApprovalMode;
  /** The Session's own sandbox policy (see {@link SessionSandbox}). */
  sandbox: SessionSandbox;
  /**
   * Thinking level pinned for this Session (set via PATCH; the Web App's in-chat picker).
   * Unset = never pinned: each model context the Session opens reads the Agent config's
   * `model.thinking_level`, so config edits keep taking effect. Once pinned it survives
   * reloads and applies from the Session's very next LLM request — the thinking level is
   * the soft-limited runtime parameter, changeable mid-context at the cost of the
   * provider's cached context (the picker advises compacting first) — and every later
   * context opens at it; an Agent-config change no longer moves it.
   */
  thinkingLevel?: ThinkingLevelName;
  /** Short title auto-generated by the model after the first turn; unset until generated (frontend shows "New Chat"). */
  title?: string;
  /**
   * What kind of conversation this is, read from core session_meta — the single source of
   * truth (the DB stores no source). With the user's marks it decides where the Session is
   * listed (`archived`): a `user` Session is in the sidebar until archived; an `api`,
   * `schedule`, `cli` or `workbench` Session is archived until the user keeps it, and in the sidebar marked
   * with its source once kept; a `subagent` or `company` Session is in no list — its parent's
   * Agent panel and company mode's own views open them. A Trace head that records no source
   * (written before it was required) reads as `company` for a row the organization runtime
   * opened (`client: "org"`), else as `user`; so does such a row before its first run. Absent
   * only while any other row is not yet classified (its Trace head has not been read yet),
   * which renders as `user`.
   */
  source?: SessionSource;
  createdAt: string;
  /**
   * Last activity the server drove for this Session (ISO 8601, same convention as
   * createdAt), monotonic — it never moves backwards. Set to createdAt at creation, then
   * stamped when a run starts and again when it ends; a run here is one Task, one
   * compaction, or one whole goal loop (every round of a goal belongs to a single run, so
   * an N-round goal stamps twice, not 2N times).
   *
   * Two kinds of row therefore stay at createdAt no matter how busy they look: Sessions
   * adopted from a CLI Trace (this server drives none of their runs) and subagent rows
   * (their work is driven through the parent Session's entry). Reading real activity for
   * those would mean consulting the Trace tree, which this field deliberately does not do.
   *
   * Rows that predate the field are backfilled once at startup from the Session's most
   * recent request timestamp, falling back to createdAt.
   */
  lastActiveAt: string;
  status: SessionStatus;
  /** Number of approvals awaiting human decision (a persisted count outside server events, for list badges). */
  pendingApprovalCount: number;
  /** Number of queued follow-up tasks (`queueIfBusy`) awaiting auto-start once the session is idle. */
  pendingFollowUpCount: number;
  /** Whether a Trace record exists (a Task has been started). */
  hasTrace: boolean;
  /**
   * Whether the Session is archived — the listing rule's answer, never the bare mark: the user
   * archived it, or a program opened it (source `api`, `schedule`, `cli` or `workbench`) and the user has
   * not kept it. An archived Session is left out of the sidebar and listed on the archive page
   * (`/api/me/archived-sessions`). Always false for a `subagent` or `company` Session, which is
   * in no list.
   */
  archived: boolean;
  /**
   * Absolute path of the session's latest Trace file (the current context shard); absent
   * when no Trace exists yet. Populated on the **single-session GET only** — list rows omit
   * it (locating it costs a directory walk per Session). The web's `/model` switch puts it
   * into the new session's `[model_switch_from]` block so the model can read the source
   * history itself when it needs it.
   */
  tracePath?: string;
  /** Present when the Session has an ENABLED messaging binding: its channel (the sidebar row's per-channel indicator). */
  messagingChannel?: MessagingChannel;
  /**
   * Company mode: the organization that owns this Session — a desk session of one of its
   * employees, or a session contributing to one of its tickets — read from the organization
   * caches. Absent for every ordinary Session. Development mode's list asks the server to
   * leave every such row out (`excludeOrg=1` on the list route — page and totals alike) and
   * still drops one that reaches it by another door; the company sidebar's 工位 group and the
   * tickets are where these Sessions are reached instead.
   */
  orgId?: string;
  /**
   * Which client opened the Session, as stored on the index row: "cli" from the CLI (a
   * Session adopted from a legacy CLI-direct Trace included), "org" from the organization
   * runtime (a desk or a ticket session, and every sub-session one of those spawns), "api"
   * from an Agent API run (the only Sessions the API may continue), "web" otherwise. Absent
   * only on a row that predates the column, which reads as "web". Unlike
   * {@link SessionInfo.orgId} — projected from the organization caches, so it disappears with
   * the organization and is not read while company mode is off — this is a durable stamp on
   * the row: development mode's list hides an "org" Session either way.
   */
  client?: "web" | "cli" | "org" | "api" | "workbench";
  /**
   * Background work the Session's loaded runtime still owns: command sessions running past
   * their yield window (`exec_command` promotions and `run_in_background` launches) and
   * background subagent sessions mid-round. Read from the runtime's in-memory registries —
   * no Trace is consulted — and present only while at least one count is non-zero, so a
   * Session that is not loaded (a resumed entry starts with empty registries) and one with
   * nothing running both omit it. Changes are pushed as `session_background` on the user
   * channel; list rows and the single-session GET carry the same field.
   */
  backgroundTasks?: SessionBackgroundTasks;
  /**
   * Present while the disk refuses some of this Session's Trace (full, or not writable): those
   * records are in the server's memory alone, are tried again every few seconds, and are gone if
   * the server ends before they land. Changes are pushed as `session_unsaved` on the user channel.
   */
  unsaved?: SessionUnsaved;
}

/** The single-session GET's response: one Session (the server's api/types.ts re-exports it so the API contract keeps spelling it). */
export interface SessionResponse {
  session: SessionInfo;
}

// ---------------------------------------------------------------------------
// Response vocabulary (was api/types.ts's; the routes read and write it, so the
// words live with the routes)
// ---------------------------------------------------------------------------

/**
 * Display-facing schedule status: the file's `enabled` only expresses intent; the rest is derived from runtime state.
 * The scheduler archives an agent's settled tasks (done / missed / expired) into `schedule/expired/`, so the agent
 * listings show those three only while a queued fire is still to be sent or when the move failed.
 */
export type ScheduleStatus = "active" | "disabled" | "expired" | "done" | "missed" | "invalid";

/** A day of the week, as a schedule's `days` writes it. */
export type ScheduleDay = "sun" | "mon" | "tue" | "wed" | "thu" | "fri" | "sat";

export interface ScheduleItem {
  /** Filename (without .toml) is the identifier. */
  name: string;
  prompt: string;
  enabled: boolean;
  /** ISO 8601. */
  startAt: string;
  /** Raw fixed interval (e.g. `30m`); unset means a one-off task. */
  period?: string;
  /** The days of the week a daily task is kept to (`["mon", "fri"]`), at the offset `startAt` is written with. */
  days?: ScheduleDay[];
  endAt?: string;
  /** Bound target Session; defaults to creating a new Session each time. */
  sessionId?: string;
  workspace?: string;
  /** Model for new-Session mode (upstream id, always paired with provider); absent means the Project's default reference. */
  modelId?: string;
  /** Provider group for `modelId`; present exactly when `modelId` is — a model reference is always a pair. */
  provider?: string;
  status: ScheduleStatus;
  invalidReason?: string;
  /** Next scheduled fire time (ISO 8601); unset when done/missed/invalid/disabled. */
  nextFireAt?: string;
  /** Most recent actual fire time (ISO 8601). */
  lastFiredAt?: string;
  /** Queued, waiting for the target Session to become idle. */
  queued: boolean;
  creatorUserId?: string;
}

export interface SchedulesResponse {
  schedules: ScheduleItem[];
  /** Files that failed to parse (skipped from scheduling and logged as errors). */
  invalidFiles: Array<{ name: string; error: string }>;
  /** This server keeps a daily task to its `days`. Absent from an older one, which would run it every day. */
  knowsDays?: true;
}

/**
 * One task in the Project-wide listing (GET /api/projects/:projectId/schedules): the agent's
 * item plus the agent whose schedule directory holds it, since the list spans every agent.
 */
export interface ProjectScheduleItem extends ScheduleItem {
  agentId: string;
}

export interface ProjectSchedulesResponse {
  /** Every agent's tasks: agents in id order, each agent's tasks in the order its own listing returns them. */
  schedules: ProjectScheduleItem[];
  /** Files that failed to parse (skipped from scheduling and logged as errors), with the agent that holds each. */
  invalidFiles: Array<{ agentId: string; name: string; error: string }>;
}

export interface ScheduleUpsertRequest {
  prompt: string;
  enabled: boolean;
  startAt: string;
  period?: string;
  /** Only with `period: "1d"`. `[]` takes the stored days away; left out, a daily task keeps them. */
  days?: ScheduleDay[];
  endAt?: string;
  sessionId?: string;
  workspace?: string;
  /** Model for new-Session mode (upstream id); always sent together with provider, omit both for the Project's default reference. */
  modelId?: string;
  /**
   * Provider group for `modelId`. Both fields are sent as a pair (400 otherwise); the
   * pair is checked against the Project config at save/reconciliation time.
   */
  provider?: string;
}

/**
 * The archive page's source filter: `user` is a conversation archived by hand (source
 * `user`, or a row whose Trace has not been read yet); the other three are what a program
 * opened. `subagent` and `company` Sessions are never archived, so never listed.
 */
export type ArchivedSessionSource = "user" | "api" | "schedule" | "cli" | "workbench";

/** Query of GET /api/me/archived-sessions/groups, and the part every archive query shares. */
export interface ArchivedSessionsQuery {
  /** Case-insensitive substring of the title (the DB title, else the Trace's first-prompt title); at most 200 characters. */
  q?: string;
  source?: ArchivedSessionSource;
  /** One Project the user can open (404 `project_not_found` otherwise); absent = every Project they own or are a member of. */
  projectId?: string;
}

/** Query of GET /api/me/archived-sessions: one group's page, newest activity first. */
export interface ArchivedSessionsRowsQuery extends ArchivedSessionsQuery {
  projectId: string;
  /** The group's `workspace` (a path, or `temp`). */
  workspace: string;
  /** 1–100. */
  limit: number;
  /** `<lastActiveAt>,<sessionId>` of the last row held, as the Session list's cursor. */
  before?: string;
  /** The group's machine (`ArchivedSessionGroup.machineId`): the page is read from it. */
  machineId?: string;
}

/**
 * Which servers' groups GET /api/me/archived-sessions/groups answers with: `here` this server's
 * alone, never waiting on a machine; `machines` the machines' alone. Absent: both, in one answer.
 * The Web App asks the two apart, so a machine that answers nothing never holds this server's.
 */
export type ArchivedSessionGroupServers = "here" | "machines";

/** One group of the archive page: one Workspace of one Project, on this server or on one machine. */
export interface ArchivedSessionGroup {
  projectId: string;
  projectName: string;
  /** The Workspace path, as the sidebar groups it; `temp` for the merged temporary Workspaces. */
  workspace: string;
  /** Archived Sessions in the group matching the query. */
  count: number;
  /** The newest `lastActiveAt` in the group — the order the groups come in, newest first. */
  latest: string;
  /** The machine the group's Sessions live on (its own id); absent on this server's groups. */
  machineId?: string;
  /** That machine's ssh alias, for the group's header. */
  machineAlias?: string;
  /** That machine's own time when it counted the group: a batch on the whole group passes it as `until`. */
  asOf?: string;
}

/** GET /api/me/archived-sessions/groups. */
export interface ArchivedSessionGroupsResponse {
  groups: ArchivedSessionGroup[];
  /** Sum of the groups' counts. */
  total: number;
  /**
   * The server's time when these counts were taken (ISO). A group's batch passes it as its
   * filter's `until`, so it acts on the Sessions the count saw and on none that came after.
   */
  asOf: string;
  /** Machines the user's Projects use whose archive could not be read (not connected, or no answer). */
  unreachable?: Array<{ machineId: string; alias: string }>;
}

/** GET /api/me/archived-sessions. */
export interface ArchivedSessionsResponse {
  /** `title` falls back to the Trace's first-prompt title when the row has none. */
  sessions: SessionInfo[];
  hasMore: boolean;
}

/**
 * What an archive-page batch acts on: explicit ids (1–500), or every archived row a filter
 * matches — on this server, or with `machineId` on that machine (the filter then names its Project).
 *
 * With `until` (ISO: when the list the ids were chosen from was read), a delete by ids leaves alone
 * the Sessions used, archived or unarchived since, or in use now, and names them in `kept`; one it
 * could not delete is named in `failed`, and the rest go all the same.
 *
 * `evenInUse` beside `until` is for Sessions named as ones that run: a delete stops them, and only
 * one archived or unarchived since is kept. `stopRunning` instead stops what runs in the Sessions
 * named, a Task or background work, and still keeps one used, archived or unarchived since.
 */
export type ArchivedSessionsBatch = (
  | { sessionIds: string[]; until?: string; evenInUse?: true; stopRunning?: true }
  | { filter: ArchivedSessionsBatchFilter }
) & { machineId?: string };

/** A batch's filter: the archive query, one group's Workspace, and the snapshot it was counted at. */
export interface ArchivedSessionsBatchFilter extends ArchivedSessionsQuery {
  workspace?: string;
  /**
   * The groups response's `asOf` the user acted on (ISO): only Sessions archived by then and
   * not active since are acted on, so one archived or run after the count is left alone.
   */
  until?: string;
  /** Sessions left out although the filter matches them — rows unticked after Select all (1–500). */
  exclude?: string[];
  /** A delete stops after this many (1–500) and says in `more` whether some are left. */
  limit?: number;
}

/** POST /api/me/archived-sessions/unarchive and /delete. */
export interface ArchivedSessionsBatchResponse {
  /**
   * Sessions acted on. Unarchive counts only the ones that were archived. Delete counts every
   * named one it did not keep; a filter's delete leaves a Session in use alone (it is not aborted) and does not
   * count it.
   */
  done: number;
  /** Ids that name nothing the user can open (the ids form only; a filter never reports any). */
  missing: string[];
  /** A filter's delete with a `limit`, when it stopped there: more is left to delete. */
  more?: true;
  /**
   * A delete with `until` only, when there are any: the Sessions left alone because they were used,
   * archived or unarchived since, or are in use. A filter names those its count saw.
   */
  kept?: string[];
  /** The same delete, when there are any: the Sessions whose deletion failed, still there. */
  failed?: string[];
  /**
   * A delete only, and only when it left files on disk: the entries of the deleted Sessions'
   * scratchpads and Traces the OS would not let the server remove (see SessionDeleteResponse).
   * The Sessions themselves are deleted and counted in `done`.
   */
  skipped?: SkippedPath[];
  /** How many entries stayed in all, when `skipped` is present (its list is cut at 50). */
  skippedTotal?: number;
}

/** Goal-mode progress on the session channel (the chat page drives its goal banner from these). */
export type GoalServerEvent =
  /** A goal run began (published before the first round). */
  | { type: "goal_started"; sessionId: string; objective: string; budget: number }
  /** A round is starting; `used` is the runner's accounting up to this point. */
  | { type: "goal_round"; sessionId: string; round: number; used: number; budget: number }
  /** The goal reached a terminal state. */
  | {
      type: "goal_finished";
      sessionId: string;
      outcome: "complete" | "blocked" | "budget_limited" | "aborted";
      rounds: number;
      used: number;
    };

/** The user's role in a Project (the project domain's ProjectRole, restated — the session domain does not import the project domain). */
export type ProjectRole = "owner" | "member";

/** Why a Project's `.project_config.toml` cannot be read: where it stops being TOML. */
export interface ProjectConfigFault {
  /** Absolute path on the server's machine. */
  file: string;
  line: string;
  column: string;
  /** The parser's reason, in English. */
  reason: string;
}

/** A Project in the user's reach, as the archive page names it (the server's ProjectSummary). */
export interface ProjectSummary {
  projectId: string;
  /** Display name (the `name` in project_config.toml); the page falls back to projectId when unset. */
  name?: string;
  /** Current user's role in this Project. */
  role: ProjectRole;
  ownerUserId: string;
  createdAt: string;
  /** Set while the Project's config file cannot be read; `name` is then unknown too. */
  configFault?: ProjectConfigFault;
}

export type SessionServerEvent =
  /**
   * Approval request escalated to a human: every call under always-ask, plus rw/unknown-permission
   * calls under read-only, plus — under every mode but deny-all — a call a command-policy `ask`
   * rule matched, which carries `reason` (see runtime/approvals.ts); pending approvals are
   * resent on reconnect.
   */
  | {
      type: "approval_request";
      /** What the answer names (`ApprovalDecisionRequest.id`); absent from a server older than it. */
      id?: string;
      toolCall: AmspRecord<ToolCallPayload>;
      origin?: string[];
      reason?: ApprovalReason;
      /** The path arguments that lead outside the Session's workspace; absent when none does. */
      outside?: OutsidePath[];
    }
  /**
   * An `approval_request` that ended without an answer: the run that asked was stopped. No
   * `approval_decision` follows; whoever still shows the question takes it back.
   */
  | { type: "approval_closed"; id?: string; toolCallId: string; origin?: string[] }
  /** Session run status flip (for toggling the input area and list); `queued` = queued follow-up count (see TaskCreateRequest.queueIfBusy). */
  | {
      type: "task_state";
      state: SessionStatus;
      /** The active context's configured model window when known to this runtime. */
      contextWindow?: number | string;
      queued?: number;
      /** Steering messages queued but not yet delivered (absent = none): lets the composer's hint and its content survive reloads. */
      pendingSteering?: PendingSteeringInfo[];
      /**
       * Steering the run ended without delivering (absent = none) — an interrupt while a tool
       * was running is the ordinary way to produce one. Handed back rather than discarded: the
       * composer recalls each by the same handle and restores it into the draft, so the typed
       * message returns to the input box instead of being lost.
       */
      returnedSteering?: PendingSteeringInfo[];
      /** Queued follow-up tasks awaiting auto-start (absent = none): per-entry content + recall handle, alongside the `queued` count. */
      pendingFollowUps?: PendingFollowUpInfo[];
      /**
       * On an `idle` state only: whether the Session is quiescent — it owes no background
       * report (no completion notice queued, no reporting command or subagent round still
       * running). `false` means a report will start another Task. A fresh idle `task_state`
       * with `true` follows once the last owed report has settled without one. A one-shot
       * caller (`penguin run`) ends at an idle with `true`; when the field is absent (an older
       * server or a subagent child's state), the first idle ends it.
       */
      quiescent?: boolean;
      /**
       * Live subagent children of this session's runtime (absent = none): the panel renders
       * child running marks from this structural liveness instead of parsing tool-output
       * text. Refreshed on every child run start/settle.
       */
      subagents?: SubagentRuntimeInfo[];
    }
  | SessionServiceEvent
  | GoalServerEvent;

/** The Session lifecycle events the services publish. */
export type SessionServiceEvent =
  | SessionCreatedEvent
  | SessionArchivedEvent
  | SessionDeletedEvent
  | SessionTitleEvent
  | SessionStateEvent
  | SessionBackgroundEvent
  | SessionUnsavedEvent
  | SessionApprovalsEvent;

/**
 * A Session now exists. On the user channel for every creation — the CLI, another tab,
 * a schedule, an agent spawning a child — so the list learns about rows it did not make;
 * and on the parent Session's channel for a subagent, which no list shows. `source` is what
 * the new Session's meta records, and it tells a client which list, if any, the row joins.
 */
export type SessionCreatedEvent = {
  type: "session_created";
  projectId: string;
  agentId: string;
  sessionId: string;
  source: SessionSource;
  /**
   * The new Session as a list serves it, for a person's conversation (source `user`): the row
   * joins the list without a request. Absent for any other source, and from an older server.
   */
  session?: SessionInfo;
};

/**
 * The user's listing decision on one Session changed (PATCH `archived`, the archive page's
 * batch unarchive): an archived row leaves the sidebar, an unarchived one joins it. One per
 * Session, to the Project's users.
 */
export type SessionArchivedEvent = {
  type: "session_archived";
  sessionId: string;
  projectId: string;
  agentId: string;
  archived: boolean;
};

/**
 * A Session was deleted (DELETE, the subagent children deleted with it, the archive page's
 * batch delete): every client drops the row. One per Session, to the Project's users.
 */
export type SessionDeletedEvent = { type: "session_deleted"; sessionId: string; projectId: string };

/** The model-generated title after the first turn has been persisted (for in-place list updates). */
export type SessionTitleEvent = { type: "session_title"; sessionId: string; title: string };

/**
 * The user-channel counterpart of `task_state`: the same run-state flip, named by
 * `sessionId`, delivered on GET /api/events.
 *
 * `task_state` is session-scoped and deliberately carries no id, so it only ever reaches the
 * one conversation a tab has subscribed to — every OTHER row in that tab's Session list would
 * otherwise keep whatever status its last list fetch returned. This event exists so the list
 * can stay live without polling; the per-Session contract is unchanged.
 *
 * `lastActiveAt` and `hasTrace` are the row's own fields as they stand after the flip, both
 * written just before publishing (`markDriven` at run start sets has_trace and stamps
 * last_active_at; `touchLastActive` stamps again at run end). They are what let a list act on
 * the flip without refetching: the stamp separates "this finished while I was looking
 * elsewhere" from "this finished before I last looked", and `hasTrace` separates a Session
 * that has now run from one that never has — a first run would otherwise settle back into the
 * blank "never ran" row the client still believes in.
 *
 * `projectId` names the Session's Project: a list showing one Project ignores another's flips
 * without a request, and a flip for a Session of its own Project that it holds no row for is a
 * row it is missing — one that became active below its activity cursor (see SessionsResponse) —
 * which it fetches by id.
 *
 * Published only to the user channels of the Project's owner and members.
 */
export type SessionStateEvent = {
  type: "session_state";
  sessionId: string;
  projectId: string;
  state: SessionStatus;
  lastActiveAt: string;
  hasTrace: boolean;
};

/**
 * A Session's background-task counts changed: a command promoted to the background, a
 * process that exited or was stopped, a background subagent starting or settling a round,
 * a released session. The counts are the row's `backgroundTasks` as they stand after the
 * change — zeros included, so a list can clear its mark without refetching. Published to
 * the user channels of the Project's owner and members, like `session_state`.
 */
export type SessionBackgroundEvent = {
  type: "session_background";
  sessionId: string;
  processes: number;
  subagents: number;
};

/**
 * The disk began to refuse a Session's Trace, refuses it for another reason, or took all of it
 * again (`unsaved` null). Published to the user channels of the Project's owner and members, like
 * `session_state`: the list and the open conversation read the row's `unsaved`.
 */
export type SessionUnsavedEvent = {
  type: "session_unsaved";
  sessionId: string;
  unsaved: SessionUnsaved | null;
};

/**
 * A Session's count of tool calls waiting for a person's approval changed: a call was
 * escalated (every call under always-ask, rw/unknown calls under read-only), answered, or
 * denied by an interrupt. The count is the row's `pendingApprovalCount` as it stands after
 * the change, zeros included, so a list moves its mark without refetching; the calls
 * themselves are on the Session's own stream (`approval_request`, replayed on subscribe).
 * Published to the user channels of the Project's owner and members, like `session_state`.
 */
export type SessionApprovalsEvent = { type: "session_approvals"; sessionId: string; count: number };

/** Schedule notification (user-level event stream; firing and delivery are notified via /api/events). */
export type ScheduleNotification =
  /** Fired and sent (sessionId is the session that received the Prompt; a new session under new-Session mode). */
  | { type: "schedule_fired"; projectId: string; agentId: string; name: string; sessionId: string }
  /** Target Session is running; this firing is queued and will be sent once it's idle. */
  | {
      type: "schedule_queued";
      projectId: string;
      agentId: string;
      name: string;
      sessionId: string;
    };
