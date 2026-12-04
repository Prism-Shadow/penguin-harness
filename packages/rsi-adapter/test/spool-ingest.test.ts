/**
 * The spool ingest pass.
 *
 * - Given ready files, it commits one row per event and unlinks each file afterwards.
 * - Given a repeated event_id (a crash after the delete, or a host retrying a hook), the second
 *   pass counts a duplicate and still removes the file.
 * - Given malformed or oversized files, it removes them and counts them; a file for another
 *   source is left for that daemon.
 * - Pending sessions are the distinct session ids of unconsumed events.
 */
import { mkdir, mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { openAdapterDatabase, type AdapterDatabase } from "../src/db.js";
import { spoolPaths } from "../src/drivers/codex/shim.js";
import { ingestSpoolFiles, pendingSpoolSessions } from "../src/queue/spool.js";

const SOURCE = "src-1";

function readyEvent(overrides: Record<string, unknown> = {}): string {
  return JSON.stringify({
    event_id: "evt-1",
    hook_id: "stop",
    session_id: "sess-1",
    observed_at: "2026-12-02T10:00:00.000Z",
    transcript_path: "/home/dev/.codex/sessions/rollout-x.jsonl",
    payload: { hook_event_name: "Stop" },
    ...overrides,
  });
}

describe("spool ingest", () => {
  let stateDir: string;
  let db: AdapterDatabase;
  let ready: string;

  beforeEach(async () => {
    stateDir = await mkdtemp(path.join(os.tmpdir(), "rsi-spool-"));
    db = openAdapterDatabase(stateDir);
    ready = spoolPaths(stateDir).ready;
    await mkdir(ready, { recursive: true });
  });

  afterEach(async () => {
    db.close();
    await rm(stateDir, { recursive: true, force: true });
  });

  it("commits each ready file and unlinks it", async () => {
    await writeFile(path.join(ready, "a.json"), readyEvent({ event_id: "evt-a" }));
    await writeFile(
      path.join(ready, "b.json"),
      readyEvent({ event_id: "evt-b", session_id: "sess-2" }),
    );
    const result = ingestSpoolFiles({ queue: db.queue, sourceId: SOURCE, stateDir });
    expect(result).toEqual({ ingested: 2, duplicates: 0, malformed: 0 });
    expect(await readdir(ready)).toEqual([]);
    expect(db.queue.listPendingSpoolEvents(SOURCE, 10).map((e) => e.eventId)).toEqual([
      "evt-a",
      "evt-b",
    ]);
    expect(pendingSpoolSessions(db.queue, SOURCE)).toEqual(["sess-1", "sess-2"]);
  });

  it("treats a repeated event_id as a duplicate and still removes the file", async () => {
    await writeFile(path.join(ready, "a.json"), readyEvent({ event_id: "evt-a" }));
    ingestSpoolFiles({ queue: db.queue, sourceId: SOURCE, stateDir });
    await writeFile(path.join(ready, "a-again.json"), readyEvent({ event_id: "evt-a" }));
    const result = ingestSpoolFiles({ queue: db.queue, sourceId: SOURCE, stateDir });
    expect(result).toEqual({ ingested: 0, duplicates: 1, malformed: 0 });
    expect(await readdir(ready)).toEqual([]);
    expect(db.queue.listPendingSpoolEvents(SOURCE, 10)).toHaveLength(1);
  });

  it("removes malformed and oversized files without failing the pass", async () => {
    await writeFile(path.join(ready, "not-json.json"), "nope");
    await writeFile(path.join(ready, "no-id.json"), JSON.stringify({ hook_id: "stop" }));
    await writeFile(path.join(ready, "big.json"), readyEvent({ event_id: "evt-big" }));
    const result = ingestSpoolFiles({
      queue: db.queue,
      sourceId: SOURCE,
      stateDir,
      maxFileBytes: 100,
    });
    expect(result).toMatchObject({ ingested: 0, duplicates: 0, malformed: 3 });
    expect(await readdir(ready)).toEqual([]);
  });

  it("leaves another source's file for its own daemon", async () => {
    await writeFile(
      path.join(ready, "other.json"),
      readyEvent({ event_id: "evt-other", source_id: "src-2" }),
    );
    const result = ingestSpoolFiles({ queue: db.queue, sourceId: SOURCE, stateDir });
    expect(result).toEqual({ ingested: 0, duplicates: 0, malformed: 0 });
    expect(await readdir(ready)).toEqual(["other.json"]);
  });

  it("is a no-op when the ready directory does not exist", () => {
    const emptyState = path.join(stateDir, "empty");
    expect(ingestSpoolFiles({ queue: db.queue, sourceId: SOURCE, stateDir: emptyState })).toEqual({
      ingested: 0,
      duplicates: 0,
      malformed: 0,
    });
  });
});
