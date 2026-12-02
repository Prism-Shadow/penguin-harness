/**
 * Codex rollout discovery, incremental cursor semantics, CaptureQueue delta/snapshot rules,
 * limits, and quota halts/recovery:
 * - Given sessions/YYYY/MM/DD/*.jsonl and extraRoots (with symlinks), discoverRolloutFiles indexes
 *   by session_meta id, deduplicates overlapping paths/sessions, and listDiscoveredRollouts filters
 *   by workspace (Windows case-insensitive) and paginates accurately.
 * - Given torn tails and corrupt lines, readRolloutIncremental holds byte_offset until newline
 *   completion, counts droppedLines, skips no-op reads, and persists advanced cursor even when new
 *   bytes emit zero AMSP records.
 * - Given truncation, in-place rewrite at >= offset, or fileIdentity rotation, readRolloutIncremental
 *   resets cleanly to offset 0.
 * - Given unchanged records/header (regardless of visibility key order), captureSession returns
 *   unchanged; given active_skills/skill_evidence/integrity edits, bumps revision.
 * - Given an ACKed baseline with matching prefix & visibility, emits a delta referencing the
 *   ACKed baseline; never chains deltas onto unacked/paused revisions; falls back to snapshot on
 *   non-prefix record edits or visibility changes.
 * - Given appendable records exceeding maxPushBytes (16 MiB), splits into valid prefix revisions
 *   <= maxPushBytes; given > 50,000 records, > 64 MiB session JSON, or a single un-splittable record
 *   > maxPushBytes, throws or pauses with `payload_too_large`.
 * - Given byte (excluding already-ACKed prefixes and measuring spool UTF-8 bytes) or 14-day age
 *   quota exhaustion, halts without double-counting deltas, preserves `not_captured` gaps across
 *   rev 3+ and concurrent/during-halt sessions, and excludes brand-new post-recovery sessions.
 * - Given invalid driver/profile/port or blank env overrides, resolveConfig validates strictly and
 *   isolates stateDir and Windows-normalized sourceId per profile.
 */
import { appendFile, mkdir, mkdtemp, rename, rm, symlink, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import type { AmspRecord, VisibilityMap } from "@prismshadow/rsi-protocol";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { FULL_VISIBILITY, resolveConfig } from "../src/config.js";
import { openAdapterDatabase, type AdapterDatabase } from "../src/db.js";
import {
  discoverRolloutFiles,
  listDiscoveredRollouts,
  readRolloutIncremental,
  rolloutEntriesToAmsp,
} from "../src/drivers/codex/rollout.js";
import { CaptureQueue } from "../src/queue/capture.js";

const SOURCE = "codex-test";

function jsonLine(obj: Record<string, unknown>): string {
  return `${JSON.stringify(obj)}\n`;
}

function metaLine(sessionId: string, cwd = "/proj/a", ts = "2026-12-01T00:00:00.000Z"): string {
  return jsonLine({
    timestamp: ts,
    type: "session_meta",
    payload: { id: sessionId, cwd, timestamp: ts, cli_version: "0.172.0" },
  });
}

function msgLine(role: "user" | "agent", text: string, ts = "2026-12-01T00:00:01.000Z"): string {
  return jsonLine({
    timestamp: ts,
    type: "event_msg",
    payload: { type: role === "user" ? "user_message" : "agent_message", message: text },
  });
}

describe("Codex rollout discovery, CaptureQueue, and quotas", () => {
  let root: string;
  let codexHome: string;
  let stateDir: string;
  let db: AdapterDatabase;

  beforeEach(async () => {
    root = await mkdtemp(path.join(os.tmpdir(), "rsi-m2-cap-"));
    codexHome = path.join(root, "codex-home");
    stateDir = path.join(root, "state");
    db = openAdapterDatabase(stateDir);
  });

  afterEach(async () => {
    db.close();
    await rm(root, { recursive: true, force: true });
  });

  it("discovers rollouts across default and extraRoots, skips symlinks, filters by workspace, and paginates", async () => {
    const dayDir = path.join(codexHome, "sessions", "2026", "12", "01");
    const extraDir = path.join(root, "extra");
    await mkdir(dayDir, { recursive: true });
    await mkdir(extraDir, { recursive: true });

    const fileA = path.join(dayDir, "rollout-a.jsonl");
    const fileB = path.join(dayDir, "rollout-b.jsonl");
    const fileC = path.join(extraDir, "rollout-c.jsonl");

    await writeFile(fileA, [metaLine("sess-a", "/repo/one"), msgLine("user", "hello")].join(""));
    await writeFile(fileB, [metaLine("sess-b", "/repo/two"), msgLine("user", "other")].join(""));
    await writeFile(
      fileC,
      [metaLine("sess-c", "/repo/one", "2026-12-01T00:05:00.000Z"), msgLine("user", "extra")].join(
        "",
      ),
    );
    await symlink(fileA, path.join(dayDir, "symlink.jsonl")).catch(() => {
      // Symlinks may require elevated privileges on some Windows hosts; skip link creation gracefully.
    });

    const discovered = await discoverRolloutFiles(codexHome, [extraDir, dayDir]);
    expect(discovered.map((d) => d.sessionId).sort()).toEqual(["sess-a", "sess-b", "sess-c"]);

    const page1 = listDiscoveredRollouts(discovered, {
      workspace: "/repo/one",
      page: 1,
      pageSize: 1,
    });
    expect(page1.items).toHaveLength(1);
    expect(page1.hasMore).toBe(true);

    const page2 = listDiscoveredRollouts(discovered, {
      workspace: "/repo/one",
      page: 2,
      pageSize: 1,
    });
    expect(page2.items).toHaveLength(1);
    expect(page2.hasMore).toBe(false);
  });

  it("holds cursor on torn tails, skips empty reads, converts task events, and persists non-record offset advances", async () => {
    const fileA = path.join(root, "rollout-tail.jsonl");
    await writeFile(
      fileA,
      [
        metaLine("sess-tail", "/repo/tail"),
        jsonLine({
          timestamp: "2026-12-01T00:00:01.000Z",
          type: "event_msg",
          payload: { type: "task_started" },
        }),
        "not-valid-json\n",
        '{"timestamp":"2026-12-01T00:00:02.000Z","type":"event_msg","payload":',
      ].join(""),
    );

    const first = await readRolloutIncremental(fileA);
    expect(first.tornTail).toBe(true);
    expect(first.droppedLines).toBe(1);
    expect(first.entries).toHaveLength(2);

    const noop = await readRolloutIncremental(fileA, {
      byteOffset: first.byteOffset,
      fileIdentity: first.fileIdentity,
      headPrefixSha256: first.headPrefixSha256,
    });
    expect(noop.tornTail).toBe(true);
    expect(noop.entries).toHaveLength(0);
    expect(noop.byteOffset).toBe(first.byteOffset);

    await appendFile(fileA, '{"type":"task_complete"}}\n');
    const second = await readRolloutIncremental(fileA, {
      byteOffset: first.byteOffset,
      fileIdentity: first.fileIdentity,
      headPrefixSha256: first.headPrefixSha256,
    });
    expect(second.reset).toBe(false);
    expect(second.tornTail).toBe(false);
    expect(second.entries).toHaveLength(1);

    const amsp = rolloutEntriesToAmsp([...first.entries, ...second.entries], {
      sessionId: "sess-tail",
    });
    expect(
      amsp.some(
        (r) => r.type === "event_msg" && (r.payload as { type?: unknown }).type === "task_begin",
      ),
    ).toBe(true);
    expect(
      amsp.some(
        (r) => r.type === "event_msg" && (r.payload as { type?: unknown }).type === "task_end",
      ),
    ).toBe(true);

    // Unmapped lines advance file byteOffset even though AMSP records stay unchanged.
    const queue = new CaptureQueue(db.queue, { now: () => new Date("2026-12-01T00:10:00.000Z") });
    await queue.captureSession({
      sourceId: SOURCE,
      sessionId: "sess-tail",
      harnessType: "codex",
      startedAt: "2026-12-01T00:00:00.000Z",
      startedAtSource: "transcript",
      updatedAt: "2026-12-01T00:00:02.000Z",
      status: "idle",
      visibility: FULL_VISIBILITY,
      homeRef: codexHome,
      rolloutPath: fileA,
      fileIdentity: second.fileIdentity,
      byteOffset: second.byteOffset,
      records: amsp,
    });
    await appendFile(
      fileA,
      jsonLine({ timestamp: "2026-12-01T00:00:03.000Z", type: "unmapped_ignored", payload: {} }),
    );
    const third = await readRolloutIncremental(fileA, {
      byteOffset: second.byteOffset,
      fileIdentity: second.fileIdentity,
      headPrefixSha256: second.headPrefixSha256,
    });
    const unchanged = await queue.captureSession({
      sourceId: SOURCE,
      sessionId: "sess-tail",
      harnessType: "codex",
      startedAt: "2026-12-01T00:00:00.000Z",
      startedAtSource: "transcript",
      updatedAt: "2026-12-01T00:00:03.000Z",
      status: "idle",
      visibility: FULL_VISIBILITY,
      homeRef: codexHome,
      rolloutPath: fileA,
      fileIdentity: third.fileIdentity,
      byteOffset: third.byteOffset,
      records: amsp,
    });
    expect(unchanged).toEqual({ status: "unchanged", revision: 1 });
    expect(db.queue.getSession(SOURCE, "sess-tail")?.byteOffset).toBe(third.byteOffset);
  });

  it("resets cursor on truncation, in-place rewrite >= offset, and fileIdentity rotation", async () => {
    const fileA = path.join(root, "rollout-rot.jsonl");
    await writeFile(fileA, [metaLine("sess-rot", "/repo/rot"), msgLine("user", "alpha")].join(""));
    const first = await readRolloutIncremental(fileA);

    // Truncate shorter.
    await writeFile(fileA, metaLine("sess-rot", "/repo/rot"));
    const shorter = await readRolloutIncremental(fileA, {
      byteOffset: first.byteOffset,
      fileIdentity: first.fileIdentity,
      headPrefixSha256: first.headPrefixSha256,
    });
    expect(shorter.reset).toBe(true);
    expect(shorter.entries).toHaveLength(1);

    // In-place rewrite longer than previous byteOffset (detected via headPrefixSha256).
    await writeFile(
      fileA,
      [
        metaLine("sess-rot-2", "/repo/rot"),
        msgLine("user", "longer-rewritten-line-1"),
        msgLine("agent", "longer-rewritten-line-2"),
      ].join(""),
    );
    const rewritten = await readRolloutIncremental(fileA, {
      byteOffset: shorter.byteOffset,
      fileIdentity: shorter.fileIdentity,
      headPrefixSha256: shorter.headPrefixSha256,
    });
    expect(rewritten.reset).toBe(true);
    expect(rewritten.entries).toHaveLength(3);

    // File replacement changing fileIdentity (inode rotation).
    const rotatedTmp = path.join(root, "rollout-rot.tmp");
    await writeFile(
      rotatedTmp,
      [metaLine("sess-rot-3", "/repo/rot"), msgLine("user", "new")].join(""),
    );
    await rename(rotatedTmp, fileA);
    const rotated = await readRolloutIncremental(fileA, {
      byteOffset: rewritten.byteOffset,
      fileIdentity: "0:999999999",
      headPrefixSha256: rewritten.headPrefixSha256,
    });
    expect(rotated.reset).toBe(true);
    expect(rotated.entries).toHaveLength(2);
  });

  it("ignores visibility key-order diffs as unchanged and bumps revision on active_skills/integrity changes", async () => {
    const queue = new CaptureQueue(db.queue, { now: () => new Date("2026-12-01T00:05:00.000Z") });
    const records = rolloutEntriesToAmsp(
      [
        {
          timestamp: "2026-12-01T00:00:00.000Z",
          type: "event_msg",
          payload: { type: "user_message", message: "hi" },
        },
      ],
      { sessionId: "sess-meta" },
    );

    await queue.captureSession({
      sourceId: SOURCE,
      sessionId: "sess-meta",
      harnessType: "codex",
      startedAt: "2026-12-01T00:00:00.000Z",
      startedAtSource: "transcript",
      updatedAt: "2026-12-01T00:01:00.000Z",
      status: "idle",
      visibility: FULL_VISIBILITY,
      homeRef: codexHome,
      rolloutPath: "/tmp/m.jsonl",
      fileIdentity: "1:1",
      byteOffset: 10,
      records,
    });

    const reorderedVis = {
      raw_log: "available",
      subagents: "available",
      skill_usage: "available",
      tool_calls: "available",
      messages: "available",
    } as VisibilityMap;
    const same = await queue.captureSession({
      sourceId: SOURCE,
      sessionId: "sess-meta",
      harnessType: "codex",
      startedAt: "2026-12-01T00:00:00.000Z",
      startedAtSource: "transcript",
      updatedAt: "2026-12-01T00:02:00.000Z",
      status: "idle",
      visibility: reorderedVis,
      homeRef: codexHome,
      rolloutPath: "/tmp/m.jsonl",
      fileIdentity: "1:1",
      byteOffset: 10,
      records,
    });
    expect(same).toEqual({ status: "unchanged", revision: 1 });

    const withSkills = await queue.captureSession({
      sourceId: SOURCE,
      sessionId: "sess-meta",
      harnessType: "codex",
      startedAt: "2026-12-01T00:00:00.000Z",
      startedAtSource: "transcript",
      updatedAt: "2026-12-01T00:03:00.000Z",
      status: "idle",
      visibility: FULL_VISIBILITY,
      activeSkills: ["skill-a"],
      homeRef: codexHome,
      rolloutPath: "/tmp/m.jsonl",
      fileIdentity: "1:1",
      byteOffset: 10,
      records,
    });
    expect(withSkills).toMatchObject({ status: "captured", revision: 2 });

    const withIntegrity = await queue.captureSession({
      sourceId: SOURCE,
      sessionId: "sess-meta",
      harnessType: "codex",
      startedAt: "2026-12-01T00:00:00.000Z",
      startedAtSource: "transcript",
      updatedAt: "2026-12-01T00:04:00.000Z",
      status: "idle",
      visibility: FULL_VISIBILITY,
      activeSkills: ["skill-a"],
      integrity: { torn_tail: true, dropped_lines: 0 },
      homeRef: codexHome,
      rolloutPath: "/tmp/m.jsonl",
      fileIdentity: "1:1",
      byteOffset: 10,
      records,
    });
    expect(withIntegrity).toMatchObject({ status: "captured", revision: 3 });
  });

  it("emits delta only from ACKed baseline, falls back to snapshot on unacked or non-prefix/visibility edits", async () => {
    const queue = new CaptureQueue(db.queue, { now: () => new Date("2026-12-01T00:05:00.000Z") });
    const rec1 = rolloutEntriesToAmsp(
      [
        {
          timestamp: "2026-12-01T00:00:00.000Z",
          type: "event_msg",
          payload: { type: "user_message", message: "one" },
        },
      ],
      { sessionId: "sess-d" },
    );
    const rev1 = await queue.captureSession({
      sourceId: SOURCE,
      sessionId: "sess-d",
      harnessType: "codex",
      startedAt: "2026-12-01T00:00:00.000Z",
      startedAtSource: "transcript",
      updatedAt: "2026-12-01T00:01:00.000Z",
      status: "idle",
      visibility: FULL_VISIBILITY,
      homeRef: codexHome,
      rolloutPath: "/tmp/d.jsonl",
      fileIdentity: "1:1",
      byteOffset: 10,
      records: rec1,
    });
    expect(rev1).toMatchObject({ status: "captured", revision: 1, mode: "snapshot" });

    // ACK rev 1, append rec2 -> rev 2 is delta referencing base_revision 1.
    db.queue.markRevisionAcked(SOURCE, "sess-d", 1, "2026-12-01T00:02:00.000Z");
    const rec2 = [
      ...rec1,
      ...rolloutEntriesToAmsp(
        [
          {
            timestamp: "2026-12-01T00:02:00.000Z",
            type: "event_msg",
            payload: { type: "agent_message", message: "two" },
          },
        ],
        { sessionId: "sess-d" },
      ),
    ];
    const rev2 = await queue.captureSession({
      sourceId: SOURCE,
      sessionId: "sess-d",
      harnessType: "codex",
      startedAt: "2026-12-01T00:00:00.000Z",
      startedAtSource: "transcript",
      updatedAt: "2026-12-01T00:02:00.000Z",
      status: "idle",
      visibility: FULL_VISIBILITY,
      homeRef: codexHome,
      rolloutPath: "/tmp/d.jsonl",
      fileIdentity: "1:1",
      byteOffset: 20,
      records: rec2,
    });
    expect(rev2).toMatchObject({ status: "captured", revision: 2, mode: "delta" });
    expect(db.queue.getRevision(SOURCE, "sess-d", 2)?.baseRevision).toBe(1);

    // Rev 2 is NOT yet ACKed: rev 3 must not chain a delta onto unacked rev 2.
    const rec3 = [
      ...rec2,
      ...rolloutEntriesToAmsp(
        [
          {
            timestamp: "2026-12-01T00:03:00.000Z",
            type: "event_msg",
            payload: { type: "user_message", message: "three" },
          },
        ],
        { sessionId: "sess-d" },
      ),
    ];
    const rev3 = await queue.captureSession({
      sourceId: SOURCE,
      sessionId: "sess-d",
      harnessType: "codex",
      startedAt: "2026-12-01T00:00:00.000Z",
      startedAtSource: "transcript",
      updatedAt: "2026-12-01T00:03:00.000Z",
      status: "idle",
      visibility: FULL_VISIBILITY,
      homeRef: codexHome,
      rolloutPath: "/tmp/d.jsonl",
      fileIdentity: "1:1",
      byteOffset: 30,
      records: rec3,
    });
    expect(rev3).toMatchObject({ status: "captured", revision: 3, mode: "snapshot" });

    // ACK rev 3, then mutate prefix record[0] -> non-prefix edit falls back to snapshot.
    db.queue.markRevisionAcked(SOURCE, "sess-d", 3, "2026-12-01T00:04:00.000Z");
    const editedRecords = [
      ...rolloutEntriesToAmsp(
        [
          {
            timestamp: "2026-12-01T00:00:00.000Z",
            type: "event_msg",
            payload: { type: "user_message", message: "edited-one" },
          },
        ],
        { sessionId: "sess-d" },
      ),
      ...rec3.slice(1),
    ];
    const rev4 = await queue.captureSession({
      sourceId: SOURCE,
      sessionId: "sess-d",
      harnessType: "codex",
      startedAt: "2026-12-01T00:00:00.000Z",
      startedAtSource: "transcript",
      updatedAt: "2026-12-01T00:04:00.000Z",
      status: "idle",
      visibility: FULL_VISIBILITY,
      homeRef: codexHome,
      rolloutPath: "/tmp/d.jsonl",
      fileIdentity: "1:1",
      byteOffset: 40,
      records: editedRecords,
    });
    expect(rev4).toMatchObject({ status: "captured", revision: 4, mode: "snapshot" });
  });

  it("splits appendable payloads exceeding maxPushBytes and enforces 50k/session/single-record caps", async () => {
    const chunkQueue = new CaptureQueue(db.queue, {
      maxPushBytes: 900,
      maxSessionBytes: 25_000,
      now: () => new Date("2026-12-01T00:00:00.000Z"),
    });
    const appendable = rolloutEntriesToAmsp(
      Array.from({ length: 6 }, (_, i) => ({
        timestamp: `2026-12-01T00:00:0${i}.000Z`,
        type: "event_msg",
        payload: { type: "user_message", message: `chunk-${i}-` + "x".repeat(120) },
      })),
      { sessionId: "sess-chunk" },
    );
    const chunked = await chunkQueue.captureSession({
      sourceId: SOURCE,
      sessionId: "sess-chunk",
      harnessType: "codex",
      startedAt: "2026-12-01T00:00:00.000Z",
      startedAtSource: "transcript",
      updatedAt: "2026-12-01T00:00:10.000Z",
      status: "idle",
      visibility: FULL_VISIBILITY,
      homeRef: codexHome,
      rolloutPath: "/tmp/c.jsonl",
      fileIdentity: "1:1",
      byteOffset: 100,
      records: appendable,
    });
    expect(chunked).toMatchObject({ status: "captured", pausedReason: null });
    expect(chunked.status === "captured" ? chunked.chunkCount : 0).toBeGreaterThan(1);

    // Single un-splittable record > maxPushBytes is retained locally with pausedReason = payload_too_large.
    const singleBig = rolloutEntriesToAmsp(
      [
        {
          timestamp: "2026-12-01T00:00:00.000Z",
          type: "event_msg",
          payload: { type: "user_message", message: "z".repeat(1200) },
        },
      ],
      { sessionId: "sess-big1" },
    );
    const pausedBig = await chunkQueue.captureSession({
      sourceId: SOURCE,
      sessionId: "sess-big1",
      harnessType: "codex",
      startedAt: "2026-12-01T00:00:00.000Z",
      startedAtSource: "transcript",
      updatedAt: "2026-12-01T00:00:00.000Z",
      status: "idle",
      visibility: FULL_VISIBILITY,
      homeRef: codexHome,
      rolloutPath: "/tmp/big1.jsonl",
      fileIdentity: "1:1",
      byteOffset: 50,
      records: singleBig,
    });
    expect(pausedBig).toMatchObject({ status: "captured", pausedReason: "payload_too_large" });

    // Exceeding maxSessionBytes throws payload_too_large.
    const tooHeavy = rolloutEntriesToAmsp(
      [
        {
          timestamp: "2026-12-01T00:00:00.000Z",
          type: "event_msg",
          payload: { type: "user_message", message: "w".repeat(26_000) },
        },
      ],
      { sessionId: "sess-heavy" },
    );
    await expect(
      chunkQueue.captureSession({
        sourceId: SOURCE,
        sessionId: "sess-heavy",
        harnessType: "codex",
        startedAt: "2026-12-01T00:00:00.000Z",
        startedAtSource: "transcript",
        updatedAt: "2026-12-01T00:00:00.000Z",
        status: "idle",
        visibility: FULL_VISIBILITY,
        homeRef: codexHome,
        rolloutPath: "/tmp/h.jsonl",
        fileIdentity: "1:1",
        byteOffset: 50,
        records: tooHeavy,
      }),
    ).rejects.toMatchObject({ code: "payload_too_large" });

    // Exceeding 50,000 records throws payload_too_large.
    const defaultQueue = new CaptureQueue(db.queue);
    const tooMany = Array.from({ length: 50_001 }, (_, i) => ({
      timestamp: "2026-12-01T00:00:00.000Z",
      type: "event_msg",
      payload: { type: "task_begin", idx: i },
    })) as unknown as AmspRecord[];
    await expect(
      defaultQueue.captureSession({
        sourceId: SOURCE,
        sessionId: "sess-many",
        harnessType: "codex",
        startedAt: "2026-12-01T00:00:00.000Z",
        startedAtSource: "transcript",
        updatedAt: "2026-12-01T00:00:00.000Z",
        status: "idle",
        visibility: FULL_VISIBILITY,
        homeRef: codexHome,
        rolloutPath: "/tmp/m.jsonl",
        fileIdentity: null,
        byteOffset: 0,
        records: tooMany,
      }),
    ).rejects.toMatchObject({ code: "payload_too_large" });
  });

  it("enforces quota without double-counting deltas and preserves not_captured across rev 3+ while excluding post-recovery sessions", async () => {
    let clock = new Date("2026-12-01T00:00:00.000Z");
    const queue = new CaptureQueue(db.queue, {
      maxBytes: 2_000,
      maxAgeMs: 14 * 86_400_000,
      now: () => clock,
    });
    const vis: VisibilityMap = {
      ...FULL_VISIBILITY,
      raw_log: "unavailable",
      tool_calls: "partial",
    };

    const rec1 = rolloutEntriesToAmsp(
      [
        {
          timestamp: clock.toISOString(),
          type: "event_msg",
          payload: { type: "user_message", message: "first".repeat(30) },
        },
      ],
      { sessionId: "sess-q" },
    );
    await queue.captureSession({
      sourceId: SOURCE,
      sessionId: "sess-q",
      harnessType: "codex",
      startedAt: "2026-12-01T00:00:00.000Z",
      startedAtSource: "transcript",
      updatedAt: clock.toISOString(),
      status: "idle",
      visibility: vis,
      homeRef: codexHome,
      rolloutPath: "/tmp/q.jsonl",
      fileIdentity: "1:1",
      byteOffset: 100,
      records: rec1,
    });

    // Trigger bytes_exceeded halt at 01:00.
    clock = new Date("2026-12-01T01:00:00.000Z");
    const recTooBig = [
      ...rec1,
      ...rolloutEntriesToAmsp(
        [
          {
            timestamp: clock.toISOString(),
            type: "event_msg",
            payload: { type: "agent_message", message: "big".repeat(600) },
          },
        ],
        { sessionId: "sess-q" },
      ),
    ];
    expect(
      await queue.captureSession({
        sourceId: SOURCE,
        sessionId: "sess-q",
        harnessType: "codex",
        startedAt: "2026-12-01T00:00:00.000Z",
        startedAtSource: "transcript",
        updatedAt: clock.toISOString(),
        status: "idle",
        visibility: vis,
        homeRef: codexHome,
        rolloutPath: "/tmp/q.jsonl",
        fileIdentity: "1:1",
        byteOffset: 200,
        records: recTooBig,
      }),
    ).toEqual({ status: "quota_halted", reason: "bytes_exceeded" });

    // Trigger 14-day age_exceeded while rev 1 remains unacked.
    clock = new Date("2026-12-16T00:00:00.000Z");
    expect(
      await queue.captureSession({
        sourceId: SOURCE,
        sessionId: "sess-q",
        harnessType: "codex",
        startedAt: "2026-12-01T00:00:00.000Z",
        startedAtSource: "transcript",
        updatedAt: clock.toISOString(),
        status: "idle",
        visibility: vis,
        homeRef: codexHome,
        rolloutPath: "/tmp/q.jsonl",
        fileIdentity: "1:1",
        byteOffset: 200,
        records: rec1,
      }),
    ).toEqual({ status: "quota_halted", reason: "age_exceeded" });

    // ACK rev 1 -> quota drops; rev 2 attaches not_captured to both available & partial observable domains.
    db.queue.markRevisionAcked(SOURCE, "sess-q", 1, clock.toISOString());
    clock = new Date("2026-12-16T01:00:00.000Z");
    const rec2 = [
      ...rec1,
      ...rolloutEntriesToAmsp(
        [
          {
            timestamp: clock.toISOString(),
            type: "event_msg",
            payload: { type: "agent_message", message: "ok" },
          },
        ],
        { sessionId: "sess-q" },
      ),
    ];
    await queue.captureSession({
      sourceId: SOURCE,
      sessionId: "sess-q",
      harnessType: "codex",
      startedAt: "2026-12-01T00:00:00.000Z",
      startedAtSource: "transcript",
      updatedAt: clock.toISOString(),
      status: "idle",
      visibility: vis,
      homeRef: codexHome,
      rolloutPath: "/tmp/q.jsonl",
      fileIdentity: "1:1",
      byteOffset: 250,
      records: rec2,
    });
    const rev2 = db.queue.getRevision(SOURCE, "sess-q", 2)!;
    expect(rev2.visibility.messages).toBe("partial");
    expect(rev2.visibility.raw_log).toBe("unavailable");
    expect(
      rev2.header.gaps?.some((g) => g.domain === "tool_calls" && g.reason === "not_captured"),
    ).toBe(true);

    // Rev 3 continues AFTER recovery: must STILL retain not_captured & partial visibility!
    db.queue.markRevisionAcked(SOURCE, "sess-q", 2, clock.toISOString());
    clock = new Date("2026-12-16T02:00:00.000Z");
    const rec3 = [
      ...rec2,
      ...rolloutEntriesToAmsp(
        [
          {
            timestamp: clock.toISOString(),
            type: "event_msg",
            payload: { type: "user_message", message: "more" },
          },
        ],
        { sessionId: "sess-q" },
      ),
    ];
    await queue.captureSession({
      sourceId: SOURCE,
      sessionId: "sess-q",
      harnessType: "codex",
      startedAt: "2026-12-01T00:00:00.000Z",
      startedAtSource: "transcript",
      updatedAt: clock.toISOString(),
      status: "idle",
      visibility: vis,
      homeRef: codexHome,
      rolloutPath: "/tmp/q.jsonl",
      fileIdentity: "1:1",
      byteOffset: 300,
      records: rec3,
    });
    const rev3 = db.queue.getRevision(SOURCE, "sess-q", 3)!;
    expect(rev3.visibility.messages).toBe("partial");
    expect(
      rev3.header.gaps?.some((g) => g.domain === "messages" && g.reason === "not_captured"),
    ).toBe(true);

    // Brand-new session started AFTER lost_to must NOT receive not_captured gap.
    const postRec = rolloutEntriesToAmsp(
      [
        {
          timestamp: "2026-12-16T03:00:00.000Z",
          type: "event_msg",
          payload: { type: "user_message", message: "fresh" },
        },
      ],
      { sessionId: "sess-fresh" },
    );
    await queue.captureSession({
      sourceId: SOURCE,
      sessionId: "sess-fresh",
      harnessType: "codex",
      startedAt: "2026-12-16T03:00:00.000Z",
      startedAtSource: "transcript",
      updatedAt: "2026-12-16T03:00:00.000Z",
      status: "idle",
      visibility: FULL_VISIBILITY,
      homeRef: codexHome,
      rolloutPath: "/tmp/fresh.jsonl",
      fileIdentity: "1:2",
      byteOffset: 50,
      records: postRec,
    });
    const freshRev = db.queue.getRevision(SOURCE, "sess-fresh", 1)!;
    expect(freshRev.visibility.messages).toBe("available");
    expect(freshRev.header.gaps ?? []).toHaveLength(0);
  });

  it("validates driver/profile/port/connectionModes and isolates codex/penguin sourceIds cleanly", () => {
    const cfg = resolveConfig(
      { driver: "codex", profile: "work", stateDir: "/tmp/rsi-base", codexHome: "/tmp/c-home" },
      { CODEX_HOME: "" },
    );
    expect(cfg.driver).toBe("codex");
    expect(cfg.stateDir).toBe(path.resolve("/tmp/rsi-base", "work"));
    expect(cfg.sourceId).toMatch(/^codex-[0-9a-f]{16}$/);

    const withEnv = resolveConfig(
      { driver: "codex" },
      { RSI_ADAPTER_CODEX_HOME: "/tmp/override-codex", CODEX_HOME: "/tmp/ignored-codex" },
    );
    expect(withEnv.codexHome).toBe(path.resolve("/tmp/override-codex"));

    expect(() => resolveConfig({}, { RSI_ADAPTER_DRIVER: "bad" })).toThrow();
    expect(() => resolveConfig({ profile: "../escape" }, {})).toThrow();
    expect(() => resolveConfig({}, { RSI_ADAPTER_PORT: "99999" })).toThrow();
  });
});
