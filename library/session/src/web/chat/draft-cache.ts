/**
 * Draft cache (localStorage; one entry per "user × Project" for new conversations, one per
 * "user × Session" for existing sessions): reads validate field-by-field — storage may have been
 * corrupted externally, so bad fields are dropped rather than crashing the page; writes are
 * best-effort (silently fail under quota limits/private browsing). Pure functions + injectable
 * storage: vitest runs in a Node environment (no localStorage), so unit tests inject an in-memory
 * implementation.
 *
 * The drafts follow the account: the default storage is lib/account-sync's synced storage, which
 * reports every write so it reaches the account's copy on the server, and the account's drafts
 * are written into this cache when the user signs in. The cache is what a composer mounts from,
 * so typing never waits on the network.
 *
 * The key must include userId (#68): if the same browser logs into different accounts in
 * succession and the key only contains the Project/Session ID, the later user would recover the
 * previous user's text, Workspace, model selection, and handoff target — a cross-account information leak.
 */
import type { ApprovalMode, SessionSandbox } from "@prismshadow/penguin-server/api";
import { syncedStorage } from "@prismshadow/penguin-web/internal";

const APPROVAL_MODES: ApprovalMode[] = ["always-ask", "read-only", "allow-all", "deny-all"];

export interface DraftCache {
  /**
   * Names the draft until it is sent: what goes out of it carries the same key from every window
   * that shows it (sent-draft.ts `messageKey`).
   */
  id?: string;
  text?: string;
  agentId?: string;
  workspace?: string;
  /**
   * The machine that workspace is on; absent means this one. A path alone is not enough to
   * act on — `/srv/app` names a different directory on every machine — so the pair travels
   * together from the picker all the way to Session creation.
   */
  machineId?: string;
  /** The approval mode the person picked; never a default, which would come back as a pick. */
  approvalMode?: ApprovalMode;
  /** The draft's own permission picks; a half left out follows the server's sandbox settings. */
  sandbox?: Partial<SessionSandbox>;
  /**
   * The model selected in the draft (a paired reference; (provider, modelId) is the unique key):
   * load validates the object shape; the old string-typed modelId field is simply dropped
   * (product hasn't shipped, so no migration is done).
   */
  modelRef?: { provider: string; modelId: string };
  /** The `/agent` handoff target (chip) at the front of the input box: resolved again by id on restore, dropped if no longer valid. */
  handoffAgentId?: string;
  /**
   * The `/model` switch target (the other switch chip; a paired reference, same shape as
   * modelRef above): cached for exactly the same reason as handoffAgentId — the composer text
   * is cached and ChatInput remounts on every session switch, so a chip left in component state
   * would vanish while the text it belongs to came back, and the next Enter would post to the
   * current session on the old model. Resolved again against the model list on restore and
   * dropped when that model is no longer available.
   */
  switchModelRef?: { provider: string; modelId: string };
  /**
   * Preselected skill names (written by the quick-invoke action on the Skill library page):
   * used as the initial selection when ChatInput mounts, then trimmed to remove names not in the
   * installed list once it's ready; cleared along with the entire draft on successful send.
   */
  skills?: string[];
  /** Installed skills explicitly picked for an interjection, a subset of skills. */
  steeringSkills?: string[];
  /** Start in goal mode (written by a plugin's quick start whose demo is a goal); cleared with the draft on send. */
  goal?: true;
  /** The composer's switches on in this draft (prompt-modes.ts); on send they move to the Session it creates. */
  promptHooks?: string[];
  /**
   * This text was composed by a "Create with AI" surface (library/agent/src/web/ai-create/ai-bridge.ts), not
   * typed by anyone: it seeds exactly one draft and dies with it. The mark rides in the cache
   * because the draft page must survive a reload, and it makes the two owners of the slot treat
   * the prompt differently from user content — parkActiveDraft drops it instead of parking it as
   * a draft conversation, and the draft page clears the slot when it is left unedited and unsent.
   * Dropped by the first edit: from then on the text is the user's and is cached like any other.
   */
  aiPrefill?: true;
  /** The message that is on its way out of this draft, until its answer is in (`asStored`). */
  sending?: SendingMark;
  /**
   * Messages no run delivered whose words this draft took in, by their ids, until the server has
   * let go of them (use-returned-messages.ts).
   */
  tookBack?: string[];
  /** Those that were in it when it was sent: only the server has still to be told. */
  sentOn?: string[];
}

/**
 * A message whose answer is not in yet, with the draft it leaves. The server may have it by now: a
 * page that finds this mark in a draft asks what became of the message before the text in the box
 * can be sent a second time (sent-draft.ts).
 */
export interface SendingMark {
  /** When it was sent (ISO), which also names it: two drafts can hold the same text. */
  sentAt: string;
  /** What it takes from the draft. */
  text: string;
  skills?: string[];
  /** The staged images and files it carries, by the ids they are kept under in this browser. */
  attachments?: string[];
  /** It started a goal. */
  goal?: true;
  /** The new Session it was posted to, and the machine that one is on; absent before it was. */
  to?: string;
  machineId?: string;
  /** The key it was posted under, by which the server can say whether it has it. */
  key?: string;
  /** Posted to the conversation it was written in: its words as the transcript will show them. */
  body?: string;
  /** The time (ms) of the newest message that conversation held when it was sent. */
  after?: number;
  /** How many messages with the same words, newer than that, were on their way in before it. */
  already?: number;
}

/**
 * The messages this page has sent, by the id of the draft each of them leaves. They die with the
 * page: the next one hears from the account whether the words have gone (`leaveDraft`).
 */
const marks = new Map<string, SendingMark>();
const ownMarks = new Set<string>();

export function ownMark(mark: SendingMark): SendingMark {
  ownMarks.add(mark.sentAt);
  return mark;
}

/**
 * A draft as it is stored, without such a mark. One that a build up to 0.2.23 stored stays until it
 * is known what became of its message; in 0.3.0 the field can go.
 */
export function asStored({ sending, ...draft }: DraftCache): DraftCache {
  if (sending === undefined || ownMarks.has(sending.sentAt)) return draft;
  return { ...draft, sending };
}

/** Remembers whether a message is on its way out of `draft`. */
export function noteDraftMark({ id, sending }: DraftCache): void {
  if (id === undefined) return;
  if (sending === undefined) marks.delete(id);
  else if (ownMarks.has(sending.sentAt)) marks.set(id, sending);
}

/** Minimal storage interface (a subset of localStorage). */
export interface DraftStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

/** Cache key for a new conversation (draft page): one per "user × Project". */
export const draftKey = (userId: string, projectId: string): string =>
  `penguin.chatDraft.${userId}.${projectId}`;

/** Cache key for an existing session's input area: one per "user × Session" (only stores text and the handoff target; everything else is locked to the Session). */
export const sessionDraftKey = (userId: string, sessionId: string): string =>
  `penguin.chatDraft.session.${userId}.${sessionId}`;

/**
 * A cached model reference must be a paired `{ provider, modelId }` object; anything else — the
 * old string-typed modelId, a half reference, a non-object — yields undefined and the field is
 * dropped. Shared by the two model fields (the draft's selection and the staged `/model` switch).
 */
function parseModelRef(value: unknown): { provider: string; modelId: string } | undefined {
  if (typeof value !== "object" || value === null) return undefined;
  const r = value as Record<string, unknown>;
  if (typeof r.provider !== "string" || typeof r.modelId !== "string") return undefined;
  return { provider: r.provider, modelId: r.modelId };
}

function parseSending(value: unknown): SendingMark | undefined {
  if (typeof value !== "object" || value === null) return undefined;
  const o = value as Record<string, unknown>;
  const { sentAt, text, skills, attachments, goal, to, machineId, key, body, after, already } = o;
  if (typeof sentAt !== "string" || typeof text !== "string") return undefined;
  return {
    sentAt,
    text,
    ...(Array.isArray(skills) ? { skills: skills.filter((s) => typeof s === "string") } : {}),
    ...(Array.isArray(attachments)
      ? { attachments: attachments.filter((s) => typeof s === "string") }
      : {}),
    ...(goal === true ? { goal } : {}),
    ...(typeof to === "string" ? { to } : {}),
    ...(typeof machineId === "string" ? { machineId } : {}),
    ...(typeof key === "string" ? { key } : {}),
    ...(typeof body === "string" ? { body } : {}),
    ...(typeof after === "number" ? { after } : {}),
    ...(typeof already === "number" ? { already } : {}),
  };
}

/** Parses and validates raw JSON field-by-field: null / malformed JSON / non-object / invalid fields are all dropped. */
export function parseDraft(raw: string | null): DraftCache {
  if (!raw) return {};
  try {
    return draftFromUnknown(JSON.parse(raw));
  } catch {
    return {};
  }
}

/** Field-by-field validation of an already-parsed value (shared with the parked-drafts store, whose entries embed a draft object). */
export function draftFromUnknown(parsed: unknown): DraftCache {
  if (typeof parsed !== "object" || parsed === null) return {};
  const o = parsed as Record<string, unknown>;
  const out: DraftCache = {};
  if (typeof o.id === "string") out.id = o.id;
  if (typeof o.text === "string") out.text = o.text;
  if (typeof o.agentId === "string") out.agentId = o.agentId;
  if (typeof o.workspace === "string") out.workspace = o.workspace;
  if (typeof o.machineId === "string" && o.machineId !== "") out.machineId = o.machineId;
  const modelRef = parseModelRef(o.modelRef);
  if (modelRef) out.modelRef = modelRef;
  if (typeof o.handoffAgentId === "string") out.handoffAgentId = o.handoffAgentId;
  const switchModelRef = parseModelRef(o.switchModelRef);
  if (switchModelRef) out.switchModelRef = switchModelRef;
  if (Array.isArray(o.skills)) {
    // Elements are validated one by one: non-string items are filtered out; if empty after
    // filtering, the whole field is omitted.
    const skills = o.skills.filter((s): s is string => typeof s === "string");
    if (skills.length > 0) out.skills = skills;
    const steering = o.steeringSkills;
    if (Array.isArray(steering)) {
      const selected = skills.filter((name) => steering.includes(name));
      if (selected.length) out.steeringSkills = selected;
    }
  }
  if (o.aiPrefill === true) out.aiPrefill = true;
  if (o.goal === true) out.goal = true;
  const sending = marks.get(out.id ?? "") ?? parseSending(o.sending);
  if (sending) out.sending = sending;
  for (const list of ["tookBack", "sentOn"] as const) {
    const ids = o[list];
    if (!Array.isArray(ids)) continue;
    const named = ids.filter((id): id is string => typeof id === "string");
    if (named.length > 0) out[list] = named;
  }
  if (Array.isArray(o.promptHooks)) {
    const names = o.promptHooks.filter((n): n is string => typeof n === "string");
    if (names.length > 0) out.promptHooks = names;
  }
  if (
    typeof o.approvalMode === "string" &&
    APPROVAL_MODES.includes(o.approvalMode as ApprovalMode)
  ) {
    out.approvalMode = o.approvalMode as ApprovalMode;
  }
  if (typeof o.sandbox === "object" && o.sandbox !== null) {
    const raw = o.sandbox as Record<string, unknown>;
    const sandbox: Partial<SessionSandbox> = {};
    if (
      raw.mode === "read-only" ||
      raw.mode === "workspace-write" ||
      raw.mode === "danger-full-access"
    ) {
      sandbox.mode = raw.mode;
    }
    if (raw.network === "open" || raw.network === "local" || raw.network === "none") {
      sandbox.network = raw.network;
    }
    if (Object.keys(sandbox).length > 0) out.sandbox = sandbox;
  }
  return out;
}

export function loadDraft(key: string, storage: DraftStorage = syncedStorage): DraftCache {
  try {
    return parseDraft(storage.getItem(key));
  } catch {
    return {};
  }
}

export function saveDraft(
  key: string,
  draft: DraftCache,
  storage: DraftStorage = syncedStorage,
): void {
  noteDraftMark(draft);
  storeDraft(key, draft, storage);
}

/** What stands under `key`, as JSON text; null for nothing. */
export function storedDraft(key: string): string | null {
  try {
    return syncedStorage.getItem(key);
  } catch {
    return null;
  }
}

/** Writes a draft without a word about the message that is leaving it. */
export function storeDraft(
  key: string,
  draft: DraftCache,
  storage: DraftStorage = syncedStorage,
): void {
  try {
    storage.setItem(key, JSON.stringify(asStored(draft)));
  } catch {
    /* Write fails under quota limits/private browsing: draft cache is best-effort */
  }
}

export function clearDraft(key: string, storage: DraftStorage = syncedStorage): void {
  try {
    storage.removeItem(key);
  } catch {
    /* ignore */
  }
}

/**
 * Drops the draft-cached model selection for this user × Project, so an open draft follows
 * a just-changed Project default model instead of pinning the old pick forever. Shared by
 * the models page and the project-settings default-model control (single implementation —
 * both surfaces flip the SAME `default_model`, so they must release the draft pin the same
 * way). Everything else in the draft is preserved; a draft with no cached pick is a no-op.
 */
export function clearDraftModelRef(
  userId: string,
  projectId: string,
  storage: DraftStorage = syncedStorage,
): void {
  const key = draftKey(userId, projectId);
  const draft = loadDraft(key, storage);
  if (draft.modelRef) saveDraft(key, { ...draft, modelRef: undefined }, storage);
}

/**
 * Drops the draft-cached Agent / Workspace / approval-mode selections for this user ×
 * Project — the fields the `[default_chat]` block seeds — so the next new-conversation
 * draft re-seeds from the just-saved Project defaults instead of the values a previous
 * visit pinned into the cache (the draft page persists all selections on mount, so a
 * stale cache otherwise shadows a defaults change forever). Called by the
 * project-settings save when the block actually changed. Deliberately narrower than the
 * full seeded set: typed text and staged skills are user content; modelRef is the
 * "switch-becomes-default" carry-over released only by clearDraftModelRef when the
 * default MODEL itself changes (the model is not part of the `[default_chat]` block);
 * the handoff/switch chips are explicit user staging, never default-derived. The Workspace's
 * machine goes with its path: the default Workspace is a path on this server, and a machine
 * left behind would create the next Session over there. A draft with none of these fields is a
 * no-op, never an errant write.
 */
export function clearDraftChatDefaults(
  userId: string,
  projectId: string,
  storage: DraftStorage = syncedStorage,
): void {
  const key = draftKey(userId, projectId);
  const draft = loadDraft(key, storage);
  if (
    draft.agentId !== undefined ||
    draft.workspace !== undefined ||
    draft.machineId !== undefined ||
    draft.approvalMode !== undefined
  ) {
    saveDraft(
      key,
      {
        ...draft,
        agentId: undefined,
        workspace: undefined,
        machineId: undefined,
        approvalMode: undefined,
      },
      storage,
    );
  }
}
