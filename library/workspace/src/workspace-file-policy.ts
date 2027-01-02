/**
 * Shared workspace file limits and media-type lookup used by both the HTTP routes and
 * `WorkspaceFilesService`, kept free of service code and kernel decorators so routes can
 * import it without pulling the service implementation into the host bundle.
 */
import path from "node:path";

/** Upload cap (stays within the 20MB request body limit even after base64 encoding). */
export const MAX_UPLOAD_BYTES = 14 * 1024 * 1024;

const CONTENT_TYPES: Record<string, string> = {
  ".xhtml": "text/plain; charset=utf-8",
  ".xml": "text/plain; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".htm": "text/html; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".md": "text/markdown; charset=utf-8",
  ".json": "application/json",
  ".js": "text/javascript; charset=utf-8",
  ".ts": "text/plain; charset=utf-8",
  ".tsx": "text/plain; charset=utf-8",
  ".py": "text/plain; charset=utf-8",
  ".sh": "text/plain; charset=utf-8",
  ".yaml": "text/plain; charset=utf-8",
  ".yml": "text/plain; charset=utf-8",
  ".toml": "text/plain; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".csv": "text/plain; charset=utf-8",
  ".log": "text/plain; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".avif": "image/avif",
  ".bmp": "image/bmp",
  ".ico": "image/x-icon",
  ".pdf": "application/pdf",
  // Media is inert — a player never runs script — and its real type is what lets every browser
  // play it inline: under `nosniff`, a stricter player refuses `application/octet-stream`.
  ".mp4": "video/mp4",
  ".m4v": "video/mp4",
  ".webm": "video/webm",
  ".mov": "video/quicktime",
  ".ogv": "video/ogg",
  ".mp3": "audio/mpeg",
  ".wav": "audio/wav",
  ".ogg": "audio/ogg",
  ".oga": "audio/ogg",
  ".opus": "audio/ogg",
  ".m4a": "audio/mp4",
  ".aac": "audio/aac",
  ".flac": "audio/flac",
};

/** Resolves the response `Content-Type` for a file path from its extension. */
export function contentTypeForPath(filePath: string): string {
  return CONTENT_TYPES[path.extname(filePath).toLowerCase()] ?? "application/octet-stream";
}

/**
 * Whether the inline answer for `rel` streams from an open handle, by byte range, rather than
 * being read whole: a video or audio file, which a player reads a piece at a time — the start,
 * then wherever a seek lands — and which is often far past the whole-read cap. Decided by the
 * name, as the file's type is.
 */
export function streamsInline(rel: string): boolean {
  const type = contentTypeForPath(rel);
  return type.startsWith("video/") || type.startsWith("audio/");
}
