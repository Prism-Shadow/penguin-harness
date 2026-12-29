/**
 * One composer attachment up to the server's staging (`POST /api/me/uploads`), as raw bytes over
 * HTTP — never the API socket, whose frames are JSON and whose one connection every other call of
 * the page shares. XMLHttpRequest rather than fetch, for the upload progress the tile draws.
 *
 * One upload of a message runs at a time. On a slow link two at once only halve each one's share,
 * so the first image is ready later and every tile sits half done; one at a time, each finishes as
 * soon as the link allows and the rest wait their turn in order. Another message does not wait for
 * them: a large file left uploading in one conversation must not hold up the one on screen.
 *
 * A connection that stops moving without failing (a phone that changed networks under a request
 * still open) is given up after UPLOAD_STALL_MS without progress, as a lost connection, which the
 * tray retries (upload-retry.ts).
 */
import { apiFetch } from "../../api/client";
import { apiUrl } from "../server-context";
import { Limiter } from "./limiter";

export type UploadKind = "image" | "file";

/** Why a staging upload did not take. */
export class StageError extends Error {
  constructor(
    /**
     * `unsupported`: the server has no staging route (an older machine) — send the bytes inline.
     * `refused`: the server answered no, for a reason it named (`code`) — retrying will not help
     * unless the reason was transient. `network`: the request never got an answer.
     */
    readonly kind: "unsupported" | "refused" | "network",
    message: string,
    readonly code?: string,
  ) {
    super(message);
    this.name = "StageError";
  }
}

/** All messages of the window together: some of the browser's six connections stay free. */
const limiter = new Limiter(4);

/** The uploads of one message, one at a time. */
export function uploadQueue(): typeof stageUpload {
  const own = new Limiter(1);
  return (...upload) => own.run(() => stageUpload(...upload));
}

/** An upload whose bytes have not moved, nor its answer come, for this long is a lost connection. */
export const UPLOAD_STALL_MS = 30_000;

/**
 * Uploads `blob` to the staging of `server` (null: this server), reporting progress as a 0..1
 * fraction. Resolves to the id a message names it by; rejects with a StageError, or with an
 * `AbortError` DOMException when `signal` aborts.
 */
export function stageUpload(
  blob: Blob,
  meta: { kind: UploadKind; name: string; type: string },
  server: string | null,
  onProgress: (fraction: number) => void,
  signal: AbortSignal,
): Promise<{ uploadId: string }> {
  return limiter.run(
    () =>
      new Promise((resolve, reject) => {
        if (signal.aborted) {
          reject(new DOMException("aborted", "AbortError"));
          return;
        }
        const query = new URLSearchParams({
          kind: meta.kind,
          name: meta.name,
          type: meta.type || "application/octet-stream",
        });
        const xhr = new XMLHttpRequest();
        xhr.open("POST", `${apiUrl("/api/me/uploads", server)}?${query}`);
        xhr.setRequestHeader("Content-Type", "application/octet-stream");
        let stalled = false;
        let stall: ReturnType<typeof setTimeout> | undefined;
        const watch = () => {
          clearTimeout(stall);
          stall = setTimeout(() => {
            stalled = true;
            xhr.abort();
          }, UPLOAD_STALL_MS);
        };
        xhr.upload.onprogress = (e) => {
          watch();
          if (e.lengthComputable && e.total > 0) onProgress(e.loaded / e.total);
        };
        const onAbort = () => xhr.abort();
        signal.addEventListener("abort", onAbort, { once: true });
        const done = () => {
          clearTimeout(stall);
          signal.removeEventListener("abort", onAbort);
        };
        xhr.onload = () => {
          done();
          const body = parseAnswer(xhr.responseText);
          if (xhr.status === 201 && typeof body?.uploadId === "string") {
            resolve({ uploadId: body.uploadId });
            return;
          }
          // No such route, or not the server's own answer: a server from before staging existed.
          if (xhr.status === 404 && body?.error?.code !== "upload_missing") {
            reject(new StageError("unsupported", "no staging route"));
            return;
          }
          if (body?.error?.code) {
            reject(
              new StageError("refused", body.error.message ?? body.error.code, body.error.code),
            );
            return;
          }
          reject(new StageError("network", `HTTP ${xhr.status}`));
        };
        xhr.onerror = () => {
          done();
          reject(new StageError("network", "network error"));
        };
        xhr.onabort = () => {
          done();
          if (stalled) reject(new StageError("network", "upload stalled"));
          else reject(new DOMException("aborted", "AbortError"));
        };
        watch();
        xhr.send(blob);
      }),
  );
}

/** The upload route's JSON answer, or null when the body is not JSON (a proxy's error page). */
function parseAnswer(
  text: string,
): { uploadId?: string; error?: { code?: string; message?: string } } | null {
  try {
    return JSON.parse(text) as { uploadId?: string; error?: { code?: string; message?: string } };
  } catch {
    return null;
  }
}

/** Drops a staged upload the composer no longer holds. Best effort: the server sweeps what is missed. */
export function unstage(uploadId: string, server: string | null): void {
  void apiFetch(`/api/me/uploads/${encodeURIComponent(uploadId)}`, {
    method: "DELETE",
    server,
  }).catch(() => {});
}
