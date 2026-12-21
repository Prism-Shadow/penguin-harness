/**
 * `penguin session subagents`, driven through `cli()` in-process against the fake server.
 * (The real route and the running rule behind it: packages/server's cli-session-subagents test.)
 *
 * - Given PENGUIN_SESSION_ID and no id, then the calling Session's children are listed, newest
 *   first, each with its subagent_id and running or idle, and no `[latest]` line is printed.
 * - Given an explicit id, then that Session's children are listed, not the caller's.
 * - Given neither, then the agent's most recent Session stands in, named on a `[latest]` line.
 * - Given `--running`, then only the running children are listed; with none running it says so.
 * - Given `--json`, then each child carries its full session id, its subagent_id, `running` and
 *   the times of its latest Task; a running child has no end time.
 * - Given the listing names a child's subagent_id, then that exact id is printed; without one,
 *   the 8-hex tail of its Session id stands in.
 * - Given more children than one page holds, then every page is read and all are listed.
 * - Given a Session with no subagents, then it says so and exits 0.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cli } from "../src/index.js";
import { getMessages } from "@prismshadow/penguin-server/cli";
import { FakeServer } from "@prismshadow/penguin-cli-runtime/testing";
import type { FakeSubagentChild } from "@prismshadow/penguin-cli-runtime/testing";

const t = getMessages("en");

let server: FakeServer;
let uninstall: () => void;
let stdout: string[];
let stderr: string[];
let outSpy: { mockRestore(): void };
let errSpy: { mockRestore(): void };

beforeEach(() => {
  server = new FakeServer();
  uninstall = server.install();
  stdout = [];
  stderr = [];
  outSpy = vi.spyOn(process.stdout, "write").mockImplementation((chunk) => {
    stdout.push(String(chunk));
    return true;
  });
  errSpy = vi.spyOn(process.stderr, "write").mockImplementation((chunk) => {
    stderr.push(String(chunk));
    return true;
  });
});
afterEach(() => {
  outSpy.mockRestore();
  errSpy.mockRestore();
  uninstall();
});

const out = () => stdout.join("");
const err = () => stderr.join("");
/** The table's data rows, split on the two-space gutter. */
const rows = () =>
  out()
    .trimEnd()
    .split("\n")
    .slice(1)
    .map((line) => line.split(/ {2,}/));

function child(tail: string, over: Partial<FakeSubagentChild> = {}): FakeSubagentChild {
  return {
    sessionId: `session-2026-12-18-09-00-00-${tail}`,
    agentId: "default_agent",
    spawnedAt: "2026-12-18T09:00:00.000Z",
    turnKey: "0.1",
    title: `child ${tail}`,
    running: false,
    taskBeganAt: "2026-12-18T09:00:01.000Z",
    lastTaskEnd: "2026-12-18T09:05:00.000Z",
    ...over,
  };
}

const RUNNING = child("aaaa0001", {
  title: "crawl the docs",
  running: true,
  lastTaskEnd: undefined,
});
const FINISHED = child("aaaa0002", { title: "summarize the logs" });

describe("penguin session subagents", () => {
  it("inside a Session, lists the calling Session's subagents newest first with their state", async () => {
    const parent = server.addSession({ sessionId: "session-2026-12-18-08-00-00-feed0001" });
    server.addSession({
      sessionId: "session-2026-12-18-08-30-00-feed0002",
      lastActiveAt: "2026-12-18T10:00:00.000Z",
    });
    server.subagents.set(parent.sessionId, [RUNNING, FINISHED]);
    process.env.PENGUIN_SESSION_ID = parent.sessionId;

    expect(await cli(["session", "subagents"])).toBe(0);
    expect(rows().map((r) => [r[0], r[2], r[3]])).toEqual([
      ["aaaa0002", "summarize the logs", t.subagents.stateIdle()],
      ["aaaa0001", "crawl the docs", t.subagents.stateRunning()],
    ]);
    expect(err()).not.toContain("[latest]");
  });

  it("an explicit id wins over the calling Session", async () => {
    const caller = server.addSession({ sessionId: "session-2026-12-18-08-00-00-feed0001" });
    const other = server.addSession({ sessionId: "session-2026-12-18-08-00-00-feed0003" });
    server.subagents.set(caller.sessionId, [RUNNING]);
    server.subagents.set(other.sessionId, [FINISHED]);
    process.env.PENGUIN_SESSION_ID = caller.sessionId;

    expect(await cli(["session", "subagents", other.sessionId])).toBe(0);
    expect(rows().map((r) => r[0])).toEqual(["aaaa0002"]);
  });

  it("outside a Session, falls back to the agent's most recent Session and names it", async () => {
    server.addSession({ sessionId: "session-2026-12-18-08-00-00-feed0001" });
    const latest = server.addSession({
      sessionId: "session-2026-12-18-08-30-00-feed0002",
      lastActiveAt: "2026-12-18T10:00:00.000Z",
    });
    server.subagents.set(latest.sessionId, [FINISHED]);

    expect(await cli(["session", "subagents"])).toBe(0);
    expect(rows().map((r) => r[0])).toEqual(["aaaa0002"]);
    expect(err()).toContain(latest.sessionId);
  });

  it("--running keeps only the running subagents, and says so when none runs", async () => {
    const parent = server.addSession({ sessionId: "session-2026-12-18-08-00-00-feed0001" });
    server.subagents.set(parent.sessionId, [RUNNING, FINISHED]);

    expect(await cli(["session", "subagents", parent.sessionId, "--running"])).toBe(0);
    expect(rows().map((r) => r[0])).toEqual(["aaaa0001"]);

    stdout.length = 0;
    server.subagents.set(parent.sessionId, [FINISHED]);
    expect(await cli(["session", "subagents", parent.sessionId, "--running"])).toBe(0);
    expect(out()).toBe(`${t.subagents.emptyRunning("feed0001")}\n`);
  });

  it("--json gives each subagent's full id, subagent_id, state and Task times", async () => {
    const parent = server.addSession({ sessionId: "session-2026-12-18-08-00-00-feed0001" });
    server.subagents.set(parent.sessionId, [RUNNING, FINISHED]);

    expect(await cli(["session", "subagents", parent.sessionId, "--json"])).toBe(0);
    expect(JSON.parse(out())).toEqual([
      {
        sessionId: FINISHED.sessionId,
        subagentId: "aaaa0002",
        agentId: "default_agent",
        title: "summarize the logs",
        running: false,
        taskBeganAt: FINISHED.taskBeganAt,
        lastTaskEnd: FINISHED.lastTaskEnd,
      },
      {
        sessionId: RUNNING.sessionId,
        subagentId: "aaaa0001",
        agentId: "default_agent",
        title: "crawl the docs",
        running: true,
        taskBeganAt: RUNNING.taskBeganAt,
      },
    ]);
  });

  it("prints the subagent_id the listing names, else the Session id's 8-hex tail", async () => {
    const parent = server.addSession({ sessionId: "session-2026-12-18-08-00-00-feed0001" });
    server.subagents.set(parent.sessionId, [
      child("aaaa0003", { subagentId: "subagent-legacy01" }),
      child("aaaa0004", { subagentId: null }),
    ]);

    expect(await cli(["session", "subagents", parent.sessionId])).toBe(0);
    expect(rows().map((r) => r[0])).toEqual(["aaaa0004", "subagent-legacy01"]);
  });

  it("reads every page of a long listing", async () => {
    const parent = server.addSession({ sessionId: "session-2026-12-18-08-00-00-feed0001" });
    const many = Array.from({ length: 130 }, (_, i) =>
      child(i.toString(16).padStart(8, "0"), { running: i === 0 }),
    );
    server.subagents.set(parent.sessionId, many);

    expect(await cli(["session", "subagents", parent.sessionId, "--running", "--json"])).toBe(0);
    // The oldest child, the only running one, sits on the second page.
    expect(JSON.parse(out()).map((r: { subagentId: string }) => r.subagentId)).toEqual([
      "00000000",
    ]);
    expect(server.requests.filter((r) => r.path.endsWith("/subagents"))).toHaveLength(2);
  });

  it("a Session with no subagents says so and exits 0", async () => {
    const parent = server.addSession({ sessionId: "session-2026-12-18-08-00-00-feed0001" });
    expect(await cli(["session", "subagents", parent.sessionId])).toBe(0);
    expect(out()).toBe(`${t.subagents.empty("feed0001")}\n`);
  });
});
