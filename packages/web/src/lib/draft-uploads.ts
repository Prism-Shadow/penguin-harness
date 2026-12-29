import { AttachmentTray } from "./attachment-tray/tray";
import {
  forgetAllKeptFiles,
  forgetKeptFiles,
  forgetSessionFiles,
  holdsKeptFiles,
  keepFiles,
  moveKeptFiles,
  sessionFilesDraft,
} from "./attachment-tray/kept-files";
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

const forgetting = new Set<(sessionId: string) => void>();

/** `listener` hears of each conversation that is gone, to drop what it holds of it. */
export function onSessionForgotten(listener: (sessionId: string) => void): void {
  forgetting.add(listener);
}

/** The conversation is gone, whoever deleted it: so is everything that waited in it. */
export function forgetSessionUploads(sessionId: string): void {
  void forgetSessionFiles(sessionId);
  for (const listener of forgetting) listener(sessionId);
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

/**
 * Whether files wait in New chat: in its box, or, on a page that has not opened it since it was
 * loaded, among those kept in this browser.
 */
export async function draftUploadsWait(user: string, project: string): Promise<boolean> {
  return hasDraftUploads(user, project) || (await holdsKeptFiles(uploadKey(user, project)));
}

export function forgetDraftUploads(user: string, project: string, id?: string): void {
  const key = uploadKey(user, project, id);
  forgetKeptFiles(key);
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

/** Gives a draft's tray, files and all, to the conversation `sessionId` that the draft became. */
export function passOnDraftUploads(
  user: string,
  project: string,
  id: string | undefined,
  sessionId: string,
): void {
  const key = uploadKey(user, project, id);
  const value = uploads.get(key);
  uploads.delete(key);
  if (value) keepFiles(value.tray, sessionFilesDraft(user, sessionId));
}

/** Gives `tray`, files and all, to the new-chat draft: the conversation it was in has gone. */
export function takeUpDraftUploads(user: string, project: string, tray: AttachmentTray): void {
  if (tray.isEmpty) return;
  const key = uploadKey(user, project);
  const before = uploads.get(key);
  if (before) {
    // Files alone make no draft to be parked, so those waiting there stay, beside these.
    const { images, audio, files } = before.tray.getSnapshot();
    tray.bringBack([
      ...images.map((image) => ({ ...image, size: 0, type: "", upload: null })),
      ...audio.map((clip) => ({ ...clip, upload: null })),
      ...files.map((file) => ({ ...file, upload: null })),
    ]);
    discard(before);
  }
  uploads.set(key, { ...before, tray });
  keepFiles(tray, key);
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
  forgetAllKeptFiles();
}
