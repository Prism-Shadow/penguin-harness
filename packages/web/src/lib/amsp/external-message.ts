/**
 * Native external IM message envelope parser (QQ, Feishu, Telegram, Discord).
 *
 * Recognizes structured incoming IM envelopes carried inside a main-session user_text
 * record (either a raw JSON envelope or one prefixed with `[external_im_message]`) and
 * projects a safe, UI-only `ExternalMessageMeta` descriptor.
 *
 * Security & fidelity boundaries:
 * - UI projection only: never used to authorize a call or mutate trace records.
 * - Consumes at most one envelope; inner `body` is plain text and must NEVER be
 *   re-parsed as Markdown, a host marker, an image path, a second envelope, or a command.
 * - Ephemeral member numbering is scoped strictly to `(model, scopeId)` via a WeakMap:
 *   no cross-group identity linking and no persistent nickname store.
 */

export type ExternalPlatform = "qq" | "feishu" | "telegram" | "discord";

export interface ExternalMessageAttachment {
  kind: "voice" | "image" | "file" | "unsupported";
  label: string;
  /** Expandable transcript or text file content; omitted when unavailable or for images. */
  text?: string;
  unavailable?: boolean;
}

export interface ExternalMessageMeta {
  platform: ExternalPlatform;
  platformLabel: string;
  scope: string;
  scopeId: string;
  eventId: string;
  chatKind: "private" | "group";
  chatLabel: string;
  topicLabel?: string;
  memberLabel?: string;
  mentioned: boolean;
  /** Compact header caption (e.g. "私聊", "4 人群 · 成员 1", "研发群 / 发布讨论 · 成员 2"). */
  headerLabel: string;
  /** Plain message body text — rendered verbatim and used as the sole copy target. */
  body: string;
  attachments: ExternalMessageAttachment[];
}

export interface ExternalMessageModelContext {
  nested: boolean;
  agentState?: string | null;
}

export interface ExternalMessagePayloadInput {
  role: string;
  type: string;
  sender?: string;
  text: string;
}

const MAX_RAW_CHARS = 850_000;
const MAX_BODY_CHARS = 4_000;
const MAX_ATTACHMENT_CHARS = 32_768;
const MAX_ATTACHMENTS = 4;
const MAX_LABEL_CHARS = 120;
const EXTERNAL_IM_MARKER = "[external_im_message]";
const UNAVAILABLE_SENTINEL = "内容不可用，请勿猜测";

const PLATFORM_LABELS: Readonly<Record<ExternalPlatform, string>> = {
  qq: "QQ",
  feishu: "飞书",
  telegram: "Telegram",
  discord: "Discord",
};

const KNOWN_ROOMS: ReadonlyMap<string, { platform: ExternalPlatform; label: string }> = new Map([
  ["qq1/dm", { platform: "qq", label: "私聊" }],
  ["qq1/four", { platform: "qq", label: "4 人群" }],
  ["qq1/five", { platform: "qq", label: "5 人群" }],
]);

const HEX_64_RE = /^[a-f0-9]{64}$/;
const SAFE_ID_RE = /^[A-Za-z0-9_.:/@-]{1,160}$/;

/** Ephemeral speaker numbering scoped to (model instance, scopeId). */
const speakerIndex = new WeakMap<object, Map<string, Map<string, number>>>();

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function isExternalPlatform(value: unknown): value is ExternalPlatform {
  return value === "qq" || value === "feishu" || value === "telegram" || value === "discord";
}

function inferPlatformFromScope(scope: string): ExternalPlatform | null {
  const known = KNOWN_ROOMS.get(scope);
  if (known) return known.platform;
  const lower = scope.toLowerCase();
  if (lower.startsWith("qq")) return "qq";
  if (lower.startsWith("feishu") || lower.startsWith("lark")) return "feishu";
  if (lower.startsWith("telegram") || lower.startsWith("tg")) return "telegram";
  if (lower.startsWith("discord") || lower.startsWith("dc")) return "discord";
  return null;
}

function cleanLabel(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim().replace(/[\r\n\t]+/g, " ");
  if (trimmed === "" || trimmed.length > MAX_LABEL_CHARS) return undefined;
  return trimmed;
}

function isValidOpaqueId(value: unknown, strictHex = false): value is string {
  if (typeof value !== "string" || value === "") return false;
  return strictHex ? HEX_64_RE.test(value) : SAFE_ID_RE.test(value);
}

function memberTagFor(
  model: object,
  scopeId: string,
  sender: string,
  explicitLabel?: string,
): string {
  if (explicitLabel) return explicitLabel;
  let scopes = speakerIndex.get(model);
  if (!scopes) {
    scopes = new Map();
    speakerIndex.set(model, scopes);
  }
  let people = scopes.get(scopeId);
  if (!people) {
    people = new Map();
    scopes.set(scopeId, people);
  }
  let num = people.get(sender);
  if (num === undefined) {
    num = people.size + 1;
    people.set(sender, num);
  }
  return `成员 ${num}`;
}

function parseAttachment(
  raw: unknown,
  platform: ExternalPlatform,
): ExternalMessageAttachment | null {
  if (!isRecord(raw)) return null;
  const kind = raw.kind;
  const content = raw.content;
  if (typeof content !== "string" || content.length > MAX_ATTACHMENT_CHARS) return null;
  const unavailable = content === UNAVAILABLE_SENTINEL || content === "";

  if (kind === "voice") {
    const transcript = raw.transcript;
    if (
      transcript !== "platform_asr" &&
      transcript !== "asr" &&
      transcript !== "unavailable"
    ) {
      return null;
    }
    if (raw.note !== undefined && typeof raw.note !== "string") return null;
    if (transcript === "unavailable" || unavailable) {
      return { kind: "voice", label: "语音 · 未提供转写", unavailable: true };
    }
    const asrLabel =
      platform === "qq"
        ? "语音 · QQ 参考转写"
        : `语音 · ${PLATFORM_LABELS[platform]}参考转写`;
    return { kind: "voice", label: asrLabel, text: content };
  }

  if (kind === "image") {
    return unavailable
      ? { kind: "image", label: "图片 · 未读取", unavailable: true }
      : { kind: "image", label: "图片" };
  }

  if (kind === "file") {
    const name = cleanLabel(raw.name);
    const base = name ? `文本文件 · ${name}` : "文本文件";
    return unavailable
      ? { kind: "file", label: `${base} · 未读取`, unavailable: true }
      : { kind: "file", label: base, text: content };
  }

  if (kind === "unsupported") {
    return { kind: "unsupported", label: "附件 · 暂不支持", unavailable: true };
  }

  return null;
}

function defaultChatLabel(scope: string, kind: "private" | "group"): string {
  const known = KNOWN_ROOMS.get(scope);
  if (known) return known.label;
  if (kind === "private") return "私聊";
  const parts = scope.split("/").filter(Boolean);
  const tail = parts[parts.length - 1];
  if (tail && tail !== "group" && tail !== "dm" && tail !== "private" && !HEX_64_RE.test(tail)) {
    return tail.length <= 24 ? tail : "群聊";
  }
  return "群聊";
}

function unwrapEnvelopeJson(raw: string): string {
  if (raw.startsWith(EXTERNAL_IM_MARKER)) {
    const after = raw.slice(EXTERNAL_IM_MARKER.length).trimStart();
    if (after.startsWith("{")) return after;
  }
  return raw;
}

/**
 * Attempts to parse an external IM envelope from a complete user_text record.
 * Returns undefined for normal user prompts or invalid/unrecognized payloads.
 */
export function parseExternalMessage(
  model: ExternalMessageModelContext,
  payload: ExternalMessagePayloadInput,
): ExternalMessageMeta | undefined {
  if (
    model.nested ||
    payload.role !== "user" ||
    payload.type !== "text" ||
    payload.sender !== undefined ||
    typeof payload.text !== "string" ||
    payload.text.length === 0 ||
    payload.text.length > MAX_RAW_CHARS
  ) {
    return undefined;
  }

  const trimmed = unwrapEnvelopeJson(payload.text);
  if (!trimmed.startsWith("{") || !trimmed.includes('"origin":')) {
    return undefined;
  }

  let packet: unknown;
  try {
    packet = JSON.parse(trimmed);
  } catch {
    return undefined;
  }
  if (!isRecord(packet)) return undefined;

  const origin = packet.origin;
  if (!isRecord(origin)) return undefined;

  const scope = typeof origin.scope === "string" ? origin.scope.trim() : "";
  if (scope === "" || scope.length > 200) return undefined;

  const explicitPlatform = isExternalPlatform(origin.platform)
    ? origin.platform
    : isExternalPlatform(packet.platform)
      ? packet.platform
      : null;
  const platform = explicitPlatform ?? inferPlatformFromScope(scope);
  if (!platform) return undefined;

  const isLegacyRoom = KNOWN_ROOMS.has(scope);
  const scopeId = origin.scopeId;
  const eventId = origin.eventId;
  const sender = packet.sender;
  if (
    !isValidOpaqueId(scopeId, isLegacyRoom) ||
    !isValidOpaqueId(eventId, isLegacyRoom) ||
    !isValidOpaqueId(sender, isLegacyRoom)
  ) {
    return undefined;
  }

  const kind = origin.kind;
  if (kind !== "private" && kind !== "group") return undefined;

  const mentioned = typeof origin.mentioned === "boolean" ? origin.mentioned : false;
  const text = packet.text;
  if (typeof text !== "string" || text.length > MAX_BODY_CHARS) return undefined;

  // Reject legacy preview packets that violate their strict field contract.
  if (isLegacyRoom && explicitPlatform === null) {
    const isGroup = scope !== "qq1/dm";
    if (kind !== (isGroup ? "group" : "private") || mentioned !== isGroup) return undefined;
  }

  const rawAttachments = packet.attachments;
  let attachments: ExternalMessageAttachment[] = [];
  if (rawAttachments !== undefined) {
    if (
      !Array.isArray(rawAttachments) ||
      rawAttachments.length === 0 ||
      rawAttachments.length > MAX_ATTACHMENTS
    ) {
      return undefined;
    }
    const parsed: ExternalMessageAttachment[] = [];
    for (const item of rawAttachments) {
      const desc = parseAttachment(item, platform);
      if (!desc) return undefined;
      parsed.push(desc);
    }
    attachments = parsed;
  }

  if (text === "" && attachments.length === 0) return undefined;

  const chatLabel = cleanLabel(origin.chatLabel ?? origin.label) ?? defaultChatLabel(scope, kind);
  const topicLabel = cleanLabel(origin.topicLabel ?? origin.topic);
  const explicitSenderLabel = cleanLabel(packet.senderLabel ?? packet.senderName);
  const memberLabel =
    kind === "group"
      ? memberTagFor(model, `${platform}:${scopeId}`, sender, explicitSenderLabel)
      : explicitSenderLabel;

  const roomPart = topicLabel ? `${chatLabel} / ${topicLabel}` : chatLabel;
  const headerLabel = memberLabel ? `${roomPart} · ${memberLabel}` : roomPart;

  return {
    platform,
    platformLabel: PLATFORM_LABELS[platform],
    scope,
    scopeId,
    eventId,
    chatKind: kind,
    chatLabel,
    ...(topicLabel ? { topicLabel } : {}),
    ...(memberLabel ? { memberLabel } : {}),
    mentioned,
    headerLabel,
    body: text,
    attachments,
  };
}

/** Human-readable single-line fallback text for outline, search, and summaries. */
export function externalMessageSummaryText(meta: ExternalMessageMeta): string {
  const content = meta.body || meta.attachments.map((a) => a.label).join("、");
  return `[${meta.platformLabel}] ${meta.headerLabel}　${content}`;
}
