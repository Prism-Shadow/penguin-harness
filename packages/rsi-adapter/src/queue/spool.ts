/**
 * The daemon side of the hook channel: walk `spool/ready/`, insert each event into the durable
 * spool table exactly once, and delete the file only after the row is committed. A crash before
 * the delete leaves the file for the next pass, where `event_id` makes the re-insert a no-op.
 *
 * A file that cannot be parsed, or names another source, is removed and counted as malformed: the
 * rollout watcher is the source of truth, so losing a wake-up costs latency, not data.
 */
import { readFileSync, readdirSync, rmSync } from "node:fs";
import path from "node:path";
import type { QueueStore, SpoolEventInput } from "../queue/store.js";
import { spoolPaths } from "../drivers/codex/shim.js";

export const DEFAULT_SPOOL_MAX_FILE_BYTES = 256 * 1024;
export const DEFAULT_SPOOL_SCAN_LIMIT = 256;

export interface IngestSpoolResult {
  ingested: number;
  duplicates: number;
  malformed: number;
}

export interface IngestSpoolOptions {
  queue: QueueStore;
  sourceId: string;
  stateDir: string;
  limit?: number;
  maxFileBytes?: number;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Reads one ready file into a store input, or returns why it cannot be used. */
function parseSpoolFile(
  raw: string,
  file: string,
): { input: SpoolEventInput; sourceId?: string } | { malformed: string } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { malformed: `${file}: not JSON` };
  }
  if (!isRecord(parsed)) return { malformed: `${file}: not a JSON object` };
  const { event_id, hook_id, observed_at, payload } = parsed;
  if (typeof event_id !== "string" || event_id === "") {
    return { malformed: `${file}: missing event_id` };
  }
  if (typeof hook_id !== "string" || hook_id === "") {
    return { malformed: `${file}: missing hook_id` };
  }
  if (typeof observed_at !== "string" || Number.isNaN(Date.parse(observed_at))) {
    return { malformed: `${file}: missing observed_at` };
  }
  if (!isRecord(payload)) return { malformed: `${file}: missing payload` };
  return {
    input: {
      eventId: event_id,
      hookId: hook_id,
      sourceId: typeof parsed.source_id === "string" ? parsed.source_id : "",
      sessionId: typeof parsed.session_id === "string" ? parsed.session_id : null,
      observedAt: observed_at,
      transcriptPath: typeof parsed.transcript_path === "string" ? parsed.transcript_path : null,
      payloadJson: JSON.stringify(payload),
    },
  };
}

/** One pass over `ready/`: commit, then unlink. Returns the pass's counts. */
export function ingestSpoolFiles(options: IngestSpoolOptions): IngestSpoolResult {
  const limit = options.limit ?? DEFAULT_SPOOL_SCAN_LIMIT;
  const maxFileBytes = options.maxFileBytes ?? DEFAULT_SPOOL_MAX_FILE_BYTES;
  const ready = spoolPaths(options.stateDir).ready;
  let names: string[];
  try {
    names = readdirSync(ready)
      .filter((name) => name.endsWith(".json"))
      .sort();
  } catch {
    return { ingested: 0, duplicates: 0, malformed: 0 };
  }

  const result: IngestSpoolResult = { ingested: 0, duplicates: 0, malformed: 0 };
  for (const name of names.slice(0, limit)) {
    const file = path.join(ready, name);
    let raw: string;
    try {
      raw = readFileSync(file, "utf8");
    } catch {
      continue;
    }
    if (Buffer.byteLength(raw, "utf8") > maxFileBytes) {
      result.malformed += 1;
      removeQuietly(file);
      continue;
    }
    const parsed = parseSpoolFile(raw, name);
    if ("malformed" in parsed) {
      result.malformed += 1;
      removeQuietly(file);
      continue;
    }
    const input = { ...parsed.input, sourceId: parsed.input.sourceId || options.sourceId };
    if (input.sourceId !== options.sourceId) {
      // Another profile's event: leave it for that daemon rather than importing it here.
      continue;
    }
    const inserted = options.queue.insertSpoolEvent(input);
    if (inserted) result.ingested += 1;
    else result.duplicates += 1;
    removeQuietly(file);
  }
  return result;
}

/** Pending events, oldest observation first: what the capture loop should wake up for. */
export function pendingSpoolSessions(
  queue: QueueStore,
  sourceId: string,
  limit = DEFAULT_SPOOL_SCAN_LIMIT,
): string[] {
  const sessions = new Set<string>();
  for (const event of queue.listPendingSpoolEvents(sourceId, limit)) {
    if (event.sessionId !== null) sessions.add(event.sessionId);
  }
  return [...sessions];
}

function removeQuietly(file: string): void {
  try {
    rmSync(file, { force: true });
  } catch {
    // A file another pass already removed, or a locked handle on Windows; the next pass retries.
  }
}
