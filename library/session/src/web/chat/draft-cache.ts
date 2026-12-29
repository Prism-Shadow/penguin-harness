/**
 * Drafts in this browser, one for each person and Project (a new conversation) or Session. They
 * follow the account: the synced storage sends every write to its copy on the server, and fills this
 * one at sign-in. A key without the person would show one's draft to the next (#68).
 *
 * Reads check every field and drop what isn't right; a write that is refused is let go.
 */
import type { ApprovalMode, SessionSandbox } from "@prismshadow/penguin-server/api";
import { syncedStorage } from "@prismshadow/penguin-web/internal";

const APPROVAL_MODES: readonly ApprovalMode[] = [
  "always-ask",
  "read-only",
  "allow-all",
  "deny-all",
];
const SANDBOX_MODES = ["read-only", "workspace-write", "danger-full-access"] as const;
const NETWORKS = ["open", "local", "none"] as const;

/** Goal mode in a draft, with the token budget as it was typed, if one was. */
export type DraftGoal = true | { budget: string };

export interface DraftCache {
  /**
   * Names the draft until it is sent: what goes out of it carries the same key from every window
   * that shows it (sent-draft.ts `messageKey`).
   */
  id?: string;
  text?: string;
  agentId?: string;
  workspace?: string;
  /** The machine that folder is on; absent for this server. A path alone names another on each. */
  machineId?: string;
  /** The approval mode the person picked; never a default, which would come back as a pick. */
  approvalMode?: ApprovalMode;
  /** The draft's own permission picks; a half left out follows the server's sandbox settings. */
  sandbox?: Partial<SessionSandbox>;
  modelRef?: { provider: string; modelId: string };
  /** The `/agent` pick that waits for the send. */
  handoffAgentId?: string;
  /** The `/model` pick that waits for the send. */
  switchModelRef?: { provider: string; modelId: string };
  skills?: string[];
  /** Of `skills`, those picked while a run was going on: a message into it takes them. */
  steeringSkills?: string[];
  /** In goal mode; cleared once the goal is sent. */
  goal?: DraftGoal;
  /** The modes that are on (prompt-modes.ts). */
  promptHooks?: string[];
  /**
   * "Create with AI" composed this text and nobody has edited it: it isn't parked as somebody's
   * draft, and goes when the page is left.
   */
  aiPrefill?: true;
  /** The message that is on its way out of this draft, until its answer is in. */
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
 * A message whose answer is not in yet, kept with the draft it leaves. The server may have it by
 * now: a page that finds this mark in a draft asks what became of the message before the text in
 * the box can be sent a second time (sent-draft.ts).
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

/** Minimal storage interface (a subset of localStorage). */
export interface DraftStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

/** Where the draft behind New chat is kept. */
export const draftKey = (userId: string, projectId: string): string =>
  `penguin.chatDraft.${userId}.${projectId}`;

/** The same for an existing conversation. */
export const sessionDraftKey = (userId: string, sessionId: string): string =>
  `penguin.chatDraft.session.${userId}.${sessionId}`;

/**
 * What was typed in a conversation that has gone: kept in this browser only. The account keeps no
 * draft of a Session that does not exist, and what it does not keep leaves the synced cache at the
 * next sign-in.
 */
export const goneDraftKey = (userId: string, sessionId: string): string =>
  `penguin.goneDraft.${userId}.${sessionId}`;

/** This browser's storage with nothing reported to the account, resolved on each call. */
export const browserStorage: DraftStorage = {
  getItem: (key) => localStorage.getItem(key),
  setItem: (key, value) => localStorage.setItem(key, value),
  removeItem: (key) => localStorage.removeItem(key),
};

type Fields = Record<string, unknown>;
const isFields = (value: unknown): value is Fields => typeof value === "object" && value !== null;

/** The strings of a list; undefined for none. */
function namesIn(value: unknown): string[] | undefined {
  const names = Array.isArray(value) ? value.filter((v) => typeof v === "string") : [];
  return names.length > 0 ? names : undefined;
}

/** `keys` of `o`, as far as they hold a value of that type. */
function pickOf(o: Fields, type: "string" | "number", keys: readonly string[]): Fields {
  return Object.fromEntries(keys.filter((k) => typeof o[k] === type).map((k) => [k, o[k]]));
}

/** `fields` without those that hold nothing. */
const known = (fields: Fields): Fields =>
  Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== undefined));

function parseModelRef(value: unknown): { provider: string; modelId: string } | undefined {
  if (!isFields(value)) return undefined;
  const { provider, modelId } = value;
  return typeof provider === "string" && typeof modelId === "string"
    ? { provider, modelId }
    : undefined;
}

function parseSending(value: unknown): SendingMark | undefined {
  if (!isFields(value)) return undefined;
  if (typeof value.sentAt !== "string" || typeof value.text !== "string") return undefined;
  const { skills, attachments, goal } = value;
  return {
    ...pickOf(value, "string", ["sentAt", "text", "to", "machineId", "key", "body"]),
    ...pickOf(value, "number", ["after", "already"]),
    ...known({ skills: namesIn(skills), attachments: namesIn(attachments) }),
    ...(goal === true ? { goal } : {}),
  } as SendingMark;
}

function parseSandbox(value: unknown): Partial<SessionSandbox> | undefined {
  if (!isFields(value)) return undefined;
  const { mode, network } = value;
  const sandbox = known({
    mode: SANDBOX_MODES.find((m) => m === mode),
    network: NETWORKS.find((n) => n === network),
  });
  return Object.keys(sandbox).length > 0 ? sandbox : undefined;
}

export function parseDraft(raw: string | null): DraftCache {
  if (!raw) return {};
  try {
    return draftFromUnknown(JSON.parse(raw));
  } catch {
    return {};
  }
}

/** What of a stored value is a draft (a parked one stands inside its entry). */
export function draftFromUnknown(value: unknown): DraftCache {
  if (!isFields(value)) return {};
  const { steeringSkills, goal } = value;
  const skills = namesIn(value.skills);
  const budget = isFields(goal) && typeof goal.budget === "string" ? goal.budget : undefined;
  return known({
    ...pickOf(value, "string", ["id", "text", "agentId", "workspace", "handoffAgentId"]),
    machineId: typeof value.machineId === "string" && value.machineId ? value.machineId : undefined,
    modelRef: parseModelRef(value.modelRef),
    switchModelRef: parseModelRef(value.switchModelRef),
    skills,
    steeringSkills: namesIn(
      Array.isArray(steeringSkills) ? skills?.filter((s) => steeringSkills.includes(s)) : undefined,
    ),
    aiPrefill: value.aiPrefill === true || undefined,
    goal: budget !== undefined ? { budget } : goal === true || undefined,
    sending: parseSending(value.sending),
    tookBack: namesIn(value.tookBack),
    sentOn: namesIn(value.sentOn),
    promptHooks: namesIn(value.promptHooks),
    approvalMode: APPROVAL_MODES.find((mode) => mode === value.approvalMode),
    sandbox: parseSandbox(value.sandbox),
  }) as DraftCache;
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
  try {
    storage.setItem(key, JSON.stringify(draft));
  } catch {
    // Full, or refused: the page still has it.
  }
}

export function clearDraft(key: string, storage: DraftStorage = syncedStorage): void {
  try {
    storage.removeItem(key);
  } catch {
    // As above.
  }
}

/** The Project's default model has changed: the draft behind New chat follows it again. */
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
 * The Project's new-chat defaults have changed: the draft behind New chat takes Agent, folder and
 * approval mode from them again. What was written and staged stays, and so does the model, which is
 * no part of them.
 */
export function clearDraftChatDefaults(
  userId: string,
  projectId: string,
  storage: DraftStorage = syncedStorage,
): void {
  const key = draftKey(userId, projectId);
  const { agentId, workspace, machineId, approvalMode, ...rest } = loadDraft(key, storage);
  if ((agentId ?? workspace ?? machineId ?? approvalMode) !== undefined)
    saveDraft(key, rest, storage);
}
