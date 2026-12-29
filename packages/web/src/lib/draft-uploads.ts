import { AttachmentTray } from "./attachment-tray/tray";
import { forgetKeptFiles, keepFiles, moveKeptFiles } from "./attachment-tray/kept-files";
import type { ComposerReference } from "./workspace-tree";

/**
 * Each unsent message keeps its composer's tray, uploads in flight included, while a draft is
 * parked or a conversation's page is hidden or closed. The files are also kept in this browser
 * under the message's key (attachment-tray/kept-files.ts), so that they come back after a reload.
 */
export interface DraftUploads {
  tray: AttachmentTray;
  /** What the message quotes, until the page is loaded again. */
  references?: readonly ComposerReference[];
  /** The conversation the message is written in; none for a draft. */
  sessionId?: string;
}

const uploads = new Map<string, DraftUploads>();
const uploadKey = (user: string, project: string, id?: string) =>
  JSON.stringify([user, project, id ?? "new"]);

export function draftUploads(user: string, project: string, id?: string): DraftUploads {
  const key = uploadKey(user, project, id);
  let value = uploads.get(key);
  if (!value) {
    value = { tray: new AttachmentTray() };
    uploads.set(key, value);
    keepFiles(value.tray, key);
  }
  return value;
}

/**
 * What waits with a conversation's unsent text. A page that keeps a text of its own, beside the
 * conversation's (`isolatedDraft`), keeps its files under its own id too, and like
 * that text only until a reload.
 */
export function sessionUploads(user: string, sessionId: string, ownPage?: string): DraftUploads {
  const key = JSON.stringify([user, "session", sessionId, ...(ownPage ? [ownPage] : [])]);
  let value = uploads.get(key);
  if (!value) {
    value = { tray: new AttachmentTray(), sessionId };
    uploads.set(key, value);
    if (!ownPage) keepFiles(value.tray, key);
  }
  return value;
}

/** The conversation is gone, whoever deleted it: so is everything that waited in it. */
export function forgetSessionUploads(sessionId: string): void {
  const ofSession = `,"session",${JSON.stringify(sessionId)}]`;
  forgetKeptFiles((key) => key.endsWith(ofSession));
  for (const [key, value] of uploads) {
    if (value.sessionId !== sessionId) continue;
    discard(value);
    uploads.delete(key);
  }
}

export function hasDraftUploads(user: string, project: string): boolean {
  const value = uploads.get(uploadKey(user, project));
  return !!value && !value.tray.isEmpty;
}

export function forgetDraftUploads(user: string, project: string, id?: string): void {
  const key = uploadKey(user, project, id);
  forgetKeptFiles((kept) => kept === key);
  discard(uploads.get(key));
  uploads.delete(key);
}

/**
 * Makes them the new-chat draft's own, in this browser too: a conversation that cannot go on hands
 * them over. What it goes on with is kept in their place.
 */
export function adoptDraftUploads(user: string, project: string, given: DraftUploads): void {
  const key = uploadKey(user, project);
  const from = given.tray.keep?.draft;
  forgetDraftUploads(user, project);
  uploads.set(key, given);
  keepFiles(given.tray, key);
  const left = from === undefined ? undefined : uploads.get(from);
  if (from !== undefined && left !== undefined) keepFiles(left.tray, from);
}

export function parkDraftUploads(user: string, project: string, id: string): void {
  const key = uploadKey(user, project);
  const parked = uploadKey(user, project, id);
  const value = uploads.get(key);
  if (value) {
    uploads.set(parked, value);
    uploads.delete(key);
    keepFiles(value.tray, parked);
  } else moveKeptFiles(key, parked);
}

function discard(value: DraftUploads | undefined): void {
  value?.tray.keepIn(null);
  value?.tray.dispose();
}

/** Drops the trays of an ended session; the account finds its files again when it signs back in. */
export function clearDraftUploads(): void {
  for (const value of uploads.values()) value.tray.dispose();
  uploads.clear();
}

/** The person signs out: nothing they attached stays for the next one in this browser. */
export function discardDraftUploads(): void {
  uploads.forEach(discard);
  uploads.clear();
  forgetKeptFiles(() => true);
}
