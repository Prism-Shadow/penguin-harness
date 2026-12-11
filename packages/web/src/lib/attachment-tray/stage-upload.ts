/**
 * One composer attachment up to the server's staging (`POST /api/me/uploads`), as raw bytes over
 * HTTP — never the API socket, whose frames are JSON and whose one connection every other call of
 * the page shares. XMLHttpRequest rather than fetch, for the upload progress the tile draws.
 *
 * At most two uploads run at once, which leaves the browser's other connections to this origin
 * for the page itself.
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

const limiter = new Limiter(2);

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
        xhr.upload.onprogress = (e) => {
          if (e.lengthComputable && e.total > 0) onProgress(e.loaded / e.total);
        };
        const onAbort = () => xhr.abort();
        signal.addEventListener("abort", onAbort, { once: true });
        const done = () => signal.removeEventListener("abort", onAbort);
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
          reject(new DOMException("aborted", "AbortError"));
        };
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
