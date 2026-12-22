import { AttachmentTray } from "./attachment-tray/tray";

/**
 * Files and pasted images stay in this window: each unsent message keeps its composer's tray,
 * uploads in flight included, while a draft is parked or a conversation's page is hidden or
 * closed. Only the text/options go to disk.
 */
export interface DraftUploads {
  tray: AttachmentTray;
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
  }
  return value;
}

/**
 * What waits with a conversation's unsent text. A page that keeps a text of its own, beside the
 * conversation's (`isolatedDraft`), keeps its files under its own id too.
 */
export function sessionUploads(user: string, sessionId: string, ownPage?: string): DraftUploads {
  const key = JSON.stringify([user, "session", sessionId, ...(ownPage ? [ownPage] : [])]);
  let value = uploads.get(key);
  if (!value) {
    value = { tray: new AttachmentTray(), sessionId };
    uploads.set(key, value);
  }
  return value;
}

/** The conversation is gone, whoever deleted it: so is everything that waited in it. */
export function forgetSessionUploads(sessionId: string): void {
  for (const [key, value] of uploads) {
    if (value.sessionId !== sessionId) continue;
    value.tray.dispose();
    uploads.delete(key);
  }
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

export function clearDraftUploads(): void {
  for (const value of uploads.values()) value.tray.dispose();
  uploads.clear();
}
