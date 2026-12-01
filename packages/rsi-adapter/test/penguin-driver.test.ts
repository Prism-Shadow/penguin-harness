/**
 * PenguinDriver against a real temporary data directory: a SQLite `web.db`, JSONL shards, and
 * `agent_state/system_config.yaml`. Assertions are on the snapshot a caller receives.
 */
import { createServer, type Server } from "node:http";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { SessionSnapshot, VisibilityMap } from "@prismshadow/rsi-protocol";
import { FULL_VISIBILITY } from "../src/config.js";
import { openAdapterDatabase, type AdapterDatabase } from "../src/db.js";
import { PenguinDriver } from "../src/drivers/penguin/driver.js";

const sqlite = process.getBuiltinModule("node:sqlite") as typeof import("node:sqlite");

const PROJECT = "proj";
const AGENT = "agent-1";
const SOURCE = "src-1";
const DATE = "2026-11-26";

const HIDDEN_MESSAGES: VisibilityMap = { ...FULL_VISIBILITY, messages: "unavailable" };

function record(
  type: string,
  payload: Record<string, unknown>,
  extra: Record<string, unknown> = {},
) {
  return { timestamp: "2026-11-26T10:00:00.000Z", type, payload, ...extra };
}

function line(value: unknown): string {
  return `${JSON.stringify(value)}\n`;
}

function shardPath(root: string, sessionId: string, index: number): string {
  const name = `${sessionId}_${String(index).padStart(3, "0")}.jsonl`;
  return path.join(root, "projects", PROJECT, "agents", AGENT, "traces", DATE, name);
}

function texts(snapshot: SessionSnapshot): string[] {
  return snapshot.records.flatMap((item) => {
    const payload = item.payload as { text?: unknown };
    return typeof payload.text === "string" ? [payload.text] : [];
  });
}

describe("PenguinDriver", () => {
  let root: string;
  let stateDir: string;
  let db: AdapterDatabase;
  let driver: PenguinDriver;
  let overlay: Server | undefined;

  const assign = (sessionId: string, content: string, metadata: string) =>
    db.assignRevision(SOURCE, sessionId, content, metadata);

  beforeEach(async () => {
    root = await mkdtemp(path.join(os.tmpdir(), "rsi-penguin-"));
    stateDir = path.join(root, "state");
    db = openAdapterDatabase(stateDir);
    await mkdir(path.join(root, "projects", PROJECT, "agents", AGENT, "agent_state"), {
      recursive: true,
    });
    await writeFile(
      path.join(root, "projects", PROJECT, "agents", AGENT, "agent_state", "system_config.yaml"),
      "name: agent-1\n",
    );

    const web = new sqlite.DatabaseSync(path.join(root, "web.db"));
    web.exec(`
      CREATE TABLE sessions (
        session_id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL,
        agent_id TEXT NOT NULL,
        workspace TEXT NOT NULL,
        created_at TEXT NOT NULL,
        last_active_at TEXT
      );
      CREATE TABLE trace_files (
        project_id TEXT NOT NULL,
        agent_id TEXT NOT NULL,
        session_id TEXT NOT NULL,
        file_index INTEGER NOT NULL,
        date TEXT NOT NULL,
        size_bytes INTEGER NOT NULL,
        PRIMARY KEY (project_id, agent_id, session_id, file_index)
      );
    `);
    const insertSession = web.prepare(
      `INSERT INTO sessions
         (session_id, project_id, agent_id, workspace, created_at, last_active_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
    );
    const insertShard = web.prepare(
      `INSERT INTO trace_files
         (project_id, agent_id, session_id, file_index, date, size_bytes)
       VALUES (?, ?, ?, ?, ?, ?)`,
    );
    insertSession.run(
      "s-new",
      PROJECT,
      AGENT,
      "/tmp/w",
      "2026-11-26T08:00:00.000Z",
      "2026-11-26T12:00:00.000Z",
    );
    insertSession.run(
      "s-old",
      PROJECT,
      AGENT,
      "/tmp/w",
      "2026-11-26T07:00:00.000Z",
      "2026-11-26T09:00:00.000Z",
    );
    insertSession.run(
      "s-rev",
      PROJECT,
      AGENT,
      "",
      "2026-11-26T08:00:00.000Z",
      "2026-11-26T08:00:00.000Z",
    );
    insertSession.run(
      "s-other-agent",
      PROJECT,
      "agent-2",
      "/tmp/w",
      "2026-11-26T08:00:00.000Z",
      "2026-11-26T13:00:00.000Z",
    );
    insertSession.run(
      "s-foreign",
      "other",
      AGENT,
      "/tmp/w",
      "2026-11-26T08:00:00.000Z",
      "2026-11-26T13:00:00.000Z",
    );
    insertShard.run(PROJECT, AGENT, "s-new", 1, DATE, 10);
    insertShard.run(PROJECT, AGENT, "s-new", 2, DATE, 10);
    insertShard.run(PROJECT, AGENT, "s-rev", 1, DATE, 10);
    web.close();

    const rich = [
      line(
        record("session_meta", {
          session_id: "s-new",
          provider: "custom",
          model_id: "m",
          system_prompt: "secret prompt",
        }),
      ),
      line(record("model_msg", { type: "text", role: "user", text: "hello" })),
      line(record("model_msg", { type: "partial_text", text: "partial-secret" })),
      line(
        record(
          "model_msg",
          { type: "text", role: "user", text: "hidden-origin" },
          { origin: ["parent"] },
        ),
      ),
      line(record("event_msg", { type: "subagent", session_id: "child-1" })),
      "not-json\n",
      '{"torn"',
    ].join("");
    await mkdir(path.dirname(shardPath(root, "s-new", 1)), { recursive: true });
    await writeFile(shardPath(root, "s-new", 1), rich);
    await writeFile(
      shardPath(root, "s-new", 2),
      line(record("model_msg", { type: "text", role: "assistant", text: "second" })),
    );
    await writeFile(shardPath(root, "s-rev", 1), line(record("event_msg", { type: "task_begin" })));

    driver = new PenguinDriver({
      penguinDataDir: root,
      sourceId: SOURCE,
      projectId: PROJECT,
      agentId: AGENT,
      visibility: FULL_VISIBILITY,
      statusOverlay: false,
    });
  });

  afterEach(async () => {
    driver.close();
    db.close();
    if (overlay !== undefined) {
      await new Promise<void>((resolve, reject) =>
        overlay!.close((error) => (error ? reject(error) : resolve())),
      );
      overlay = undefined;
    }
    await rm(root, { recursive: true, force: true });
  });

  it("lists the bound agent's sessions newest first and ignores other projects", async () => {
    const page = await driver.listTraces({ page: 1, page_size: 1 });
    expect(page.sessions.map((item) => item.session_id)).toEqual(["s-new"]);
    expect(page.has_more).toBe(true);
    expect(page.sessions[0]?.status).toBe("idle");
    const rest = await driver.listTraces({ page: 2, page_size: 1 });
    expect(rest.sessions.map((item) => item.session_id)).toEqual(["s-old"]);
    const last = await driver.listTraces({ page: 3, page_size: 1 });
    expect(last.sessions.map((item) => item.session_id)).toEqual(["s-rev"]);
    expect(last.has_more).toBe(false);
  });

  it("reads shards in order, dropping partials, origin records, a bad line, and a torn tail", async () => {
    const { snapshot } = await driver.pullTrace({ session_id: "s-new" }, assign);
    expect(texts(snapshot)).toEqual(["hello", "second"]);
    expect(texts(snapshot)).not.toContain("partial-secret");
    expect(texts(snapshot)).not.toContain("hidden-origin");
    expect(snapshot.child_sessions).toEqual([
      { session_id: "child-1", relation: "subagent", readable: true },
    ]);
    expect(snapshot.integrity).toEqual({ dropped_lines: 1, torn_tail: true });
    expect(snapshot.normalization).toBe("native");
    expect(snapshot.harness_type).toBe("penguin");
  });

  it("keeps a revision while the bytes are unchanged and advances it by one when they change", async () => {
    const first = await driver.pullTrace({ session_id: "s-rev" }, assign);
    const second = await driver.pullTrace({ session_id: "s-rev" }, assign);
    expect(first.snapshot.revision).toBe(1);
    expect(second.snapshot.revision).toBe(first.snapshot.revision);
    expect(second.snapshot.content_sha256).toBe(first.snapshot.content_sha256);
    expect(second.snapshot.metadata_sha256).toBe(first.snapshot.metadata_sha256);

    await writeFile(
      shardPath(root, "s-rev", 1),
      `${await readFile(shardPath(root, "s-rev", 1), "utf8")}${line(record("event_msg", { type: "task_end" }))}`,
    );
    const third = await driver.pullTrace({ session_id: "s-rev" }, assign);
    expect(third.snapshot.revision).toBe(first.snapshot.revision + 1);
    const fourth = await driver.pullTrace({ session_id: "s-rev" }, assign);
    expect(fourth.snapshot.revision).toBe(third.snapshot.revision);
  });

  it("hides message records when that domain is unavailable and says so", async () => {
    const hidden = new PenguinDriver({
      penguinDataDir: root,
      sourceId: SOURCE,
      projectId: PROJECT,
      agentId: AGENT,
      visibility: HIDDEN_MESSAGES,
      statusOverlay: false,
    });
    try {
      const { snapshot } = await hidden.pullTrace(
        { session_id: "s-new" },
        (id, content, metadata) => db.assignRevision("src-hidden", id, content, metadata),
      );
      expect(texts(snapshot)).toEqual([]);
      expect(
        snapshot.gaps?.some((gap) => gap.domain === "messages" && gap.reason === "unsupported"),
      ).toBe(true);
      const meta = snapshot.records.find((item) => item.type === "session_meta");
      expect(meta?.payload).not.toHaveProperty("system_prompt");
      expect(snapshot.child_sessions?.[0]?.session_id).toBe("child-1");
    } finally {
      hidden.close();
    }
  });

  it("falls back to idle when the status overlay cannot authenticate, and reports running when it can", async () => {
    overlay = createServer((req, res) => {
      const ok = req.headers.authorization === "Bearer overlay-token";
      res.writeHead(ok ? 200 : 401, { "content-type": "application/json" });
      res.end(JSON.stringify({ session: { status: ok ? "running" : "idle" } }));
    });
    await new Promise<void>((resolve) => overlay!.listen(0, "127.0.0.1", resolve));
    const address = overlay.address();
    const port = typeof address === "object" && address !== null ? address.port : 0;
    const serverUrl = `http://127.0.0.1:${port}`;

    const offline = new PenguinDriver({
      penguinDataDir: root,
      sourceId: SOURCE,
      projectId: PROJECT,
      agentId: AGENT,
      visibility: FULL_VISIBILITY,
      serverUrl,
      statusOverlay: true,
      statusTimeoutMs: 200,
    });
    try {
      const missed = await offline.pullTrace({ session_id: "s-rev" }, assign);
      expect(missed.snapshot.status).toBe("idle");
    } finally {
      offline.close();
    }

    await writeFile(path.join(root, "api-token"), "overlay-token\n");
    const live = new PenguinDriver({
      penguinDataDir: root,
      sourceId: SOURCE,
      projectId: PROJECT,
      agentId: AGENT,
      visibility: FULL_VISIBILITY,
      serverUrl,
      statusOverlay: true,
      statusTimeoutMs: 200,
    });
    try {
      const hit = await live.pullTrace({ session_id: "s-rev" }, assign);
      expect(hit.snapshot.status).toBe("running");
    } finally {
      live.close();
    }

    const refused = new PenguinDriver({
      penguinDataDir: root,
      sourceId: SOURCE,
      projectId: PROJECT,
      agentId: AGENT,
      visibility: FULL_VISIBILITY,
      serverUrl: "http://127.0.0.1:1",
      statusOverlay: true,
      statusTimeoutMs: 200,
    });
    try {
      const down = await refused.pullTrace({ session_id: "s-rev" }, assign);
      expect(down.snapshot.status).toBe("idle");
    } finally {
      refused.close();
    }
  });

  it("returns an empty list and session_not_found when web.db is absent", async () => {
    const emptyDir = path.join(root, "empty");
    await mkdir(emptyDir);
    const empty = new PenguinDriver({
      penguinDataDir: emptyDir,
      sourceId: SOURCE,
      projectId: PROJECT,
      visibility: FULL_VISIBILITY,
      statusOverlay: false,
    });
    try {
      const listed = await empty.listTraces({});
      expect(listed.sessions).toEqual([]);
      await expect(empty.pullTrace({ session_id: "s-new" }, assign)).rejects.toMatchObject({
        code: "session_not_found",
      });
    } finally {
      empty.close();
    }
  });

  it("resolves a skills directory only for an agent whose system_config.yaml exists", async () => {
    const skills = await driver.resolveSkillsDir(AGENT, "skills");
    expect(skills).toBe(
      path.join(root, "projects", PROJECT, "agents", AGENT, "agent_state", "skills"),
    );
    await expect(driver.resolveSkillsDir("../nope", "skills")).rejects.toMatchObject({
      code: "invalid_request",
    });
    await expect(driver.resolveSkillsDir("missing", "skills")).rejects.toMatchObject({
      code: "permission_denied",
    });
    const unbound = new PenguinDriver({
      penguinDataDir: root,
      sourceId: SOURCE,
      projectId: PROJECT,
      visibility: FULL_VISIBILITY,
      statusOverlay: false,
    });
    try {
      await expect(unbound.resolveSkillsDir("missing", "skills")).rejects.toMatchObject({
        code: "invalid_request",
      });
    } finally {
      unbound.close();
    }
    expect(driver.capabilities().traces.source_replay).toBe(true);
    expect(driver.capabilities().hooks).toEqual({ install: false, events: [] });
    expect(driver.capabilities().eval.run).toBe(false);
  });
});
