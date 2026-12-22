import { AttachmentTray } from "./attachment-tray/tray";

/**
 * Files and pasted images stay in this window: each draft keeps its composer's tray, uploads in
 * flight included, while the draft is parked. Only the text/options of a parked draft go to disk.
 */
export interface DraftUploads {
  tray: AttachmentTray;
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

export function parkDraftUploads(user: string, project: string, id: string): void {
  const key = uploadKey(user, project);
  const value = uploads.get(key);
  if (value) {
    uploads.set(uploadKey(user, project, id), value);
    uploads.delete(key);
  }
}

/** Takes a draft's tray out of the store, untouched, for the conversation the draft became. */
export function releaseDraftUploads(user: string, project: string, id?: string): void {
  uploads.delete(uploadKey(user, project, id));
}

export function clearDraftUploads(): void {
  for (const value of uploads.values()) value.tray.dispose();
  uploads.clear();
}
