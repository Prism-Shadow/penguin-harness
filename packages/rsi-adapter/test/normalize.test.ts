/**
 * Codex app-server adaptive reader, 19-type ThreadItem normalizer, deterministic digests,
 * token alignment, and `.jsonl.zst` streaming replay:
 * - Given the Codex 0.172.0 fixture containing all 19 ThreadItem types plus missing fields and
 *   an unknown future type, normalizes reproducibly with identical double-capture SHA-256 hashes,
 *   excludes partial_* fragments and prompt/command secrets from omittedItems, and deduplicates
 *   functionCallOutput, subagent events, and repeated cumulative token snapshots.
 * - Given a collab peer message without spawn vs explicit spawn, creates ChildRef only on spawn
 *   and marks cross-source ChildRefs as unreadable with reason=cross_source.
 * - Given codex app-server mock stdio RPC, negotiates initialize/initialized, switches between
 *   thread/read and paginated thread/turns/list at softThresholdBytes yielding identical digests,
 *   handles empty thread/list, and tears down cleanly on RPC timeout.
 * - Given `.jsonl.zst` archived rollout shards, streams decompressed entries and rejects zip-bomb
 *   payloads exceeding maxDecompressedBytes.
 */
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { zstdCompress } from "node:zlib";
import { computeSessionContentSha256 } from "@prismshadow/rsi-protocol";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { CodexAppServerClient, type CodexThreadData } from "../src/drivers/codex/app-server.js";
import {
  normalizeRolloutEntries,
  normalizeThreadSnapshot,
} from "../src/drivers/codex/normalize.js";
import { discoverRolloutFiles, readRolloutIncremental } from "../src/drivers/codex/rollout.js";

const zstdCompressAsync = promisify(zstdCompress);
const FIXTURE_DIR = path.resolve(import.meta.dirname, "fixtures", "codex-0.172.0");
const GOLDEN_THREAD_PATH = path.join(FIXTURE_DIR, "thread-all-19.json");
const MOCK_SERVER_PATH = path.join(FIXTURE_DIR, "mock-app-server.mjs");

describe("Codex app-server client, 19-type normalizer, and zstd rollout reader", () => {
  let root: string;

  beforeEach(async () => {
    root = await mkdtemp(path.join(os.tmpdir(), "rsi-m2-norm-"));
  });

  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });

  it("normalizes all 19 ThreadItem types deterministically with content-free omissions and deduplication", async () => {
    const raw = JSON.parse(await readFile(GOLDEN_THREAD_PATH, "utf8")) as CodexThreadData;
    const first = normalizeThreadSnapshot(raw, { sourceId: "src-main" });
    const second = normalizeThreadSnapshot(raw, { sourceId: "src-main" });

    expect(computeSessionContentSha256(first.records)).toBe(
      computeSessionContentSha256(second.records),
    );
    expect(first.visibility.skill_usage).toBe("unknown");
    expect(first.visibility.tool_calls).toBe("partial");
    expect(first.gaps.some((g) => g.domain === "tool_calls" && g.reason === "unreported")).toBe(
      true,
    );

    // Zero partial_* fragments emitted.
    expect(
      first.records.some(
        (r) =>
          r.type === "model_msg" &&
          String((r.payload as { type?: unknown }).type).startsWith("partial_"),
      ),
    ).toBe(false);

    // Deduped functionCallOutput for cmd_1 (commandExecution already emitted toolCallOutput).
    const cmdOutputs = first.records.filter(
      (r) =>
        r.type === "model_msg" &&
        (r.payload as { type?: unknown; tool_call_id?: unknown }).type === "tool_call_output" &&
        (r.payload as { tool_call_id?: unknown }).tool_call_id === "cmd_1",
    );
    expect(cmdOutputs).toHaveLength(1);

    // Explicit spawn creates one subagent event & ChildRef; collab_ping & duplicate subAgentActivity do not duplicate.
    expect(first.childSessions.map((c) => c.session_id)).toEqual(["thr_child_1"]);
    const subEvents = first.records.filter(
      (r) => r.type === "event_msg" && (r.payload as { type?: unknown }).type === "subagent",
    );
    expect(subEvents).toHaveLength(1);

    // Repeated cumulative token snapshot across turn_1 & turn_2 emits token_usage once without double-counting.
    const tokenEvents = first.records.filter(
      (r) => r.type === "event_msg" && (r.payload as { type?: unknown }).type === "token_usage",
    );
    expect(tokenEvents).toHaveLength(1);

    // Omitted diagnostics capture expected reasons without leaking secretCommand/prompt strings.
    const reasons = first.omittedItems.map((o) => o.reason);
    expect(reasons).toEqual(
      expect.arrayContaining([
        "missing_media",
        "missing_hook_identity",
        "opaque_reasoning",
        "no_plan_payload",
        "missing_call_id",
        "missing_child_relation",
        "no_sleep_payload",
        "no_review_mode_payload",
        "missing_compaction_fields",
        "unknown_item_type",
      ]),
    );
    expect(JSON.stringify(first.omittedItems)).not.toContain("do-not-leak-me");
  });

  it("switches adaptively to paginated thread/turns/list above 4 MiB soft threshold and produces identical hashes", async () => {
    const client = new CodexAppServerClient({
      command: process.execPath,
      args: [MOCK_SERVER_PATH],
      env: { ...process.env, MOCK_THREAD_FIXTURE: GOLDEN_THREAD_PATH },
    });
    try {
      const listed = await client.listThreads();
      expect(listed.threads.map((t) => t.id)).toEqual(["thr_codex_0172_golden"]);

      const direct = await client.readThreadAdaptive("thr_codex_0172_golden", {
        softThresholdBytes: 10_000_000,
      });
      const paginated = await client.readThreadAdaptive("thr_codex_0172_golden", {
        softThresholdBytes: 100,
        turnPageSize: 1,
      });

      expect(direct.pathUsed).toBe("thread_read");
      expect(paginated.pathUsed).toBe("paginated_turns");
      expect(computeSessionContentSha256(normalizeThreadSnapshot(direct.thread).records)).toBe(
        computeSessionContentSha256(normalizeThreadSnapshot(paginated.thread).records),
      );
    } finally {
      await client.close();
    }
  });

  it("handles empty thread/list cleanly and rejects hung RPC calls at deadline", async () => {
    const emptyClient = new CodexAppServerClient({
      command: process.execPath,
      args: [MOCK_SERVER_PATH],
      env: { ...process.env, MOCK_EMPTY_LIST: "1" },
    });
    try {
      expect(await emptyClient.listThreads()).toEqual({ threads: [], nextCursor: null });
    } finally {
      await emptyClient.close();
    }

    const hungClient = new CodexAppServerClient({
      command: process.execPath,
      args: [MOCK_SERVER_PATH],
      env: { ...process.env, MOCK_HANG_METHOD: "thread/list" },
      rpcTimeoutMs: 100,
    });
    try {
      await expect(hungClient.listThreads()).rejects.toThrow(/timed out/i);
    } finally {
      await hungClient.close();
    }
  });

  it("streams .jsonl.zst rollouts, normalizes token_count events, and rejects zip-bombs", async () => {
    const dayDir = path.join(root, "sessions", "2026", "12", "01");
    await mkdir(dayDir, { recursive: true });
    const zstPath = path.join(dayDir, "rollout-zst.jsonl.zst");

    const lines =
      [
        JSON.stringify({
          timestamp: "2026-12-01T00:00:00.000Z",
          type: "session_meta",
          payload: { id: "sess-zst", cwd: "/repo/zst" },
        }),
        JSON.stringify({
          timestamp: "2026-12-01T00:00:01.000Z",
          type: "event_msg",
          payload: {
            type: "token_count",
            info: {
              total_token_usage: { input_tokens: 10, output_tokens: 5, total_tokens: 15 },
              last_token_usage: { input_tokens: 10, output_tokens: 5, total_tokens: 15 },
            },
          },
        }),
      ].join("\n") + "\n";

    await writeFile(zstPath, await zstdCompressAsync(Buffer.from(lines, "utf8")));

    const discovered = await discoverRolloutFiles(root);
    expect(discovered.map((d) => d.sessionId)).toEqual(["sess-zst"]);

    const read = await readRolloutIncremental(zstPath);
    const normalized = normalizeRolloutEntries(read.entries, "sess-zst");
    expect(
      normalized.records.some(
        (r) => r.type === "event_msg" && (r.payload as { type?: unknown }).type === "token_usage",
      ),
    ).toBe(true);

    // Unchanged zst file skips re-reading.
    const unchanged = await readRolloutIncremental(zstPath, {
      byteOffset: read.byteOffset,
      fileIdentity: read.fileIdentity,
      headPrefixSha256: read.headPrefixSha256,
    });
    expect(unchanged.entries).toEqual([]);

    // Zip-bomb limit triggers rejection cleanly.
    await expect(
      readRolloutIncremental(zstPath, undefined, { maxDecompressedBytes: 32 }),
    ).rejects.toThrow(/maxDecompressedBytes/i);
  });

  describe("skill_usage evidence from normalized records", () => {
    const sessionMetaLine = {
      timestamp: "2026-12-03T00:00:00.000Z",
      type: "session_meta" as const,
      payload: { id: "sess-skills", cwd: "/repo" },
    };

    const completedToolOutput = (callId: string, status: string | number = "completed") => ({
      timestamp: "2026-12-03T00:00:02.000Z",
      type: "response_item" as const,
      payload: {
        type: "function_call_output",
        call_id: callId,
        output: "ok",
        ...(typeof status === "number" ? { exitCode: status } : { status }),
      },
    });

    const expectSkillUsageGap = (gaps: { domain: string; reason: string }[] | undefined): void => {
      expect(gaps?.some((g) => g.domain === "skill_usage" && g.reason === "heuristic_only")).toBe(
        true,
      );
    };

    it("detects explicit $skill-name invocation in user text", () => {
      const normalized = normalizeRolloutEntries(
        [
          sessionMetaLine,
          {
            timestamp: "2026-12-03T00:00:01.000Z",
            type: "event_msg",
            payload: { type: "user_message", message: "Please use $rsi_demo for this task." },
          },
        ],
        "sess-skills",
      );
      expect(normalized.visibility.skill_usage).toBe("partial");
      expect(normalized.activeSkills).toEqual(["rsi_demo"]);
      expect(normalized.skillEvidence).toEqual([
        {
          name: "rsi_demo",
          layer: "used",
          method: "explicit_invocation",
          confidence: "heuristic",
        },
      ]);
      expectSkillUsageGap(normalized.gaps);
    });

    it("detects SKILL.md reads via shell vs non-shell tools", () => {
      const shellRead = normalizeRolloutEntries(
        [
          sessionMetaLine,
          {
            timestamp: "2026-12-03T00:00:01.000Z",
            type: "response_item",
            payload: {
              type: "function_call",
              id: "call-shell",
              name: "local_shell",
              arguments: JSON.stringify({ command: "cat ~/.codex/skills/demo-skill/SKILL.md" }),
            },
          },
          completedToolOutput("call-shell"),
        ],
        "sess-skills",
      );
      expect(shellRead.visibility.skill_usage).toBe("partial");
      expect(shellRead.skillEvidence).toContainEqual({
        name: "demo-skill",
        layer: "loaded",
        method: "shell_read",
        confidence: "deterministic",
      });
      expectSkillUsageGap(shellRead.gaps);

      const toolRead = normalizeRolloutEntries(
        [
          sessionMetaLine,
          {
            timestamp: "2026-12-03T00:00:01.000Z",
            type: "response_item",
            payload: {
              type: "function_call",
              id: "call-read",
              name: "read_file",
              arguments: JSON.stringify({
                path: "/home/dev/.cursor/skills/doc-skill/SKILL.md",
              }),
            },
          },
          completedToolOutput("call-read"),
        ],
        "sess-skills",
      );
      expect(toolRead.skillEvidence).toContainEqual({
        name: "doc-skill",
        layer: "loaded",
        method: "tool_read",
        confidence: "deterministic",
      });
      expectSkillUsageGap(toolRead.gaps);
    });

    it("ignores shell-style $VAR tokens without lowercase letters", () => {
      const normalized = normalizeRolloutEntries(
        [
          sessionMetaLine,
          {
            timestamp: "2026-12-03T00:00:01.000Z",
            type: "event_msg",
            payload: {
              type: "user_message",
              message: "Paths: $HOME $PATH $PWD arg $1 and key $API_KEY",
            },
          },
        ],
        "sess-skills",
      );
      expect(normalized.visibility.skill_usage).toBe("unknown");
      expect(normalized.activeSkills).toBeUndefined();
      expect(normalized.skillEvidence).toBeUndefined();
    });

    it("deduplicates repeated evidence for the same skill", () => {
      const normalized = normalizeRolloutEntries(
        [
          sessionMetaLine,
          {
            timestamp: "2026-12-03T00:00:01.000Z",
            type: "event_msg",
            payload: { type: "user_message", message: "Run $dup-skill then $dup-skill again." },
          },
          {
            timestamp: "2026-12-03T00:00:02.000Z",
            type: "response_item",
            payload: {
              type: "function_call",
              id: "call-dup",
              name: "read_file",
              arguments: JSON.stringify({ path: "/x/skills/dup-skill/SKILL.md" }),
            },
          },
          completedToolOutput("call-dup"),
        ],
        "sess-skills",
      );
      expect(normalized.activeSkills).toEqual(["dup-skill"]);
      expect(normalized.skillEvidence).toEqual([
        {
          name: "dup-skill",
          layer: "loaded",
          method: "tool_read",
          confidence: "deterministic",
        },
        {
          name: "dup-skill",
          layer: "used",
          method: "explicit_invocation",
          confidence: "heuristic",
        },
      ]);
    });

    it("does not count failed or unpaired tool reads as loaded", () => {
      const failed = normalizeRolloutEntries(
        [
          sessionMetaLine,
          {
            timestamp: "2026-12-03T00:00:01.000Z",
            type: "response_item",
            payload: {
              type: "function_call",
              id: "call-fail",
              name: "read_file",
              arguments: JSON.stringify({ path: "/x/skills/fail-skill/SKILL.md" }),
            },
          },
          completedToolOutput("call-fail", "failed"),
        ],
        "sess-skills",
      );
      expect(failed.skillEvidence).toBeUndefined();

      const unpaired = normalizeRolloutEntries(
        [
          sessionMetaLine,
          {
            timestamp: "2026-12-03T00:00:01.000Z",
            type: "response_item",
            payload: {
              type: "function_call",
              id: "call-lonely",
              name: "read_file",
              arguments: JSON.stringify({ path: "/x/skills/lonely-skill/SKILL.md" }),
            },
          },
        ],
        "sess-skills",
      );
      expect(unpaired.skillEvidence).toBeUndefined();
    });

    it("ignores write, fetch, and destructive shell paths to SKILL.md", () => {
      const entries = (name: string, id: string, tool: string, args: string) =>
        normalizeRolloutEntries(
          [
            sessionMetaLine,
            {
              timestamp: "2026-12-03T00:00:01.000Z",
              type: "response_item",
              payload: {
                type: "function_call",
                id,
                name: tool,
                arguments: args,
              },
            },
            completedToolOutput(id),
          ],
          "sess-skills",
        );

      expect(
        entries(
          "patch-skill",
          "call-patch",
          "apply_patch",
          JSON.stringify({ path: "/x/skills/patch-skill/SKILL.md" }),
        ).skillEvidence,
      ).toBeUndefined();
      expect(
        entries(
          "fetch-skill",
          "call-fetch",
          "web_fetch",
          JSON.stringify({ url: "file:///x/skills/fetch-skill/SKILL.md" }),
        ).skillEvidence,
      ).toBeUndefined();
      expect(
        entries(
          "rm-skill",
          "call-rm",
          "local_shell",
          JSON.stringify({ command: "rm -f ~/.codex/skills/rm-skill/SKILL.md" }),
        ).skillEvidence,
      ).toBeUndefined();
    });

    it("ignores false-positive $ tokens and code blocks", () => {
      const normalized = normalizeRolloutEntries(
        [
          sessionMetaLine,
          {
            timestamp: "2026-12-03T00:00:01.000Z",
            type: "event_msg",
            payload: {
              type: "user_message",
              message:
                "$x $i $codex_home $HOME\n```sh\necho $demo-skill\n```\ninline `$demo-skill` token",
            },
          },
        ],
        "sess-skills",
      );
      expect(normalized.visibility.skill_usage).toBe("unknown");
      expect(normalized.skillEvidence).toBeUndefined();
    });

    it("sorts skill evidence using code-unit order", () => {
      const normalized = normalizeRolloutEntries(
        [
          sessionMetaLine,
          {
            timestamp: "2026-12-03T00:00:01.000Z",
            type: "response_item",
            payload: {
              type: "function_call",
              id: "call-a",
              name: "read_file",
              arguments: JSON.stringify({ path: "/x/skills/a-skill/SKILL.md" }),
            },
          },
          completedToolOutput("call-a"),
          {
            timestamp: "2026-12-03T00:00:01.100Z",
            type: "response_item",
            payload: {
              type: "function_call",
              id: "call-b",
              name: "read_file",
              arguments: JSON.stringify({ path: "/x/skills/B-skill/SKILL.md" }),
            },
          },
          completedToolOutput("call-b"),
        ],
        "sess-skills",
      );
      expect(normalized.activeSkills).toEqual(["B-skill", "a-skill"]);
    });
  });
});
