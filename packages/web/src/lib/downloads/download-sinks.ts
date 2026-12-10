/**
 * Where a browser download's bytes go while they arrive, and how the landed file is opened again.
 *
 * - `FileSink`: a file the user picked in the save dialog (`showSaveFilePicker`), written through
 *   a `FileSystemWritableFileStream`. The bytes never sit in memory, and the browser writes them
 *   to a scratch file it moves into place only on `close()`: a cancel (`abort()`) leaves nothing
 *   behind, and a transfer that failed keeps its stream open so a retry can seek to the offset it
 *   reached and go on.
 * - `MemorySink`: where the save dialog does not exist (Firefox, Safari) or was refused. The
 *   bytes are gathered into a Blob and saved through a temporary anchor at the end. It holds the
 *   whole file in memory — the cost of a browser without the File System Access API — and keeps
 *   the Blob after saving, so the row can still open it until it is removed.
 *
 * Opening a landed file shows it in a new tab from a `blob:` URL, and a `blob:` URL belongs to
 * this page's origin. A Workspace file is whatever an Agent wrote, so only types that cannot run
 * script when shown top-level are opened (`openableType`); an HTML or SVG file is saved and
 * nothing more.
 */

/** The save dialog, where the browser has it (not in the DOM typings: it is Chromium's). */
export type SavePicker = (options: { suggestedName: string }) => Promise<FileSystemFileHandle>;

export function savePicker(): SavePicker | null {
  if (typeof window === "undefined") return null;
  const picker = (window as unknown as { showSaveFilePicker?: SavePicker }).showSaveFilePicker;
  return typeof picker === "function" ? picker.bind(window) : null;
}

export interface DownloadSink {
  /** Starts (or restarts) writing at `offset`: 0 drops whatever was written before. */
  begin(offset: number): Promise<void>;
  write(chunk: Uint8Array): Promise<void>;
  /** The last byte is in: put the file in place under `name`. */
  commit(name: string): Promise<void>;
  /** Throws away what was written; nothing is left behind. */
  discard(): Promise<void>;
  /** A URL that shows the landed file as `type`; null when it cannot be opened here. */
  openUrl(type: string): Promise<string | null>;
}

/**
 * The type to show a landed file as, when showing it cannot run script on this origin: images
 * other than SVG, PDF, audio and video as themselves, plain-text formats as plain text. Null for
 * everything else (HTML, SVG, archives, binaries).
 */
export function openableType(contentType: string | null): string | null {
  const essence = (contentType ?? "").split(";")[0]!.trim().toLowerCase();
  if (/^image\/(png|jpeg|gif|webp|avif|bmp)$/.test(essence)) return essence;
  if (essence === "application/pdf") return essence;
  if (/^(audio|video)\//.test(essence)) return essence;
  if (essence === "text/plain" || essence === "text/markdown" || essence === "application/json") {
    return "text/plain; charset=utf-8";
  }
  return null;
}

export class FileSink implements DownloadSink {
  private writable: FileSystemWritableFileStream | null = null;
  private opened: string | null = null;

  constructor(private readonly handle: FileSystemFileHandle) {}

  async begin(offset: number): Promise<void> {
    this.writable ??= await this.handle.createWritable();
    if (offset === 0) await this.writable.truncate(0);
    else await this.writable.seek(offset);
  }

  async write(chunk: Uint8Array): Promise<void> {
    await this.writable!.write(chunk as Uint8Array<ArrayBuffer>);
  }

  async commit(): Promise<void> {
    const writable = this.writable;
    this.writable = null;
    await writable?.close();
  }

  async discard(): Promise<void> {
    const writable = this.writable;
    this.writable = null;
    await writable?.abort().catch(() => undefined);
  }

  async openUrl(type: string): Promise<string | null> {
    const file = await this.handle.getFile();
    if (this.opened !== null) URL.revokeObjectURL(this.opened);
    this.opened = URL.createObjectURL(new Blob([file], { type }));
    return this.opened;
  }
}

/** Saves a finished Blob under `name` (a temporary anchor; the object URL is revoked by the caller). */
export type BlobSaver = (url: string, name: string) => void;

export const anchorSave: BlobSaver = (url, name) => {
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = name;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
};

export class MemorySink implements DownloadSink {
  private chunks: Uint8Array[] = [];
  private landed: Blob | null = null;
  private opened: string | null = null;

  constructor(private readonly save: BlobSaver = anchorSave) {}

  async begin(offset: number): Promise<void> {
    if (offset === 0) this.chunks = [];
    else {
      // Keep exactly the first `offset` bytes: a resumed answer continues from there.
      let kept = 0;
      const next: Uint8Array[] = [];
      for (const chunk of this.chunks) {
        if (kept >= offset) break;
        const take = Math.min(chunk.byteLength, offset - kept);
        next.push(take === chunk.byteLength ? chunk : chunk.subarray(0, take));
        kept += take;
      }
      this.chunks = next;
    }
    this.landed = null;
  }

  async write(chunk: Uint8Array): Promise<void> {
    this.chunks.push(chunk);
  }

  async commit(name: string): Promise<void> {
    this.landed = new Blob(this.chunks as BlobPart[]);
    this.chunks = [];
    const url = URL.createObjectURL(this.landed);
    try {
      this.save(url, name);
    } finally {
      // The anchor's navigation has taken the URL by now; the Blob itself stays for Open.
      setTimeout(() => URL.revokeObjectURL(url), 0);
    }
  }

  async discard(): Promise<void> {
    this.chunks = [];
    this.landed = null;
  }

  async openUrl(type: string): Promise<string | null> {
    if (this.landed === null) return null;
    if (this.opened !== null) URL.revokeObjectURL(this.opened);
    this.opened = URL.createObjectURL(new Blob([this.landed], { type }));
    return this.opened;
  }
}
