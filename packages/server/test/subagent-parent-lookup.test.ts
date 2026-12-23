/**
 * What it costs to find the parent of a subagent's Session whose row is from before rows named it.
 * A data root holds thousands of Sessions, a third of them such subagents, so the cost is counted
 * here, never timed: the rows the database hands over and the Trace files opened.
 *
 * The rows are seeded as a server without `parent_session_id` left them. Every two hours a person's
 * Session runs for half an hour and spawns one subagent; another Session follows it. Only the
 * newest have Trace files, which is all a lookup among them may open.
 *
 * - Given such a data root, listing the Sessions opens no Trace and hands over as many rows per
 *   Session as it does among a tenth of them; a subagent's Session is listed as asking.
 * - Given one is opened, its parent's Trace alone is opened, and it is on its parent's mode from
 *   then on, in the list too. Opened again, it opens none.
 * - Given many are opened at once, each is looked up once, one Trace at a time.
 * - Given one whose parent is gone, only the Traces written since it was created are opened, once.
 * - Given a Session that names the subagent without having spawned it, it is not its parent.
 */
import fs from "node:fs/promises";
import type { DatabaseSync, StatementSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { sessionMeta, subagentEvent, userText } from "@prismshadow/penguin-core";
import type { AmspRecord } from "@prismshadow/penguin-core";
import type { SessionResponse, SessionsResponse } from "../src/api/types.js";
import { apiClient, createTestApp, provisionUser, writeTraceFile } from "./helpers.js";
import type { TestApp } from "./helpers.js";

const AGENT = "default_agent";
const DAY = "2026-10-11";
const MINUTE = 60_000;
const START = Date.UTC(2026, 0, 1);

type Kind = "a" | "b" | "c";

describe("the parents of subagents' Sessions stored without them", () => {
  let t: TestApp;
  let api: ReturnType<typeof apiClient>;
  let project: string;
  let opened: string[];

  beforeEach(async () => {
    t = await createTestApp();
    api = apiClient(t.app, (await provisionUser(t.app, "kin")).cookie);
    project = "kin-default_project";
    opened = [];
    t.deps.traceService.observeShardRead = (file) => opened.push(file);
    t.deps.traceService.observeLineRead = (file) => opened.push(file);
  });
  afterEach(() => t.cleanup());

  /** The Sessions of group `g`: `a` spawns `c`, `b` runs after both. */
  const id = (kind: Kind, g: number) =>
    `session-${DAY}-09-00-00-${kind}${String(g).padStart(5, "0")}`;
  const at = (g: number, minute: number) => new Date(START + (g * 120 + minute) * MINUTE);
  /** Which Session each Trace opened belongs to, a file read twice in a row counted once. */
  const readOf = () =>
    opened
      .map((file) => /-([abc]\d{5})_001\.jsonl$/.exec(file)?.[1])
      .filter((name, i, all) => name !== all[i - 1]);

  function seedRow(projectId: string, kind: Kind, g: number): void {
    const [from, to] = { a: [0, 30], b: [40, 50], c: [10, 10] }[kind] as [number, number];
    t.deps.sessionsRepo.insert({
      sessionId: id(kind, g),
      projectId,
      agentId: AGENT,
      provider: "custom",
      modelId: "m-x",
      workspace: "/tmp/kin",
      approvalMode: kind === "a" ? "read-only" : "allow-all",
      title: null,
      client: "web",
      hasTrace: true,
      createdAt: at(g, from).toISOString(),
      lastActiveAt: at(g, to).toISOString(),
    });
    t.deps.sessionSources.set(id(kind, g), kind === "c" ? "subagent" : "user");
  }

  /** Its Trace, last written when it was last active; `extra` follows the first prompt. */
  async function writeTrace(kind: Kind, g: number, extra: AmspRecord[] = []): Promise<void> {
    const meta = {
      session_id: id(kind, g),
      model_id: "m-x",
      provider: "custom",
      model_context_window: 1000,
      system_prompt: "",
      agent_state: "/tmp/a",
      workspace: "/tmp/kin",
      source: kind === "c" ? "subagent" : "user",
    };
    const file = await writeTraceFile(t.root, project, AGENT, DAY, id(kind, g), 1, [
      sessionMeta(meta as Parameters<typeof sessionMeta>[0]),
      userText("Work."),
      ...extra.map((record) => ({ ...record, timestamp: at(g, 10).toISOString() })),
    ]);
    const written = at(g, { a: 30, b: 50, c: 20 }[kind]);
    await fs.utimes(file, written, written);
  }

  /** The rows of the groups from `from` up to `to`. */
  function seedRows(from: number, to: number): void {
    t.deps.db.exec("BEGIN");
    for (let g = from; g < to; g++) {
      for (const kind of ["a", "b", "c"] as const) seedRow(project, kind, g);
    }
    t.deps.db.exec("COMMIT");
  }

  /** `groups` groups of Sessions, the last `traced` of them with their Traces. */
  async function seed(groups: number, traced: number): Promise<void> {
    seedRows(0, groups);
    for (let g = groups - traced; g < groups; g++) {
      await writeTrace("a", g, [subagentEvent(id("c", g))]);
      await writeTrace("b", g);
      await writeTrace("c", g);
    }
  }

  /** How many rows the database hands over while `fn` runs. */
  async function rowsRead(fn: () => Promise<unknown>): Promise<number> {
    let rows = 0;
    const db: DatabaseSync = t.deps.db;
    // Every statement's: the modules hold the connection's `prepare` from before any test ran.
    const statements = Object.getPrototypeOf(db.prepare("SELECT 1")) as StatementSync;
    const { get, all } = statements;
    const one = vi.spyOn(statements, "get").mockImplementation(function (
      this: StatementSync,
      ...args: Parameters<typeof get>
    ) {
      const row = get.apply(this, args);
      if (row !== undefined) rows++;
      return row;
    });
    const list = vi.spyOn(statements, "all").mockImplementation(function (
      this: StatementSync,
      ...args: Parameters<typeof all>
    ) {
      const found = all.apply(this, args);
      rows += found.length;
      return found;
    });
    try {
      await fn();
    } finally {
      one.mockRestore();
      list.mockRestore();
    }
    return rows;
  }

  async function list(projectId = project) {
    const res = await api.get(`/api/projects/${projectId}/agents/${AGENT}/sessions?order=activity`);
    expect(res.status).toBe(200);
    return ((await res.json()) as SessionsResponse).sessions;
  }
  const open = async (sessionId: string) =>
    ((await (await api.get(`/api/sessions/${sessionId}`)).json()) as SessionResponse).session;

  it("are not looked for by a list, whatever its length", { timeout: 60_000 }, async () => {
    await seed(100, 5);
    opened = [];
    let sessions: Awaited<ReturnType<typeof list>> = [];
    const few = await rowsRead(async () => (sessions = await list()));
    expect(sessions).toHaveLength(300);
    expect(opened).toEqual([]);
    expect(sessions.find((s) => s.sessionId === id("c", 99))!.approvalMode).toBe("always-ask");
    expect(sessions.find((s) => s.sessionId === id("b", 99))!.approvalMode).toBe("allow-all");

    seedRows(100, 1_000);
    const many = await rowsRead(async () => (sessions = await list()));
    expect(sessions).toHaveLength(3_000);
    expect(opened).toEqual([]);
    expect(many / 3_000).toBeLessThan((few / 300) * 1.1);
  });

  it("are found in one Trace when the Session is opened, once", { timeout: 60_000 }, async () => {
    await seed(1_000, 20);
    opened = [];
    const child = id("c", 990);
    expect((await open(child)).approvalMode).toBe("read-only");
    expect(readOf()).toEqual(["a00990"]);
    opened = [];
    expect((await open(child)).approvalMode).toBe("read-only");
    expect((await list()).find((s) => s.sessionId === child)!.approvalMode).toBe("read-only");
    expect(opened).toEqual([]);
  });

  it("are looked up one after the other, each once", async () => {
    await seed(30, 30);
    opened = [];
    const groups = Array.from({ length: 30 }, (_, g) => g);
    const modes = await Promise.all(
      [...groups, ...groups].map(async (g) => (await open(id("c", g))).approvalMode),
    );
    expect(new Set(modes)).toEqual(new Set(["read-only"]));
    // A file read again, or two at the same time, would be in here twice.
    expect(readOf().sort()).toEqual(groups.map((g) => `a${String(g).padStart(5, "0")}`));
  });

  it("that are gone are looked for once, in the Traces written since", async () => {
    await seed(30, 30);
    const child = id("c", 28);
    await t.deps.traceService.deleteSessionTraces(project, AGENT, id("a", 28));
    t.deps.sessionsRepo.deleteById(id("a", 28));
    opened = [];
    expect((await open(child)).approvalMode).toBe("always-ask");
    // Those of the day before it: the clock of a restored file may be a little off.
    expect(opened.length).toBeLessThan(40);
    expect(readOf()).not.toContain("a00010");
    expect(readOf()).not.toContain("a00029");
    opened = [];
    expect((await open(child)).approvalMode).toBe("always-ask");
    expect(opened).toEqual([]);
  });

  it("are the ones that spawned them, not one that names them", async () => {
    await seed(3, 3);
    // Active at the time, newer than the parent, and its Trace has the subagent's id in a prompt.
    seedRow(project, "b", 7);
    t.deps.db
      .prepare("UPDATE sessions SET created_at = ?, last_active_at = ? WHERE session_id = ?")
      .run(at(1, 5).toISOString(), at(1, 50).toISOString(), id("b", 7));
    await writeTrace("b", 7, [userText(`What does ${id("c", 1)} do?`)]);
    opened = [];
    expect((await open(id("c", 1))).approvalMode).toBe("read-only");
    expect(readOf()).toEqual(["b00007", "a00001"]);
  });
});
