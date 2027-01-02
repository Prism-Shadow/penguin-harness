import { AttachmentTray } from "./attachment-tray/tray";
import type { ComposerReference } from "./workspace-tree";

/**
 * Files and pasted images stay in this window: each draft keeps its composer's tray, uploads in
 * flight included, while the draft is parked. Only the text/options of a parked draft go to disk.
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
  }
  return value;
}

export function hasDraftUploads(user: string, project: string): boolean {
  const value = uploads.get(uploadKey(user, project));
  return !!value && !value.tray.isEmpty;
}

export function forgetDraftUploads(user: string, project: string, id?: string): void {
  const key = uploadKey(user, project, id);
  uploads.get(key)?.tray.dispose();
  uploads.delete(key);
}

/** Makes them the new-chat draft's own: a conversation that cannot go on hands them over. */
export function adoptDraftUploads(user: string, project: string, given: DraftUploads): void {
  forgetDraftUploads(user, project);
  uploads.set(uploadKey(user, project), given);
}

export function parkDraftUploads(user: string, project: string, id: string): void {
  const key = uploadKey(user, project);
  const value = uploads.get(key);
  if (value) {
    uploads.set(uploadKey(user, project, id), value);
    uploads.delete(key);
  }
}

export function clearDraftUploads(): void {
  for (const value of uploads.values()) value.tray.dispose();
  uploads.clear();
}
