import { AttachmentTray } from "./attachment-tray/tray";
import { dropKept, moveKept, putKept, readKept, type KeptFile } from "./attachment-tray/kept-files";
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

function installId(): string | null {
  try {
    return localStorage.getItem(INSTALL_ID_KEY);
  } catch {
    return null;
  }
}

/** What a tray holds, as it is kept; null while a picture is being read, whose bytes come next. */
function filesOf(tray: AttachmentTray): KeptFile[] | null {
  const { images, files, audio } = tray.getSnapshot();
  if (images.some((image) => image.state === "processing")) return null;
  return [
    ...audio.map(({ name, blob, src }) => ({
      kind: "audio" as const,
      name,
      server: null,
      content: blob ?? src,
    })),
    // An image nothing here can read has neither: its tile only says so.
    ...[...images, ...files].flatMap(({ kind, name, server, blob, url }) => {
      const content = blob ?? url;
      return content === null ? [] : [{ kind, name, server, content }];
    }),
  ];
}

/** Puts kept files into a tray as if they were picked again, so they upload again. */
function bringBack(tray: AttachmentTray, kept: readonly KeptFile[]): void {
  const urls = (kind: KeptFile["kind"]) =>
    kept.flatMap(({ kind: k, name, content }) =>
      k === kind && typeof content === "string" ? [{ fileName: name, dataUrl: content }] : [],
    );
  for (const { kind, name, server, content } of kept) {
    if (typeof content === "string") continue;
    const file = new File([content], name, { type: content.type });
    // They were taken once: no limit applies again, and a picture is the copy to send already.
    const limits = {
      imageMaxCount: Infinity,
      attachmentMaxCount: Infinity,
      attachmentMaxMb: Infinity,
    };
    const intake = { server, limits, refuse: ignored, quality: "original" as const };
    if (kind === "image") tray.addImages([file], intake);
    else if (kind === "file") tray.addFiles([file], intake);
    else tray.addAudio(file, file.type as "audio/wav" | "audio/mpeg");
  }
  tray.restore({
    images: urls("image").map(({ dataUrl }) => dataUrl),
    audio: urls("audio").map(({ dataUrl }) => dataUrl),
    files: urls("file"),
  });
}

/** Brings back what the browser has of a message, and keeps every change from now on. */
function keep(held: Held): void {
  let last: KeptFile[] = [];
  let ended = false;
  const forget = held.tray.subscribe(() => {
    const files = filesOf(held.tray);
    if (files === null) return;
    if (files.length === last.length && files.every((f, i) => f.content === last[i]!.content))
      return;
    last = files;
    const { key: draft } = held;
    const kept = { draft, install: installId(), keptAt: Date.now(), files };
    const drop = () => dropKept((k) => k.draft === held.key);
    // Without room, those of before would come back in place of these; a later change is its own put.
    (files.length > 0 ? putKept(kept).catch(() => (last === files ? drop() : undefined)) : drop())
      // Site data is blocked: the files last as long as the page.
      .catch(ignored);
  });
  held.stop = () => {
    ended = true;
    forget();
  };
  readKept(held.key).then((kept) => {
    if (!kept || ended) return;
    last = kept.files;
    bringBack(held.tray, kept.files);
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

/** Once per page: drops what is too old, and what belongs to another data root at this address. */
export function sweepKeptFiles(): void {
  const oldest = Date.now() - KEPT_MS;
  dropKept(({ install, keptAt }) => install !== installId() || keptAt < oldest).catch(ignored);
}
