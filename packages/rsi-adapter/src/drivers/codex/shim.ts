/**
 * The hook shim: what the host harness runs for `Stop` / `SessionEnd`.
 *
 * It reads one bounded JSON event from stdin, writes it to `<stateDir>/spool/inbox/<event_id>.tmp`,
 * renames it into `ready/`, prints nothing and exits 0. It never opens SQLite, never touches the
 * network and never reads the transcript: the daemon owns all of that, and the shim must fit in a
 * one-to-three second hook budget. Every local failure (unreadable stdin, invalid JSON, a full
 * spool) is reported to the caller and swallowed — a hook that fails must never disturb the user's
 * turn.
 */
import { randomUUID } from "node:crypto";
import { mkdirSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";

export const DEFAULT_SHIM_MAX_STDIN_BYTES = 256 * 1024;
export const DEFAULT_SPOOL_MAX_FILES = 4096;
export const DEFAULT_SPOOL_MAX_BYTES = 64 * 1024 * 1024;

export type ShimDropReason = "empty" | "too_large" | "invalid" | "capacity" | "write_error";

export interface ShimResult {
  /** The event written to `ready/`, or null when nothing was written. */
  eventId: string | null;
  dropped: ShimDropReason | null;
  /** The handler's own message, for the caller's diagnostics only. */
  detail?: string;
}

export interface RunHookShimOptions {
  hookId: string;
  /** Written into the event so the daemon can tell whose profile this spool belongs to. */
  sourceId: string;
  stateDir: string;
  /** The hook's stdin. Consumed to the end or to the byte cap. */
  stdin: AsyncIterable<Buffer | string>;
  maxStdinBytes?: number;
  maxFiles?: number;
  maxBytes?: number;
  now?: () => Date;
  newEventId?: () => string;
}

/** The spool root for a state directory; shared with the daemon's ingest loop. */
export function spoolPaths(stateDir: string): { root: string; inbox: string; ready: string } {
  const root = path.join(stateDir, "spool");
  return { root, inbox: path.join(root, "inbox"), ready: path.join(root, "ready") };
}

/** Names in the spool; one readdir per directory, no per-file stat. */
function spoolFileCount(paths: { inbox: string; ready: string }): number {
  let files = 0;
  for (const dir of [paths.inbox, paths.ready]) {
    try {
      files += readdirSync(dir).length;
    } catch {
      // An absent directory holds nothing.
    }
  }
  return files;
}

/** Total spool bytes; only consulted once the file count could reach the byte cap. */
function spoolBytes(paths: { inbox: string; ready: string }): number {
  let bytes = 0;
  for (const dir of [paths.inbox, paths.ready]) {
    let names: string[];
    try {
      names = readdirSync(dir);
    } catch {
      continue;
    }
    for (const name of names) {
      try {
        bytes += statSync(path.join(dir, name)).size;
      } catch {
        // A file removed between readdir and stat is not part of the budget.
      }
    }
  }
  return bytes;
}

async function readBounded(
  stdin: AsyncIterable<Buffer | string>,
  maxBytes: number,
): Promise<{ text: string; overLimit: boolean }> {
  const chunks: Buffer[] = [];
  let bytes = 0;
  for await (const chunk of stdin) {
    const buf = typeof chunk === "string" ? Buffer.from(chunk, "utf8") : chunk;
    bytes += buf.length;
    if (bytes > maxBytes) return { text: "", overLimit: true };
    chunks.push(buf);
  }
  return { text: Buffer.concat(chunks).toString("utf8"), overLimit: false };
}

/**
 * Writes one event and returns what happened. Never throws for an environmental failure; the
 * returned `dropped` says which. A thrown error would be the one thing a hook must not do.
 */
export async function runHookShim(options: RunHookShimOptions): Promise<ShimResult> {
  const maxStdinBytes = options.maxStdinBytes ?? DEFAULT_SHIM_MAX_STDIN_BYTES;
  const maxFiles = options.maxFiles ?? DEFAULT_SPOOL_MAX_FILES;
  const maxBytes = options.maxBytes ?? DEFAULT_SPOOL_MAX_BYTES;
  const paths = spoolPaths(options.stateDir);

  const { text, overLimit } = await readBounded(options.stdin, maxStdinBytes);
  if (overLimit) return { eventId: null, dropped: "too_large" };
  const trimmed = text.trim();
  if (trimmed === "") return { eventId: null, dropped: "empty" };

  let payload: unknown;
  try {
    payload = JSON.parse(trimmed);
  } catch {
    return { eventId: null, dropped: "invalid", detail: "stdin is not JSON" };
  }
  if (typeof payload !== "object" || payload === null || Array.isArray(payload)) {
    return { eventId: null, dropped: "invalid", detail: "stdin is not a JSON object" };
  }

  // Every event file is at most one bounded stdin plus its small envelope, so below the count
  // where that maximum could reach the byte cap, counting names is enough.
  const files = spoolFileCount(paths);
  if (files >= maxFiles) {
    return { eventId: null, dropped: "capacity", detail: `${files} files` };
  }
  const byteCapFiles = Math.ceil(maxBytes / (maxStdinBytes + 4_096));
  if (files >= byteCapFiles) {
    const bytes = spoolBytes(paths);
    if (bytes >= maxBytes) {
      return { eventId: null, dropped: "capacity", detail: `${files} files, ${bytes} bytes` };
    }
  }

  const record = payload as Record<string, unknown>;
  const eventId = (options.newEventId ?? randomUUID)();
  const observedAt = (options.now ?? (() => new Date()))().toISOString();
  const sessionId = typeof record.session_id === "string" ? record.session_id : null;
  const transcriptPath = typeof record.transcript_path === "string" ? record.transcript_path : null;
  const event = {
    event_id: eventId,
    hook_id: options.hookId,
    source_id: options.sourceId,
    session_id: sessionId,
    observed_at: observedAt,
    transcript_path: transcriptPath,
    payload: record,
  };

  try {
    mkdirSync(paths.inbox, { recursive: true });
    mkdirSync(paths.ready, { recursive: true });
    const tmpPath = path.join(paths.inbox, `${eventId}.tmp`);
    writeFileSync(tmpPath, JSON.stringify(event), { encoding: "utf8", mode: 0o600 });
    renameSync(tmpPath, path.join(paths.ready, `${eventId}.json`));
    return { eventId, dropped: null };
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    // A half-written temp file is debris; remove it so the next run does not count it.
    try {
      rmSync(path.join(paths.inbox, `${eventId}.tmp`), { force: true });
    } catch {
      // Ignore: the capacity sweep will age it out.
    }
    return { eventId: null, dropped: "write_error", detail };
  }
}
