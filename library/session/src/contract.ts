/**
 * Session HTTP route wire shapes — pure DTO contract for the session domain.
 * Re-exported by `@prismshadow/penguin-server/api` and consumed by `library/platform` and `packages/web`.
 */
import type { AmspRecord } from "@prismshadow/penguin-core";
import type { ThinkingLevelName } from "@prismshadow/penguin-core/interfaces";
import type { SkippedPaths } from "@prismshadow/penguin-library-http/skipped-paths";
import type {
  ApprovalMode,
  SessionInfo,
  SessionResponse,
  SessionSandbox,
  ShownPermission,
} from "./session.js";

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
   * The Session's sandbox policy; either half omitted takes the server's Sandbox settings.
   * A non-admin may not pick anything looser than those settings (403 `sandbox_forbidden`).
   */
  sandbox?: Partial<SessionSandbox>;
  /**
   * What the sender's page showed of the two: the Session starts with this or stricter, whatever
   * the defaults have become since the page read them. It holds for a value named above too, so
   * a page leaves out the half the person picked. `main` calls the mode's half
   * `shownApprovalMode` (#2342): one name is enough, so a merge from there keeps this one only.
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
