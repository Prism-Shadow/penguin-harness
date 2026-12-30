import { AttachmentTray } from "./attachment-tray/tray";
import {
  dropKept,
  moveKept,
  putKept,
  readKept,
  type KeptDraft,
  type KeptFile,
} from "./attachment-tray/kept-files";
import { INSTALL_ID_KEY } from "./install-scope";

/**
 * Each unsent message keeps its composer's tray, uploads in flight included, while a draft is
 * parked or a conversation's page is hidden or closed. The files are also kept in this browser
 * under the message's key (attachment-tray/kept-files.ts), so that they come back after a reload.
 */
export interface DraftUploads {
  tray: AttachmentTray;
}

interface Held extends DraftUploads {
  key: string;
  /** The conversation the message is written in; none for a draft. */
  sessionId?: string | undefined;
  /** Stops keeping its files in the browser: those there stay. */
  stop: () => void;
}

/** How long a message's files are kept after they last changed. */
const KEPT_MS = 30 * 24 * 60 * 60 * 1000;

const uploads = new Map<string, Held>();
const uploadKey = (user: string, project: string, id?: string) =>
  JSON.stringify([user, project, id ?? "new"]);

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

/** Deletes files. A reload right after a send cuts that off: the next page finishes it. */
function dropFiles(ids: readonly string[], drafts: (kept: KeptDraft) => boolean = () => false) {
  goneFiles((before) => [...before, ...ids]);
  dropKept(drafts, ids)
    .catch(ignored)
    .finally(() => goneFiles((left) => left.filter((id) => !ids.includes(id))));
}

function installId(): string | null {
  try {
    return localStorage.getItem(INSTALL_ID_KEY);
  } catch {
    return null;
  }
}

/** What a tray holds, as it is kept. */
function filesOf(tray: AttachmentTray): KeptFile[] {
  const { images, files, audio } = tray.getSnapshot();
  return [
    ...audio.map(({ id, name, blob, src }) => ({
      id,
      kind: "audio" as const,
      name,
      server: null,
      content: blob ?? src,
    })),
    // An image nothing here can read has neither: its tile only says so.
    ...[...images, ...files].flatMap(({ id, kind, name, server, blob, url, quality }) => {
      const content = blob ?? url;
      return content === null ? [] : [{ id, kind, name, server, content, quality }];
    }),
  ];
}

/** Puts kept files into a tray as if they were picked again, so they upload again. */
function bringBack(tray: AttachmentTray, kept: readonly KeptFile[]): void {
  const ids: string[] = [];
  const urls = (kind: KeptFile["kind"]) =>
    kept.flatMap(({ id, kind: k, name, content }) => {
      if (k !== kind || typeof content !== "string") return [];
      ids.push(id);
      return [{ fileName: name, dataUrl: content }];
    });
  for (const { id, kind, name, server, content, quality = "original" } of kept) {
    if (typeof content === "string") continue;
    const file = new File([content], name, { type: content.type });
    // They were taken once: no limit applies again, and most pictures are the copy to send already.
    const limits = {
      imageMaxCount: Infinity,
      attachmentMaxCount: Infinity,
      attachmentMaxMb: Infinity,
    };
    const intake = { server, limits, refuse: ignored, quality, id };
    if (kind === "image") tray.addImages([file], intake);
    else if (kind === "file") tray.addFiles([file], intake);
    else tray.addAudio(file, file.type as "audio/wav" | "audio/mpeg", id);
  }
  const images = urls("image").map(({ dataUrl }) => dataUrl);
  const files = urls("file");
  const audio = urls("audio").map(({ dataUrl }) => dataUrl);
  tray.restore({ images, files, audio }, () => ids.shift()!);
}

/** Brings back what the browser has of a message, and keeps every change from now on. */
function keep(held: Held): void {
  const last = new Map<string, KeptFile["quality"]>();
  let returning = false;
  let ended = false;
  const forget = held.tray.subscribe(() => {
    const files = filesOf(held.tray);
    const gone = [...last.keys()].filter((id) => !files.some((f) => f.id === id));
    // Each write copies the message's files again: prepared pictures are written once all are.
    const preparing = files.some(({ quality }) => quality);
    const changed = files.filter(({ id }) => !last.has(id) || (!preparing && last.get(id)));
    for (const id of gone) last.delete(id);
    for (const { id, quality } of changed) last.set(id, quality);
    if (gone.length > 0) dropFiles(gone);
    if (changed.length === 0 || returning) return;
    putKept({ draft: held.key, install: installId(), keptAt: Date.now(), files: changed })
      // No room, or site data is blocked: these last as long as the page.
      .catch(ignored);
  });
  held.stop = () => {
    ended = true;
    forget();
  };
  readKept(held.key).then((kept) => {
    if (!kept || ended) return;
    returning = true;
    bringBack(held.tray, kept.files);
    returning = false;
    for (const { id, quality } of kept.files) last.set(id, quality);
  }, ignored);
}

function hold(key: string, kept = true, sessionId?: string): DraftUploads {
  let held = uploads.get(key);
  if (!held) {
    held = { tray: new AttachmentTray(), key, sessionId, stop: ignored };
    uploads.set(key, held);
    if (kept) keep(held);
  }
  return held;
}

function discard(held: Held): void {
  held.stop();
  held.tray.dispose();
  uploads.delete(held.key);
}

export function draftUploads(user: string, project: string, id?: string): DraftUploads {
  return hold(uploadKey(user, project, id));
}

/**
 * What waits with a conversation's unsent text. A page that keeps a text of its own, beside the
 * conversation's (`isolatedDraft`), keeps its files under its own id too, and like that text only
 * until a reload.
 */
export function sessionUploads(user: string, sessionId: string, ownPage?: string): DraftUploads {
  const key = JSON.stringify([user, "session", sessionId, ...(ownPage ? [ownPage] : [])]);
  return hold(key, !ownPage, sessionId);
}

/** The conversation is gone, whoever deleted it: so is everything that waited in it. */
export function forgetSessionUploads(sessionId: string): void {
  for (const held of [...uploads.values()]) if (held.sessionId === sessionId) discard(held);
  const ofSession = `,"session",${JSON.stringify(sessionId)}]`;
  dropKept(({ draft }) => draft.endsWith(ofSession)).catch(ignored);
}

export function hasDraftUploads(user: string, project: string): boolean {
  const held = uploads.get(uploadKey(user, project));
  return !!held && !held.tray.isEmpty;
}

export function forgetDraftUploads(user: string, project: string, id?: string): void {
  const key = uploadKey(user, project, id);
  const held = uploads.get(key);
  if (held) discard(held);
  dropKept(({ draft }) => draft === key).catch(ignored);
}

export function parkDraftUploads(user: string, project: string, id: string): void {
  const key = uploadKey(user, project);
  const parked = uploadKey(user, project, id);
  const held = uploads.get(key);
  if (held) {
    held.key = parked;
    uploads.set(parked, held);
    uploads.delete(key);
  }
  moveKept(key, parked).catch(ignored);
}

/** Ends every tray; the account finds its files again when it signs back in. */
export function clearDraftUploads(): void {
  [...uploads.values()].forEach(discard);
}

/** The person signs out: nothing they attached stays for the next one in this browser. */
export function discardDraftUploads(): void {
  clearDraftUploads();
  dropKept(() => true).catch(ignored);
}

/**
 * Once per page, before any message is opened: drops what is too old, what belongs to another data
 * root at this address, and what a page of before had no time to delete.
 */
export function sweepKeptFiles(): void {
  const oldest = Date.now() - KEPT_MS;
  dropFiles(goneFiles(), ({ install, keptAt }) => install !== installId() || keptAt < oldest);
}
