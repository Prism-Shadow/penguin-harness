import { AttachmentTray } from "./attachment-tray/tray";
import {
  forgetAllKeptFiles,
  forgetKeptFiles,
  holdsKeptFiles,
  keepFiles,
  moveKeptFiles,
  sessionFilesDraft,
} from "./attachment-tray/kept-files";
import type { ComposerReference } from "./workspace-tree";

/**
 * Each draft keeps its composer's tray, uploads in flight included, while the draft is parked. The
 * files are also kept in this browser under the draft's key (attachment-tray/kept-files.ts), so
 * that they come back after a reload.
 */
export interface DraftUploads {
  tray: AttachmentTray;
  /** What the message quotes, until the page is loaded again. */
  references?: readonly ComposerReference[];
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

/** Makes them the new-chat draft's own: a conversation that cannot go on hands them over. */
export function adoptDraftUploads(user: string, project: string, given: DraftUploads): void {
  const key = uploadKey(user, project);
  forgetDraftUploads(user, project);
  uploads.set(key, given);
  // In this browser too: after a reload they are here, and not in the box they came from.
  keepFiles(given.tray, key);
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
      ...audio.map((clip) => ({ ...clip, kind: "file" as const, clip: true, upload: null })),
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
