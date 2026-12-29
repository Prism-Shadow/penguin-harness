/**
 * Session routes.
 *
 * Two entry groups:
 *   - Agent-level: GET|POST /api/projects/:p/agents/:a/sessions (list including run state / create);
 *   - Session-level: /api/sessions/:sessionId/* (no projectId; looks up project_id via the
 *     sessions index, then goes through requireProjectAccess; 404 if the index has no such Session).
 */
import type {
  SessionCategory,
  TraceIndex,
  TraceIndexStore,
  Traces,
} from "@prismshadow/penguin-library-trace";
import type {
  ApprovalMode,
  SessionSandbox,
  ShownPermission,
  Schedules,
  SessionServiceEvent,
  SessionDrivers,
  SessionIndex,
  SessionOrigins,
  PendingSteeringInfo,
} from "@prismshadow/penguin-library-session";
import type {
  Access,
  ProjectConfigStore,
  ProjectEvents,
} from "@prismshadow/penguin-library-project";
import type { UserDraftsStore, Auth } from "@prismshadow/penguin-library-auth";
import { containedFile } from "@prismshadow/penguin-library-http/contained-file";
import { systemClock } from "@prismshadow/penguin-library-sys";
import fs from "node:fs/promises";
import path from "node:path";
import { Hono } from "hono";
import type { Context } from "hono";
import {
  CHAT_APPROVAL_MODES,
  THINKING_LEVEL_NAMES,
  imageUrlMessage,
  inlineData,
  inputAudioMime,
  INPUT_AUDIO_MAX_BYTES,
  INPUT_AUDIO_MAX_MB,
  isValidId,
  scratchpadDir,
  sessionScratchpadDir,
  stripLeadingMarkerBlocks,
  userText,
} from "@prismshadow/penguin-core";
import type { AmspRecord } from "@prismshadow/penguin-core";
import type {
  FilesStatResponse,
  GoalResponse,
  GoalStateView,
  RecalledMessageResponse,
  SentMessageResponse,
  SessionBatchResult,
  SessionContextResponse,
  SessionCreateResponse,
  SessionDeleteResponse,
  SessionForkResponse,
  SessionProcessesResponse,
  SessionResponse,
  SessionsResponse,
  SessionsArchiveCount,
  SessionsArchiveResponse,
  SessionsBatchResponse,
  SubagentMessageResponse,
  RetryNowResponse,
  TaskCreateResponse,
  ServerEvent,
} from "../../api/types.js";
import { compactionThresholdFor } from "@prismshadow/penguin-library-trace/context-breakdown";
import {
  sessionMessages,
  sessionTraceImage,
} from "@prismshadow/penguin-library-trace/session-history";
import { sessionStreamImage } from "@prismshadow/penguin-library-trace/stream-image";
import {
  heldStreamImages,
  streamImagesOf,
} from "@prismshadow/penguin-library-session/runtime/stream-images";
import { SESSION_ROUTES_BASE } from "@prismshadow/penguin-library-trace/trace-images";
import { readableSession } from "@prismshadow/penguin-library-session/access";
import { audioBase64 } from "../../amsp/audio-input.js";
import { stricterMode } from "@prismshadow/penguin-library-session/approval-order";
import { amspSessionStream } from "../../amsp/session-stream.js";
import { pendingApprovals } from "../../amsp/approvals.js";
import {
  PREVIEW_TOKEN_TTL_MS,
  resolvePreviewTarget,
} from "@prismshadow/penguin-library-platform/preview-token";
import type { AppEnv } from "@prismshadow/penguin-library-auth/middleware";
import type { SessionRow } from "@prismshadow/penguin-library-session/repos/sessions";
import { assertWorkspaceAllowed } from "@prismshadow/penguin-library-workspace/workspace-guard";
import { isGoalOutcome } from "@prismshadow/penguin-library-session/runtime/goal-events";
import {
  deleteSessionTree,
  deletionUnderWay,
  subagentsBelow,
} from "@prismshadow/penguin-library-session/session-deletion";
import type { SessionDeletionDeps } from "@prismshadow/penguin-library-session/session-deletion";
import {
  archiveWorkspaceGroup,
  countWorkspaceGroup,
} from "@prismshadow/penguin-library-workspace/workspace-archive";
import { HttpError, isHttpError, refusedByDisk } from "@prismshadow/penguin-library-http/errors";
import { assertStillWanted } from "@prismshadow/penguin-library-http/given-up";
import { SentMessages, messageIdOf } from "../../services/sent-messages.js";
import { sseEndpoint, streamRevocation } from "../sse.js";
import {
  badRequest,
  listingViewOfRequest,
  optionalBoolean,
  optionalEnum,
  optionalSessionListPagingQuery,
  optionalString,
  paginationQuery,
  pathParam,
  positiveIntParam,
  readJson,
  requireEnum,
  requireString,
  requireValidId,
} from "../validate.js";
import type { ServerConfig } from "../../config.js";
import { normalizePenguinGoOrigin } from "../../config.js";
import type { ChannelHub } from "@prismshadow/penguin-library-session/runtime/channel";
import type { Messaging, MessagingBridge } from "@prismshadow/penguin-library-messaging/bridge";
import type {
  SessionManager,
  RecallStore,
  Sessions as ManagerIface,
  SessionServiceIface,
} from "@prismshadow/penguin-library-platform/session-manager";
import type { PreviewTokenSigner } from "@prismshadow/penguin-library-platform/preview-token";
import type {
  ActivityCursor,
  SessionListOrder,
  SessionListPaging,
  SessionService,
} from "@prismshadow/penguin-library-session/session-service";

/** What this route group reaches — bound by its module (src/modules). */
export interface SessionsRouteDeps {
  agentConfigService: AgentConfig;
  channels: ChannelHub;
  config: ServerConfig;
  manager: SessionManager;
  messaging: MessagingBridge;
  previewTokens: PreviewTokenSigner;
  projectConfigService: ProjectConfigStore;
  access: Access;
  /** Tells everyone who can see the Project about a change the list could not otherwise learn of. */
  projectEvents: ProjectEvents;
  serverSettingsRepo: Settings;
  sessionService: SessionService;
  sessionSources: SessionOrigins;
  sessionsRepo: SessionIndex;
  traceService: Traces;
  workspaceFiles: WorkspaceFiles;
  /** Opens a Workspace file's directory in the machine's file manager (the reveal route). */
  fileReveal: FileReveal;
  /** The registry that ends a Session stream when the session behind it is revoked. */
  liveStreams: LiveStreams;
  /** Re-validates the session behind an open stream, once per heartbeat. */
  auth: Auth;
  /** Who a run acts for: the person who started it (an agent's browser calls drive their Chrome). */
  drivers?: SessionDrivers;
  /** Users' unsent drafts, which go with the Session they were written for. */
  drafts: Pick<UserDraftsStore, "deleteBySession">;
  /** The composer's staged uploads, which a task or steer input names by `uploadId` (routes/uploads.ts). */
  uploads: UploadStaging;
  /** Where a deletion that left files on disk is recorded. */
  errors: ErrorSink;
  /** Wall clock used for archive marks. */
  clock?: Clock;
}
import {
  assertAttachmentBudget,
  attachFilesToInput,
  parseAttachmentPart,
  readRecalledFiles,
  removeAttachments,
} from "@prismshadow/penguin-library-messaging/task-attachments";
import type { TaskAttachment } from "@prismshadow/penguin-library-messaging/task-attachments";
import { UploadStaging } from "@prismshadow/penguin-library-messaging/upload-staging";
import {
  INLINE_IMAGE_MAX_BYTES,
  INLINE_IMAGE_MAX_MB,
  toAttachmentLimits,
} from "@prismshadow/penguin-library-setting/attachment-limits";
import type { AttachmentLimits } from "@prismshadow/penguin-library-setting/attachment-limits";
import { Bind, Component, Use } from "@prismshadow/penguin-core/kernel";
import type { ClassCtx } from "@prismshadow/penguin-core/kernel";
import { Channels, Clock, Config } from "../../hmr/capabilities.js";

import {
  agentDeletionsRoutes,
  agentsRoutes,
} from "@prismshadow/penguin-library-agent/routes/agents";
import { agentConfigRoutes } from "@prismshadow/penguin-library-agent/routes/agent-config";
import { vaultRoutes } from "@prismshadow/penguin-library-project/vault-routes";
import { modelsRoutes } from "@prismshadow/penguin-library-model/models-routes";
import {
  modelOAuthCallbackRoutes,
  modelOAuthRoutes,
} from "@prismshadow/penguin-library-model/model-oauth-routes";
import { platformAuthRoutes } from "@prismshadow/penguin-library-model/platform-auth-routes";
import { modelScopeAuthRoutes } from "@prismshadow/penguin-library-model/modelscope-auth-routes";
import { chatDefaultsRoutes } from "./chat-defaults.js";
import { commandPolicyRoutes } from "@prismshadow/penguin-library-project/command-policy-routes";
import { usageRoutes } from "@prismshadow/penguin-library-observability/usage-routes";
import {
  registerWorkspaceFileRoutes,
  workspaceFilesRoutes,
} from "@prismshadow/penguin-library-workspace/workspace-files-routes";
import { archivedSessionsRoutes, parseUntil } from "./archived-sessions.js";
import { uploadsRoutes } from "./uploads.js";
import { ArchivedSessionsService } from "@prismshadow/penguin-library-session/archived-sessions-service";
import { PreviewTokens } from "./preview.js";
import type { ModelOAuth } from "@prismshadow/penguin-library-model";
import type { PlatformAuth } from "../../services/platform-auth-service.js";
import type { ModelScopeAuth } from "../../services/modelscope-auth-service.js";
import type { ErrorLog, Errors, UsageQueries } from "@prismshadow/penguin-library-observability";
import type { ErrorSink } from "@prismshadow/penguin-library-http/observability-ports";
import { removeTree } from "@prismshadow/penguin-library-http/remove-tree";
import { skippedPaths } from "@prismshadow/penguin-library-http/skipped-paths";
import type { FileReveal, WorkspaceFiles } from "../../mechanisms/workspace.js";
import type { Machines } from "../../machines/service.js";
import type { AgentConfig, AgentLifecycle } from "@prismshadow/penguin-library-agent/contract";
import type { Settings } from "@prismshadow/penguin-library-setting";
import type { LiveStreams } from "@prismshadow/penguin-library-trace/history-stream";
import type { AgentApi } from "@prismshadow/penguin-library-agent-api";
import type { Workbenches } from "@prismshadow/penguin-library-workbench";
import type { OrgService } from "@prismshadow/penguin-library-organization/runtime/service";
import type { ToolModelBindings } from "../../services/tool-model-bindings.js";
import { sessionTitle } from "@prismshadow/penguin-library-session/session-title";

/** Max path count and per-path length for a single files/stat check (message file-card candidates never exceed this scale). */
const STAT_MAX_PATHS = 100;
const STAT_MAX_PATH_LEN = 512;

/** The composer's sandbox picks from a request body: absent, or a checked partial. */
function parseSandboxPick(body: unknown): Partial<SessionSandbox> | undefined {
  const raw = (body as Record<string, unknown>).sandbox;
  if (raw === undefined) return undefined;
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) {
    throw badRequest("sandbox must be an object with mode and/or network.");
  }
  const pick: Partial<SessionSandbox> = {};
  const mode = optionalEnum(raw as Record<string, unknown>, "mode", [
    "read-only",
    "workspace-write",
    "danger-full-access",
  ] as const);
  const network = optionalEnum(raw as Record<string, unknown>, "network", [
    "open",
    "local",
    "none",
  ] as const);
  if (mode !== undefined) pick.mode = mode;
  if (network !== undefined) pick.network = network;
  if (mode === undefined && network === undefined) {
    throw badRequest("sandbox must set mode and/or network.");
  }
  return pick;
}

/** The four approval modes (re-exported from core for route validation). */
export const APPROVAL_MODES: readonly ApprovalMode[] = CHAT_APPROVAL_MODES;

/** The key a message is sent under: absent, or checked. */
function parseMessageKey(body: unknown): string | undefined {
  const key = (body as Record<string, unknown>).messageKey;
  if (key === undefined) return undefined;
  if (typeof key !== "string" || !/^[\w.-]{1,128}$/.test(key)) {
    throw badRequest("messageKey must be 1 to 128 letters, digits, '.', '_' or '-'.");
  }
  return key;
}

/** The same as the id a message has in the Session it goes to (SessionManager.holdsMessage). */
function messageIdIn(c: Context<AppEnv>, body: unknown): { messageId?: string } {
  const key = parseMessageKey(body);
  return key === undefined ? {} : { messageId: messageIdOf(c.var.user.userId, key) };
}

const isApprovalMode = (mode: string): boolean =>
  (APPROVAL_MODES as readonly string[]).includes(mode);

/** What the sender's page showed of a Session's permission: absent, or checked. */
function parseShownPermission(body: unknown, row?: SessionRow): ShownPermission | undefined {
  const shown = (body as Record<string, unknown>).noLooserThan;
  if (shown === undefined) return undefined;
  if (shown === null || typeof shown !== "object" || Array.isArray(shown)) {
    throw badRequest("noLooserThan must be an object with approvalMode and/or sandbox.");
  }
  const named = shown as Record<string, unknown>;
  // The Session's own mode can be one that only a newer version knows: it asks for everything here.
  const newer = row && named.approvalMode === row.approvalMode && !isApprovalMode(row.approvalMode);
  const approvalMode = newer ? "always-ask" : optionalEnum(named, "approvalMode", APPROVAL_MODES);
  const sandbox = parseSandboxPick(shown);
  return {
    ...(approvalMode !== undefined ? { approvalMode } : {}),
    ...(sandbox !== undefined ? { sandbox } : {}),
  };
}

/**
 * Where compaction will fire for one Session, in tokens of occupancy: the Agent's configured
 * threshold capped by what its model's context window leaves room for. Both halves are read from
 * config rather than from a running engine, so an idle Session answers as well as a busy one.
 *
 * Fail-soft: this is one mark on a gauge, and an Agent deleted out from under a still-indexed
 * Session (or a config that will not parse) must not take the whole composition down with it.
 */
async function sessionCompactionThreshold(
  deps: SessionsRouteDeps,
  row: SessionRow,
): Promise<number | null> {
  try {
    const [agent, project] = await Promise.all([
      deps.agentConfigService.getConfig(row.projectId, row.agentId),
      deps.projectConfigService.loadConfig(row.projectId),
    ]);
    const entry = (project.models ?? []).find(
      (m) => m.provider === row.provider && m.model_id === row.modelId,
    );
    return compactionThresholdFor(agent.config.compaction?.maxContextLength, entry?.context_window);
  } catch {
    return null;
  }
}

/** Accepted `category` query values of the list endpoint (SessionCategory, spelled out for validation). */
const SESSION_CATEGORIES: readonly SessionCategory[] = ["active", "archived"];

/** Accepted `order` query values of the list endpoint (SessionListOrder, spelled out for validation). */
const SESSION_LIST_ORDERS: readonly SessionListOrder[] = ["created", "activity"];

/**
 * A base64 `data:` URL of an image, in the exact shape core parses it back out of
 * (`imagesToScratchpadPaths`): one mime type, the `;base64,` marker, a non-empty base64 body.
 * The mime is deliberately unconstrained — core maps the ones it knows to a file extension and
 * falls back to `.bin`, and the image tools sniff the magic bytes rather than trusting either.
 *
 * Checking the body, not just the `data:` prefix, is what keeps the failure here instead of
 * three layers down: core turns a data URL it cannot parse into an "[an attached image could
 * not be saved and was dropped]" line, which for an HTTP caller means a 202 followed by a
 * message quietly missing its picture. The file-attachment field has always validated its own
 * payload this way (parseAttachmentPart); this is the same rule for images.
 */
const IMAGE_DATA_URL = /^data:[^;,]+;base64,[A-Za-z0-9+/=\s]+$/;

/**
 * The image-URL rule every image-carrying request field obeys: a `data:` URL the session
 * writes to its scratchpad (and records by reference), or an http(s) URL it references.
 * `field` names the offending value in the error, so each caller reads as if it validated
 * inline.
 */
function requireImageUrl(url: unknown, field: string): string {
  if (typeof url === "string") {
    if (url.startsWith("http://") || url.startsWith("https://")) return url;
    if (IMAGE_DATA_URL.test(url)) {
      // Each image keeps its own fixed ceiling rather than following the (much larger,
      // admin-settable) per-file attachment cap up: a model is sent the picture itself, and
      // providers refuse images far smaller than an attachment may be. Its bytes also count
      // toward the per-message attachment total (parseTaskInput, the steer route). Measured on
      // the decoded length rather than the data URL's, so the number in the error is the
      // number a person sees in a file manager.
      const bytes = dataUrlByteLength(url);
      if (bytes > INLINE_IMAGE_MAX_BYTES) {
        throw new HttpError(
          413,
          "image_too_large",
          `${field} exceeds the ${INLINE_IMAGE_MAX_MB}MB inline image limit.`,
        );
      }
      return url;
    }
  }
  throw badRequest(
    `${field} must be an http(s) URL or a base64 data: URL (data:<mime>;base64,<bytes>).`,
  );
}

/**
 * The audio-clip rule every audio-carrying request field obeys (PRFC-0041): a base64 `data:` URL
 * of WAV or MP3 within the per-clip ceiling. Returns the clip as core takes it — an `inline_data`
 * user record (core writes it to the scratchpad and keeps it by reference) — and its byte count,
 * which spends the per-message attachment total like an image does.
 */
function requireAudioDataUrl(url: unknown, field: string): { record: AmspRecord; bytes: number } {
  const refuse = () =>
    badRequest(
      `${field} must be a base64 data: URL of WAV or MP3 audio (data:audio/wav;base64,<bytes> or data:audio/mpeg;base64,<bytes>).`,
    );
  if (typeof url !== "string" || !url.startsWith("data:")) throw refuse();
  // Sized before it is pattern-checked: an oversized body is refused without a scan.
  const bytes = dataUrlByteLength(url);
  if (bytes > INPUT_AUDIO_MAX_BYTES) {
    throw new HttpError(
      413,
      "audio_too_large",
      `${field} exceeds the ${INPUT_AUDIO_MAX_MB}MB audio limit.`,
    );
  }
  const match = /^data:([^;,]+);base64,/.exec(url);
  if (!match || bytes === 0) throw refuse();
  const mime = inputAudioMime(match[1]!);
  const data = audioBase64(url.slice(match[0].length));
  if (!mime || !data) throw refuse();
  return { record: inlineData("user", data, mime), bytes };
}

/**
 * Decoded byte length of a base64 data URL, computed from the payload's length rather than by
 * decoding it: the point is to reject an oversize image *before* materializing it as a Buffer.
 * Whitespace and padding are discounted, so the result is the file's real size.
 */
function dataUrlByteLength(dataUrl: string): number {
  // Padding and whitespace carry no bytes; every 4 remaining characters carry 3. Same arithmetic
  // the composer uses to size a recalled attachment's chip (chat-input.tsx dataUrlBytes).
  const payload = dataUrl.slice(dataUrl.indexOf(",") + 1).replace(/[=\s]+/g, "");
  return Math.floor((payload.length * 3) / 4);
}

/**
 * Resolve a scratchpad file name to an absolute path inside `dir`, or null when it could point
 * anywhere else (the caller turns that into the same 404 a missing file gets, so a probe learns
 * nothing either way).
 *
 * A character whitelist is deliberately NOT the guard: an attachment keeps the name the user
 * gave it, `报告.pdf` included, so the check is structural instead — no separators, no control
 * characters, not a relative marker — and then *confirmed* by resolving the path and requiring
 * its parent to be this session's directory exactly. That last step is what actually contains
 * the read: it also rejects the shapes a character class misses, such as a Windows
 * drive-relative `C:evil.png`.
 */
function resolveScratchpadFile(dir: string, fileName: string): string | null {
  if (!fileName || fileName === "." || fileName === "..") return null;
  for (const ch of fileName) {
    const code = ch.codePointAt(0)!;
    if (code < 0x20 || code === 0x7f || ch === "/" || ch === "\\") return null;
  }
  const resolved = path.resolve(dir, fileName);
  return path.dirname(resolved) === path.resolve(dir) ? resolved : null;
}

/**
 * A validated Prompt: the message parts that go straight into the run, plus the file
 * attachments, which still have to be written to disk (see attachFilesToInput). Kept apart
 * because validation stays synchronous and side-effect free — nothing touches the filesystem
 * until the request is known to be good, and goal mode can reject files before any bytes land.
 */
interface ParsedTaskInput {
  messages: AmspRecord[];
  attachments: TaskAttachment[];
  /** The `text` parts in order, as submitted — the recall store's text (pre-attachment-lines). */
  texts: string[];
  /** The `image_url` parts in order, as submitted — the recall store's images. */
  images: string[];
  /** The `audio` parts' data URLs in order, as submitted — the recall store's audio. */
  audio: string[];
}

/** Validate Prompt input parts: text, image (data: / http(s) URL), or an uploaded file. */
function parseTaskInput(body: Record<string, unknown>, limits: AttachmentLimits): ParsedTaskInput {
  const input = body.input;
  if (!Array.isArray(input) || input.length === 0) {
    throw badRequest("input must be an array with at least one item.");
  }
  const messages: AmspRecord[] = [];
  const attachments: TaskAttachment[] = [];
  const texts: string[] = [];
  const images: string[] = [];
  const audio: string[] = [];
  let imageBytes = 0;
  input.forEach((item, i) => {
    if (item === null || typeof item !== "object" || Array.isArray(item)) {
      throw badRequest(`input[${i}] must be an object.`);
    }
    const part = item as Record<string, unknown>;
    if (part.type === "text") {
      if (typeof part.text !== "string" || part.text.length === 0) {
        throw badRequest(`input[${i}].text must be a non-empty string.`);
      }
      messages.push(userText(part.text));
      texts.push(part.text);
      return;
    }
    if (part.type === "image_url") {
      const url = requireImageUrl(part.imageUrl, `input[${i}].imageUrl`);
      messages.push(imageUrlMessage(url));
      images.push(url);
      // An image lands in the scratchpad beside the files: it spends the same total.
      if (url.startsWith("data:")) {
        imageBytes += dataUrlByteLength(url);
        assertAttachmentBudget(attachments, limits, imageBytes);
      }
      return;
    }
    if (part.type === "audio") {
      // An audio clip lands in the scratchpad beside the images and files: same total.
      const clip = requireAudioDataUrl(part.dataUrl, `input[${i}].dataUrl`);
      messages.push(clip.record);
      audio.push(part.dataUrl as string);
      imageBytes += clip.bytes;
      assertAttachmentBudget(attachments, limits, imageBytes);
      return;
    }
    if (part.type === "file") {
      // Not a record of its own: the file becomes an `[attached file: …]` line on the
      // text message once written to the scratchpad, so it carries no payload into the run.
      attachments.push(parseAttachmentPart(part, i, limits));
      // Per-request count / total-bytes caps, re-checked on every part so a hostile `input`
      // is cut off at the item that crosses the line (see assertAttachmentBudget).
      assertAttachmentBudget(attachments, limits, imageBytes);
      return;
    }
    throw badRequest(`input[${i}].type must be one of text / image_url / audio / file.`);
  });
  return { messages, attachments, texts, images, audio };
}

/**
 * The recall store of a queued message (see session-manager RecallStore): the submitted
 * content plus where each attachment landed on disk, zipped from the validated parts and
 * `attachFilesToInput`'s written paths (same order — the writes are sequential).
 */
function recallStore(
  text: string,
  images: string[],
  attachments: TaskAttachment[],
  written: string[],
  audio: string[] = [],
): RecallStore {
  return {
    text,
    images,
    ...(audio.length > 0 ? { audio } : {}),
    files: written.map((p, i) => ({
      fileName: attachments[i]!.fileName,
      path: p,
      mime: attachments[i]!.mime,
    })),
  };
}

/**
 * Serve one recall (#287): read the withdrawn message's file attachments back into data URLs,
 * delete their scratchpad copies (nothing references them anymore — leaving them would strand
 * a second copy when the user resends), and hand the composer-shaped content back.
 */
async function recalledResponse(recall: RecallStore): Promise<RecalledMessageResponse> {
  const message = await messageOf(recall);
  await removeAttachments(recall.files.map((f) => f.path));
  return message;
}

/** Who asks, unless it is the local API token, which acts for nobody in particular. */
const signedIn = (c: Context<AppEnv>): string | undefined =>
  c.var.sessionVia === "token" ? undefined : c.var.user.userId;

/**
 * A Session's server event for one reader: of the messages no run delivered, a state names all, and
 * the reader is told of their own (`own`) alone.
 */
function withOwnReturned(data: string, own: () => readonly PendingSteeringInfo[]): string {
  if (!data.includes('"returnedSteering"')) return data;
  const event = JSON.parse(data) as ServerEvent;
  if (event.type !== "task_state" || event.returnedSteering === undefined) return data;
  const { returnedSteering, ...state } = event;
  const ids = new Set(own().map((message) => message.id));
  const left = returnedSteering.filter((message) => ids.has(message.id));
  return JSON.stringify(left.length > 0 ? { ...state, returnedSteering: left } : state);
}

/** The message as the composer sent it, its files read from the disk and left there. */
async function messageOf(recall: RecallStore): Promise<RecalledMessageResponse> {
  return {
    text: recall.text,
    images: recall.images,
    ...(recall.audio && recall.audio.length > 0 ? { audio: recall.audio } : {}),
    files: await readRecalledFiles(recall.files),
  };
}

/**
 * Validate the optional `images` field of a steer request: a list of `data:` / http(s) URLs
 * (same rule as a task input's `imageUrl`), absent or empty = a text-only steering message.
 */
function parseSteerImages(body: Record<string, unknown>): string[] {
  const images = body.images;
  if (images === undefined) return [];
  if (!Array.isArray(images)) throw badRequest("images must be an array.");
  return images.map((url, i) => requireImageUrl(url, `images[${i}]`));
}

/**
 * Validate the optional `audio` field of a steer request: a list of WAV / MP3 data URLs (same
 * rule as a task input's `{type:"audio"}` part), absent or empty = no audio.
 */
function parseSteerAudio(body: Record<string, unknown>): { record: AmspRecord; bytes: number }[] {
  const audio = body.audio;
  if (audio === undefined) return [];
  if (!Array.isArray(audio)) throw badRequest("audio must be an array.");
  return audio.map((url, i) => requireAudioDataUrl(url, `audio[${i}]`));
}

/**
 * Validate the optional `files` field of a steer request: the same shape and caps as a task
 * input's `{type:"file"}` parts (parseAttachmentPart, budget re-checked per item), absent or
 * empty = no attachments.
 */
function parseSteerFiles(
  body: Record<string, unknown>,
  limits: AttachmentLimits,
  imageBytes: number,
): TaskAttachment[] {
  const files = body.files;
  if (files === undefined) return [];
  if (!Array.isArray(files)) throw badRequest("files must be an array.");
  const attachments: TaskAttachment[] = [];
  files.forEach((item, i) => {
    if (item === null || typeof item !== "object" || Array.isArray(item)) {
      throw badRequest(`files[${i}] must be an object.`);
    }
    attachments.push(parseAttachmentPart(item as Record<string, unknown>, i, limits, "files"));
    assertAttachmentBudget(attachments, limits, imageBytes);
  });
  return attachments;
}

/**
 * Validate the optional `goal` field of a task request: absent = a regular task (null);
 * present = goal mode with a token budget (a positive integer, or -1/omitted = unlimited).
 * The input text is the objective — skills ride the text itself as a `[use_skills]` block,
 * exactly like a regular task's message.
 */
function parseGoalField(body: Record<string, unknown>): { budget: number } | null {
  const goal = body.goal;
  if (goal === undefined) return null;
  if (goal === null || typeof goal !== "object" || Array.isArray(goal)) {
    throw badRequest("goal must be an object.");
  }
  const budget = (goal as Record<string, unknown>).budget;
  if (
    budget !== undefined &&
    (typeof budget !== "number" || !Number.isInteger(budget) || (budget <= 0 && budget !== -1))
  ) {
    throw badRequest("goal.budget must be a positive integer, or -1 for unlimited.");
  }
  return { budget: (budget as number | undefined) ?? -1 };
}

/** Validate the optional `promptHooks` field of a task request: hook package names, each once; absent or empty = none. */
function parsePromptHooks(body: Record<string, unknown>): string[] {
  const names = body.promptHooks;
  if (names === undefined) return [];
  if (
    !Array.isArray(names) ||
    names.some((name) => typeof name !== "string" || name.trim() === "") ||
    new Set(names).size !== names.length
  ) {
    throw badRequest("promptHooks must be a list of distinct hook package names.");
  }
  return names as string[];
}

/** What deleting a Session reaches, from this route group's deps (shared with the archive page's batch delete). */
export function sessionDeletionDeps(
  deps: Pick<
    SessionsRouteDeps,
    | "config"
    | "manager"
    | "traceService"
    | "sessionsRepo"
    | "messaging"
    | "sessionSources"
    | "drafts"
    | "errors"
  >,
): SessionDeletionDeps {
  return {
    errors: deps.errors,
    root: deps.config.root,
    manager: deps.manager,
    traces: deps.traceService,
    sessions: deps.sessionsRepo,
    unbindMessaging: (sessionId) => deps.messaging.unbindSession(sessionId),
    sources: deps.sessionSources,
    drafts: deps.drafts,
  };
}

/** How many page requests one batch may carry — the sidebar's whole reload, with room. */
const MAX_BATCH_REQUESTS = 256;

/** One batch entry, parsed: the Agent it asks about and the list options it asks with. */
interface BatchPage {
  agentId: string;
  paging: SessionListPaging;
  order: SessionListOrder;
  category?: SessionCategory;
  workspaceGroup?: string;
  withCounts?: true;
  excludeOrg?: true;
  search?: string;
}

/**
 * Parse one batch entry under the rules the Agent-level list applies to its query: a limit of
 * 1–1000, an offset of 0 or more, a cursor only in activity order and never beside an offset,
 * a known order and category, a non-empty Workspace group. A batch must never serve a page the
 * single list would have refused, so each of these is the same 400 there and here.
 */
function batchPage(entry: unknown, i: number): BatchPage {
  const at = `requests[${i}]`;
  if (typeof entry !== "object" || entry === null || Array.isArray(entry)) {
    throw badRequest(`${at} must be an object.`);
  }
  const item = entry as Record<string, unknown>;
  // An Agent id becomes a path fragment on the reads below: checked before any of them runs.
  if (typeof item.agentId !== "string" || !isValidId(item.agentId)) {
    throw badRequest(`${at}.agentId must be a valid id.`);
  }
  if (item.order !== undefined && !SESSION_LIST_ORDERS.includes(item.order as SessionListOrder)) {
    throw badRequest(`${at}.order must be one of ${SESSION_LIST_ORDERS.join(" / ")}.`);
  }
  const order = (item.order ?? "created") as SessionListOrder;
  const limit = item.limit;
  if (typeof limit !== "number" || !Number.isInteger(limit) || limit < 1 || limit > 1000) {
    throw badRequest(`${at}.limit must be an integer between 1 and 1000.`);
  }
  let paging: SessionListPaging;
  if (item.before !== undefined) {
    if (order !== "activity") throw badRequest(`${at}.before requires order activity.`);
    if (item.offset !== undefined) throw badRequest(`${at}.before and offset are exclusive.`);
    const cursor = item.before as Partial<Record<keyof ActivityCursor, unknown>> | null;
    const lastActiveAt = cursor?.lastActiveAt;
    const sessionId = cursor?.sessionId;
    if (
      typeof lastActiveAt !== "string" ||
      Number.isNaN(Date.parse(lastActiveAt)) ||
      typeof sessionId !== "string" ||
      !isValidId(sessionId)
    ) {
      throw badRequest(`${at}.before must be an activity cursor { lastActiveAt, sessionId }.`);
    }
    paging = { before: { lastActiveAt, sessionId }, limit };
  } else {
    const offset = item.offset ?? 0;
    if (typeof offset !== "number" || !Number.isInteger(offset) || offset < 0) {
      throw badRequest(`${at}.offset must be a non-negative integer.`);
    }
    paging = { offset, limit };
  }
  if (
    item.category !== undefined &&
    !SESSION_CATEGORIES.includes(item.category as SessionCategory)
  ) {
    throw badRequest(`${at}.category must be one of ${SESSION_CATEGORIES.join(" / ")}.`);
  }
  if (
    item.workspaceGroup !== undefined &&
    (typeof item.workspaceGroup !== "string" || item.workspaceGroup.trim() === "")
  ) {
    throw badRequest(`${at}.workspaceGroup must be a non-empty string.`);
  }
  for (const flag of ["withCounts", "excludeOrg"] as const) {
    if (item[flag] !== undefined && typeof item[flag] !== "boolean") {
      throw badRequest(`${at}.${flag} must be a boolean.`);
    }
  }
  if (item.search !== undefined && typeof item.search !== "string") {
    throw badRequest(`${at}.search must be a string.`);
  }
  return {
    agentId: item.agentId,
    paging,
    ...(typeof item.search === "string" && item.search.trim() !== ""
      ? { search: item.search }
      : {}),
    order,
    ...(item.category !== undefined ? { category: item.category as SessionCategory } : {}),
    ...(item.workspaceGroup !== undefined ? { workspaceGroup: item.workspaceGroup as string } : {}),
    ...(item.withCounts === true ? { withCounts: true as const } : {}),
    ...(item.excludeOrg === true ? { excludeOrg: true as const } : {}),
  };
}

/**
 * Project-level entry: POST /api/projects/:p/sessions/batch.
 *
 * The sidebar's first paint asks every Agent on this server — and every machine it holds a
 * connection to — for its own first page, plus the other page pairs already open. As one
 * request per (Agent, pair) that is dozens of round trips fired at once, and HTTP/1.1's six
 * connections per host serialise them: the conversation pane's own /messages call queued
 * behind them and the page opened seconds late. One request carrying every page turns that
 * fan-out into one round trip; the answers stay per-Agent so a missing Agent (404) is still
 * an ANSWER rather than a failure of the whole batch.
 */
export function sessionsBatchRoutes(deps: SessionsRouteDeps): Hono<AppEnv> {
  const app = new Hono<AppEnv>();

  app.post("/", async (c) => {
    const projectId = requireValidId(c, "projectId");
    deps.access.requireProjectAccess(c.var.user.userId, projectId);
    const body = await readJson(c);
    const raw = body.requests;
    if (!Array.isArray(raw)) throw badRequest("requests must be an array.");
    if (raw.length > MAX_BATCH_REQUESTS) {
      throw badRequest(`requests must hold at most ${MAX_BATCH_REQUESTS} entries.`);
    }
    // Every entry is checked BEFORE the first query runs: one bad entry fails the whole
    // request rather than being discovered halfway through a batch.
    const wanted = raw.map(batchPage);
    const view = listingViewOfRequest(c);
    // Sequential on purpose: these are the same in-memory index reads one-per-Agent already
    // performed, and running them concurrently would only re-introduce the interleaving this
    // endpoint exists to remove.
    const results: SessionBatchResult[] = [];
    for (const { agentId, ...options } of wanted) {
      try {
        await deps.agentConfigService.requireExists(projectId, agentId);
        const out = await deps.sessionService.listSessions(projectId, agentId, {
          ...options,
          view,
        });
        results.push({ agentId, ok: true, ...out });
      } catch (err) {
        // An Agent this server does not host answers 404 — an ANSWER (see the sidebar's own
        // handling); anything else is a failure to answer, which must not be dressed up as
        // "no rows" and blank the sidebar.
        results.push({
          agentId,
          ok: false,
          reason: isHttpError(err) && err.status === 404 ? "absent" : "error",
        });
      }
    }
    return c.json({ results } satisfies SessionsBatchResponse);
  });

  return app;
}

/**
 * Project-level entry: POST /api/projects/:p/sessions/archive — the sidebar's "delete
 * workspace". Archives every active Session of one Workspace group (services/workspace-archive.ts),
 * the rows the sidebar has not loaded included, in one request: the sidebar holds ten rows a
 * group, and a group can hold hundreds. A group on a machine is asked of that machine through
 * the proxy, which archives its own Sessions. GET says what it would archive, for the question
 * that asks first; its `asOf` comes back as the archive's `until`.
 */
export function sessionsArchiveRoutes(deps: SessionsRouteDeps): Hono<AppEnv> {
  const app = new Hono<AppEnv>();
  const rows = {
    sessions: deps.sessionsRepo,
    activeRows: deps.sessionService.activeRows.bind(deps.sessionService),
    // One clock for the count's `asOf` and the marks it is compared with.
    ...(deps.clock !== undefined ? { clock: deps.clock } : {}),
  };
  const groupOf = (raw: unknown): string => {
    if (typeof raw !== "string" || raw.trim() === "") {
      throw badRequest("workspaceGroup must be a non-empty string.");
    }
    return raw;
  };

  app.get("/", async (c) => {
    const projectId = requireValidId(c, "projectId");
    deps.access.requireProjectAccess(c.var.user.userId, projectId);
    const { manager } = deps;
    const counted = await countWorkspaceGroup(
      {
        ...rows,
        workOf: (id) => {
          if (manager.pendingApprovalCount(id) > 0) return "approvals";
          const idle = manager.statusOf(id) === "idle" && !manager.backgroundTasksOf(id);
          return idle ? null : "running";
        },
      },
      projectId,
      groupOf(c.req.query("workspaceGroup")),
      listingViewOfRequest(c),
    );
    return c.json(counted satisfies SessionsArchiveCount);
  });

  app.post("/", async (c) => {
    const projectId = requireValidId(c, "projectId");
    deps.access.requireProjectAccess(c.var.user.userId, projectId);
    const { workspaceGroup, until } = await readJson(c);
    const archived = await archiveWorkspaceGroup(
      {
        ...rows,
        notifyProjectUsers: (p, event) => deps.projectEvents.notifyProjectUsers(p, event),
      },
      projectId,
      groupOf(workspaceGroup),
      listingViewOfRequest(c),
      until === undefined ? undefined : parseUntil(until),
    );
    return c.json(archived satisfies SessionsArchiveResponse);
  });

  return app;
}

/** Agent-level entry: /api/projects/:p/agents/:a/sessions. */
export function agentSessionsRoutes(deps: SessionsRouteDeps): Hono<AppEnv> {
  const app = new Hono<AppEnv>();
  /** The Sessions made for a first message, by its key and all that was asked for. */
  const begun = new SentMessages<SessionCreateResponse>();

  // Serves every row straight from the DB, whichever client created it (legacy CLI-direct
  // Traces were adopted by the boot sweep; see SessionService.listSessions) — unless the
  // caller asks for the user's own rows only (`excludeOrg=1`, development mode's list) or for
  // a category, a Workspace group or counts, none of which holds a company Session.
  app.get("/", async (c) => {
    // Id validity is checked before any path is constructed: guards against agentId path traversal across Projects.
    const projectId = requireValidId(c, "projectId");
    const agentId = requireValidId(c, "agentId");
    deps.access.requireProjectAccess(c.var.user.userId, projectId);
    await deps.agentConfigService.requireExists(projectId, agentId);
    // Optional order: `created` (the default, newest creation first) or `activity` (most recent
    // lastActiveAt first, ties by id) — the order the sidebar displays, and so the one it pages.
    const rawOrder = c.req.query("order");
    if (rawOrder !== undefined && !SESSION_LIST_ORDERS.includes(rawOrder as SessionListOrder)) {
      throw badRequest(`order must be one of ${SESSION_LIST_ORDERS.join(" / ")}.`);
    }
    const order = (rawOrder ?? "created") as SessionListOrder;
    // Optional paging (absent = full list, the pre-paging contract): the sidebar requests
    // limit+1 and shows limit, detecting "has more" without a response-envelope change. Under
    // `order=activity` it pages by cursor (`before=<lastActiveAt>,<sessionId>`) instead of
    // offset, since activity moves rows across an offset; see SessionService.listSessions.
    const paging = optionalSessionListPagingQuery(c, order);
    // Optional category filter (paging then applies within the category) and per-category
    // totals — the sidebar loads active rows only and forms its Workspace groups from counts.
    const rawCategory = c.req.query("category");
    if (rawCategory !== undefined && !SESSION_CATEGORIES.includes(rawCategory as SessionCategory)) {
      throw badRequest(`category must be one of ${SESSION_CATEGORIES.join(" / ")}.`);
    }
    // Optional Workspace-group filter (applied with the category, before paging): a
    // sidebar grouped by Workspace pages each group down its own stream, so one group's
    // "load more" cannot consume the page a sibling was about to read.
    const rawWorkspaceGroup = c.req.query("workspaceGroup");
    if (rawWorkspaceGroup !== undefined && rawWorkspaceGroup.trim() === "") {
      throw badRequest("workspaceGroup must not be empty.");
    }
    const rawCounts = c.req.query("counts");
    if (rawCounts !== undefined && rawCounts !== "1") throw badRequest("counts only accepts 1.");
    // Optional own-rows filter: leaves an organization's desk, ticket and sub-sessions out of
    // the page AND the totals (a total the page can never fill is a group the sidebar draws).
    const rawExcludeOrg = c.req.query("excludeOrg");
    if (rawExcludeOrg !== undefined && rawExcludeOrg !== "1") {
      throw badRequest("excludeOrg only accepts 1.");
    }
    const { sessions, ...totals } = await deps.sessionService.listSessions(projectId, agentId, {
      ...(paging ? { paging } : {}),
      order,
      ...(c.req.query("search") ? { search: c.req.query("search")! } : {}),
      ...(rawCategory !== undefined ? { category: rawCategory as SessionCategory } : {}),
      ...(rawWorkspaceGroup !== undefined ? { workspaceGroup: rawWorkspaceGroup } : {}),
      ...(rawCounts !== undefined ? { withCounts: true } : {}),
      ...(rawExcludeOrg !== undefined ? { excludeOrg: true } : {}),
      view: listingViewOfRequest(c),
    });
    return c.json({ sessions, ...totals } satisfies SessionsResponse);
  });

  app.post("/", async (c) => {
    const projectId = requireValidId(c, "projectId");
    const agentId = requireValidId(c, "agentId");
    deps.access.requireProjectAccess(c.var.user.userId, projectId);
    await deps.agentConfigService.requireExists(projectId, agentId);
    const body = await readJson(c);
    const modelId = optionalString(body, "modelId", { minLen: 1, label: "modelId" });
    const provider = optionalString(body, "provider", { minLen: 1, label: "provider" });
    // Model reference is submitted as a pair — both or neither. Neither half is ever
    // inferred from the other, so half a reference is rejected here instead of being
    // resolved (core does the same validation; this catches it early). Omitting both
    // falls back to the Project's default model.
    if ((modelId === undefined) !== (provider === undefined)) {
      throw badRequest(
        "modelId and provider must be given together as a model reference pair: specify both, or neither to use the Project's default model.",
      );
    }
    const approvalMode = optionalEnum(body, "approvalMode", APPROVAL_MODES);
    const sandbox = parseSandboxPick(body);
    // `shownApprovalMode` is the older name of the mode's half, and says nothing beside a mode named.
    const shownMode = optionalEnum(body, "shownApprovalMode", APPROVAL_MODES);
    const noLooserThan =
      parseShownPermission(body) ??
      (approvalMode === undefined && shownMode !== undefined
        ? { approvalMode: shownMode }
        : undefined);
    // Creating-client hint stored on the row ("cli" from the CLI; default "web"). Provenance:
    // only "org", which no request may send, is ever read back as a filter.
    const client = optionalEnum(body, "client", ["web", "cli"] as const);
    // The one source a client may name is `cli` (`penguin run`): every other one is the
    // server's own to write, and absent means `user`, so anything else is a 400 rather than a
    // silently ignored field. compat(0.3.0): the retired `benchmark` is accepted as `cli`, for
    // an older CLI or Web App that still sends it.
    const source = optionalEnum(
      { source: body.source === "benchmark" ? "cli" : body.source },
      "source",
      ["cli"] as const,
    );
    let workspace = optionalString(body, "workspace", { minLen: 1, label: "workspace" });
    if (workspace !== undefined) {
      // An explicitly specified Workspace must be an existing directory (never auto-created); reachability is determined by file permissions.
      workspace = await assertWorkspaceAllowed({ workspace });
    }
    const messageKey = parseMessageKey(body);
    const create = async (): Promise<SessionCreateResponse> => ({
      session: await deps.sessionService.createSession({
        projectId,
        agentId,
        ...(modelId !== undefined ? { modelId } : {}),
        ...(provider !== undefined ? { provider } : {}),
        ...(workspace !== undefined ? { workspace } : {}),
        ...(approvalMode !== undefined ? { approvalMode } : {}),
        ...(sandbox !== undefined ? { sandbox, isAdmin: c.var.user.isAdmin } : {}),
        ...(noLooserThan !== undefined ? { noLooserThan } : {}),
        ...(client !== undefined ? { client } : {}),
        ...(source !== undefined ? { source } : {}),
      }),
    });
    const asked =
      messageKey && JSON.stringify([messageKey, projectId, agentId, Object.entries(body).sort()]);
    const answer = await begun.once(
      c.var.user.userId,
      asked,
      create,
      ({ session }) => deps.sessionsRepo.findById(session.sessionId) !== null,
    );
    return c.json(answer, 201);
  });

  return app;
}

/** Session-level entry point: /api/sessions/:sessionId/*. */
export function sessionsRoutes(deps: SessionsRouteDeps): Hono<AppEnv> {
  const app = new Hono<AppEnv>();
  const sentMessages = new SentMessages<TaskCreateResponse>();
  const sentToSubagents = new SentMessages<SubagentMessageResponse>();

  /** Look up ownership and check access (http/session-access.ts: 404, or 403 to a refused admin). */
  const resolveSession = (c: Context<AppEnv>): SessionRow => {
    const sessionId = c.req.param("sessionId");
    const row = sessionId ? deps.sessionsRepo.findById(sessionId) : null;
    return readableSession(row, c.var.user, deps.access);
  };

  /** The goal plugin's file for a Session: the goal that runs in it, or the last one that did. */
  const goalFileOf = (row: SessionRow): string =>
    path.join(
      sessionScratchpadDir(deps.config.root, row.projectId, row.agentId, row.sessionId),
      "GOAL.json",
    );

  app.get("/:sessionId", async (c) => {
    const stored = resolveSession(c);
    const row = await deps.manager.withParent(stored).catch((err: unknown) => {
      // A full disk keeps no parent: the Session opens all the same, shown as asking (toInfo).
      if (!refusedByDisk(err)) throw err;
      return stored;
    });
    const hasTrace = await deps.sessionService.hasTrace(row);
    const info = await deps.sessionService.toInfo(
      row,
      hasTrace,
      undefined,
      listingViewOfRequest(c),
    );
    // Single-session GET only: the latest Trace file's absolute path (a directory walk per
    // call — too costly for list rows). The web's /model switch hands it to the new session's
    // [model_switch_from] block so the model can read the source history itself.
    const tracePath = hasTrace ? await deps.sessionService.latestTracePath(row) : undefined;
    const modelSwitchFailure = deps.manager.modelSwitchFailure(row.sessionId);
    return c.json({
      session: {
        ...info,
        ...(tracePath !== undefined ? { tracePath } : {}),
        ...(modelSwitchFailure ? { modelSwitchFailure } : {}),
      },
    } satisfies SessionResponse);
  });

  app.patch("/:sessionId", async (c) => {
    const row = resolveSession(c);
    const body = await readJson(c);
    const approvalMode = optionalEnum(body, "approvalMode", APPROVAL_MODES);
    const thinkingLevel = optionalEnum(body, "thinkingLevel", THINKING_LEVEL_NAMES);
    const sandbox = parseSandboxPick(body);
    const archivedRaw = (body as Record<string, unknown>).archived;
    const archived = typeof archivedRaw === "boolean" ? archivedRaw : undefined;
    const titleRaw = (body as Record<string, unknown>).title;
    const title = titleRaw === undefined ? undefined : sessionTitle(titleRaw);
    if (
      approvalMode === undefined &&
      sandbox === undefined &&
      thinkingLevel === undefined &&
      archived === undefined &&
      title === undefined
    ) {
      throw new HttpError(
        400,
        "no_update",
        "No updatable field provided (approvalMode / sandbox / thinkingLevel / archived / title).",
      );
    }
    // Every check before any write: the sandbox pick's (the non-admin ceiling, what this server
    // can enforce) included, so a refused request stores nothing — not the approval-mode half
    // of a preset whose sandbox half was refused.
    const nextSandbox =
      sandbox !== undefined
        ? deps.sessionService.pickSandbox(row, sandbox, c.var.user.isAdmin)
        : undefined;
    const parentId =
      approvalMode !== undefined ? (await deps.manager.withParent(row)).parentSessionId : null;
    const parent = parentId ? deps.sessionsRepo.findById(parentId) : null;
    if (
      approvalMode !== undefined &&
      parent !== null &&
      parent.sessionId !== row.sessionId &&
      stricterMode(approvalMode, parent.approvalMode) !== approvalMode
    ) {
      throw new HttpError(
        409,
        "approval_follows_parent",
        `This Session is a subagent's: it cannot run looser than the Session that spawned it, ${parent.sessionId}, which is on ${parent.approvalMode}. Change the mode there.`,
      );
    }
    // Archiving is a choice about which list a Session is in; a subagent Session (its parent's
    // Agent panel opens it) and a company Session (company mode's views list it) are in none.
    if (
      archived !== undefined &&
      (await deps.sessionService.listingOf(row, listingViewOfRequest(c))) === null
    ) {
      throw new HttpError(
        409,
        "session_not_listed",
        "This Session is in no list (a subagent or company Session), so it cannot be archived or unarchived.",
      );
    }
    let updated: SessionRow = { ...row };
    if (title !== undefined) {
      // Manual renaming takes priority over auto-generation: TitleGenerator only ever replaces the fallback title it wrote itself, never a manual rename.
      deps.sessionsRepo.updateTitle(row.sessionId, title);
      updated = { ...updated, title };
      // The list learns of a rename it did not make — the CLI's `--title`, another tab —
      // the same way it learns of a generated one: the generator publishes this exact
      // event, and the row handler is already listening for it.
      deps.projectEvents.notifyProjectUsers(row.projectId, {
        type: "session_title",
        sessionId: row.sessionId,
        title,
      } satisfies SessionServiceEvent);
    }
    if (approvalMode !== undefined) {
      // A subagent's whose parent is gone has nothing to follow: from here on it goes by this.
      if (parentId !== null && parentId !== undefined && parent === null)
        deps.sessionsRepo.updateParent(row.sessionId, row.sessionId);
      // Takes effect immediately: a running approve callback re-reads the DB on every decision.
      deps.sessionsRepo.updateApprovalMode(row.sessionId, approvalMode);
      updated = { ...updated, approvalMode };
    }
    if (nextSandbox !== undefined) {
      // Takes effect at the Session's next command: its confiner reads the row at every spawn.
      deps.sessionService.updateSandbox(row.sessionId, nextSandbox);
      updated = { ...updated, sandbox: nextSandbox };
    }
    if (thinkingLevel !== undefined) {
      // The row is what the loader applies at load; a runtime already loaded is assigned
      // here. Soft-limited: core applies it from the Session's very next LLM request (the
      // picker advises compacting first — a change invalidates the provider's cached context).
      deps.sessionsRepo.updateThinkingLevel(row.sessionId, thinkingLevel);
      deps.manager.setThinkingLevel(row.sessionId, thinkingLevel);
      updated = { ...updated, thinkingLevel };
    }
    if (archived !== undefined) {
      // Archiving clears the keep mark and unarchiving writes it: a background Session the user
      // unarchived stays in the sidebar through every later run.
      const at = (deps.clock ?? systemClock).now().toISOString();
      deps.sessionsRepo.setListing([row.sessionId], archived ? "archived" : "kept", at);
      updated = {
        ...updated,
        archivedAt: archived ? at : null,
        keptAt: archived ? null : at,
      };
      deps.projectEvents.notifyProjectUsers(row.projectId, {
        type: "session_archived",
        sessionId: row.sessionId,
        projectId: row.projectId,
        agentId: row.agentId,
        archived,
      } satisfies SessionServiceEvent);
    }
    const hasTrace = await deps.sessionService.hasTrace(updated);
    // Re-read after the writes (and after the awaits above): a run finishing anywhere in
    // this window advances last_active_at, and `updated` is a snapshot taken before the
    // PATCH even started. Returning it would hand back a REGRESSED value that the web
    // store swaps in wholesale, rolling the row backwards with no event to repair it.
    // Falls back to the snapshot if the Session was deleted meanwhile.
    const fresh = deps.sessionsRepo.findById(row.sessionId) ?? updated;
    return c.json({
      session: await deps.sessionService.toInfo(
        fresh,
        hasTrace,
        undefined,
        listingViewOfRequest(c),
      ),
    } satisfies SessionResponse);
  });

  app.post("/:sessionId/fork", async (c) => {
    const row = await deps.manager.withParent(resolveSession(c));
    const body = (await readJson(c)) as Record<string, unknown>;
    const raw = body.position;
    if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
      throw badRequest("position must be a Trace position object.");
    }
    const { fileIndex, ordinal } = raw as Record<string, unknown>;
    if (
      !Number.isSafeInteger(fileIndex) ||
      (fileIndex as number) < 1 ||
      !Number.isSafeInteger(ordinal) ||
      (ordinal as number) < 0
    ) {
      throw badRequest("position.fileIndex must be positive and position.ordinal non-negative.");
    }
    const atMs = body.atMs;
    if (atMs !== undefined && !Number.isSafeInteger(atMs)) {
      throw badRequest("atMs must be a time in milliseconds.");
    }

    const fork = await deps.manager.atIdleBoundary(row.sessionId, () =>
      deps.traceService.forkSessionTrace(
        row.projectId,
        row.agentId,
        row.sessionId,
        { fileIndex: fileIndex as number, ordinal: ordinal as number },
        atMs as number | undefined,
      ),
    );
    const forkRow: SessionRow = {
      sessionId: fork.sessionId,
      projectId: row.projectId,
      agentId: row.agentId,
      // The model of the shard the fork was cut in (its session_meta) — the source row's pair
      // is only the model the source runs on NOW, which a switch may have moved since.
      provider: fork.provider,
      modelId: fork.modelId,
      workspace: row.workspace,
      approvalMode: row.approvalMode,
      // A fork carries the source's policy on, as it carries its approval mode. The copy of a
      // subagent's Session is a conversation of its own, on the mode the subagent was under.
      sandbox: row.sandbox ?? null,
      // insertFork replaces this with the source's current title plus its persistent number.
      title: null,
      client: "web",
      hasTrace: true,
      lastActiveAt: fork.createdAt,
      createdAt: fork.createdAt,
    };
    try {
      const insertedForkRow = deps.sessionsRepo.insertFork(row.sessionId, forkRow);
      // A fork is a person's conversation, as its Trace head records.
      deps.sessionSources.set(fork.sessionId, "user");
      return c.json(
        {
          session: await deps.sessionService.toInfo(insertedForkRow, true),
        } satisfies SessionForkResponse,
        201,
      );
    } catch (err) {
      // insertFork commits before response shaping. If a later step fails (for example,
      // resolving SessionInfo), remove that committed row along with the cloned files so
      // the index cannot retain a Session whose Trace was rolled back.
      deps.sessionsRepo.deleteById(fork.sessionId);
      // Whatever of the copy the OS will not remove stays: the fork's own failure is the answer.
      await deps.traceService.deleteSessionTraces(row.projectId, row.agentId, fork.sessionId);
      await removeTree(
        path.join(scratchpadDir(deps.config.root, row.projectId, row.agentId), fork.sessionId),
      );
      throw err;
    }
  });

  app.delete("/:sessionId", async (c) => {
    const row = resolveSession(c);
    // The shared deletion path (library/session's session-deletion.ts): running work aborted
    // first, new Tasks refused with 409 meanwhile, then the files, the row and the bindings —
    // and the subagent children with their parent. Each deleted Session is announced to the
    // Project's users, so every list and every open page drops it. Files the OS would not let
    // go are named in a 200; a deletion that left nothing answers 204.
    const skipped = await deleteSessionTree(sessionDeletionDeps(deps), row, (sessionId) =>
      deps.projectEvents.notifyProjectUsers(row.projectId, {
        type: "session_deleted",
        sessionId,
        projectId: row.projectId,
      } satisfies SessionServiceEvent),
    );
    if (skipped.length > 0) return c.json(skippedPaths(skipped) satisfies SessionDeleteResponse);
    return c.body(null, 204);
  });

  // Session scratchpad files (input images saved to disk for image-unsupported models, the
  // composer's file attachments, model-generated temp files): read by filename, so the
  // conversation UI can render a message's "[attached image: <path>]" attachment line back
  // into an image. Restricted to this session's own scratchpad directory (see
  // resolveScratchpadFile); a name is never reused for different bytes — uploads take a random
  // suffix on collision — so the response is marked immutable and long-cacheable.
  app.get("/:sessionId/scratchpad/:fileName", async (c) => {
    const row = resolveSession(c);
    const fileName = c.req.param("fileName") ?? "";
    const dir = path.join(
      scratchpadDir(deps.config.root, row.projectId, row.agentId),
      row.sessionId,
    );
    // The Agent writes this directory, so a name may be a link it planted: only a regular file
    // reached through no link is served (containedFile), the same 404 otherwise.
    const filePath = resolveScratchpadFile(dir, fileName) && (await containedFile(dir, fileName));
    if (!filePath) throw new HttpError(404, "file_not_found", "File does not exist.");
    let bytes: Buffer;
    try {
      bytes = await fs.readFile(filePath);
    } catch {
      throw new HttpError(404, "file_not_found", "File does not exist.");
    }
    // SECURITY BOUNDARY — do not extend casually. This map is an allowlist of types that are
    // safe to hand a browser inline from the App's own origin, and it is the only reason the
    // bytes below (arbitrary user uploads and Agent-written temp files) cannot become stored
    // XSS. Every image and audio type here is inert when rendered (audio only plays, in a
    // media element: PRFC-0041's sent audio tiles play from here). Adding `.svg`, `.html`, `.pdf` or
    // anything else that a browser parses as a document would look like a one-line convenience
    // and would immediately be same-origin script execution — such a type needs the treatment
    // the Workspace read gives it (plain-text downgrade or a sandbox CSP), not a map entry.
    const MIME_BY_EXT: Record<string, string> = {
      ".png": "image/png",
      ".jpg": "image/jpeg",
      ".jpeg": "image/jpeg",
      ".gif": "image/gif",
      ".webp": "image/webp",
      ".wav": "audio/wav",
      ".mp3": "audio/mpeg",
      ".m4a": "audio/mp4",
      ".aac": "audio/aac",
      ".ogg": "audio/ogg",
      ".oga": "audio/ogg",
      ".flac": "audio/flac",
      ".webm": "audio/webm",
    };
    const mime = MIME_BY_EXT[path.extname(fileName).toLowerCase()];
    return c.body(new Uint8Array(bytes), 200, {
      "content-type": mime ?? "application/octet-stream",
      // nosniff: the composer's file attachments land in this same directory, so the bytes
      // here are arbitrary user content served from the App's own origin — without it a
      // browser could sniff an `application/octet-stream` upload back into HTML and run it
      // same-origin (the same defense workspace file reads apply).
      "x-content-type-options": "nosniff",
      // Second, independent layer for everything that fell off the allowlist: the only reason
      // this endpoint is fetched inline is the conversation's <img> and <audio> tags, so anything that is
      // not one of those images is served as a download and never renders as a document —
      // nosniff alone would be the whole defense otherwise.
      ...(mime === undefined
        ? {
            "content-disposition": `attachment; filename*=UTF-8''${encodeURIComponent(fileName)}`,
          }
        : {}),
      "cache-control": "private, max-age=31536000, immutable",
    });
  });

  // One image of one Trace record, the URL a windowed history page puts in place of an
  // inline data URL; the Agent API serves the same handler (services/session-history.ts).
  app.get("/:sessionId/trace-image", async (c) => sessionTraceImage(c, deps, resolveSession(c)));

  // One image a link on `/stream` names (stream-images.ts): from the channel, else its Trace.
  app.get("/:sessionId/stream-image/:digest", async (c) =>
    sessionStreamImage(
      c,
      {
        images: (sessionId) => heldStreamImages(deps.channels.peek(sessionId)),
        traceService: deps.traceService,
      },
      resolveSession(c),
      c.req.param("digest"),
    ),
  );

  // History, windowed or whole, with the live tail while the Session runs; the Agent API serves
  // the same handler, its image references pointing at its own trace-image route.
  app.get("/:sessionId/messages", async (c) =>
    sessionMessages(c, deps, resolveSession(c), SESSION_ROUTES_BASE),
  );

  // AMSP's Session stream for a signed-in reader (a Workbench page, the SDK in a browser): the
  // records and the beat, none of the server events `/stream` adds (amsp/session-stream.ts).
  app.get("/:sessionId/amsp", (c) => {
    const row = resolveSession(c);
    return amspSessionStream(
      c,
      deps.channels.get(row.sessionId),
      { sessionId: row.sessionId, imageBase: SESSION_ROUTES_BASE },
      {
        revocation: streamRevocation(c, c.var.user, deps),
        authorize: () => {
          resolveSession(c);
        },
      },
    );
  });

  // The calls waiting on a decision, `?wait=` holding the answer until there is one: the Agent
  // API's approvals resource for a signed-in reader (amsp/approvals.ts).
  app.get("/:sessionId/approvals", (c) => pendingApprovals(c, deps, resolveSession(c).sessionId));

  app.get("/:sessionId/stream", async (c) => {
    const row = resolveSession(c);
    // The snapshot hands messages an earlier process left queued back to the composer; the ones
    // its last run was given are the Trace's to decide first.
    await deps.manager.settleQueued(row.sessionId);
    const channel = deps.channels.get(row.sessionId);
    // The first event of every new subscription (including reconnects and resync
    // rebuilds) is always a snapshot of the current running state — the frontend treats
    // this as authoritative, eliminating input-area lockup or premature Task closure
    // caused by a stale running/idle in the list; followed by replaying all still-pending
    // approval requests.
    const pendingSteering = deps.manager.pendingSteeringOf(row.sessionId);
    const returnedSteering = deps.manager.returnedSteeringOf(row.sessionId, signedIn(c));
    const pendingFollowUps = deps.manager.pendingFollowUpsOf(row.sessionId);
    const subagents = deps.manager.subagentsOf(row.sessionId);
    const initialEvents: ServerEvent[] = [
      {
        type: "task_state",
        state: deps.manager.statusOf(row.sessionId),
        ...(deps.manager.statusOf(row.sessionId) === "idle"
          ? { quiescent: deps.manager.isQuiescent(row.sessionId) }
          : {}),
        queued: deps.manager.pendingFollowUpCount(row.sessionId),
        // Undelivered steering, queued follow-ups and live subagent children ride the
        // snapshot too, so the composer's queued hints and the panel's running marks
        // survive a reload.
        ...(pendingSteering.length > 0 ? { pendingSteering } : {}),
        // Undelivered steering handed back by a finished run rides the snapshot as well, so a
        // reload still returns the message to the composer instead of stranding it.
        ...(returnedSteering.length > 0 ? { returnedSteering } : {}),
        ...(pendingFollowUps.length > 0 ? { pendingFollowUps } : {}),
        ...(subagents.length > 0 ? { subagents } : {}),
      },
      ...deps.manager.pendingApprovals(row.sessionId).map((p) => ({
        type: "approval_request" as const,
        id: p.id,
        toolCall: p.toolCall,
        ...(p.origin !== undefined ? { origin: p.origin } : {}),
        ...(p.reason !== undefined ? { reason: p.reason } : {}),
        ...(p.outside !== undefined ? { outside: p.outside } : {}),
      })),
    ];
    return sseEndpoint(c, channel, {
      initialEvents,
      // The Web App's own stream: images go as links, not as the bytes (stream-images.ts).
      imageLinks: { images: streamImagesOf(channel), sessionId: row.sessionId },
      serverEventData: (data) =>
        withOwnReturned(data, () => deps.manager.returnedSteeringOf(row.sessionId, signedIn(c))),
      revocation: streamRevocation(c, c.var.user, deps),
      authorize: () => {
        resolveSession(c);
      },
    });
  });

  app.post("/:sessionId/tasks", async (c) => {
    const body = await readJson(c);
    const answer = await sentMessages.once(c.var.user.userId, parseMessageKey(body), () =>
      takeTask(c, body, messageIdIn(c, body)),
    );
    return c.json(answer, 202);
  });

  /** Whether a message whose answer got lost was taken (SentMessageResponse). */
  app.get("/:sessionId/sent/:messageKey", async (c) => {
    const userId = c.var.user.userId;
    const key = pathParam(c, "messageKey");
    let taken = await sentMessages.answerTo(userId, key);
    // The Session can have a new id since, which the answer names.
    if (taken === null) {
      const { sessionId } = resolveSession(c);
      // Taken by the server before this one, which stopped before a run had recorded it.
      if (await deps.manager.holdsMessage(sessionId, messageIdOf(userId, key))) {
        taken = { sessionId };
      }
    }
    return c.json({
      ...(taken !== null ? { taken } : {}),
      keptMs: sentMessages.keptMs(),
    } satisfies SentMessageResponse);
  });

  const takeTask = async (
    c: Context<AppEnv>,
    body: Record<string, unknown>,
    messageId: { messageId?: string },
  ): Promise<TaskCreateResponse> => {
    const row = resolveSession(c);
    // Staged uploads (`{uploadId}` parts) become the inline parts they stand for before anything
    // validates them, so every rule below reads one shape. The staged copies are deleted only
    // once the input is accepted: a refused send keeps them for the composer's retry.
    const staged = await deps.uploads.resolveTaskInput(
      c.var.user.userId,
      body.input,
      toAttachmentLimits(deps.serverSettingsRepo.getAttachmentLimitsMb()),
    );
    body.input = staged.value;
    const goal = parseGoalField(body);
    const promptHooks = parsePromptHooks(body);
    const shown = parseShownPermission(body, row);
    // A goal's round 1 is the goal plugin's protocol; a switch's text behind it would contradict
    // it (and ride none of the later rounds).
    if (goal && promptHooks.length > 0) {
      throw badRequest("promptHooks cannot be combined with goal.");
    }
    // Interrupt-then-send is a way of starting a Task now, so it cannot also wait its turn in
    // the queue or open a goal, which never queues.
    const interrupt = body.interrupt === true;
    if (interrupt && (goal || body.queueIfBusy === true)) {
      throw badRequest("interrupt cannot be combined with queueIfBusy or goal.");
    }
    // Steer-if-busy hands the input to the running Task, so it can neither stop that Task nor
    // open a goal; with queueIfBusy it is redundant (a Session it cannot steer queues anyway).
    const steerIfBusy = body.steerIfBusy === true;
    if (steerIfBusy && (interrupt || goal)) {
      throw badRequest("steerIfBusy cannot be combined with interrupt or goal.");
    }
    // A person starting a run is who it acts for; the API token is an agent (or a tool) on
    // somebody's behalf, and leaves the Session's driver as it was.
    const driver = c.var.sessionVia === "token" ? null : c.var.user.userId;
    // Resolved per request from the admin settings, so a limit change applies to the very next
    // upload rather than at the next restart.
    const limits = toAttachmentLimits(deps.serverSettingsRepo.getAttachmentLimitsMb());
    if (goal) {
      // Goal mode: the input needs non-empty text, since its marker-stripped text becomes the
      // objective that every round re-injects and an image on its own doesn't say what the
      // goal is. Images ride round 1 as ordinary input. File attachments cannot: nothing
      // folds them into the objective, so they are turned away here, before any upload is
      // written to disk.
      const { messages, attachments } = parseTaskInput(body, limits);
      const text = messages
        .filter((m) => (m.payload as { type?: string }).type === "text")
        .map((m) => (m.payload as { text: string }).text)
        .join("\n")
        .trim();
      if (!text) {
        throw badRequest("goal mode requires a non-empty text objective.");
      }
      if (attachments.length > 0) {
        throw badRequest("goal mode accepts text, images and audio clips (no file attachments).");
      }
      // The goal plugin owns the protocol — its user_prompt hook writes the goal file and
      // composes round 1, its stop hook drives every later round; the manager runs the
      // start under the session lock, so a goal is never started over a running one.
      const objective = stripLeadingMarkerBlocks(text).trim() || text;
      assertStillWanted(c);
      if (driver !== null) deps.drivers?.note(row.sessionId, driver);
      deps.sessionService.holdToShown(row.sessionId, shown);
      const { sessionId } = await deps.manager.startGoal(
        row.sessionId,
        {
          messages,
          objective,
          budget: goal.budget,
          ...(driver !== null ? { sender: driver } : {}),
          ...messageId,
        },
        () => assertStillWanted(c),
        () => fs.rm(goalFileOf(row), { force: true }),
      );
      if (driver !== null && sessionId !== row.sessionId) deps.drivers?.note(sessionId, driver);
      await deps.uploads.consume(c.var.user.userId, staged.consumed);
      return { sessionId };
    }
    const parsed = parseTaskInput(body, limits);
    // Follow-up queue: with queueIfBusy, a busy session enqueues the input instead of 409
    // (auto-starts as an ordinary next task once idle; the response says which happened).
    const queueIfBusy = body.queueIfBusy === true;
    // Advisory pre-check, so the overwhelmingly common rejection — sending while a Task is
    // running, without queueIfBusy — never writes bytes it would then have to take back. The
    // authoritative check still runs under the Session lock inside startTask; this one is
    // lock-free and may pass on a race, which the cleanup below covers.
    deps.manager.assertCanAcceptTask(row.sessionId, { queueIfBusy, interrupt, steerIfBusy });
    // File attachments land in this Session's scratchpad (deleted along with the Session) and
    // are handed to the model as `[attached file: <path>]` lines on the message text. Written
    // even when the task ends up queued as a follow-up: the queued input must be complete, and
    // the queue is drained by this same Session. A Trace-less Session that self-heals into a
    // new id below keeps its files under the id they were written with — the paths in the
    // message stay valid; only the delete-with-the-Session cleanup misses them in that case.
    const { input, written } = await attachFilesToInput(
      parsed.messages,
      parsed.attachments,
      scratchpadDir(deps.config.root, row.projectId, row.agentId),
      row.sessionId,
    );
    try {
      assertStillWanted(c);
      deps.sessionService.holdToShown(row.sessionId, shown);
      // Steering starts no run, so a steered message leaves the driver as it was (as POST /steer
      // does): with steerIfBusy the note waits for the outcome.
      if (driver !== null && !steerIfBusy) deps.drivers?.note(row.sessionId, driver);
      // 202: the Task executes on the server, decoupled from the SSE connection; sessionId is the current actual id (the new id after self-heal).
      const { sessionId, queued, steered } = await deps.manager.startTask(
        row.sessionId,
        input,
        {
          queueIfBusy,
          interrupt,
          steerIfBusy,
          promptHooks,
          // Original content, kept while the input waits in the follow-up queue (or as undelivered
          // steering) so a recall (DELETE /follow-ups/:id, DELETE /steer/:id) can hand it back;
          // unused when the task starts directly.
          recall: recallStore(
            parsed.texts.join("\n"),
            parsed.images,
            parsed.attachments,
            written,
            parsed.audio,
          ),
          // The person sending it drives the run it starts (now, or when it leaves the queue).
          ...(driver !== null ? { driver } : {}),
          ...messageId,
        },
        () => assertStillWanted(c),
      );
      if (driver !== null && steered !== true) {
        if (steerIfBusy) deps.drivers?.note(row.sessionId, driver);
        if (sessionId !== row.sessionId) deps.drivers?.note(sessionId, driver);
      }
      await deps.uploads.consume(c.var.user.userId, staged.consumed);
      return { sessionId, queued, ...(steered ? { steered } : {}) };
    } catch (err) {
      // The Task never started, so nothing references these files and nothing will ever clean
      // them up — and the Web keeps the chips on failure, so the user's retry would otherwise
      // land a second copy of every one of them.
      await removeAttachments(written);
      throw err;
    }
  };

  // Mid-run steering: queue a user message for the running Task; core delivers it between
  // turns as a standalone `[user_steering]` user message, with any images following it as
  // user image messages (the model sees the whole thing without the loop being interrupted).
  // 409 not_running when no Task is in progress — the frontend then falls back to a normal
  // task POST.
  app.post("/:sessionId/steer", async (c) => {
    const body = await readJson(c);
    await sentMessages.once(c.var.user.userId, parseMessageKey(body), () => takeSteer(c, body));
    return c.body(null, 202);
  });

  const takeSteer = async (
    c: Context<AppEnv>,
    sent: Record<string, unknown>,
  ): Promise<TaskCreateResponse> => {
    const row = resolveSession(c);
    // `images` / `files` entries may name staged uploads, resolved as a task's input is.
    const staged = await deps.uploads.resolveSteer(
      c.var.user.userId,
      sent,
      toAttachmentLimits(deps.serverSettingsRepo.getAttachmentLimitsMb()),
    );
    const body = staged.value;
    const text = typeof body.text === "string" ? body.text.trim() : "";
    const shown = parseShownPermission(body, row);
    const images = parseSteerImages(body);
    const audio = parseSteerAudio(body);
    const limits = toAttachmentLimits(deps.serverSettingsRepo.getAttachmentLimitsMb());
    // The images and audio spend the per-message total the files do (they land in the same scratchpad).
    let imageBytes = 0;
    for (const url of images) if (url.startsWith("data:")) imageBytes += dataUrlByteLength(url);
    for (const clip of audio) imageBytes += clip.bytes;
    assertAttachmentBudget([], limits, imageBytes);
    const files = parseSteerFiles(body, limits, imageBytes);
    // Any part can carry the message on its own: an image, a clip or a file with no caption is
    // a complete steering message, and so is plain text.
    if (!text && images.length === 0 && audio.length === 0 && files.length === 0) {
      throw badRequest("text, images, audio or files must carry the steering message.");
    }
    // The wire shape becomes core's: a user text message (omitted when the images are the
    // whole message, so the fold's path lines aren't preceded by a blank one) plus one image
    // message each — the same input a normal task would carry. File attachments land in the
    // Session scratchpad exactly as a task's do and ride as `[attached file: <path>]` lines
    // on the steering text (a files-only input becomes a line-only text message).
    const { input, written } = await attachFilesToInput(
      [
        ...(text ? [userText(text)] : []),
        ...images.map((url) => imageUrlMessage(url)),
        ...audio.map((clip) => clip.record),
      ],
      files,
      scratchpadDir(deps.config.root, row.projectId, row.agentId),
      row.sessionId,
    );
    try {
      assertStillWanted(c);
      deps.sessionService.holdToShown(row.sessionId, shown);
      // A message from anyone but the run's driver leaves it with no driver (steerRunning).
      deps.manager.steer(
        row.sessionId,
        input,
        recallStore(text, images, files, written, (body.audio as string[] | undefined) ?? []),
        signedIn(c),
        messageIdIn(c, body).messageId,
      );
    } catch (err) {
      // 409 (not running) or any other refusal: the files must not stay behind — the
      // frontend falls back to a normal task POST, which writes its own copies.
      await removeAttachments(written);
      throw err;
    }
    await deps.uploads.consume(c.var.user.userId, staged.consumed);
    return { sessionId: row.sessionId, steered: true };
  };

  // Recall an undelivered steering message back to the composer (#287): withdraws it from
  // the queue and returns its original content for editing and resending. 409 not_pending
  // once it was delivered to the model (or the id is unknown) — nothing left to take back.
  app.delete("/:sessionId/steer/:steerId", async (c) => {
    const row = resolveSession(c);
    // A server that has just started has not asked the Trace yet, and knows of none that came back.
    await deps.manager.settleQueued(row.sessionId);
    const recall = deps.manager.recallSteering(row.sessionId, pathParam(c, "steerId"), signedIn(c));
    // `read=1`: the caller has the content from the GET below, and is not sent it again.
    if (c.req.query("read") === "1") {
      await removeAttachments(recall.files.map((f) => f.path));
      return c.body(null, 204);
    }
    return c.json((await recalledResponse(recall)) satisfies RecalledMessageResponse);
  });

  // A message no run delivered comes back into the composer in two steps, so that one that goes
  // away in between loses nothing: this reads it, and the DELETE above follows once the composer
  // has it. 409 not_pending when it is not there any more, and for anybody but its sender; 409
  // being_taken while another page (`page`, a name it gives itself) is at it.
  app.get("/:sessionId/steer/:steerId", async (c) => {
    const row = resolveSession(c);
    await deps.manager.settleQueued(row.sessionId);
    const recall = deps.manager.returnedMessage(
      row.sessionId,
      pathParam(c, "steerId"),
      signedIn(c),
      c.req.query("page"),
    );
    return c.json((await messageOf(recall)) satisfies RecalledMessageResponse);
  });

  app.get("/:sessionId/subagents", async (c) => {
    const row = resolveSession(c);
    const raw = c.req.query("limit") ?? "25";
    if (!/^\d+$/.test(raw) || Number(raw) < 1 || Number(raw) > 100)
      throw badRequest("limit must be an integer from 1 to 100.");
    const before = c.req.query("before");
    if (before !== undefined && !/^\d+\.\d+$/.test(before))
      throw badRequest("Invalid subagent cursor.");
    // A child a process exit left mid-Task is closed first, so `running` below reads true only
    // for a child whose Task is open in a Trace this process is writing.
    await deps.traceService.sealInterruptedTasks(row);
    const all = (await deps.traceService.ownedSubagents(row)).reverse();
    const [beforeFile, beforeOrdinal] = (before ?? "").split(".").map(Number);
    const candidates =
      before === undefined
        ? all
        : all.filter((item) => {
            const [file, ordinal] = item.position.split(".").map(Number);
            return file! < beforeFile! || (file === beforeFile && ordinal! < beforeOrdinal!);
          });
    const page = candidates.slice(0, Number(raw));
    // Each child's running state is its own Trace's (amsp taskRunState: its last task_begin
    // has no task_end or abort behind it), the rule the Web App and the CLI read too.
    const items = await Promise.all(
      page.map(async ({ sessionId, agentId, spawnedAt, title, turnKey, alias }) => {
        const state = agentId
          ? await deps.traceService.taskRunState(row.projectId, agentId, sessionId)
          : { running: false };
        // `subagentId`: the exact `subagent_id` the parent's model was handed, when it was.
        return {
          sessionId,
          agentId,
          spawnedAt,
          title,
          turnKey,
          ...(alias ? { subagentId: alias } : {}),
          ...state,
        };
      }),
    );
    return c.json({
      items,
      nextCursor: candidates.length > page.length ? page.at(-1)!.position : null,
    });
  });

  // Panel message to one subagent child of this session (#272): a user input on the child,
  // whatever its state — steering while it runs, a follow-up run while it is idle, a revival
  // (resume-session semantics) when it was released — the same core channel input_subagent
  // uses. The child runs at its own context's thinking level (pin it through PATCH on the
  // child Session, like any Session). The parent
  // runtime loads on demand (the same get-or-resume path a task uses). 404 subagent_gone
  // when the child's record does not exist or cannot be revived; 409 subagent_busy when the
  // child cannot take the message right now.
  app.post("/:sessionId/subagents/:childSessionId/message", async (c) => {
    const body = await readJson(c);
    const answer = await sentToSubagents.once(c.var.user.userId, parseMessageKey(body), () =>
      takeForSubagent(c, body),
    );
    return c.json(answer);
  });

  const takeForSubagent = async (
    c: Context<AppEnv>,
    body: Record<string, unknown>,
  ): Promise<SubagentMessageResponse> => {
    const row = resolveSession(c);
    const text = typeof body.text === "string" ? body.text.trim() : "";
    if (!text) throw badRequest("text must carry the message.");
    // The button beside a subagent's box is its parent's: the child runs no looser than that.
    deps.sessionService.holdToShown(row.sessionId, parseShownPermission(body, row));
    const outcome = await deps.manager.sendToSubagent(
      row.sessionId,
      pathParam(c, "childSessionId"),
      // The HTTP boundary is where a host's payload becomes a record — no sender, because
      // a human typed this (the model's own dispatch through input_subagent stamps
      // "parent_agent" on its side).
      [userText(text)],
      c.var.sessionVia === "token" ? undefined : c.var.user.userId,
    );
    if (outcome === "gone") {
      throw new HttpError(
        404,
        "subagent_gone",
        "This subagent session no longer exists and could not be revived.",
      );
    }
    if (outcome === "busy") {
      throw new HttpError(
        409,
        "subagent_busy",
        "This subagent cannot take a message right now; try again in a moment.",
      );
    }
    return { outcome };
  };

  // Panel stop for one subagent child (#272): aborts the child's CURRENT run only — the
  // session survives for steering and follow-ups — a subagent session is never destroyed.
  // 202 aborted; 204 when the child is already idle or unknown (both
  // are "nothing left to stop", and the panel treats them alike).
  app.post("/:sessionId/subagents/:childSessionId/abort", async (c) => {
    const row = resolveSession(c);
    const aborted = await deps.manager.abortSubagentRun(
      row.sessionId,
      pathParam(c, "childSessionId"),
    );
    return c.body(null, aborted ? 202 : 204);
  });

  // Recall a queued follow-up task back to the composer (#287): removes it from the queue
  // before it auto-starts and returns its original content (with the thinking level it was
  // queued with). Every queued follow-up carries that content, whichever path queued it, so
  // being in the queue is the whole condition. 409 follow_up_started once it already
  // started (or the id is unknown) — steering's not_pending is a different sentence to the
  // user and keeps its own code.
  app.delete("/:sessionId/follow-ups/:followUpId", async (c) => {
    const row = resolveSession(c);
    const { recall } = deps.manager.recallFollowUp(row.sessionId, pathParam(c, "followUpId"));
    return c.json((await recalledResponse(recall)) satisfies RecalledMessageResponse);
  });

  // Send one waiting message now: the queued follow-up `followUpId` names, or the undelivered
  // steering message `steerId` names, goes to the head of the queue and the run is aborted,
  // so it starts as soon as the run settles. Exactly one of the two ids (400 otherwise); 409
  // follow_up_started / not_pending when that message is no longer waiting.
  app.post("/:sessionId/interrupt", async (c) => {
    const row = resolveSession(c);
    const body = await readJson(c);
    const { followUpId, steerId } = body;
    if (typeof followUpId === "string" && steerId === undefined) {
      deps.manager.interruptQueued(row.sessionId, { followUpId });
    } else if (typeof steerId === "string" && followUpId === undefined) {
      deps.manager.interruptQueued(row.sessionId, { steerId });
    } else {
      throw badRequest("Name exactly one waiting message: followUpId or steerId (a string).");
    }
    return c.body(null, 202);
  });

  // The Session's most recent goal run, read from the goal plugin's file in its scratchpad
  // (for restoring the chat page's goal banner on load). The file is agent-writable (the
  // model edits `status`), so its fields are checked rather than trusted. A goal lives only
  // inside its run: a live status while the Session is not running was left behind by a
  // crash or a kill, and reads as `aborted`.
  app.get("/:sessionId/goal", async (c) => {
    const row = resolveSession(c);
    let g: Record<string, unknown>;
    try {
      const parsed: unknown = JSON.parse(await fs.readFile(goalFileOf(row), "utf8"));
      if (parsed === null || typeof parsed !== "object") throw new Error("not an object");
      g = parsed as Record<string, unknown>;
    } catch {
      return c.json({ goal: null } satisfies GoalResponse);
    }
    const status = typeof g.status === "string" ? g.status : "blocked";
    const running = deps.manager.statusOf(row.sessionId) === "running";
    const view: GoalStateView["status"] = isGoalOutcome(status)
      ? status
      : status === "active" || status === "wrapping_up"
        ? running
          ? "active"
          : "aborted"
        : "blocked";
    return c.json({
      goal: {
        objective: typeof g.objective === "string" ? g.objective : "",
        status: view,
        budget: typeof g.budget === "number" ? g.budget : -1,
        used: typeof g.tokens_used === "number" ? g.tokens_used : 0,
        rounds: typeof g.round === "number" ? g.round : 0,
      },
    } satisfies GoalResponse);
  });

  app.post("/:sessionId/approvals/:toolCallId", async (c) => {
    const row = resolveSession(c);
    const body = await readJson(c);
    const decision = requireEnum(body, "decision", ["allow", "deny"] as const);
    const ok = deps.manager.decideApproval(
      row.sessionId,
      pathParam(c, "toolCallId"),
      decision,
      optionalString(body, "id"),
    );
    if (!ok) {
      throw new HttpError(
        404,
        "approval_not_found",
        "Approval does not exist or has already been decided.",
      );
    }
    return c.body(null, 204);
  });

  // Hand one EXECUTING tool call back as a background task (the tool card's button), so the
  // turn can close and the conversation carry on. Addressed by tool_call_id, like the
  // approval route — the only handle the frontend has on a single call.
  //
  // 404 when nothing with that id is executing: unknown, already finished, or the runtime is
  // gone. 409 when the call is real and running but its tool has no background form — 404
  // would deny a call the user can see on screen, and 400 would blame a request that is
  // well-formed; the conflict is with what the tool IS, the same shape as refusing to remove
  // a running process.
  app.post("/:sessionId/tool-calls/:toolCallId/background", (c) => {
    const row = resolveSession(c);
    const result = deps.manager.detachToolCall(row.sessionId, pathParam(c, "toolCallId"));
    if (result === "not_detachable") {
      throw new HttpError(
        409,
        "tool_not_detachable",
        "This tool has no background form; it cannot be moved to the background.",
      );
    }
    if (result === "not_running") {
      throw new HttpError(404, "tool_call_not_found", "This tool call is no longer running.");
    }
    return c.body(null, 204);
  });

  app.post("/:sessionId/abort", (c) => {
    const row = resolveSession(c);
    const aborted = deps.manager.abortTask(row.sessionId);
    // No Task in progress → 204 no-op; interrupt was triggered → 202 (wrap-up is completed by the SDK's "interrupt cleanup").
    return c.body(null, aborted ? 202 : 204);
  });

  // —— Background processes (the details popover's interactive list) ——

  // Processes the conversation started (exec_commands promoted to background). Served
  // from the ACTIVE runtime only: an evicted or never-loaded session truthfully reports
  // none — the environment that owned them is gone, and resurrecting an entry could only
  // ever produce an empty list anyway.
  app.get("/:sessionId/processes", async (c) => {
    const row = resolveSession(c);
    // Refresh the listen-port probes first, so the first fetch already carries a probed
    // serviceUrl (core bounds each probe with its own timeout and TTL cache).
    await deps.manager.probeProcessServices(row.sessionId);
    const processes = deps.manager.listProcesses(row.sessionId).map((p) => ({
      processId: p.processId,
      pid: p.pid,
      cmd: p.cmd,
      cwd: p.cwd,
      startedAt: new Date(p.startedAt).toISOString(),
      running: p.running,
      ...(p.serviceUrl !== undefined ? { serviceUrl: p.serviceUrl } : {}),
    }));
    return c.json({ processes } satisfies SessionProcessesResponse);
  });

  // Stop one background process (SIGTERM to the whole group, SIGKILL after a grace
  // period). 404 when the id is gone — already exited and reaped, or the runtime was
  // evicted; the UI just refreshes its list either way.
  app.post("/:sessionId/processes/:processId/kill", (c) => {
    const row = resolveSession(c);
    const killed = deps.manager.killProcess(row.sessionId, pathParam(c, "processId"));
    if (!killed) {
      throw new HttpError(
        404,
        "process_not_found",
        "Process does not exist or has already exited.",
      );
    }
    return c.body(null, 204);
  });

  // Remove one EXITED process entry from the list (the per-row delete on "exited" rows).
  // A running process is 409 — stopping it is the kill route's job, so a removal never
  // surprise-signals a live process group; 404 when the id is unknown or the runtime is
  // gone (nothing left to remove either way — the UI just refreshes its list).
  app.delete("/:sessionId/processes/:processId", (c) => {
    const row = resolveSession(c);
    const result = deps.manager.removeProcess(row.sessionId, pathParam(c, "processId"));
    if (result === "running") {
      throw new HttpError(
        409,
        "process_running",
        "Process is still running; stop it instead of removing it.",
      );
    }
    if (result === "not_found") {
      throw new HttpError(
        404,
        "process_not_found",
        "Process does not exist or has already been removed.",
      );
    }
    return c.body(null, 204);
  });

  // "Retry now" on the reconnect countdown: skip the remaining backoff wait and fire the
  // next retry immediately (attempt counter unchanged). Benign either way — 200 with
  // skipped:false when no reconnect wait is in progress, so a timing race (the wait
  // elapsed just before the click) never surfaces as an error.
  app.post("/:sessionId/retry-now", (c) => {
    const row = resolveSession(c);
    const skipped = deps.manager.retryNow(row.sessionId);
    return c.json({ skipped } satisfies RetryNowResponse);
  });

  // Retry a failed or stopped run (the Retry button on a final error or on the stop marker):
  // starts a Task with empty input, so core resends the unfinished turn's input it holds as
  // carry-over — no new user message. Who may start a Task may retry, and the driver is noted
  // as POST /tasks notes it. 409 when busy (task_in_progress / compacting), and
  // nothing_to_retry when nothing is held: a later message already resent that input.
  app.post("/:sessionId/retry", async (c) => {
    const row = resolveSession(c);
    const driver = c.var.sessionVia === "token" ? null : c.var.user.userId;
    if (driver !== null) deps.drivers?.note(row.sessionId, driver);
    const { sessionId } = await deps.manager.retryTask(row.sessionId, driver ?? undefined);
    if (driver !== null && sessionId !== row.sessionId) deps.drivers?.note(sessionId, driver);
    return c.json({ sessionId, queued: false } satisfies TaskCreateResponse, 202);
  });

  app.post("/:sessionId/compact", async (c) => {
    const row = resolveSession(c);
    const { sessionId } = await deps.manager.startCompact(row.sessionId);
    return c.json({ sessionId } satisfies TaskCreateResponse, 202);
  });

  // In-session model switch (see SessionSwitchModelRequest): the complete (provider, modelId)
  // pair, nothing inferred — one half alone is a 400 like everywhere else a model is named.
  // 202 when the switch streams as a compaction; 200 with the fresh DTO when a Session that
  // never ran switched inside the call (the manager tells the two apart).
  app.post("/:sessionId/switch-model", async (c) => {
    const row = resolveSession(c);
    const body = await readJson(c);
    const ref = {
      provider: requireString(body, "provider", { minLen: 1 }),
      modelId: requireString(body, "modelId", { minLen: 1 }),
    };
    const whenIdle = optionalBoolean(body, "whenIdle");
    const outcome = await deps.manager.startSwitch(row.sessionId, ref, whenIdle);
    if (!outcome.switched) {
      return c.json({ sessionId: outcome.sessionId } satisfies TaskCreateResponse, 202);
    }
    // Re-read after the switch: the manager moved the row to the new pair inside the call. A
    // row gone meanwhile (deleted during the request) is a 404, not the pre-switch row — that
    // one names a model the runtime no longer runs on.
    const fresh = deps.sessionsRepo.findById(outcome.sessionId);
    if (!fresh) {
      throw new HttpError(
        404,
        "session_not_found",
        "Session does not exist or you do not have access.",
      );
    }
    const hasTrace = await deps.sessionService.hasTrace(fresh);
    return c.json({
      session: await deps.sessionService.toInfo(
        fresh,
        hasTrace,
        undefined,
        listingViewOfRequest(c),
      ),
    } satisfies SessionResponse);
  });

  // —— Workspace file browsing (Files tab) ——
  // The operations a directory-addressed panel shares (http/routes/workspace-files.ts), here on
  // the Session's own Workspace; the preview redirect and the batch existence check below are
  // the Session's alone.
  registerWorkspaceFileRoutes(app, "/:sessionId/files", deps, (c) => resolveSession(c).workspace);

  // "Open in a new tab" for Workspace HTML: mints a token and redirects to the separate
  // preview origin.
  //
  // A redirect rather than a JSON endpoint the UI fetches, because the alternative is
  // worse on two counts: opening the tab after an await trips popup blockers, and a
  // window opened by script keeps an `opener` handle back to the App — exactly the
  // reference this design exists to deny. A plain link with rel="noopener noreferrer"
  // has neither problem.
  //
  // Minting on GET is safe: a cross-site request can make the browser follow the
  // redirect, but the response is opaque to the initiating page, so no token leaks — and
  // what it would grant is a preview of the victim's own file.
  //
  // With no usable preview origin (the App is reached on something other than a loopback
  // name and PENGUIN_PREVIEW_ORIGIN is unset), this falls back to the sandboxed
  // same-origin preview: the page still renders, but storage and third-party embeds do
  // not. The UI flags that ahead of time via `previewIsolated` on /api/me.
  app.get("/:sessionId/files/preview-redirect", async (c) => {
    const row = resolveSession(c);
    const rel = c.req.query("path") ?? "";
    // Validate existence + containment while the caller is still authenticated, so a bad
    // path fails here rather than as an opaque 404 from the unauthenticated preview origin.
    // A stat, not a read: the file itself is fetched later, on the preview origin — reading
    // it here (up to 50MB) only to discard the bytes would be wasted work on every click.
    const [exists] = await deps.workspaceFiles.statExisting(row.workspace, [rel]);
    if (!exists) throw new HttpError(404, "file_not_found", "File does not exist.");

    const target = resolvePreviewTarget(
      c.req.url,
      c.req.header("host"),
      deps.config.previewOrigin,
      deps.config,
    );
    if (!target) {
      return c.redirect(
        `/api/sessions/${row.sessionId}/files/content?path=${encodeURIComponent(rel)}&preview=1`,
        302,
      );
    }

    const token = deps.previewTokens.sign({
      sessionId: row.sessionId,
      host: target.host,
      expiresAt: Date.now() + PREVIEW_TOKEN_TTL_MS,
    });
    const encoded = rel.split("/").map(encodeURIComponent).join("/");
    return c.redirect(`${target.origin}/preview/${token}/${encoded}`, 302);
  });

  // Bulk existence check (message file cards list only files that actually exist):
  // path-confinement resolution shares the same logic as files/content
  // (WorkspaceFilesService.statExisting reuses resolveRead); out-of-bounds or
  // resolution failures count as not-existing, always 200 — existence itself is the
  // question being answered, and a 4xx would only leak confinement details.
  app.post("/:sessionId/files/stat", async (c) => {
    const row = resolveSession(c);
    const body = await readJson(c);
    const paths = body.paths;
    if (
      !Array.isArray(paths) ||
      paths.length > STAT_MAX_PATHS ||
      !paths.every((p) => typeof p === "string" && p.length <= STAT_MAX_PATH_LEN)
    ) {
      throw badRequest(
        `paths must be an array of strings (≤${STAT_MAX_PATHS} items, each ≤${STAT_MAX_PATH_LEN} characters).`,
      );
    }
    const existing = await deps.workspaceFiles.statExisting(row.workspace, paths as string[]);
    const trouble = existing.length > 0 ? null : await deps.workspaceFiles.trouble(row.workspace);
    return c.json({
      existing,
      ...(trouble !== null ? { workspaceTrouble: trouble } : {}),
    } satisfies FilesStatResponse);
  });

  /**
   * What the Session's current model context is made of, and where compaction will fire. Read on
   * demand (the chat page's context ring opens its detail panel with it), not streamed: it
   * re-reads the newest Trace shard on every call, and the figures are a snapshot rather than a
   * live counter.
   */
  app.get("/:sessionId/context", async (c) => {
    const row = resolveSession(c);
    const parts = await deps.traceService.contextBreakdown(
      row.projectId,
      row.agentId,
      row.sessionId,
    );
    return c.json({
      ...parts,
      compactionThreshold: await sessionCompactionThreshold(deps, row),
    } satisfies SessionContextResponse);
  });

  app.get("/:sessionId/traces", async (c) => {
    const row = resolveSession(c);
    const files = await deps.traceService.listTraceFiles(row.projectId, row.agentId, row.sessionId);
    return c.json({ files });
  });

  app.get("/:sessionId/traces/:index", async (c) => {
    const row = resolveSession(c);
    const index = positiveIntParam(c, "index");
    const { offset, limit } = paginationQuery(c);
    return c.json(
      await deps.traceService.readEvents(
        row.projectId,
        row.agentId,
        row.sessionId,
        index,
        offset,
        limit,
      ),
    );
  });

  app.get("/:sessionId/traces/:index/analysis", async (c) => {
    const row = resolveSession(c);
    const index = positiveIntParam(c, "index");
    return c.json(
      await deps.traceService.analyze(row.projectId, row.agentId, row.sessionId, index),
    );
  });

  return app;
}

/**
 * The HTTP surface that drives the session runtime — every route group that reaches the
 * SessionManager, plus the Project-level groups that share its access checks. Routes only:
 * this module provides nothing, it binds.
 */

@Component({
  contributes: {
    "HttpModule.routes": [
      {
        id: "session-api.model-oauth-callback",
        prefix: "/api/projects/:projectId/model-oauth/callback",
        auth: "none",
        order: 6,
      },
      {
        id: "session-api.models",
        prefix: "/api/projects/:projectId/models",
        auth: "user",
        order: 100,
      },
      {
        id: "session-api.model-oauth",
        prefix: "/api/projects/:projectId/model-oauth",
        auth: "user",
        order: 110,
      },
      {
        id: "session-api.platform-auth",
        prefix: "/api/projects/:projectId/platform-auth",
        auth: "user",
        order: 115,
      },
      {
        id: "session-api.modelscope-auth",
        prefix: "/api/projects/:projectId/modelscope-auth",
        auth: "user",
        order: 116,
      },
      {
        id: "session-api.chat-defaults",
        prefix: "/api/projects/:projectId/chat-defaults",
        auth: "user",
        order: 120,
      },
      {
        id: "session-api.command-policy",
        prefix: "/api/projects/:projectId/command-policy",
        auth: "user",
        order: 130,
      },
      {
        id: "session-api.agents",
        prefix: "/api/projects/:projectId/agents",
        auth: "user",
        order: 140,
      },
      {
        id: "session-api.agent-deletions",
        prefix: "/api/projects/:projectId/agent-deletions",
        auth: "user",
        order: 141,
      },
      {
        id: "session-api.agent-config",
        prefix: "/api/projects/:projectId/agents/:agentId/config",
        auth: "user",
        order: 170,
      },
      {
        id: "session-api.vault",
        prefix: "/api/projects/:projectId/agents/:agentId/vault",
        auth: "user",
        order: 180,
      },
      {
        id: "session-api.agent-sessions",
        prefix: "/api/projects/:projectId/agents/:agentId/sessions",
        auth: "user",
        order: 250,
      },
      {
        id: "session-api.sessions-batch",
        prefix: "/api/projects/:projectId/sessions/batch",
        auth: "user",
        order: 255,
      },
      {
        id: "session-api.sessions-archive",
        prefix: "/api/projects/:projectId/sessions/archive",
        auth: "user",
        order: 256,
      },
      {
        id: "session-api.usage",
        prefix: "/api/projects/:projectId/usage",
        auth: "user",
        order: 260,
      },
      {
        id: "session-api.workspace-files",
        prefix: "/api/projects/:projectId/workspace-files",
        auth: "user",
        order: 265,
      },
      {
        id: "session-api.sessions",
        prefix: "/api/sessions",
        auth: "user",
        order: 270,
      },
      {
        id: "session-api.archived-sessions",
        prefix: "/api/me/archived-sessions",
        auth: "user",
        order: 275,
      },
      {
        id: "session-api.uploads",
        prefix: "/api/me/uploads",
        auth: "user",
        order: 276,
      },
    ],
  },
})
export class SessionApiRoutes {
  @Use() private readonly config!: Config;
  @Use() private readonly channels!: Channels;
  @Use() private readonly manager!: ManagerIface;
  @Use() private readonly machines!: Machines;
  @Use() private readonly sessionService!: SessionServiceIface;
  @Use() private readonly agentConfig!: AgentConfig;
  @Use() private readonly agents!: AgentLifecycle;
  @Use() private readonly messaging!: Messaging;
  @Use() private readonly schedulesRepo!: Schedules;
  @Use() private readonly access!: Access;
  @Use() private readonly projectEvents!: ProjectEvents;
  @Use() private readonly projectConfig!: ProjectConfigStore;
  @Use() private readonly modelOAuth!: ModelOAuth;
  @Use() private readonly platformAuth!: PlatformAuth;
  @Use() private readonly modelScopeAuth!: ModelScopeAuth;
  @Use() private readonly traceIndex!: TraceIndex;
  @Use() private readonly traces!: Traces;
  @Use() private readonly traceStore!: TraceIndexStore;
  @Use() private readonly workspaceFiles!: WorkspaceFiles;
  @Use() private readonly fileReveal!: FileReveal;
  @Use() private readonly previewTokens!: PreviewTokens;
  @Use() private readonly settings!: Settings;
  @Use() private readonly sessionsRepo!: SessionIndex;
  @Use() private readonly sources!: SessionOrigins;
  @Use() private readonly errorsRepo!: ErrorLog;
  @Use() private readonly errors!: Errors;
  @Use() private readonly usage!: UsageQueries;
  @Use() private readonly liveStreams!: LiveStreams;
  @Use() private readonly auth!: Auth;
  @Use() private readonly drivers!: SessionDrivers;
  @Use() private readonly agentApi!: AgentApi;
  @Use() private readonly orgService!: OrgService;
  @Use() private readonly workbenches!: Workbenches;
  @Use() private readonly drafts!: UserDraftsStore;
  @Use() private readonly clock!: Clock;
  /** Optional for trees without the model tools group: every model then gets the chat probe. */
  @Use() private readonly toolModelBindings?: ToolModelBindings;
  @Bind("session-api.model-oauth-callback") modelOauthCallbackRoutes!: Hono<AppEnv>;
  @Bind("session-api.models") modelsRoutes!: Hono<AppEnv>;
  @Bind("session-api.model-oauth") modelOauthRoutes!: Hono<AppEnv>;
  @Bind("session-api.platform-auth") platformAuthRoutes!: Hono<AppEnv>;
  @Bind("session-api.modelscope-auth") modelScopeAuthRoutes!: Hono<AppEnv>;
  @Bind("session-api.chat-defaults") chatDefaultsRoutes!: Hono<AppEnv>;
  @Bind("session-api.command-policy") commandPolicyRoutes!: Hono<AppEnv>;
  @Bind("session-api.agents") agentsRoutes!: Hono<AppEnv>;
  @Bind("session-api.agent-deletions") agentDeletionsRoutes!: Hono<AppEnv>;
  @Bind("session-api.agent-config") agentConfigRoutes!: Hono<AppEnv>;
  @Bind("session-api.vault") vaultRoutes!: Hono<AppEnv>;
  @Bind("session-api.agent-sessions") agentSessionsRoutes!: Hono<AppEnv>;
  @Bind("session-api.sessions-batch") sessionsBatchRoutes!: Hono<AppEnv>;
  @Bind("session-api.sessions-archive") sessionsArchiveRoutes!: Hono<AppEnv>;
  @Bind("session-api.usage") usageRoutes!: Hono<AppEnv>;
  @Bind("session-api.workspace-files") workspaceFilesRoutes!: Hono<AppEnv>;
  @Bind("session-api.sessions") sessionsRoutes!: Hono<AppEnv>;
  @Bind("session-api.archived-sessions") archivedSessionsRoutes!: Hono<AppEnv>;
  @Bind("session-api.uploads") uploadsRoutes!: Hono<AppEnv>;
  setup() {
    const manager = this.manager as SessionManager;
    const sessionService = this.sessionService as SessionService;
    const agentConfigService = this.agentConfig;
    const access = this.access;
    const projectConfigService = this.projectConfig;
    const sessionsRepo = this.sessionsRepo;
    const channels = this.channels as ChannelHub;
    const uploads = new UploadStaging(path.join(this.config.root, "uploads"));
    const sessionsDeps = {
      agentConfigService,
      channels,
      config: this.config,
      manager,
      messaging: this.messaging as MessagingBridge,
      previewTokens: this.previewTokens as PreviewTokenSigner,
      projectConfigService,
      access,
      projectEvents: this.projectEvents,
      serverSettingsRepo: this.settings,
      sessionService,
      sessionSources: this.sources,
      sessionsRepo,
      traceService: this.traces,
      workspaceFiles: this.workspaceFiles,
      fileReveal: this.fileReveal,
      liveStreams: this.liveStreams,
      auth: this.auth,
      drivers: this.drivers,
      drafts: this.drafts,
      uploads,
      errors: this.errors,
      clock: this.clock,
    };
    const modelOAuthDeps = {
      config: this.config,
      manager,
      modelOAuth: this.modelOAuth,
      access,
      channels,
      machines: this.machines,
      projectConfigService,
      sessionsRepo,
    };
    const modelDeps = {
      channels,
      manager,
      machines: this.machines,
      projectConfigService,
      access,
      sessionsRepo,
    };
    this.modelOauthCallbackRoutes = modelOAuthCallbackRoutes(modelOAuthDeps);
    this.modelsRoutes = modelsRoutes({
      ...modelDeps,
      clock: this.clock,
      penguinGoOrigin: this.config.penguinGoOrigin ?? normalizePenguinGoOrigin(undefined),
      ...(this.toolModelBindings !== undefined
        ? { toolModelBindings: this.toolModelBindings }
        : {}),
    });
    this.modelOauthRoutes = modelOAuthRoutes(modelOAuthDeps);
    this.platformAuthRoutes = platformAuthRoutes({ ...modelDeps, platformAuth: this.platformAuth });
    this.modelScopeAuthRoutes = modelScopeAuthRoutes({
      ...modelDeps,
      modelScopeAuth: this.modelScopeAuth,
    });
    this.chatDefaultsRoutes = chatDefaultsRoutes({
      agentConfigService,
      projectConfigService,
      access,
      sandboxDefaults: () => sessionService.defaultsView(),
      machines: this.machines,
    });
    this.commandPolicyRoutes = commandPolicyRoutes({
      projectConfigService,
      access,
      machines: this.machines,
    });
    this.agentsRoutes = agentsRoutes({
      agentApi: this.agentApi,
      agentConfigService,
      agentService: this.agents,
      errorsRepo: this.errorsRepo,
      manager,
      access,
      orgService: this.orgService,
      schedulesRepo: this.schedulesRepo,
      sessionService,
      sessionsRepo,
      projectEvents: this.projectEvents,
      traceIndex: this.traceIndex,
      workbenches: this.workbenches,
      drafts: this.drafts,
    });
    this.agentDeletionsRoutes = agentDeletionsRoutes({ access, agentService: this.agents });
    this.agentConfigRoutes = agentConfigRoutes({
      agentConfigService,
      manager,
      access,
      config: this.config,
    });
    this.vaultRoutes = vaultRoutes({ agentConfigService, access });
    this.agentSessionsRoutes = agentSessionsRoutes(sessionsDeps);
    this.sessionsBatchRoutes = sessionsBatchRoutes(sessionsDeps);
    this.sessionsArchiveRoutes = sessionsArchiveRoutes(sessionsDeps);
    this.usageRoutes = usageRoutes({ access, usageService: this.usage });
    this.workspaceFilesRoutes = workspaceFilesRoutes({
      access,
      workspaceFiles: this.workspaceFiles,
      fileReveal: this.fileReveal,
    });
    this.sessionsRoutes = sessionsRoutes(sessionsDeps);
    this.uploadsRoutes = uploadsRoutes({
      staging: uploads,
      serverSettingsRepo: this.settings,
    });
    const deletion = sessionDeletionDeps(sessionsDeps);
    const projectEvents = this.projectEvents;
    const machines = this.machines;
    this.archivedSessionsRoutes = archivedSessionsRoutes({
      service: new ArchivedSessionsService({
        listProjects: (userId) => access.listProjects(userId),
        canAccess: (userId, projectId) => access.canAccess(userId, projectId),
        sessions: sessionsRepo,
        sessionService: {
          archivedRows: (projectId, agentId, view) =>
            sessionService.archivedRows(projectId, agentId, view),
          toInfo: (row, hasTrace, view) => sessionService.toInfo(row, hasTrace, undefined, view),
          listingOf: (row, view) => sessionService.listingOf(row, view),
        },
        traceStore: this.traceStore,
        deleteSession: (row) =>
          deleteSessionTree(deletion, row, (sessionId) =>
            projectEvents.notifyProjectUsers(row.projectId, {
              type: "session_deleted",
              sessionId,
              projectId: row.projectId,
            } satisfies SessionServiceEvent),
          ),
        deleteFailed: ({ projectId, agentId, sessionId }, err) =>
          this.errors.record({ source: "session", err, ctx: { projectId, agentId, sessionId } }),
        sessionInUse: (sessionId) => manager.sessionInUse(sessionId),
        inputWaiting: (sessionId) => manager.inputWaiting(sessionId),
        subagentsBelow: (row) => subagentsBelow(deletion, row),
        deletionUnderWay,
        notifyProjectUsers: (projectId, event) =>
          projectEvents.notifyProjectUsers(projectId, event),
        clock: this.clock,
        machines: async (projectId) =>
          (await machines.projectApis(projectId)).map(({ machineId, alias, api }) => ({
            machineId,
            alias,
            request:
              api === null
                ? null
                : (method, path, body, timeoutMs) => api.request(method, path, body, timeoutMs),
          })),
      }),
    });
  }
}
