/**
 * The native Penguin Adapter on the wire: this server answering `/api/rsi/v1` for its own
 * Sessions and Skills, real Hono app, real Trace shards and Skill directories on a temp root.
 *
 * Scenarios:
 * - Given control, ingest and under-scoped tokens, `GET /info` answers only the first.
 * - Given Sessions with Trace shards, `traces.list` pages them by `source_updated_at` newest
 *   first, then `session_id`, with no cursor; a bound source cannot name another Agent.
 * - Given a Session, `traces.pull` returns a native snapshot of its shards in shard and line
 *   order without streaming fragments, digests that are the PRFC-0028 ones, a `raw_path` only
 *   when asked for and visible, and omitted domains with gaps; the snapshot imports in-process
 *   and pushes over `traces.push` as the very same revision.
 * - Given installed Skills, `skills.pull` bundles them byte for byte and skips staging folders.
 * - Given a VerificationProof, `skills.push` writes exact bytes under a backup, refuses a
 *   tampered proof or a stale base without touching the disk, answers a replay the same, and
 *   treats `dry_run` as a preview; a read-only source refuses.
 * - Given a backup, `skills.rollback` restores (or removes) what the push replaced, refuses to
 *   overwrite a later edit, replays idempotently, and retires the earlier `request_id`s.
 */
import fs from "node:fs/promises";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  assistantText,
  partialText,
  requestBegin,
  requestEnd,
  sessionMeta,
  skillsDir,
  userText,
} from "@prismshadow/penguin-core";
import type { AmspRecord } from "@prismshadow/penguin-core";
import {
  computeEvaluationId,
  computeProofSha256,
  computeSessionContentSha256,
  computeSessionMetadataSha256,
  computeSkillBundleSha256,
  validateAndDecodeSkillBundle,
} from "@prismshadow/rsi-protocol";
import type {
  HarnessInfo,
  RsiErrorEnvelope,
  SessionSnapshot,
  SkillBundle,
  SkillsPullResponse,
  SkillsPushResponse,
  SkillsRollbackResponse,
  TracesListResponse,
  TracesPullResponse,
  VerificationProof,
  VisibilityMap,
} from "@prismshadow/rsi-protocol";
import type { RsiStore } from "@prismshadow/penguin-library-rsi";
import { apiClient, createTestApp, loginAdmin, writeTraceFile } from "./helpers.js";
import type { TestApp } from "./helpers.js";

const PREFIX = "/api/rsi/v1";
const PROJECT = "native_main";
const OTHER_PROJECT = "native_other";
const AGENT = "default_agent";
const SOURCE = "penguin-local";
const ADMIN = `/api/projects/${PROJECT}/rsi`;

const AVAILABLE: VisibilityMap = {
  messages: "available",
  tool_calls: "available",
  skill_usage: "available",
  subagents: "available",
  raw_log: "available",
};
const OFFERED = {
  traces: { list: true, pull: true, push: true, source_replay: false },
  skills: {
    pull: true,
    push: true,
    rollback: true,
    needs_manual_approval: false,
    scopes: [],
    writable: true,
  },
  hooks: { install: false, events: [] },
  eval: { run: false },
};
const NOT_OFFERED = {
  traces: { list: false, pull: false, push: true, source_replay: false },
  skills: {
    pull: false,
    push: false,
    rollback: false,
    needs_manual_approval: false,
    scopes: [],
    writable: false,
  },
  hooks: { install: false, events: [] },
  eval: { run: false },
};
const READ_ONLY = { ...OFFERED, skills: { ...OFFERED.skills, writable: false } };

const SESSION_A = "session-2026-11-26-10-00-00-aaaa0001";
const SESSION_B = "session-2026-11-26-10-00-00-bbbb0002";
const SESSION_C = "session-2026-11-26-10-00-00-cccc0003";
const SESSION_BIG = "session-2026-11-26-10-00-00-dddd0004";
const SESSION_FOREIGN = "session-2026-11-26-10-00-00-eeee0005";

const metaOf = (sessionId: string) =>
  sessionMeta({
    session_id: sessionId,
    model_id: "test-model",
    provider: "custom",
    model_context_window: 1000,
    system_prompt: "be useful",
    agent_state: "/tmp/agent-state",
    workspace: "/tmp/w",
    source: "user",
  });

const toolCallRecord = (): AmspRecord =>
  ({
    timestamp: "2026-11-26T10:00:03.000Z",
    type: "model_msg",
    payload: { type: "tool_call", role: "assistant", name: "shell", arguments: "{}" },
  }) as unknown as AmspRecord;

const textOf = (record: AmspRecord): string | undefined =>
  (record.payload as { text?: string }).text;

// ---- Skills and proofs ---------------------------------------------------------------------

const skillMd = (name: string, body = "body") =>
  `---\nname: ${name}\ndescription: demo ${name}\nversion: 2026.11.26.1\n---\n\n${body}\n`;

type Files = Record<string, string | Uint8Array>;

const rawOf = (files: Files) =>
  Object.entries(files).map(([rel_path, content]) => ({
    rel_path,
    bytes: typeof content === "string" ? Buffer.from(content, "utf8") : Buffer.from(content),
  }));

function bundleOf(name: string, files: Files): SkillBundle {
  return {
    name,
    kind: "skill",
    content_sha256: computeSkillBundleSha256(rawOf(files)),
    files: Object.entries(files).map(([rel_path, content]) =>
      typeof content === "string"
        ? { rel_path, encoding: "utf8" as const, content }
        : {
            rel_path,
            encoding: "base64" as const,
            content: Buffer.from(content).toString("base64"),
          },
    ),
  };
}

const hashOf = (files: Files): string => computeSkillBundleSha256(rawOf(files));

const COVERAGE = {
  sessions: 6,
  excluded_sessions: 0,
  domains: Object.fromEntries(
    ["messages", "tool_calls", "skill_usage", "subagents", "raw_log"].map((domain) => [
      domain,
      { available: 6, partial: 0, unavailable: 0, unknown: 0 },
    ]),
  ),
};

/** A legal, sealed proof that `candidate` replaces `base` (`"absent"` for a new Skill). */
function proofFor(args: {
  name: string;
  base: string;
  candidate: string;
  agentId?: string;
  sourceId?: string;
}): VerificationProof {
  const benchmark = "69b2080f344fd0952d8e726cd6b9f112fa72c026e7122878c2179a8f6f651e0f";
  const side = (bundle: string | null, version: string, score: number) => {
    const metrics = { score, cost_usd: 0.01, duration_ms: 1000, tokens: { input: 10, output: 5 } };
    return {
      evaluation_id: computeEvaluationId({
        benchmark_content_sha256: benchmark,
        bundle_sha256: bundle,
        agent_state_version: version,
        runs_per_case: 2,
        metrics,
      }),
      time: "2026-11-26T16:02:00.000Z",
      agent_state_version: version,
      benchmark_content_sha256: benchmark,
      bundle_sha256: bundle,
      metrics,
      runs_per_case: 2,
      data_coverage: COVERAGE,
    };
  };
  const unsigned = {
    proof_version: "1",
    target: {
      agent_id: args.agentId ?? AGENT,
      source_id: args.sourceId ?? SOURCE,
      harness_type: "penguin",
    },
    benchmark_id: "bench-1",
    benchmark_content_sha256: benchmark,
    benchmark_status: "published",
    comparison_basis: "same_model_same_runs",
    runtime: { provider: "custom", model_id: "test-model", thinking: "medium" },
    eval_environment: "target_harness",
    evaluator: { kind: "penguin_eval", version: "1", isolation: "temporary_agent_state" },
    baseline: side(args.base === "absent" ? null : args.base, "as-1", 50),
    candidate: side(args.candidate, "as-2", 80),
    delta: { score: 30, cost_usd: 0, duration_ms: 0 },
    gate_policy: "score_strict",
    pareto_improved: true,
    regressions: [],
    gate_decision: "approved",
    override: null,
    candidate_hashes: { [args.name]: args.candidate },
  };
  return {
    ...unsigned,
    proof_sha256: computeProofSha256(
      unsigned as unknown as Omit<VerificationProof, "proof_sha256">,
    ),
  } as unknown as VerificationProof;
}

describe("RSI API: the native Penguin Adapter", () => {
  let t: TestApp;
  let admin: ReturnType<typeof apiClient>;
  let store: RsiStore;
  let control = "";
  let readOnlyScope = "";
  let writeOnlyScope = "";
  let ingest = "";
  let limited = "";
  let readOnlySource = "";
  let offSource = "";
  let sequence = 0;

  const skillsRoot = () => skillsDir(t.root, PROJECT, AGENT);
  const skillPath = (name: string, ...rest: string[]) => path.join(skillsRoot(), name, ...rest);
  const errorOf = async (res: Response): Promise<RsiErrorEnvelope["error"]> =>
    ((await res.json()) as RsiErrorEnvelope).error;

  const call = (
    route: string,
    body: unknown,
    token = control,
    init: { method?: string; raw?: string } = {},
  ) =>
    t.app.request(`${PREFIX}${route}`, {
      method: init.method ?? "POST",
      headers: {
        "content-type": "application/json",
        ...(token === "" ? {} : { authorization: `Bearer ${token}` }),
      },
      ...(init.method === "GET" ? {} : { body: init.raw ?? JSON.stringify(body) }),
    });

  const register = async (sourceId: string, over: Record<string, unknown> = {}) => {
    const res = await admin.post(`${ADMIN}/sources`, {
      source_id: sourceId,
      harness_type: "penguin",
      agent_id: AGENT,
      connection_modes: ["push", "pull"],
      access_level: "white_box",
      capabilities: OFFERED,
      default_visibility: AVAILABLE,
      ...over,
    });
    expect(res.status).toBe(201);
  };

  const mint = async (sourceId: string, role: string, scopes?: string[]): Promise<string> => {
    const res = await admin.post(`${ADMIN}/sources/${sourceId}/tokens`, {
      role,
      name: `${role} token`,
      ...(scopes !== undefined ? { scopes } : {}),
    });
    expect(res.status).toBe(201);
    return ((await res.json()) as { secret: string }).secret;
  };

  const seedSession = async (
    projectId: string,
    sessionId: string,
    shards: AmspRecord[][],
    lastActiveAt: string,
  ) => {
    for (const [i, records] of shards.entries()) {
      await writeTraceFile(t.root, projectId, AGENT, "2026-11-26", sessionId, i + 1, records);
    }
    t.deps.sessionsRepo.insert({
      sessionId,
      projectId,
      agentId: AGENT,
      provider: "custom",
      modelId: "test-model",
      workspace: "/tmp/w",
      approvalMode: "allow-all",
      title: null,
      client: "cli",
      hasTrace: true,
      createdAt: "2026-11-26T09:00:00.000Z",
      lastActiveAt,
    });
  };

  const install = async (name: string, files: Files) => {
    for (const [rel, content] of Object.entries(files)) {
      const file = skillPath(name, ...rel.split("/"));
      await fs.mkdir(path.dirname(file), { recursive: true });
      await fs.writeFile(file, content);
    }
  };

  /** A fresh Skill name per scenario, so scenarios never see each other's directories. */
  const freshName = (prefix: string) => `${prefix}-${++sequence}`;

  const push = (
    name: string,
    files: Files,
    base: string,
    over: Record<string, unknown> = {},
    token = control,
  ) =>
    call(
      "/skills/push",
      {
        mode: "merge",
        skills: [bundleOf(name, files)],
        base_hashes: { [name]: base },
        request_id: `req-${++sequence}`,
        verification: proofFor({ name, base, candidate: hashOf(files) }),
        rollout_stage: "canary",
        backup_before_write: true,
        ...over,
      },
      token,
    );

  const rollback = (
    backupId: string,
    expected: Record<string, string>,
    over = {},
    token = control,
  ) =>
    call(
      "/skills/rollback",
      { backup_id: backupId, expected_current_hashes: expected, ...over },
      token,
    );

  const dotEntries = async (): Promise<string[]> =>
    (await fs.readdir(skillsRoot()).catch(() => [] as string[])).filter((n) => n.startsWith("."));

  beforeAll(async () => {
    t = await createTestApp();
    store = t.deps.tree.api<RsiStore>("RsiModule", "RsiStore");
    admin = apiClient(t.app, (await loginAdmin(t.app)).cookie);
    for (const projectId of [PROJECT, OTHER_PROJECT]) {
      expect((await admin.post("/api/projects", { projectId, name: projectId })).status).toBe(201);
    }
    await register(SOURCE);
    control = await mint(SOURCE, "control", ["control:read", "skills:write"]);
    readOnlyScope = await mint(SOURCE, "control", ["control:read"]);
    writeOnlyScope = await mint(SOURCE, "control", ["skills:write"]);
    ingest = await mint(SOURCE, "ingest");
    readOnlySource = "penguin-readonly";
    await register(readOnlySource, { capabilities: READ_ONLY });
    offSource = "penguin-off";
    await register(offSource, { capabilities: NOT_OFFERED });
    limited = "penguin-limited";
    await register(limited, {
      agent_id: undefined,
      default_visibility: { ...AVAILABLE, tool_calls: "unavailable", raw_log: "unavailable" },
    });

    // A: two shards, with streaming fragments the history must not carry. B ties A on time.
    await seedSession(
      PROJECT,
      SESSION_A,
      [
        [
          metaOf(SESSION_A),
          userText("hello"),
          requestBegin(),
          partialText("start", ""),
          partialText("delta", "he"),
          assistantText("hi there"),
          toolCallRecord(),
          requestEnd("completed"),
        ],
        [metaOf(SESSION_A), userText("again"), assistantText("second shard")],
      ],
      "2026-11-26T12:00:00.000Z",
    );
    await seedSession(
      PROJECT,
      SESSION_B,
      [[metaOf(SESSION_B), userText("b")]],
      "2026-11-26T12:00:00.000Z",
    );
    await seedSession(
      PROJECT,
      SESSION_C,
      [[metaOf(SESSION_C), userText("c")]],
      "2026-11-26T08:00:00.000Z",
    );
    await seedSession(
      OTHER_PROJECT,
      SESSION_FOREIGN,
      [[metaOf(SESSION_FOREIGN), userText("not yours")]],
      "2026-11-26T13:00:00.000Z",
    );
  }, 60_000);
  afterAll(async () => {
    await t.cleanup();
  });

  describe("GET /info", () => {
    it("a control token with control:read is told what the source is", async () => {
      const res = await call("/info", undefined, control, { method: "GET" });
      expect(res.status).toBe(200);
      const info = (await res.json()) as HarnessInfo;
      expect(info).toMatchObject({
        protocol_version: "v1",
        source_id: SOURCE,
        harness_type: "penguin",
        access_level: "white_box",
        connection_modes: ["push", "pull"],
        default_visibility: AVAILABLE,
      });
      expect(info.capabilities.skills.writable).toBe(true);
    });

    it("an ingest token, a token without control:read, and no token are refused", async () => {
      for (const token of [ingest, writeOnlyScope]) {
        const res = await call("/info", undefined, token, { method: "GET" });
        expect(res.status).toBe(403);
        expect((await errorOf(res)).code).toBe("permission_denied");
      }
      const anonymous = await call("/info", undefined, "", { method: "GET" });
      expect(anonymous.status).toBe(401);
      expect((await errorOf(anonymous)).code).toBe("unauthorized");
    });
  });

  describe("traces.list", () => {
    it("pages by source_updated_at newest first, then session_id, without a cursor", async () => {
      const first = (await (
        await call("/traces/list", { page: 1, page_size: 2, agent_id: AGENT })
      ).json()) as TracesListResponse;
      expect(first.sessions.map((s) => s.session_id)).toEqual([SESSION_A, SESSION_B]);
      expect(first).toMatchObject({ page: 1, page_size: 2, has_more: true });
      expect(first.sessions[0]).toMatchObject({
        source_id: SOURCE,
        harness_type: "penguin",
        status: "idle",
        started_at: "2026-11-26T09:00:00.000Z",
        source_updated_at: "2026-11-26T12:00:00.000Z",
        workspace: "/tmp/w",
      });
      const second = (await (
        await call("/traces/list", { page: 2, page_size: 2 })
      ).json()) as TracesListResponse;
      expect(second.sessions.map((s) => s.session_id)).toContain(SESSION_C);
      expect(second.has_more).toBe(false);
      // Only this source's Project: the other Project's newer Session is not listed.
      const all = (await (
        await call("/traces/list", { page_size: 200 })
      ).json()) as TracesListResponse;
      expect(all.sessions.map((s) => s.session_id)).toEqual([SESSION_A, SESSION_B, SESSION_C]);
    });

    it("a bad page, a page size over 200, and another Agent than the bound one are refused", async () => {
      for (const body of [{ page: 0 }, { page_size: 201 }, { page: 1.5 }, { page_size: "9" }]) {
        const res = await call("/traces/list", body);
        expect(res.status).toBe(400);
        expect((await errorOf(res)).code).toBe("invalid_request");
      }
      const other = await call("/traces/list", { agent_id: "some_other_agent" });
      expect(other.status).toBe(403);
      expect((await errorOf(other)).code).toBe("permission_denied");
    });

    it("a protocol version other than v1 is 400, and a source that does not list is 501", async () => {
      const version = await call("/traces/list", { protocol_version: "v2" });
      expect(version.status).toBe(400);
      expect((await errorOf(version)).code).toBe("protocol_version_unsupported");
      const off = await call("/traces/list", {}, await mint(offSource, "control"));
      expect(off.status).toBe(501);
      expect(await errorOf(off)).toMatchObject({
        code: "unsupported_capability",
        phase: "pull_traces",
      });
    });
  });

  describe("traces.pull", () => {
    const pull = async (body: Record<string, unknown>, token = control) =>
      call("/traces/pull", { session_id: SESSION_A, ...body }, token);

    it("is a native snapshot of the shards in order, without streaming fragments", async () => {
      const res = await pull({});
      expect(res.status).toBe(200);
      const { snapshot } = (await res.json()) as TracesPullResponse;
      expect(snapshot).toMatchObject({
        session_id: SESSION_A,
        source_id: SOURCE,
        harness_type: "penguin",
        normalization: "native",
        revision: 1,
        status: "idle",
        started_at: "2026-11-26T09:00:00.000Z",
        updated_at: "2026-11-26T12:00:00.000Z",
        workspace: "/tmp/w",
        visibility: AVAILABLE,
      });
      expect(snapshot.records.map((r) => r.type)).toEqual([
        "session_meta",
        "model_msg",
        "event_msg",
        "model_msg",
        "model_msg",
        "event_msg",
        "session_meta",
        "model_msg",
        "model_msg",
      ]);
      expect(snapshot.records.map(textOf).filter(Boolean)).toEqual([
        "hello",
        "hi there",
        "again",
        "second shard",
      ]);
      const types = snapshot.records.map((r) => (r.payload as { type?: string }).type);
      expect(types.some((type) => type?.startsWith("partial_"))).toBe(false);
      expect(snapshot.content_sha256).toBe(computeSessionContentSha256(snapshot.records));
      expect(snapshot.metadata_sha256).toBe(computeSessionMetadataSha256(snapshot));
    });

    it("carries raw_path only when asked for and the raw log is visible", async () => {
      const plain = ((await (await pull({})).json()) as TracesPullResponse).snapshot;
      expect(plain.raw_path).toBeUndefined();
      const asked = ((await (await pull({ include_raw_path: true })).json()) as TracesPullResponse)
        .snapshot;
      expect(asked.raw_path).toHaveLength(2);
      expect(asked.raw_path!.map((p) => path.basename(p))).toEqual([
        `${SESSION_A}_001.jsonl`,
        `${SESSION_A}_002.jsonl`,
      ]);
      // Another digest, because raw_path is part of the metadata subset.
      expect(asked.metadata_sha256).not.toBe(plain.metadata_sha256);
      expect(asked.content_sha256).toBe(plain.content_sha256);
    });

    it("omits what the source cannot show and says so in gaps", async () => {
      const res = await pull({ include_raw_path: true }, await mint(limited, "control"));
      const { snapshot } = (await res.json()) as TracesPullResponse;
      expect(snapshot.visibility).toMatchObject({
        tool_calls: "unavailable",
        raw_log: "unavailable",
      });
      expect(snapshot.raw_path).toBeUndefined();
      expect(snapshot.workspace).toBeUndefined();
      expect(
        snapshot.records.some((r) => (r.payload as { type?: string }).type === "tool_call"),
      ).toBe(false);
      expect(snapshot.gaps).toEqual([
        { domain: "raw_log", reason: "unsupported" },
        { domain: "tool_calls", reason: "unsupported" },
      ]);
      expect(snapshot.content_sha256).toBe(computeSessionContentSha256(snapshot.records));
      expect(snapshot.metadata_sha256).toBe(computeSessionMetadataSha256(snapshot));
    });

    it("skips subagent origin-carrying records and honors raw_log === partial for include_raw_path", async () => {
      const originSession = "session-2026-11-26-10-00-00-0a0a0007";
      const childRecord = {
        ...assistantText("from child subagent"),
        origin: ["child-session-1"],
      } as AmspRecord;
      await seedSession(
        PROJECT,
        originSession,
        [[metaOf(originSession), userText("main"), childRecord, assistantText("main reply")]],
        "2026-11-26T05:00:00.000Z",
      );
      const partialRawSource = "penguin-partial-raw";
      await register(partialRawSource, {
        default_visibility: { ...AVAILABLE, raw_log: "partial" },
      });
      const partialControl = await mint(partialRawSource, "control", ["control:read"]);
      const res = await pull({ session_id: originSession, include_raw_path: true }, partialControl);
      expect(res.status).toBe(200);
      const { snapshot } = (await res.json()) as TracesPullResponse;
      expect(snapshot.records.map(textOf).filter(Boolean)).toEqual(["main", "main reply"]);
      expect(snapshot.raw_path).toHaveLength(1);
    });

    it("refuses widening a native Penguin source's visibility via traces.push connection summary", async () => {
      const before = store.getSource(limited)!;
      const limitedIngest = await mint(limited, "ingest");
      const { snapshot } = (await (
        await pull({ session_id: SESSION_B }, await mint(limited, "control"))
      ).json()) as TracesPullResponse;
      const res = await call(
        "/traces/push",
        {
          mode: "snapshot",
          source_id: limited,
          snapshot,
          connection: {
            harness_type: "penguin",
            access_level: "white_box",
            connection_modes: ["push"],
            capabilities: OFFERED,
            default_visibility: AVAILABLE,
          },
        },
        limitedIngest,
      );
      expect(res.status).toBe(403);
      expect(await errorOf(res)).toMatchObject({
        code: "permission_denied",
        phase: "push_traces",
      });
      expect(store.getSource(limited)!.defaultVisibility).toEqual(before.defaultVisibility);
      expect(store.getSession(limited, SESSION_B)).toBeNull();
    });

    it("imports in-process and pushes as the same revision, by the same digests", async () => {
      const { snapshot } = (await (await pull({})).json()) as TracesPullResponse;
      const body = { mode: "snapshot", source_id: SOURCE, snapshot };
      const imported = await admin.post(`${ADMIN}/sessions/import`, body);
      expect(imported.status).toBe(200);
      expect(await imported.json()).toMatchObject({
        accepted: "stored",
        stored_revision: 1,
        session_id: SESSION_A,
        content_sha256: snapshot.content_sha256,
        metadata_sha256: snapshot.metadata_sha256,
      });
      const pushed = await call("/traces/push", body, ingest);
      expect(pushed.status).toBe(200);
      expect(await pushed.json()).toMatchObject({ accepted: "duplicate", stored_revision: 1 });
    });

    it("keeps revision 1 while unchanged and advances to revision 2 when the native shard grows", async () => {
      const growingId = "session-2026-11-26-10-00-00-ffff0006";
      await seedSession(
        PROJECT,
        growingId,
        [[metaOf(growingId), userText("first")]],
        "2026-11-26T06:00:00.000Z",
      );

      const firstPull = (
        (await (await pull({ session_id: growingId })).json()) as TracesPullResponse
      ).snapshot;
      expect(firstPull.revision).toBe(1);
      const firstImport = await admin.post(`${ADMIN}/sessions/import`, {
        mode: "snapshot",
        source_id: SOURCE,
        snapshot: firstPull,
      });
      expect(firstImport.status).toBe(200);
      expect(await firstImport.json()).toMatchObject({ accepted: "stored", stored_revision: 1 });

      const unchangedPull = (
        (await (await pull({ session_id: growingId })).json()) as TracesPullResponse
      ).snapshot;
      expect(unchangedPull.revision).toBe(1);
      const duplicateImport = await admin.post(`${ADMIN}/sessions/import`, {
        mode: "snapshot",
        source_id: SOURCE,
        snapshot: unchangedPull,
      });
      expect(duplicateImport.status).toBe(200);
      expect(await duplicateImport.json()).toMatchObject({
        accepted: "duplicate",
        stored_revision: 1,
      });

      const shardFile = path.join(
        t.root,
        "projects",
        PROJECT,
        "agents",
        AGENT,
        "traces",
        "2026-11-26",
        `${growingId}_001.jsonl`,
      );
      await fs.appendFile(shardFile, `${JSON.stringify(assistantText("follow up"))}\n`, "utf8");

      const grownPull = (
        (await (await pull({ session_id: growingId })).json()) as TracesPullResponse
      ).snapshot;
      expect(grownPull.revision).toBe(2);
      const grownImport = await admin.post(`${ADMIN}/sessions/import`, {
        mode: "snapshot",
        source_id: SOURCE,
        snapshot: grownPull,
      });
      expect(grownImport.status).toBe(200);
      expect(await grownImport.json()).toMatchObject({ accepted: "stored", stored_revision: 2 });
    });

    it("answers 404 for a missing Session, another Project's, and another Agent's", async () => {
      for (const body of [{ session_id: "no-such-session" }, { session_id: SESSION_FOREIGN }]) {
        const res = await call("/traces/pull", body);
        expect(res.status).toBe(404);
        expect(await errorOf(res)).toMatchObject({
          code: "session_not_found",
          phase: "pull_traces",
        });
      }
      const wrongAgent = await call("/traces/pull", { session_id: SESSION_A, agent_id: "other" });
      expect(wrongAgent.status).toBe(403);
    });

    it("needs a session_id, a boolean include_raw_path and a source that pulls", async () => {
      for (const body of [
        {},
        { session_id: "" },
        { session_id: SESSION_A, include_raw_path: "yes" },
      ]) {
        const res = await call("/traces/pull", body);
        expect(res.status).toBe(400);
        expect((await errorOf(res)).code).toBe("invalid_request");
      }
      const off = await pull({}, await mint(offSource, "control"));
      expect(off.status).toBe(501);
    });

    it("refuses a Session beyond 64 MB of records with 413", async () => {
      const filler = "x".repeat(1024 * 1024);
      const records = [metaOf(SESSION_BIG), ...Array.from({ length: 66 }, () => userText(filler))];
      await seedSession(PROJECT, SESSION_BIG, [records], "2026-11-26T07:00:00.000Z");
      const res = await call("/traces/pull", { session_id: SESSION_BIG });
      expect(res.status).toBe(413);
      expect((await errorOf(res)).code).toBe("payload_too_large");
    }, 60_000);
  });

  describe("skills.pull", () => {
    it("bundles an installed Skill byte for byte and skips staging folders", async () => {
      const name = freshName("pulled");
      const binary = Uint8Array.from([0, 1, 2, 255, 254, 13, 10]);
      const files: Files = {
        "SKILL.md": skillMd(name).replace(/\n/g, "\r\n"),
        "refs/notes.md": "naïve café ✓\n",
        "bin/data.bin": binary,
      };
      await install(name, files);
      await install(".rsi-staging/leftover", { "SKILL.md": skillMd("leftover") });
      await install("noskill", { "readme.txt": "not a skill" });

      const res = await call("/skills/pull", {});
      expect(res.status).toBe(200);
      const pulled = (await res.json()) as SkillsPullResponse;
      expect(Date.parse(pulled.pulled_at)).not.toBeNaN();
      const names = pulled.skills.map((s) => s.name);
      expect(names).toContain(name);
      expect(names.some((n) => n.startsWith(".") || n === "noskill")).toBe(false);

      const bundle = pulled.skills.find((s) => s.name === name)!;
      expect(bundle).toMatchObject({
        kind: "skill",
        description: `demo ${name}`,
        version: "2026.11.26.1",
        content_sha256: hashOf(files),
      });
      expect(Object.fromEntries(bundle.files.map((f) => [f.rel_path, f.encoding]))).toEqual({
        "SKILL.md": "utf8",
        "refs/notes.md": "utf8",
        "bin/data.bin": "base64",
      });
      // What a pull returns is a bundle a push would accept, with the same bytes.
      const decoded = validateAndDecodeSkillBundle(bundle);
      expect(decoded.ok).toBe(true);
      if (decoded.ok) {
        const bin = decoded.files.find((f) => f.rel_path === "bin/data.bin")!;
        expect([...bin.bytes]).toEqual([...binary]);
      }
    });

    it("filters by names, and 501s when the source does not pull", async () => {
      const name = freshName("filtered");
      await install(name, { "SKILL.md": skillMd(name) });
      const res = await call("/skills/pull", { names: [name, "absent-skill"] });
      expect(((await res.json()) as SkillsPullResponse).skills.map((s) => s.name)).toEqual([name]);
      const bad = await call("/skills/pull", { names: [1] });
      expect(bad.status).toBe(400);
      const off = await call("/skills/pull", {}, await mint(offSource, "control"));
      expect(off.status).toBe(501);
      expect(await errorOf(off)).toMatchObject({ code: "unsupported_capability", phase: "skills" });
    });

    it("refuses a Skill holding a symlink when asked for by name, and skips it otherwise", async () => {
      const name = freshName("linked");
      await install(name, { "SKILL.md": skillMd(name) });
      await fs.symlink(skillsRoot(), skillPath(name, "escape"), "junction");
      const named = await call("/skills/pull", { names: [name] });
      expect(named.status).toBe(422);
      expect((await errorOf(named)).code).toBe("skill_invalid_format");
      const all = (await (await call("/skills/pull", {})).json()) as SkillsPullResponse;
      expect(all.skills.map((s) => s.name)).not.toContain(name);
    });
  });

  describe("skills.push", () => {
    it("adds a new Skill with exact bytes and leaves nothing staged", async () => {
      const name = freshName("added");
      const files: Files = {
        "SKILL.md": skillMd(name).replace(/\n/g, "\r\n"),
        "bin/data.bin": Uint8Array.from([0, 255, 13, 10, 7]),
      };
      const res = await push(name, files, "absent");
      expect(res.status).toBe(200);
      const body = (await res.json()) as SkillsPushResponse;
      expect(body).toMatchObject({
        applied: [name],
        skipped: [],
        conflicts: [],
        bundle_hashes: { [name]: hashOf(files) },
        trust_state: "active",
      });
      expect(body.backup_id).toMatch(/^bak_[0-9a-f]{24}$/);
      expect(body.diffs).toEqual([
        { name, added: ["SKILL.md", "bin/data.bin"], modified: [], removed: [] },
      ]);
      expect(await fs.readFile(skillPath(name, "SKILL.md"), "utf8")).toBe(files["SKILL.md"]);
      expect([...(await fs.readFile(skillPath(name, "bin", "data.bin")))]).toEqual([
        0, 255, 13, 10, 7,
      ]);
      if (process.platform !== "win32") {
        expect((await fs.stat(skillPath(name, "SKILL.md"))).mode & 0o777).toBe(0o644);
      }
      await expect(
        fs.stat(path.join(skillsRoot(), ".rsi-staging", body.backup_id!)),
      ).rejects.toThrow();
      // The Skill is now what a pull reports.
      const pulled = (await (
        await call("/skills/pull", { names: [name] })
      ).json()) as SkillsPullResponse;
      expect(pulled.skills[0]!.content_sha256).toBe(hashOf(files));
    });

    it("updates an existing Skill and keeps the previous bytes in a backup", async () => {
      const name = freshName("updated");
      const before: Files = { "SKILL.md": skillMd(name, "v1"), "old.txt": "gone soon" };
      const after: Files = { "SKILL.md": skillMd(name, "v2"), "new.txt": "fresh" };
      await install(name, before);
      const res = await push(name, after, hashOf(before));
      expect(res.status).toBe(200);
      const body = (await res.json()) as SkillsPushResponse;
      expect(body.diffs).toEqual([
        { name, added: ["new.txt"], modified: ["SKILL.md"], removed: ["old.txt"] },
      ]);
      expect(await fs.readFile(skillPath(name, "SKILL.md"), "utf8")).toBe(after["SKILL.md"]);
      await expect(fs.stat(skillPath(name, "old.txt"))).rejects.toThrow();
      const backup = path.join(skillsRoot(), ".rsi-backups", body.backup_id!, name);
      expect(await fs.readFile(path.join(backup, "SKILL.md"), "utf8")).toBe(before["SKILL.md"]);
      expect(await fs.readFile(path.join(backup, "old.txt"), "utf8")).toBe("gone soon");
    });

    it("a tampered proof is 422 verification_gate_failed and the disk is untouched", async () => {
      const name = freshName("tampered");
      const files: Files = { "SKILL.md": skillMd(name) };
      const proof = proofFor({ name, base: "absent", candidate: hashOf(files) });
      proof.delta.score = 99;
      const res = await push(name, files, "absent", { verification: proof });
      expect(res.status).toBe(422);
      const error = await errorOf(res);
      expect(error).toMatchObject({
        code: "verification_gate_failed",
        phase: "push",
        details: { step: "2", reason: "proof_sha256_mismatch" },
      });
      await expect(fs.stat(skillPath(name))).rejects.toThrow();

      // A proof for another Agent fails on the target, not on the hash.
      const foreign = proofFor({
        name,
        base: "absent",
        candidate: hashOf(files),
        agentId: "other",
      });
      const wrongTarget = await push(name, files, "absent", { verification: foreign });
      expect(await errorOf(wrongTarget)).toMatchObject({
        code: "verification_gate_failed",
        details: { step: "6", reason: "target_mismatch" },
      });
      await expect(fs.stat(skillPath(name))).rejects.toThrow();
    });

    it("a base that no longer describes the disk is 409 skill_conflict_detected", async () => {
      const name = freshName("conflict");
      const onDisk: Files = { "SKILL.md": skillMd(name, "edited by hand") };
      const pulledAt: Files = { "SKILL.md": skillMd(name, "as pulled") };
      const files: Files = { "SKILL.md": skillMd(name, "candidate") };
      await install(name, onDisk);
      const stale = await push(name, files, hashOf(pulledAt));
      expect(stale.status).toBe(409);
      expect(await errorOf(stale)).toMatchObject({
        code: "skill_conflict_detected",
        phase: "push",
        details: { name, expected_base: hashOf(pulledAt), actual: hashOf(onDisk) },
      });
      // "absent" claims a new Skill; the directory is there.
      const claimedNew = await push(name, files, "absent");
      expect(claimedNew.status).toBe(409);
      expect(await fs.readFile(skillPath(name, "SKILL.md"), "utf8")).toBe(onDisk["SKILL.md"]);
    });

    it("a replay is already_applied, and the same request_id with another payload is 409", async () => {
      const name = freshName("replay");
      const v1: Files = { "SKILL.md": skillMd(name, "v1") };
      const v2: Files = { "SKILL.md": skillMd(name, "v2") };
      const first = (await (
        await push(name, v1, "absent", {
          request_id: "replay-1",
          verification: proofFor({ name, base: "absent", candidate: hashOf(v1) }),
        })
      ).json()) as SkillsPushResponse;
      const sameProof = proofFor({ name, base: "absent", candidate: hashOf(v1) });
      const replay = await push(name, v1, "absent", {
        request_id: "replay-1",
        verification: sameProof,
      });
      expect(replay.status).toBe(200);
      expect(await replay.json()).toEqual({ ...first, already_applied: true });

      const conflicting = await push(name, v2, hashOf(v1), {
        request_id: "replay-1",
        verification: proofFor({ name, base: hashOf(v1), candidate: hashOf(v2) }),
      });
      expect(conflicting.status).toBe(409);
      expect(await errorOf(conflicting)).toMatchObject({
        code: "request_id_conflict",
        phase: "push",
      });
      expect(await fs.readFile(skillPath(name, "SKILL.md"), "utf8")).toBe(v1["SKILL.md"]);
    });

    it("dry_run previews without writing, backing up, or spending the request_id", async () => {
      const name = freshName("dry");
      const files: Files = { "SKILL.md": skillMd(name) };
      const before = await dotEntries();
      const preview = await push(name, files, "absent", { request_id: "dry-1", dry_run: true });
      expect(preview.status).toBe(200);
      const previewed = (await preview.json()) as SkillsPushResponse;
      expect(previewed).toMatchObject({
        applied: [name],
        diffs: [{ name, added: ["SKILL.md"] }],
        bundle_hashes: { [name]: hashOf(files) },
      });
      expect(previewed.backup_id).toBeUndefined();
      await expect(fs.stat(skillPath(name))).rejects.toThrow();
      expect(await dotEntries()).toEqual(before);

      const real = (await (
        await push(name, files, "absent", { request_id: "dry-1" })
      ).json()) as SkillsPushResponse;
      expect(real.backup_id).toBeDefined();
      expect(real.already_applied).toBeUndefined();
      expect(await fs.readFile(skillPath(name, "SKILL.md"), "utf8")).toBe(files["SKILL.md"]);

      // A dry run is still judged: a tampered proof does not preview.
      const bad = proofFor({ name, base: "absent", candidate: hashOf(files) });
      bad.delta.score = 1;
      expect((await push(name, files, "absent", { dry_run: true, verification: bad })).status).toBe(
        422,
      );
    });

    it("a read-only source is 403 target_write_denied, a source without push is 501", async () => {
      const name = freshName("readonly");
      const files: Files = { "SKILL.md": skillMd(name) };
      const roToken = await mint(readOnlySource, "control", ["control:read", "skills:write"]);
      const denied = await push(
        name,
        files,
        "absent",
        {
          verification: proofFor({
            name,
            base: "absent",
            candidate: hashOf(files),
            sourceId: readOnlySource,
          }),
        },
        roToken,
      );
      expect(denied.status).toBe(403);
      expect(await errorOf(denied)).toMatchObject({ code: "target_write_denied", phase: "push" });
      await expect(fs.stat(skillPath(name))).rejects.toThrow();

      const off = await push(
        name,
        files,
        "absent",
        {},
        await mint(offSource, "control", ["control:read", "skills:write"]),
      );
      expect(off.status).toBe(501);
      expect(await errorOf(off)).toMatchObject({ code: "unsupported_capability", phase: "push" });
    });

    it("a token without skills:write is 403 permission_denied", async () => {
      const name = freshName("scope");
      const res = await push(name, { "SKILL.md": skillMd(name) }, "absent", {}, readOnlyScope);
      expect(res.status).toBe(403);
      expect((await errorOf(res)).code).toBe("permission_denied");
    });

    it("refuses a request outside the v1 contract with 400", async () => {
      const name = freshName("contract");
      const files: Files = { "SKILL.md": skillMd(name) };
      const bundle = bundleOf(name, files);
      const other = bundleOf(`${name}-b`, { "SKILL.md": skillMd(`${name}-b`) });
      for (const over of [
        { mode: "replace" },
        { backup_before_write: false },
        { skills: [] },
        { skills: [bundle, other] },
        { request_id: "" },
        { base_hashes: [] },
        { base_hashes: { [name]: 1 } },
        { rollout_stage: "everyone" },
        { verification: undefined },
        { dry_run: "yes" },
        { agent_id: "bad id" },
      ]) {
        const res = await push(name, files, "absent", over);
        expect(res.status, JSON.stringify(over)).toBe(400);
        expect((await errorOf(res)).code).toBe("invalid_request");
      }
      const version = await push(name, files, "absent", { protocol_version: "v2" });
      expect((await errorOf(version)).code).toBe("protocol_version_unsupported");
      await expect(fs.stat(skillPath(name))).rejects.toThrow();
    });

    it("refuses a bad bundle: wrong digest 422, too large 413, reserved Windows name 422", async () => {
      const name = freshName("bundle");
      const files: Files = { "SKILL.md": skillMd(name) };
      const lying = { ...bundleOf(name, files), content_sha256: "0".repeat(64) };
      const wrong = await push(name, files, "absent", { skills: [lying] });
      expect(wrong.status).toBe(422);
      expect(await errorOf(wrong)).toMatchObject({
        code: "skill_invalid_format",
        details: { reason: "content_sha256_mismatch" },
      });

      const huge: Files = { "SKILL.md": skillMd(name), "big.txt": "a".repeat(5 * 1024 * 1024 + 1) };
      const large = await push(name, huge, "absent");
      expect(large.status).toBe(413);
      expect((await errorOf(large)).code).toBe("skill_too_large");

      const reserved: Files = { "SKILL.md": skillMd("con") };
      const device = await push("con", reserved, "absent");
      expect(device.status).toBe(422);
      expect((await errorOf(device)).code).toBe("skill_invalid_format");
      await expect(fs.stat(skillPath("con"))).rejects.toThrow();
      await expect(fs.stat(skillPath(name))).rejects.toThrow();
    });

    it("answers a Skill already on disk as applied before, and serializes racing pushes", async () => {
      const name = freshName("raced");
      const a: Files = { "SKILL.md": skillMd(name, "a") };
      expect((await push(name, a, "absent")).status).toBe(200);
      // The disk already holds the candidate's bytes, whatever request_id asks.
      const again = await push(name, a, "absent");
      expect(again.status).toBe(200);
      expect(await again.json()).toMatchObject({
        skipped: [name],
        applied: [],
        already_applied: true,
      });

      const other = freshName("raced");
      const c: Files = { "SKILL.md": skillMd(other, "c") };
      const d: Files = { "SKILL.md": skillMd(other, "d") };
      const results = await Promise.all([push(other, c, "absent"), push(other, d, "absent")]);
      expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
      const winner = results[0]!.status === 200 ? c : d;
      expect(await fs.readFile(skillPath(other, "SKILL.md"), "utf8")).toBe(winner["SKILL.md"]);
    });

    it("refuses to replace a Skill that holds a symlink or is a symlink itself", async () => {
      const name = freshName("pushlink");
      await install(name, { "SKILL.md": skillMd(name) });
      await fs.symlink(skillsRoot(), skillPath(name, "escape"), "junction");
      const res = await push(name, { "SKILL.md": skillMd(name, "new") }, "absent");
      expect(res.status).toBe(422);
      expect((await errorOf(res)).code).toBe("skill_invalid_format");
      expect(await fs.readFile(skillPath(name, "SKILL.md"), "utf8")).toBe(skillMd(name));

      // A symlink directly at the Skill root itself is refused with 403 target_write_denied.
      const rootLink = freshName("rootlink");
      const outside = path.join(t.root, `outside-${rootLink}`);
      await fs.mkdir(outside, { recursive: true });
      await fs.writeFile(path.join(outside, "SKILL.md"), "untouched");
      await fs.symlink(outside, skillPath(rootLink), "junction");
      const rootRes = await push(rootLink, { "SKILL.md": skillMd(rootLink, "new") }, "absent");
      expect(rootRes.status).toBe(403);
      expect(await errorOf(rootRes)).toMatchObject({
        code: "target_write_denied",
        phase: "push",
        details: { name: rootLink },
      });
      expect(await fs.readFile(path.join(outside, "SKILL.md"), "utf8")).toBe("untouched");
    });

    it("rolls back disk changes when the ledger write fails during skills.push", async () => {
      const name = freshName("ledgerfail");
      const v1: Files = { "SKILL.md": skillMd(name, "v1"), "keep.txt": "keep" };
      const v2: Files = { "SKILL.md": skillMd(name, "v2") };
      await install(name, v1);
      const stagingBase = path.join(skillsRoot(), ".rsi-staging");
      const stagingBefore = await fs.readdir(stagingBase).catch(() => [] as string[]);

      const original = store.recordSkillPush.bind(store);
      store.recordSkillPush = () => {
        throw new Error("simulated sqlite disk full");
      };
      try {
        const res = await push(name, v2, hashOf(v1), { request_id: "ledger-fail-1" });
        expect(res.status).toBe(503);
        expect(await errorOf(res)).toMatchObject({
          code: "source_unavailable",
          phase: "internal",
          retryable: true,
        });
      } finally {
        store.recordSkillPush = original;
      }

      // Disk matches v1 exactly, no receipt was recorded, and no new staging entry was left behind.
      expect(await fs.readFile(skillPath(name, "SKILL.md"), "utf8")).toBe(v1["SKILL.md"]);
      expect(await fs.readFile(skillPath(name, "keep.txt"), "utf8")).toBe("keep");
      expect(
        store.getSkillPushReceipt(
          SOURCE,
          AGENT,
          "ledger-fail-1",
          store.getSkillEpoch(SOURCE, AGENT),
        ),
      ).toBeNull();
      const stagingAfter = await fs.readdir(stagingBase).catch(() => [] as string[]);
      expect(stagingAfter).toEqual(stagingBefore);
    });

    // chmod 0555 on the parent stops unlinking there on POSIX, but Windows ignores a
    // directory's read-only attribute and the cleanup succeeds — so this fault injection is
    // POSIX-only. The invariant stays covered by the Linux and macOS CI runners.
    it.skipIf(process.platform === "win32")(
      "does not roll back a committed push when post-commit staging cleanup fails",
      async () => {
        const name = freshName("cleanupfail");
        const v1: Files = { "SKILL.md": skillMd(name, "v1") };
        const v2: Files = { "SKILL.md": skillMd(name, "v2") };
        await install(name, v1);

        const { chmodSync } = await import("node:fs");
        const stagingBase = path.join(skillsRoot(), ".rsi-staging");
        const original = store.recordSkillPush.bind(store);
        let chmodApplied = false;
        let createdBackupId: string | undefined;
        store.recordSkillPush = (...args) => {
          original(...args);
          // Make .rsi-staging read-only right after commit so the post-commit rm(stagingRoot) fails.
          chmodSync(stagingBase, 0o555);
          chmodApplied = true;
        };
        try {
          const res = await push(name, v2, hashOf(v1), { request_id: "cleanup-fail-1" });
          expect(res.status).toBe(200);
          const body = (await res.json()) as SkillsPushResponse;
          createdBackupId = body.backup_id;
          expect(body.applied).toEqual([name]);
          expect(body.backup_id).toBeDefined();
          expect(chmodApplied).toBe(true);
          // Confirm cleanup really failed (the staging entry was left behind) while the swap stayed.
          expect(await fs.readdir(stagingBase)).toContain(body.backup_id);
          expect(await fs.readFile(skillPath(name, "SKILL.md"), "utf8")).toBe(v2["SKILL.md"]);
          expect(store.getSkillBackup(body.backup_id!)).not.toBeNull();
          expect(
            store.getSkillPushReceipt(
              SOURCE,
              AGENT,
              "cleanup-fail-1",
              store.getSkillEpoch(SOURCE, AGENT),
            ),
          ).not.toBeNull();
        } finally {
          store.recordSkillPush = original;
          if (chmodApplied) {
            await fs.chmod(stagingBase, 0o755).catch(() => undefined);
            if (createdBackupId !== undefined) {
              await fs
                .rm(path.join(stagingBase, createdBackupId), { recursive: true, force: true })
                .catch(() => undefined);
            }
          }
        }
      },
    );
  });

  describe("skills.rollback", () => {
    /** An installed v1 replaced by a pushed v2; the backup holds v1. */
    async function updated() {
      const name = freshName("rolled");
      const v1: Files = { "SKILL.md": skillMd(name, "v1"), "keep.txt": "old" };
      const v2: Files = { "SKILL.md": skillMd(name, "v2") };
      await install(name, v1);
      const body = (await (await push(name, v2, hashOf(v1))).json()) as SkillsPushResponse;
      return { name, v1, v2, backupId: body.backup_id! };
    }

    it("restores the previous bytes atomically and removes the backup", async () => {
      const { name, v1, v2, backupId } = await updated();
      const res = await rollback(backupId, { [name]: hashOf(v2) });
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({
        restored: [name],
        removed: [],
        current_hashes: { [name]: hashOf(v1) },
        trust_state: "active",
      });
      expect(await fs.readFile(skillPath(name, "SKILL.md"), "utf8")).toBe(v1["SKILL.md"]);
      expect(await fs.readFile(skillPath(name, "keep.txt"), "utf8")).toBe("old");
      await expect(fs.stat(path.join(skillsRoot(), ".rsi-backups", backupId))).rejects.toThrow();
      await expect(
        fs.stat(path.join(skillsRoot(), ".rsi-staging", `rb-${backupId}`)),
      ).rejects.toThrow();
    });

    it("keeps the disk and the ledger consistent when the rollback record cannot be written", async () => {
      const { name, v1, v2, backupId } = await updated();
      const epoch = store.getSkillEpoch(SOURCE, AGENT);
      const original = store.recordSkillRollback.bind(store);
      store.recordSkillRollback = () => {
        throw new Error("simulated sqlite busy");
      };
      try {
        const failed = await rollback(backupId, { [name]: hashOf(v2) });
        expect(failed.status).toBe(503);
        expect(await errorOf(failed)).toMatchObject({
          code: "source_unavailable",
          phase: "internal",
          retryable: true,
        });
      } finally {
        store.recordSkillRollback = original;
      }

      // The failed rollback left the pushed version live, the backup in place, and the epoch alone.
      expect(await fs.readFile(skillPath(name, "SKILL.md"), "utf8")).toBe(v2["SKILL.md"]);
      await expect(fs.stat(skillPath(name, "keep.txt"))).rejects.toMatchObject({ code: "ENOENT" });
      await expect(
        fs.stat(path.join(skillsRoot(), ".rsi-backups", backupId, name)),
      ).resolves.toBeTruthy();
      expect(store.getSkillBackup(backupId)!.restoredAt).toBeNull();
      expect(store.getSkillEpoch(SOURCE, AGENT)).toBe(epoch);

      // A retry is now a normal rollback, and only it bumps the epoch.
      const retry = await rollback(backupId, { [name]: hashOf(v2) });
      expect(retry.status).toBe(200);
      expect(await fs.readFile(skillPath(name, "SKILL.md"), "utf8")).toBe(v1["SKILL.md"]);
      expect(store.getSkillEpoch(SOURCE, AGENT)).toBe(epoch + 1);
      expect(store.getSkillBackup(backupId)!.restoredAt).not.toBeNull();
    });

    it("deletes the directory when it rolls back a Skill the push created", async () => {
      const name = freshName("created");
      const files: Files = { "SKILL.md": skillMd(name) };
      const { backup_id } = (await (
        await push(name, files, "absent")
      ).json()) as SkillsPushResponse;
      const res = await rollback(backup_id!, { [name]: hashOf(files) });
      expect(res.status).toBe(200);
      expect(await res.json()).toMatchObject({
        restored: [],
        removed: [name],
        current_hashes: { [name]: "absent" },
      });
      await expect(fs.stat(skillPath(name))).rejects.toThrow();
    });

    it("refuses to overwrite a later hand edit, and the backup stays usable", async () => {
      const { name, v1, v2, backupId } = await updated();
      await fs.writeFile(skillPath(name, "SKILL.md"), "edited after the push");
      const edited = hashOf({ "SKILL.md": "edited after the push" });
      const refused = await rollback(backupId, { [name]: hashOf(v2) });
      expect(refused.status).toBe(409);
      expect(await errorOf(refused)).toMatchObject({
        code: "skill_conflict_detected",
        phase: "rollback",
        details: { name, expected: hashOf(v2), actual: edited },
      });
      expect(await fs.readFile(skillPath(name, "SKILL.md"), "utf8")).toBe("edited after the push");
      // Knowing the current state is consent to replace it.
      const accepted = await rollback(backupId, { [name]: edited });
      expect(accepted.status).toBe(200);
      expect(await fs.readFile(skillPath(name, "SKILL.md"), "utf8")).toBe(v1["SKILL.md"]);
    });

    it("a replay is already_restored, whatever the expected hashes say", async () => {
      const { name, v1, v2, backupId } = await updated();
      expect((await rollback(backupId, { [name]: hashOf(v2) })).status).toBe(200);
      const replay = await rollback(backupId, { [name]: hashOf(v2) });
      expect(replay.status).toBe(200);
      expect(await replay.json()).toEqual({
        restored: [name],
        removed: [],
        current_hashes: { [name]: hashOf(v1) },
        trust_state: "active",
        already_restored: true,
      });
    });

    it("retires the earlier request_ids, so the same one can push again", async () => {
      const name = freshName("epoch");
      const files: Files = { "SKILL.md": skillMd(name) };
      const first = (await (
        await push(name, files, "absent", { request_id: "epoch-1" })
      ).json()) as SkillsPushResponse;
      const replay = (await (
        await push(name, files, "absent", { request_id: "epoch-1" })
      ).json()) as SkillsPushResponse;
      expect(replay).toMatchObject({ backup_id: first.backup_id, already_applied: true });

      expect((await rollback(first.backup_id!, { [name]: hashOf(files) })).status).toBe(200);
      const again = await push(name, files, "absent", { request_id: "epoch-1" });
      expect(again.status).toBe(200);
      const fresh = (await again.json()) as SkillsPushResponse;
      expect(fresh.already_applied).toBeUndefined();
      expect(fresh.backup_id).not.toBe(first.backup_id);
      expect(await fs.readFile(skillPath(name, "SKILL.md"), "utf8")).toBe(files["SKILL.md"]);
    });

    it("an unknown backup, another source's backup, and unnamed hashes are refused", async () => {
      const { name, v2, backupId } = await updated();
      const unknown = await rollback("bak_nope", { [name]: "x" });
      expect(unknown.status).toBe(404);
      expect(await errorOf(unknown)).toMatchObject({ code: "backup_not_found", phase: "rollback" });

      const strangerToken = await mint(readOnlySource, "control", ["control:read", "skills:write"]);
      const stranger = await rollback(backupId, { [name]: hashOf(v2) }, {}, strangerToken);
      expect(stranger.status).toBe(404);
      expect((await errorOf(stranger)).code).toBe("backup_not_found");

      for (const body of [
        { backup_id: backupId },
        { backup_id: backupId, expected_current_hashes: {} },
        { backup_id: backupId, expected_current_hashes: { [name]: hashOf(v2) }, names: [] },
        {
          backup_id: backupId,
          expected_current_hashes: { [name]: hashOf(v2) },
          names: [name, name],
        },
        { backup_id: backupId, expected_current_hashes: { [name]: hashOf(v2) }, names: ["nope"] },
        { backup_id: "", expected_current_hashes: {} },
      ]) {
        const res = await call("/skills/rollback", body);
        expect(res.status).toBe(400);
        expect((await errorOf(res)).code).toBe("invalid_request");
      }
      // None of the refusals touched the Skill.
      expect(await fs.readFile(skillPath(name, "SKILL.md"), "utf8")).toBe(v2["SKILL.md"]);
    });

    it("deleting a source removes its .rsi-backups directories from disk", async () => {
      const disposable = "penguin-disposable-backups";
      await register(disposable);
      const dispControl = await mint(disposable, "control", ["control:read", "skills:write"]);
      const name = freshName("disposable");
      const v1: Files = { "SKILL.md": skillMd(name, "v1") };
      const v2: Files = { "SKILL.md": skillMd(name, "v2") };
      await install(name, v1);
      const pushed = await push(
        name,
        v2,
        hashOf(v1),
        {
          verification: proofFor({
            name,
            base: hashOf(v1),
            candidate: hashOf(v2),
            sourceId: disposable,
          }),
        },
        dispControl,
      );
      expect(pushed.status).toBe(200);
      const { backup_id } = (await pushed.json()) as SkillsPushResponse;
      const backupDir = path.join(skillsRoot(), ".rsi-backups", backup_id!);
      expect((await fs.stat(backupDir)).isDirectory()).toBe(true);

      expect((await admin.delete(`${ADMIN}/sources/${disposable}`)).status).toBe(204);
      await expect(fs.stat(backupDir)).rejects.toMatchObject({ code: "ENOENT" });
    });

    it("is 500 rollback_failed when the backup directory is gone, and changes nothing", async () => {
      const { name, v2, backupId } = await updated();
      await fs.rm(path.join(skillsRoot(), ".rsi-backups", backupId), { recursive: true });
      const res = await rollback(backupId, { [name]: hashOf(v2) });
      expect(res.status).toBe(500);
      expect(await errorOf(res)).toMatchObject({ code: "rollback_failed", phase: "rollback" });
      expect(await fs.readFile(skillPath(name, "SKILL.md"), "utf8")).toBe(v2["SKILL.md"]);
    });

    it("a source without rollback is 501 and a token without skills:write is 403", async () => {
      const off = await rollback(
        "bak_x",
        {},
        {},
        await mint(offSource, "control", ["skills:write"]),
      );
      expect(off.status).toBe(501);
      expect(await errorOf(off)).toMatchObject({
        code: "unsupported_capability",
        phase: "rollback",
      });
      const scope = await rollback("bak_x", {}, {}, readOnlyScope);
      expect(scope.status).toBe(403);
    });
  });
});
