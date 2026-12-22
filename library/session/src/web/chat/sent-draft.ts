/**
 * What one message takes from the draft it was written in, named the moment it is sent. A message
 * can take a while to go (its Agent still loading, the server slow), and what is typed or attached
 * meanwhile belongs to the next one: once it is accepted, only this leaves the draft.
 *
 * Until then the draft it leaves is marked (`DraftCache.sending`). The page can be loaded again
 * in between, and would show the text of a message the server already has: the mark says which
 * message to look for, in the conversation it was written in (`arrivedHere`) or in the one it
 * began (`whereArrived`).
 */
import type { ChatItem, ComposerReference } from "@prismshadow/penguin-web/internal";
import { ApiError, api } from "@prismshadow/penguin-web/internal";
import {
  clearDraft,
  draftKey,
  loadDraft,
  saveDraft,
  type DraftCache,
  type DraftStorage,
  type SendingMark,
} from "./draft-cache";
import { findDraftSession, removeDraftSession, saveDraftSession } from "./draft-sessions";
import { parseUserMessageBody } from "./user-message-body";

export interface SentDraft {
  /** The text body as it stood, unassembled: what the box is compared with afterwards. */
  text: string;
  /** The text box it was written in, where typing may go on. */
  box: HTMLTextAreaElement | null;
  /** The skills it takes from the selection. */
  skills: readonly string[];
  /** When it was sent (ISO), which names it (SendingMark). */
  sentAt: string;
  /** The staged images and files it carries, by tray id. */
  attachments: readonly string[];
  /** What the composer holds beyond the message, asked for once it has gone. */
  left: () => DraftRest;
  /** `left()` for another composer to take over; this one then has nothing left. */
  handOver: () => DraftRest;
}

export interface DraftRest {
  text: string;
  references: ComposerReference[];
  skills: string[];
}

/**
 * `text` without the message sent from it: what was written after it, or all of it when the sent
 * part itself has been edited since, for nobody can say then which words are new.
 */
export function textAfterSend(text: string, sent: string): string {
  return text.startsWith(sent) ? text.slice(sent.length).trimStart() : text;
}

/** The mark a sent message leaves on its draft; `at` says where it was posted, once it was. */
export const sendingMark = (
  { sentAt, text, skills }: Pick<SentDraft, "sentAt" | "text" | "skills">,
  at: Pick<SendingMark, "to" | "machineId" | "body" | "after"> = {},
): SendingMark => ({ sentAt, text, ...(skills.length > 0 ? { skills: [...skills] } : {}), ...at });

/** A stored draft with a message on its way: the new-chat slot, or an entry in the sidebar. */
type StoredSent = { id: string | null; draft: DraftCache };

/**
 * The stored draft a message is leaving, found by the mark it left: its own entry when it was a
 * parked one, else the new-chat slot, or the entry that slot was parked as since. Null when
 * another draft stands there by now, written in this window or in another.
 */
function storedSent(
  userId: string,
  projectId: string,
  draftId: string | undefined,
  { sentAt }: Pick<SendingMark, "sentAt">,
  storage?: DraftStorage,
): StoredSent | null {
  const holds = (draft: DraftCache) => draft.sending?.sentAt === sentAt;
  if (draftId === undefined) {
    const slot = loadDraft(draftKey(userId, projectId), storage);
    if (holds(slot)) return { id: null, draft: slot };
  }
  return findDraftSession(
    userId,
    projectId,
    (e) => (draftId === undefined || e.id === draftId) && holds(e.draft),
    storage,
  );
}

/** Where a message that was not sent can be found: New chat, a draft in the sidebar, or nowhere. */
export function whereUnsent(
  userId: string,
  projectId: string,
  draftId: string | undefined,
  sent: Pick<SendingMark, "sentAt">,
  storage?: DraftStorage,
): "new-chat" | "drafts" | null {
  const stored = storedSent(userId, projectId, draftId, sent, storage);
  return stored === null ? null : stored.id === null ? "new-chat" : "drafts";
}

/** Writes in the draft a message is leaving that it was posted, wherever that draft is by now. */
export function notePosted(
  userId: string,
  projectId: string,
  draftId: string | undefined,
  mark: SendingMark,
  storage?: DraftStorage,
): void {
  const stored = storedSent(userId, projectId, draftId, mark, storage);
  if (stored === null) return;
  const draft = { ...stored.draft, sending: mark };
  if (stored.id === null) saveDraft(draftKey(userId, projectId), draft, storage);
  else saveDraftSession(userId, projectId, stored.id, draft, storage);
}

/**
 * Takes a sent message out of the stored draft it was written in (storedSent). What was written
 * after it stays, unless it went along (`all`); an entry with nothing left goes, and the slot
 * keeps its model alone. False when no stored draft holds it.
 */
export function takeSentFromDraft(
  userId: string,
  projectId: string,
  draftId: string | undefined,
  sent: Pick<SendingMark, "sentAt" | "text" | "skills"> | SentDraft,
  { all = false, storage }: { all?: boolean; storage?: DraftStorage } = {},
): boolean {
  const stored = storedSent(userId, projectId, draftId, sent, storage);
  if (stored === null) return false;
  const { sending: _sent, skills, ...draft } = stored.draft;
  const text = all ? "" : textAfterSend(draft.text ?? "", sent.text);
  const key = draftKey(userId, projectId);
  if (text.trim() !== "") {
    const more = skills?.filter((name) => !sent.skills?.includes(name)) ?? [];
    const rest = { ...draft, text, ...(more.length > 0 ? { skills: more } : {}) };
    if (stored.id === null) saveDraft(key, rest, storage);
    else saveDraftSession(userId, projectId, stored.id, rest, storage);
  } else if (stored.id !== null) removeDraftSession(userId, projectId, stored.id, storage);
  else if (draft.modelRef) saveDraft(key, { modelRef: draft.modelRef }, storage);
  else clearDraft(key, storage);
  return true;
}

/** What a message reads as once the server has it: its own words, as the box held them. */
export const sentBody = (posted: string): string =>
  parseUserMessageBody(posted)?.body ?? posted.trim();

const isSent = (item: ChatItem) => item.kind === "user_text" || item.kind === "user_steering";

/** The time (ms) of the newest message a person sent in `items`; 0 when there is none. */
export const newestSent = (items: readonly ChatItem[]): number =>
  items.reduce((newest, item) => (isSent(item) ? Math.max(newest, item.atMs ?? 0) : newest), 0);

/**
 * Whether the message `mark` stands for is in the conversation it was written in: in its
 * transcript, newer than everything that was there when it was sent, or among `waiting`, the
 * messages the server holds for the run.
 */
export function arrivedHere(
  mark: SendingMark,
  items: readonly ChatItem[],
  waiting: readonly { text: string }[],
): boolean {
  const { body, after = 0 } = mark;
  if (body === undefined) return false;
  if (waiting.some(({ text }) => sentBody(text) === body)) return true;
  return items.some(
    (item) =>
      isSent(item) &&
      (item.atMs ?? 0) > after &&
      sentBody((item as { text: string }).text) === body,
  );
}

/** Whether a post ended without an answer: the server may have the message all the same. */
export const answerLost = (e: unknown): boolean => e instanceof ApiError && e.status === 0;

/** The first messages this page is sending: where each one ended up, null when it did not go. */
const underWay = new Map<string, Promise<string | null>>();

/** Announces a first message this page sends; the returned function says what became of it. */
export function sendUnderWay({ sentAt }: Pick<SentDraft, "sentAt">): (id: string | null) => void {
  let ended = (_id: string | null): void => {};
  underWay.set(sentAt, new Promise((resolve) => (ended = resolve)));
  return (id) => {
    underWay.delete(sentAt);
    ended(id);
  };
}

/**
 * The new Session that has the message `mark` stands for: as this page's own send ends, or, when
 * another page sent it, as the server has it now. Null when it did not arrive, and while nobody
 * can say: the text then stays where it is.
 */
export async function whereArrived(mark: SendingMark): Promise<string | null> {
  const sending = underWay.get(mark.sentAt);
  if (sending !== undefined) return sending;
  if (mark.to === undefined) return null;
  try {
    const { session } = await api.getSession(mark.to, mark.machineId ?? null);
    const started = session.hasTrace || session.title !== undefined || session.status !== "idle";
    return started ? session.sessionId : null;
  } catch {
    return null;
  }
}
