import { AttachmentTray, type TrayKeep } from "./attachment-tray/tray";
import {
  dropKept,
  moveKept,
  putKept,
  readKept,
  type KeptDraft,
  type KeptFile,
} from "./attachment-tray/kept-files";
import { INSTALL_ID_KEY } from "./install-scope";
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

/** How long a message's files are kept after they last changed. */
const KEPT_MS = 30 * 24 * 60 * 60 * 1000;

/** Where site data is blocked, a message's files last as long as the page. */
const ignored = () => {};

/** Files that left their message, until the browser has deleted them. */
const GONE_KEY = "penguin.goneFiles";
function goneFiles(change = (ids: string[]) => ids): string[] {
  try {
    const ids = change(JSON.parse(localStorage.getItem(GONE_KEY) ?? "[]") as string[]);
    localStorage.setItem(GONE_KEY, JSON.stringify(ids));
    return ids;
  } catch {
    return [];
  }
}

function installId(): string | null {
  try {
    return localStorage.getItem(INSTALL_ID_KEY);
  } catch {
    return null;
  }
}

/** Reads and writes of kept files under way; none of them rejects. */
const busy = new Set<Promise<unknown>>();

function track(work: Promise<unknown>): void {
  const done: Promise<unknown> = work.catch(ignored).finally(() => busy.delete(done));
  busy.add(done);
}

/** Deletes files. A reload right after a send cuts that off: the next page finishes it. */
function dropFiles(ids: readonly string[], drafts: (kept: KeptDraft) => boolean = () => false) {
  goneFiles((before) => [...before, ...ids]);
  const dropped = dropKept((kept, { id }) => drafts(kept) || ids.includes(id));
  track(
    dropped
      .catch(ignored)
      .finally(() => goneFiles((left) => left.filter((id) => !ids.includes(id)))),
  );
}

/** Once what is attached by now is kept, and what the open drafts had is back. */
export async function filesSettled(): Promise<void> {
  await Promise.all(busy);
}

/** What a tray holds, as it is kept. */
function filesOf(tray: AttachmentTray): KeptFile[] {
  const { images, files, audio } = tray.getSnapshot();
  // A picture that nothing here can read has neither.
  return [...audio, ...images, ...files].flatMap((item) => {
    const { id, kind, name, server, blob, url, quality } = item;
    const content = blob ?? url;
    return content === null ? [] : [{ id, kind, name, server, content, quality }];
  });
}

/** A tray's draft in this browser, and which files it has there: with a quality, as they were picked. */
class Keep implements TrayKeep {
  reading = true;
  readonly last = new Map<string, KeptFile["quality"]>();

  constructor(
    readonly draft: string,
    private readonly tray: AttachmentTray,
  ) {}

  changed(): void {
    const { draft, last } = this;
    const files = filesOf(this.tray);
    const gone = [...last.keys()].filter((id) => !files.some((file) => file.id === id));
    // Each write copies the message's files again: prepared pictures are written once all are.
    const preparing = files.some(({ quality }) => quality);
    const changed = files.filter(({ id }) => !last.has(id) || (!preparing && last.get(id)));
    for (const id of gone) last.delete(id);
    for (const { id, quality } of changed) last.set(id, quality);
    if (gone.length > 0) dropFiles(gone);
    // Without room, or where site data is blocked, these last as long as the page.
    if (changed.length > 0)
      track(putKept({ draft, install: installId(), keptAt: Date.now(), files: changed }));
  }
}

/**
 * Keeps what `tray` holds under `draft` in this browser from now on, and brings back what the draft
 * had. A tray that was kept under another draft (one that was parked, or became a conversation)
 * takes its files along.
 */
export function keepFiles(tray: AttachmentTray, draft: string): void {
  const before = tray.keep as Keep | null;
  if (before?.draft === draft) return;
  const keep = new Keep(draft, tray);
  const moved = new Set(tray.ids);
  // IndexedDB does these in the order they are asked for.
  if (before?.reading) track(moveKept(before.draft, draft));
  track(
    readKept(draft).then((kept) => {
      keep.reading = false;
      if (!kept || kept.install !== installId() || tray.keep !== keep) return;
      const here = new Set(tray.ids);
      // One without an id was kept by no build that anyone has.
      const back = kept.files.filter(({ id }) => id && !here.has(id));
      for (const { id, quality } of back) keep.last.set(id, quality);
      tray.bringBack(back);
    }),
  );
  tray.keepIn(keep);
  if (before && !before.reading)
    track(dropKept((kept, { id }) => kept.draft === before.draft && moved.has(id)));
}

/** Drops a draft that was sent, discarded, or whose conversation was deleted. */
export function forgetKeptFiles(draft: string): void {
  track(dropKept((kept) => kept.draft === draft));
}

/** Drops what went with a message, whichever composer still names it. */
export function forgetSentFiles(ids: readonly string[]): void {
  if (ids.length > 0) dropFiles(ids);
}

/** Drops what the composer of a deleted conversation had, whoever wrote there. */
export async function forgetSessionFiles(sessionId: string): Promise<void> {
  const ofSession = `,"session",${JSON.stringify(sessionId)}]`;
  await dropKept(({ draft }) => draft.endsWith(ofSession)).catch(ignored);
}

/**
 * Once per page, before any message is opened: drops what is too old, what belongs to another data
 * root at this address, and what a page of before had no time to delete.
 */
export function sweepKeptFiles(): void {
  const oldest = Date.now() - KEPT_MS;
  dropFiles(goneFiles(), ({ install, keptAt }) => install !== installId() || keptAt < oldest);
}

/** The draft of a conversation's composer, as its files are kept under. */
export const sessionFilesDraft = (userId: string, sessionId: string): string =>
  JSON.stringify([userId, "session", sessionId]);

/** The same files on the page that a deleted conversation leaves, which `forgetSessionFiles` spares. */
export const leftFilesDraft = (userId: string, sessionId: string): string =>
  JSON.stringify([userId, "left", sessionId]);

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
  if (hasDraftUploads(user, project)) return true;
  const kept = await readKept(uploadKey(user, project)).catch(ignored);
  return !!kept && kept.install === installId();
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
  } else track(moveKept(key, parked));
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
    tray.bringBack(filesOf(before.tray));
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
  track(dropKept(() => true));
}
