/**
 * What one message takes from the draft it was written in, named the moment it is sent. A message
 * can take a while to go (its Agent still loading, the server slow), and what is typed or attached
 * meanwhile belongs to the next one: once it is accepted, only this leaves the draft.
 */
import type { ComposerReference } from "@prismshadow/penguin-web/internal";
import {
  clearDraft,
  draftKey,
  loadDraft,
  saveDraft,
  type DraftCache,
  type DraftStorage,
} from "./draft-cache";
import { findDraftSession, removeDraftSession, saveDraftSession } from "./draft-sessions";

export interface SentDraft {
  /** The text body as it stood, unassembled: what the box is compared with afterwards. */
  text: string;
  /** The text box it was written in, where typing may go on. */
  box: HTMLTextAreaElement | null;
  /** When it was sent (ISO). */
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

/** A stored draft that starts with a sent message: the new-chat slot, or an entry in the sidebar. */
type StoredSent = { id: string | null; draft: DraftCache };

/**
 * The stored draft a sent message was written in, as it is now: its own entry when it was a parked
 * one, else the new-chat slot, or the entry that slot was parked as (`sentAt` or later) since.
 * Null when no such draft starts with the message any more: it is newer text, or gone.
 */
function storedSent(
  userId: string,
  projectId: string,
  draftId: string | undefined,
  { text: sent, sentAt }: Pick<SentDraft, "text" | "sentAt">,
  storage?: DraftStorage,
): StoredSent | null {
  const holds = (draft: DraftCache) => (draft.text ?? "").startsWith(sent);
  if (draftId === undefined) {
    const slot = loadDraft(draftKey(userId, projectId), storage);
    if (holds(slot)) return { id: null, draft: slot };
  }
  return findDraftSession(
    userId,
    projectId,
    (e) => (draftId === undefined ? e.savedAt >= sentAt : e.id === draftId) && holds(e.draft),
    storage,
  );
}

/** Where a message that was not sent can be found: New chat, a draft in the sidebar, or nowhere. */
export function whereUnsent(
  userId: string,
  projectId: string,
  draftId: string | undefined,
  sent: Pick<SentDraft, "text" | "sentAt">,
  storage?: DraftStorage,
): "new-chat" | "drafts" | null {
  const stored = storedSent(userId, projectId, draftId, sent, storage);
  return stored === null ? null : stored.id === null ? "new-chat" : "drafts";
}

/**
 * Takes a sent message out of the stored draft it was written in (storedSent). What was written
 * after it stays; an entry with nothing left goes, and the slot keeps its model alone.
 */
export function takeSentFromDraft(
  userId: string,
  projectId: string,
  draftId: string | undefined,
  sent: Pick<SentDraft, "text" | "sentAt">,
  storage?: DraftStorage,
): void {
  if (sent.text.trim() === "") return;
  const stored = storedSent(userId, projectId, draftId, sent, storage);
  if (stored === null) return;
  const { id, draft } = stored;
  const text = textAfterSend(draft.text ?? "", sent.text);
  const key = draftKey(userId, projectId);
  if (text.trim() !== "") {
    if (id === null) saveDraft(key, { ...draft, text }, storage);
    else saveDraftSession(userId, projectId, id, { ...draft, text }, storage);
  } else if (id !== null) removeDraftSession(userId, projectId, id, storage);
  else if (draft.modelRef) saveDraft(key, { modelRef: draft.modelRef }, storage);
  else clearDraft(key, storage);
}
