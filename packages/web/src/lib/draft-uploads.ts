import { AttachmentTray, type TrayAudio, type TrayItem } from "./attachment-tray/tray";
import { changeKept, deleteKept, putKept, readKept } from "./attachment-tray/kept-files";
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
  /** Stops keeping its files in the browser: those there stay. */
  stop: () => void;
}

/** How long a file is kept after it was attached. */
const KEPT_MS = 30 * 24 * 60 * 60 * 1000;

const uploads = new Map<string, Held>();
const uploadKey = (user: string, project: string, id?: string) =>
  JSON.stringify([user, project, id ?? "new"]);

/** No room, or site data is blocked: a message's files last as long as the page. */
const ignored = () => {};

function installId(): string | null {
  try {
    return localStorage.getItem(INSTALL_ID_KEY);
  } catch {
    return null;
  }
}

/** An item's bytes, or its URL; null for an image nothing here can read, whose tile only says so. */
const contentOf = (item: TrayItem | TrayAudio) =>
  item.blob ?? ("src" in item ? item.src : item.url);

/** Brings back what the browser has of a message, and keeps every change from now on. */
function keep(held: Held): () => void {
  /** What the browser has, by id. */
  let stored = new Map<string, Blob | string>();
  const unsubscribe = held.tray.subscribe(() => {
    const now: typeof stored = new Map();
    const { images, files, audio } = held.tray.getSnapshot();
    for (const item of [...images, ...files, ...audio]) {
      const content = contentOf(item);
      if (content === null) continue;
      now.set(item.id, content);
      if (stored.get(item.id) === content) continue;
      const file = { id: item.id, draft: held.key, install: installId(), keptAt: Date.now(), item };
      putKept(file).catch(ignored);
    }
    const gone = [...stored.keys()].filter((id) => !now.has(id));
    if (gone.length > 0) deleteKept(gone).catch(ignored);
    stored = now;
  });
  let ended = false;
  readKept(held.key).then((kept = []) => {
    if (ended) return;
    const items = kept.map(({ item }) => item);
    for (const item of items) stored.set(item.id, contentOf(item)!);
    held.tray.bringBack(items);
  }, ignored);
  return () => {
    ended = true;
    unsubscribe();
  };
}

function hold(key: string, kept = true): DraftUploads {
  let held = uploads.get(key);
  if (!held) {
    held = { tray: new AttachmentTray(), key, stop: ignored };
    if (kept) held.stop = keep(held);
    uploads.set(key, held);
  }
  return held;
}

/** Ends the messages whose key passes `test`, and deletes their files from the browser. */
function forget(test: (key: string) => boolean): void {
  for (const held of [...uploads.values()]) if (test(held.key)) end(held);
  changeKept((file) => (test(file.draft) ? null : file)).catch(ignored);
}

function end(held: Held): void {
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
  return hold(JSON.stringify([user, "session", sessionId, ownPage]), !ownPage);
}

/** The conversation is gone, whoever deleted it: so is everything that waited in it. */
export function forgetSessionUploads(sessionId: string): void {
  forget((key) => key.includes(`,"session",${JSON.stringify(sessionId)},`));
}

export function hasDraftUploads(user: string, project: string): boolean {
  const held = uploads.get(uploadKey(user, project));
  return !!held && !held.tray.isEmpty;
}

export function forgetDraftUploads(user: string, project: string, id?: string): void {
  const gone = uploadKey(user, project, id);
  forget((key) => key === gone);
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
  changeKept((file) => (file.draft === key ? { ...file, draft: parked } : file)).catch(ignored);
}

/** Ends every tray; the account finds its files again when it signs back in. */
export function clearDraftUploads(): void {
  [...uploads.values()].forEach(end);
}

/** The person signs out: nothing they attached stays for the next one in this browser. */
export function discardDraftUploads(): void {
  forget(() => true);
}

/** Once per page: drops what is too old, or belongs to another data root at this address. */
export function sweepKeptFiles(): void {
  const oldest = Date.now() - KEPT_MS;
  changeKept((file) => (file.install !== installId() || file.keptAt < oldest ? null : file)).catch(
    ignored,
  );
}
