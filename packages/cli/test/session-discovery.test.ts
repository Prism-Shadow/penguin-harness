/**
 * CLI session discovery, activity ordering, internal-source filtering, and explicit reference
 * lookup across `penguin session ls`, `penguin session log`, `penguin session input`,
 * `penguin session rename`, `penguin run`, and `penguin chat --resume`:
 *
 * - Given an older-created session with newer `lastActiveAt` alongside a newer-created idle
 *   session and imported sessions `task-a` / `task-Z` tied on `lastActiveAt` across multiple
 *   agents, when `penguin session ls` runs, then it requests `?order=activity` and orders rows by
 *   `lastActiveAt` descending with code-point `sessionId` descending (`task-a` before `task-Z`)
 *   breaking ties.
 * - Given internal `subagent` and `company` sessions (whose `archived` flag is `false`) alongside
 *   an active `user` session and an archived `cli` (`penguin run`) session, when `penguin session ls`
 *   runs without `-a`, then only the active `user` session is shown; with `-a` / `--all`, the
 *   archived `cli` session is included while `subagent` and `company` remain excluded.
 * - Given `penguin run` followed by bare `penguin session log` and bare `penguin session input`,
 *   when newer `subagent` and `company` sessions also exist, then the `cli` session from
 *   `penguin run` is selected as `[latest]` while internal `subagent` and `company` sessions are
 *   skipped (including for bare `penguin session rename`).
 * - Given an agent whose only sessions are `subagent` and `company`, when bare `session log`,
 *   `session input`, `session rename`, or `chat --resume` runs, then each reports no sessions and
 *   exits 1 without picking an internal session.
 * - Given an older-created session that was active more recently than a newer-created session
 *   (plus newer `subagent` and `company` sessions), when bare `penguin chat --resume` runs, then
 *   it resumes the most recently active user-facing session.
 * - Given explicit `subagent` and `company` session references (full id or unique 8-hex fragment)
 *   or an exact imported id (`task-1` alongside `task-10`), when passed to `session log`,
 *   `session input`, or `chat --resume <ref>`, then the explicitly named session resolves and
 *   its own messages are read.
 * - Given a visible standard session whose 8-hex tail (`deadbeef`) collides with an imported
 *   hidden `subagent` session named `deadbeef` on another agent (even under `--agent-id`, or
 *   when an unrelated agent errors during cross-agent lookup, or alongside a leading-dash
 *   imported id `-t-deadbeef`), when `penguin session ls` or `--timeout 0` runs, then printed
 *   references and `[still running]` hints carry full / `--`-safe session IDs that resolve back
 *   to the intended session.
 */
import { PassThrough } from "node:stream";
import { Command } from "commander";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { assistantText } from "@prismshadow/penguin-core";
import { getMessages, type SessionInfo } from "@prismshadow/penguin-server/cli";
import { registerChatCommand } from "../src/commands/chat.js";
import { cli } from "../src/index.js";
import { FakeServer, type FakeSessionState } from "./fake-server.js";

const t = getMessages("en");

/**
 * Extends `FakeServer` with per-session `source` metadata and optional per-session transcripts
 * without altering `fake-server.ts`. Notice `FakeServer`'s per-agent GET `/sessions` returns rows
 * in `createdAt` order, so every scenario here also proves the CLI enforces activity order even
 * if an upstream response was ordered by creation time.
 */
class DiscoveryFakeServer extends FakeServer {
  readonly sources = new Map<string, SessionInfo["source"]>();
  readonly sessionHistories = new Map<string, unknown[]>();

  addSourcedSession(
    overrides: Partial<FakeSessionState> & {
      source?: SessionInfo["source"];
      messages?: unknown[];
    } = {},
  ): FakeSessionState {
    const { source, messages, ...rest } = overrides;
    const createdAt = rest.createdAt ?? "2026-08-25T10:00:00.000Z";
    const state = this.addSession({
      createdAt,
      lastActiveAt: rest.lastActiveAt ?? createdAt,
      ...rest,
    });
    if (source !== undefined) this.sources.set(state.sessionId, source);
    if (messages !== undefined) {
      this.sessionHistories.set(state.sessionId, messages);
      this.beforeHistoryRead = (s) => {
        this.history = this.sessionHistories.get(s.sessionId) ?? [];
      };
    }
    return state;
  }

  override addSession(overrides: Partial<FakeSessionState> = {}): FakeSessionState {
    const state = super.addSession(overrides);
    const lastReq = this.requests.at(-1);
    if (
      lastReq?.method === "POST" &&
      lastReq.path === `/api/projects/${state.projectId}/agents/${state.agentId}/sessions` &&
      typeof lastReq.body?.source === "string"
    ) {
      this.sources.set(state.sessionId, lastReq.body.source as SessionInfo["source"]);
    }
    return state;
  }

  override sessionInfo(s: FakeSessionState): Record<string, unknown> {
    const base = super.sessionInfo(s);
    const source = this.sources.get(s.sessionId);
    return source !== undefined ? { ...base, source } : base;
  }
}

let server: DiscoveryFakeServer;
let uninstall: () => void;
let savedLang: string | undefined;
let savedExitCode: number | string | null | undefined;
let stdout: string[];
let stderr: string[];
let outSpy: { mockRestore(): void };
let errSpy: { mockRestore(): void };

beforeEach(() => {
  savedLang = process.env.PENGUIN_LANG;
  savedExitCode = process.exitCode;
  delete process.env.PENGUIN_LANG;
  process.exitCode = 0;
  server = new DiscoveryFakeServer();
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
  if (savedLang === undefined) delete process.env.PENGUIN_LANG;
  else process.env.PENGUIN_LANG = savedLang;
  process.exitCode = savedExitCode ?? undefined;
});

const out = () => stdout.join("");
const err = () => stderr.join("");

async function driveChat(lines: string[], argv: string[] = []): Promise<string> {
  const stdin = new PassThrough();
  const realStdin = process.stdin;
  Object.defineProperty(process, "stdin", { value: stdin, configurable: true });
  const chunks: string[] = [];
  let promptCount = 0;
  const waiters: Array<() => void> = [];
  outSpy.mockRestore();
  outSpy = vi.spyOn(process.stdout, "write").mockImplementation((chunk) => {
    const text = String(chunk);
    chunks.push(text);
    if (text === "> ") promptCount++;
    for (const wake of waiters.splice(0)) wake();
    return true;
  });
  const waitForPrompt = (n: number): Promise<void> =>
    new Promise((resolve) => {
      const check = (): void => {
        if (promptCount >= n) resolve();
        else waiters.push(check);
      };
      check();
    });
  try {
    const program = new Command();
    program.exitOverride();
    registerChatCommand(program.command("chat"), t);
    const done = program.parseAsync(["node", "penguin", "chat", ...argv]);
    for (let i = 0; i < lines.length; i++) {
      const outcome = await Promise.race([
        waitForPrompt(i + 1).then(() => "prompt" as const),
        done.then(() => "done" as const),
      ]);
      if (outcome === "done") break;
      stdin.write(`${lines[i]}\n`);
    }
    await done;
    return chunks.join("");
  } finally {
    outSpy.mockRestore();
    outSpy = vi.spyOn(process.stdout, "write").mockImplementation((chunk) => {
      stdout.push(String(chunk));
      return true;
    });
    Object.defineProperty(process, "stdin", { value: realStdin, configurable: true });
  }
}

describe("CLI session discovery, ordering, and ref resolution", () => {
  it("penguin session ls requests order=activity and sorts by lastActiveAt desc, breaking ties by code-point sessionId desc across agents", async () => {
    server.agents.push({
      agentId: "helper_agent",
      name: "Helper",
      description: "",
      sessionCount: 0,
      activeSessionCount: 0,
      sessionActivity: [],
    });
    // Created earliest, but active most recently -> must come first.
    const olderCreatedActiveNow = server.addSourcedSession({
      sessionId: "session-2026-08-20-09-00-00-aaaa0001",
      source: "user",
      createdAt: "2026-08-20T09:00:00.000Z",
      lastActiveAt: "2026-08-26T15:00:00.000Z",
    });
    // Imported timestamps with sub-millisecond fractional digits (`12:00:00.000900Z` > `12:00:00Z`
    // even though `Date.parse` truncates both to the same millisecond and `"task-z" > "task-b"`
    // would sort `task-z` first if sub-millisecond digits were lost), plus timezone-less
    // `.000900` > `.000100` and invalid `24:00:00.500Z` ranked below all valid dates.
    const subMsNewer = server.addSourcedSession({
      sessionId: "task-b",
      agentId: "helper_agent",
      source: "user",
      createdAt: "2026-08-24T10:00:00Z",
      lastActiveAt: "2026-08-25T12:00:00.000900Z",
    });
    const tieSubMsBaseline = server.addSourcedSession({
      sessionId: "task-z",
      agentId: "default_agent",
      source: "user",
      createdAt: "2026-08-25T12:00:00Z",
      lastActiveAt: "2026-08-25T12:00:00Z",
    });
    // Tied on lastActiveAt instant (`12:00:00Z` === `12:00:00.000Z`) across agents, including
    // astral Unicode code points (`\u{10000}` code point 65536 > `\uE000` code point 57344, even
    // though UTF-16 code unit `0xE000 > 0xD800`) and ASCII (`"task-a" > "task-Z"`).
    const tieUnicodeAstral = server.addSourcedSession({
      sessionId: "adopted-\u{10000}",
      agentId: "helper_agent",
      source: "user",
      createdAt: "2026-08-25T12:00:00Z",
      lastActiveAt: "2026-08-25T12:00:00Z",
    });
    const tieUnicodeBmpPrivate = server.addSourcedSession({
      sessionId: "adopted-\uE000",
      agentId: "default_agent",
      source: "user",
      createdAt: "2026-08-25T12:00:00Z",
      lastActiveAt: "2026-08-25T12:00:00.000Z",
    });
    const tieAsciiLowerOnFirstAgent = server.addSourcedSession({
      sessionId: "task-Z",
      agentId: "default_agent",
      source: "user",
      createdAt: "2026-08-25T12:00:00Z",
      lastActiveAt: "2026-08-25T12:00:00Z",
    });
    const tieAsciiHigherOnSecondAgent = server.addSourcedSession({
      sessionId: "task-a",
      agentId: "helper_agent",
      source: "user",
      createdAt: "2026-08-24T12:00:00.000Z",
      lastActiveAt: "2026-08-25T12:00:00.000Z",
    });
    const tzLessSubMsHigher = server.addSourcedSession({
      sessionId: "tzless-low-id",
      source: "user",
      createdAt: "2026-08-24T08:00:00",
      lastActiveAt: "2026-08-24T08:00:00.000900",
    });
    const tzLessSubMsLower = server.addSourcedSession({
      sessionId: "tzless-zzz-id",
      source: "user",
      createdAt: "2026-08-24T08:00:00",
      lastActiveAt: "2026-08-24T08:00:00.000100",
    });
    // Created more recently than `olderCreatedActiveNow`, idle since creation -> comes after valid newer activity.
    const newerCreatedIdle = server.addSourcedSession({
      sessionId: "session-2026-08-23-08-00-00-dddd0001",
      source: "user",
      createdAt: "2026-08-23T08:00:00.000Z",
      lastActiveAt: "2026-08-23T08:00:00.000Z",
    });
    // Invalid `24:00:00.500Z`, rolled-over `2026-02-30T00:00:00Z`, and `"unknown"` sort strictly
    // after all valid timestamps (never overflowing `02-30` ahead of March 1).
    const validMarch1 = server.addSourcedSession({
      sessionId: "march-1-valid",
      source: "user",
      createdAt: "2026-03-01T00:00:00.000Z",
      lastActiveAt: "2026-03-01T00:00:00.000Z",
    });
    const invalidFeb30 = server.addSourcedSession({
      sessionId: "adopted-feb-30",
      source: "user",
      createdAt: "2026-02-30T00:00:00Z",
      lastActiveAt: "2026-02-30T00:00:00Z",
    });
    const invalid24Frac = server.addSourcedSession({
      sessionId: "adopted-24-frac",
      source: "user",
      createdAt: "2026-08-27T24:00:00.500Z",
      lastActiveAt: "2026-08-27T24:00:00.500Z",
    });
    const malformedStamp = server.addSourcedSession({
      sessionId: "adopted-malformed",
      source: "user",
      createdAt: "unknown",
      lastActiveAt: "unknown",
    });

    expect(await cli(["session", "ls", "--json"])).toBe(0);
    const rows = JSON.parse(out()) as SessionInfo[];
    expect(rows.map((r) => r.sessionId)).toEqual([
      olderCreatedActiveNow.sessionId,
      subMsNewer.sessionId,
      tieSubMsBaseline.sessionId,
      tieAsciiHigherOnSecondAgent.sessionId,
      tieAsciiLowerOnFirstAgent.sessionId,
      tieUnicodeAstral.sessionId,
      tieUnicodeBmpPrivate.sessionId,
      tzLessSubMsHigher.sessionId,
      tzLessSubMsLower.sessionId,
      newerCreatedIdle.sessionId,
      validMarch1.sessionId,
      malformedStamp.sessionId,
      invalid24Frac.sessionId,
      invalidFeb30.sessionId,
    ]);

    const listReqs = server.requests.filter(
      (r) => r.method === "GET" && /\/agents\/[^/]+\/sessions$/.test(r.path),
    );
    expect(listReqs.map((r) => r.search)).toEqual(["?order=activity", "?order=activity"]);
  });

  it("penguin session ls and ls -a exclude internal subagent and company sessions while preserving cli sessions under -a", async () => {
    const activeUser = server.addSourcedSession({
      sessionId: "session-2026-08-25-10-00-00-1111aaaa",
      source: "user",
      archived: false,
      lastActiveAt: "2026-08-25T10:00:00.000Z",
    });
    // Mirrors SessionService.toInfo: listCategory("subagent" | "company", ...) === null -> archived: false.
    server.addSourcedSession({
      sessionId: "session-2026-08-25-11-00-00-2222bbbb",
      source: "subagent",
      archived: false,
      lastActiveAt: "2026-08-25T11:00:00.000Z",
    });
    server.addSourcedSession({
      sessionId: "session-2026-08-25-12-00-00-3333cccc",
      source: "company",
      archived: false,
      lastActiveAt: "2026-08-25T12:00:00.000Z",
    });
    expect(await cli(["run", "-m", "background job", "--background"])).toBe(0);
    const cliRun = [...server.sessions.values()].at(-1)!;
    cliRun.lastActiveAt = "2026-08-25T13:00:00.000Z";

    stdout.length = 0;
    expect(await cli(["session", "ls", "--json"])).toBe(0);
    expect((JSON.parse(out()) as SessionInfo[]).map((r) => r.sessionId)).toEqual([
      activeUser.sessionId,
    ]);

    stdout.length = 0;
    expect(await cli(["session", "ls", "--all", "--json"])).toBe(0);
    expect((JSON.parse(out()) as SessionInfo[]).map((r) => r.sessionId)).toEqual([
      cliRun.sessionId,
      activeUser.sessionId,
    ]);
  });

  it("bare session log, input, and rename pick the most recently active user-facing session (including penguin run) and skip subagent/company", async () => {
    server.history = [assistantText("run reply")];
    server.addSourcedSession({
      sessionId: "session-2026-08-24-09-00-00-aaaa1111",
      source: "user",
      createdAt: "2026-08-24T09:00:00.000Z",
      lastActiveAt: "2026-08-24T09:00:00.000Z",
    });

    // `penguin run` opens a `source: "cli"` (`archived: true`) session.
    expect(await cli(["run", "-m", "check build", "--background"])).toBe(0);
    const runSession = [...server.sessions.values()].at(-1)!;
    runSession.lastActiveAt = "2026-08-25T14:00:00.000Z";

    // Newer internal sessions spawned afterward must NOT hijack `[latest]`.
    server.addSourcedSession({
      sessionId: "session-2026-08-25-15-00-00-bbbb2222",
      source: "subagent",
      createdAt: "2026-08-25T15:00:00.000Z",
      lastActiveAt: "2026-08-25T15:00:00.000Z",
    });
    server.addSourcedSession({
      sessionId: "session-2026-08-25-16-00-00-cccc3333",
      source: "company",
      createdAt: "2026-08-25T16:00:00.000Z",
      lastActiveAt: "2026-08-25T16:00:00.000Z",
    });

    stdout.length = 0;
    stderr.length = 0;
    expect(await cli(["session", "log"])).toBe(0);
    expect(err()).toContain(t.client.latestSession(runSession.sessionId));
    expect(out()).toContain("run reply");

    stdout.length = 0;
    stderr.length = 0;
    expect(await cli(["session", "input", "--json"])).toBe(0);
    expect(JSON.parse(out())).toMatchObject({
      sessionId: runSession.sessionId,
      text: "run reply",
    });

    stdout.length = 0;
    stderr.length = 0;
    expect(await cli(["session", "rename", "-t", "Build check"])).toBe(0);
    expect(runSession.title).toBe("Build check");
  });

  it("reports no sessions when an agent only has internal subagent and company sessions", async () => {
    server.addSourcedSession({
      sessionId: "session-2026-08-25-10-00-00-50ba0001",
      source: "subagent",
    });
    server.addSourcedSession({
      sessionId: "session-2026-08-25-11-00-00-c03b0001",
      source: "company",
    });

    for (const argv of [
      ["session", "log"],
      ["session", "input"],
      ["session", "rename", "-t", "Should fail"],
    ]) {
      stderr.length = 0;
      process.exitCode = 0;
      expect(await cli(argv)).toBe(1);
      expect(err()).toContain(t.client.noSessionsYet("default_agent", "default_project"));
    }

    process.exitCode = 0;
    const chatOut = await driveChat(["/exit"], ["--resume"]);
    expect(process.exitCode).toBe(1);
    expect(chatOut).toContain(t.resumeNoSession());
    process.exitCode = 0;
  });

  it("bare chat --resume picks the most recently active user-facing session rather than a newer-created or internal session", async () => {
    const activeOlderCreated = server.addSourcedSession({
      sessionId: "session-2026-08-20-09-00-00-ca700001",
      source: "user",
      createdAt: "2026-08-20T09:00:00.000Z",
      lastActiveAt: "2026-08-26T12:00:00.000Z",
    });
    server.addSourcedSession({
      sessionId: "session-2026-08-25-09-00-00-ca700002",
      source: "user",
      createdAt: "2026-08-25T09:00:00.000Z",
      lastActiveAt: "2026-08-25T09:00:00.000Z",
    });
    server.addSourcedSession({
      sessionId: "session-2026-08-26-18-00-00-50ba0002",
      source: "subagent",
      createdAt: "2026-08-26T18:00:00.000Z",
      lastActiveAt: "2026-08-26T18:00:00.000Z",
    });

    const chatOut = await driveChat(["/exit"], ["--resume"]);
    expect(chatOut).toContain(t.resumedBanner(activeOlderCreated.sessionId, 0));
  });

  it("explicit session refs inspect subagent and company sessions by distinct transcript and resolve exact imported ids alongside superstrings", async () => {
    const subagent = server.addSourcedSession({
      sessionId: "session-2026-08-25-10-00-00-50ba9999",
      source: "subagent",
      messages: [assistantText("subagent-only transcript")],
    });
    const company = server.addSourcedSession({
      sessionId: "session-2026-08-25-10-05-00-c03b8888",
      source: "company",
      messages: [assistantText("company-desk transcript")],
    });
    server.addSourcedSession({
      sessionId: "task-10",
      source: "user",
      messages: [assistantText("superstring transcript")],
    });
    const exactImported = server.addSourcedSession({
      sessionId: "task-1",
      source: "user",
      messages: [assistantText("exact task-1 transcript")],
    });

    // Full subagent id and unique 8-hex fragment both fetch the subagent's own messages.
    expect(await cli(["session", "log", subagent.sessionId])).toBe(0);
    expect(out()).toContain("subagent-only transcript");
    expect(out()).not.toContain("company-desk transcript");

    stdout.length = 0;
    expect(await cli(["session", "log", "50ba9999"])).toBe(0);
    expect(out()).toContain("subagent-only transcript");

    // Explicit company session fragment resolves and reads its own transcript too.
    stdout.length = 0;
    expect(await cli(["session", "log", "c03b8888"])).toBe(0);
    expect(out()).toContain("company-desk transcript");
    expect(
      server.requests.some(
        (r) => r.method === "GET" && r.path === `/api/sessions/${company.sessionId}/messages`,
      ),
    ).toBe(true);

    // Exact imported `task-1` resolves even with `task-10` present, across log / input / chat --resume.
    stdout.length = 0;
    expect(await cli(["session", "input", "task-1", "--json"])).toBe(0);
    expect(JSON.parse(out())).toMatchObject({
      sessionId: exactImported.sessionId,
      text: "exact task-1 transcript",
    });

    const chatOut = await driveChat(["/exit"], ["--resume", "task-1"]);
    expect(chatOut).toContain(t.resumedBanner("task-1", 1));
    expect(chatOut).toContain("exact task-1 transcript");

    // Resuming a leading-dash session (`--verbose`) prints an `id/--verbose` resume command
    // carrying `--server` so replaying the hint opens `--verbose` rather than toggling verbose
    // mode and resuming `[latest]`.
    server.addSourcedSession({
      sessionId: "--verbose",
      source: "user",
      lastActiveAt: "2026-08-20T09:00:00.000Z",
      messages: [assistantText("verbose-named session transcript")],
    });
    const dashChatOut = await driveChat(
      ["/exit"],
      ["--resume", "id/--verbose", "--server", "http://127.0.0.1:7399/ignored"],
    );
    expect(dashChatOut).toContain(
      "penguin chat --resume id/--verbose --server http://127.0.0.1:7399",
    );
    const replayedOut = await driveChat(["/exit"], ["--resume", "id/--verbose"]);
    expect(replayedOut).toContain(t.resumedBanner("--verbose", 1));
  });

  it("penguin session ls avoids cross-agent downloads on --agent-id, formats colliding/whitespace/dash refs as id/<payload>, and preserves exact scope in hints", async () => {
    server.agents.push({
      agentId: "worker_agent",
      name: "Worker",
      description: "",
      sessionCount: 0,
      activeSessionCount: 0,
      sessionActivity: [],
    });
    const visible = server.addSourcedSession({
      sessionId: "session-2026-08-25-10-00-00-deadbeef",
      agentId: "default_agent",
      source: "user",
      title: "Visible chat",
    });
    const uniqueVisible = server.addSourcedSession({
      sessionId: "session-2026-08-25-11-00-00-cafe1234",
      agentId: "default_agent",
      source: "user",
      title: "Unique tail",
    });
    const hiddenImportedSubagent = server.addSourcedSession({
      sessionId: "deadbeef",
      agentId: "worker_agent",
      source: "subagent",
      title: "Hidden subagent",
    });

    // Project-wide `ls` detects the cross-agent collision (`deadbeef`) and prints `visible` in
    // full while shortening `uniqueVisible` to `cafe1234`.
    expect(await cli(["session", "ls"])).toBe(0);
    const projectTable = out();
    expect(projectTable).toContain(visible.sessionId);
    expect(projectTable).toContain("cafe1234");
    expect(projectTable).not.toContain(uniqueVisible.sessionId);
    expect(projectTable).not.toContain("Hidden subagent");

    // `--agent-id default_agent` fetches ONLY `default_agent` (1 GET, no cross-agent downloads)
    // and prints full session IDs because uniqueness across unfetched agents is unknown.
    stdout.length = 0;
    server.requests.length = 0;
    expect(await cli(["session", "ls", "--agent-id", "default_agent"])).toBe(0);
    expect(server.requests.map((r) => `${r.method} ${r.path}`)).toEqual([
      "GET /api/projects/default_project/agents/default_agent/sessions",
    ]);
    expect(out()).toContain(visible.sessionId);
    expect(out()).toContain(uniqueVisible.sessionId);

    // Copying the printed ID from `ls` renames the visible session, never the hidden subagent;
    // passing the exact `deadbeef` ID still targets the exact imported session.
    expect(await cli(["session", "rename", visible.sessionId, "-t", "Renamed visible"])).toBe(0);
    expect(visible.title).toBe("Renamed visible");
    expect(hiddenImportedSubagent.title).toBe("Hidden subagent");

    expect(await cli(["session", "rename", "deadbeef", "-t", "Renamed exact subagent"])).toBe(0);
    expect(hiddenImportedSubagent.title).toBe("Renamed exact subagent");
    expect(visible.title).toBe("Renamed visible");

    // Leading-dash, literal `id:review` (non-breaking!), trailing-space (`"draft "` vs `"draft  "`),
    // and Unicode/spaced adopted IDs print losslessly and round-trip.
    const leadingDash = server.addSourcedSession({
      sessionId: "-t-deadbeef",
      agentId: "default_agent",
      source: "user",
      status: "running",
      title: "Dash imported",
      messages: [assistantText("dash transcript")],
    });
    const dashMessageFlag = server.addSourcedSession({
      sessionId: "-m-deadbeef",
      agentId: "default_agent",
      source: "user",
      title: "Dash m",
      messages: [assistantText("poll reply from -m-deadbeef")],
    });
    server.addSourcedSession({
      sessionId: "other-m-deadbeef",
      agentId: "default_agent",
      source: "user",
      title: "Other m",
    });
    const dashJsonFlag = server.addSourcedSession({
      sessionId: "--json",
      agentId: "default_agent",
      source: "user",
      title: "Dash json",
    });
    const dashStandardShape = server.addSourcedSession({
      sessionId: "-session-2026-08-25-10-00-00-1234abcd",
      agentId: "default_agent",
      source: "user",
      title: "Dash standard shape",
    });
    const literalIdPrefix = server.addSourcedSession({
      sessionId: "id:review",
      agentId: "default_agent",
      source: "user",
      title: "Literal id prefix",
    });
    const plainReview = server.addSourcedSession({
      sessionId: "review",
      agentId: "default_agent",
      source: "user",
      title: "Plain review",
    });
    const draftOneSpace = server.addSourcedSession({
      sessionId: "draft ",
      agentId: "default_agent",
      source: "user",
      title: "Draft one space",
    });
    const draftTwoSpaces = server.addSourcedSession({
      sessionId: "draft  ",
      agentId: "default_agent",
      source: "user",
      title: "Draft two spaces",
    });
    const plainDraft = server.addSourcedSession({
      sessionId: "draft",
      agentId: "default_agent",
      source: "user",
      title: "Plain draft",
    });
    const spacedAdopted = server.addSourcedSession({
      sessionId: "release draft-deadbeef",
      agentId: "default_agent",
      source: "user",
      status: "running",
      title: "Spaced adopted",
    });

    stdout.length = 0;
    expect(await cli(["session", "ls"])).toBe(0);
    expect(out()).toContain("id/-t-deadbeef");
    expect(out()).toContain("id/-m-deadbeef");
    expect(out()).toContain("id/--json");
    expect(out()).toContain("id/-session-2026-08-25-10-00-00-1234abcd");
    expect(out()).toContain("id:review");
    expect(out()).toContain("id/draft.20 ");
    expect(out()).toContain("id/draft.20.20");

    // Non-breaking `id:review` and visibly distinct trailing-space IDs (`id/draft.20` vs `id/draft.20.20`).
    expect(await cli(["session", "rename", "id:review", "-t", "Renamed id:review"])).toBe(0);
    expect(literalIdPrefix.title).toBe("Renamed id:review");
    expect(plainReview.title).toBe("Plain review");

    expect(await cli(["session", "rename", "id/draft.20", "-t", "One space title"])).toBe(0);
    expect(draftOneSpace.title).toBe("One space title");
    expect(draftTwoSpaces.title).toBe("Draft two spaces");
    expect(plainDraft.title).toBe("Plain draft");

    // Bare `session rename` with trailing-space `PENGUIN_SESSION_ID = "draft "` renames `"draft "`
    // (`PATCH /api/sessions/draft%20`), never `"draft"`, and enforces `PENGUIN_PROJECT_ID` so a
    // caller session in another project is rejected before any `PATCH` fires.
    process.env.PENGUIN_SESSION_ID = "draft ";
    const prevFetch = globalThis.fetch;
    globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      const headers = new Headers(init?.headers);
      if (headers.get("x-penguin-host-project") === "other_project") {
        return Response.json(
          {
            error: {
              code: "session_not_found",
              message: "Session does not exist or you do not have access.",
            },
          },
          { status: 404 },
        );
      }
      return prevFetch(input, init);
    }) as typeof globalThis.fetch;
    try {
      expect(await cli(["session", "rename", "-t", "Caller trailing space"])).toBe(0);
      expect(draftOneSpace.title).toBe("Caller trailing space");
      expect(plainDraft.title).toBe("Plain draft");

      process.env.PENGUIN_PROJECT_ID = "other_project";
      stderr.length = 0;
      expect(await cli(["session", "rename", "-t", "Cross-project hijack"])).toBe(1);
      expect(err()).toContain("session_not_found");
      expect(draftOneSpace.title).toBe("Caller trailing space");
    } finally {
      globalThis.fetch = prevFetch;
      delete process.env.PENGUIN_PROJECT_ID;
      delete process.env.PENGUIN_SESSION_ID;
    }

    // Adopted IDs containing control characters (`\t`) never emit raw control bytes in
    // `session rename`, `chat --resume`, or `run --background`.
    const tabSession = server.addSourcedSession({
      sessionId: "tab\tid-deadbeef",
      agentId: "default_agent",
      source: "user",
      title: "Tab row",
      createdAt: "2026-08-25T07:50:00.000Z",
      lastActiveAt: "2026-08-25T07:50:00.000Z",
    });
    stdout.length = 0;
    expect(await cli(["session", "rename", "id/tab.09id-deadbeef", "-t", "Clean rename"])).toBe(0);
    expect(tabSession.title).toBe("Clean rename");
    expect(out()).toContain("tab\\x09id-deadbeef");
    expect(out()).not.toContain("\t");

    const tabChatOut = await driveChat(["/exit"], ["--resume", "id/tab.09id-deadbeef"]);
    expect(tabChatOut).toContain("tab\\x09id-deadbeef");
    expect(tabChatOut).not.toContain("\t");

    stdout.length = 0;
    expect(
      await cli(["run", "--session", "id/tab.09id-deadbeef", "-m", "bg", "--background"]),
    ).toBe(0);
    expect(out().trim()).toBe("id/tab.09id-deadbeef");

    const umlautSession = server.addSourcedSession({
      sessionId: "München",
      agentId: "default_agent",
      source: "user",
      title: "Umlaut row",
      createdAt: "2026-08-25T07:45:00.000Z",
      lastActiveAt: "2026-08-25T07:45:00.000Z",
    });
    stdout.length = 0;
    expect(
      await cli(["run", "--session", umlautSession.sessionId, "-m", "bg", "--background"]),
    ).toBe(0);
    expect(out().trim()).toBe("München");

    expect(await cli(["session", "rename", "id/-t-deadbeef", "-t", "Copied from ls"])).toBe(0);
    expect(leadingDash.title).toBe("Copied from ls");
    expect(uniqueVisible.title).toBe("Unique tail");

    expect(await cli(["session", "rename", "id/--json", "-t", "Renamed json row"])).toBe(0);
    expect(dashJsonFlag.title).toBe("Renamed json row");
    expect(uniqueVisible.title).toBe("Unique tail");

    expect(
      await cli([
        "session",
        "rename",
        "id/-session-2026-08-25-10-00-00-1234abcd",
        "-t",
        "Renamed dash std",
      ]),
    ).toBe(0);
    expect(dashStandardShape.title).toBe("Renamed dash std");

    // Polling `id/-m-deadbeef` prints its last reply and posts NO task anywhere.
    stdout.length = 0;
    expect(await cli(["session", "input", "id/-m-deadbeef"])).toBe(0);
    expect(out()).toContain("poll reply from -m-deadbeef");
    expect(dashMessageFlag.tasks).toHaveLength(0);
    expect(uniqueVisible.tasks).toHaveLength(0);

    // Raw `-t-deadbeef -t ...` and `-m-deadbeef -m ...` without `id/` or `--` fail with clean
    // localized diagnostics in both `en` and `zh` (no English Commander wrapper) and never mutate
    // `[latest]`.
    stderr.length = 0;
    expect(await cli(["session", "rename", "-t-deadbeef", "-t", "Should not land"])).toBe(1);
    expect(err()).toContain("id/...");
    expect(leadingDash.title).toBe("Copied from ls");

    process.env.PENGUIN_LANG = "zh";
    stderr.length = 0;
    expect(await cli(["session", "rename", "-t-deadbeef", "-t", "不应生效"])).toBe(1);
    expect(err().split("\n")[0]).toBe(
      "[错误] 选项 -t, --title 不能重复指定（以 - 开头的 session id 请前置 --，或使用 `penguin session ls` 显示的 id/... 引用）",
    );
    expect(err()).not.toContain("is invalid");

    stderr.length = 0;
    expect(await cli(["session", "input", "-m-deadbeef", "-m", "不应发送"])).toBe(1);
    expect(err().split("\n")[0]).toBe(
      "[错误] 选项 -m, --message 不能重复指定（以 - 开头的 session id 请前置 --，或使用 `penguin session ls` 显示的 id/... 引用）",
    );
    expect(err()).not.toContain("is invalid");
    expect(dashMessageFlag.tasks).toHaveLength(0);
    expect(uniqueVisible.tasks).toHaveLength(0);
    delete process.env.PENGUIN_LANG;

    // `stillRunning` preserves bare fragments (`"deadbeef"`, `"Mün"`) for external modules,
    // encodes spaced or curly-quote fragments as `frag/<payload>` (preserving substring lookup),
    // preserves bare standard `<full-id>` when opened via fast path, and emits `id/<full-id>` when
    // resolved by fragment or `id/...` while rejecting `$`-bearing `--server` origins.
    expect(t.client.stillRunning("deadbeef")).toContain("penguin session input deadbeef");
    expect(t.client.stillRunning("Mün")).toContain("penguin session input Mün");
    expect(t.client.stillRunning("draft-dead")).toContain("penguin session input draft-dead");
    expect(t.client.stillRunning("release draft")).toContain(
      "penguin session input frag/release.20draft",
    );
    expect(t.client.stillRunning("O’Brien")).toContain("penguin session input frag/O.u2019Brien");

    stdout.length = 0;
    expect(await cli(["session", "input", "frag/release.20draft", "--timeout", "0"])).toBe(0);
    expect(out()).toContain("id/release.20draft-deadbeef");

    // Fragment-resolved standard ID emits `id/<full-id>` so replay preserves host-project binding.
    uniqueVisible.status = "running";
    stdout.length = 0;
    expect(await cli(["session", "input", "cafe1234", "--timeout", "0"])).toBe(0);
    expect(out()).toContain(`id/${uniqueVisible.sessionId}`);
    uniqueVisible.status = "idle";

    // Unconfigured `$` in `--server` fails up front as an invalid server URL.
    stderr.length = 0;
    expect(await cli(["session", "ls", "--server", "https://qa$stage.example"])).toBe(1);
    expect(err()).toContain("qa$stage.example");

    stdout.length = 0;
    expect(
      await cli([
        "session",
        "input",
        visible.sessionId,
        "-m",
        "ping",
        "--timeout",
        "0",
        "--project-id",
        "QA$stage",
        "--server",
        "http://[::1]:7399/ignored?secret=1",
      ]),
    ).toBe(0);
    expect(out()).toContain(
      `penguin session input --project-id default_project --server "http://[::1]:7399" ${visible.sessionId}`,
    );
    expect(out()).not.toContain("$stage");
    expect(out()).not.toContain("secret=1");

    stdout.length = 0;
    process.env.PENGUIN_PROJECT_ID = "default_project";
    try {
      expect(await cli(["session", "input", "id/release.20draft-deadbeef", "--timeout", "0"])).toBe(
        0,
      );
      expect(out()).toContain(
        "penguin session input --project-id default_project --server http://127.0.0.1:7399 id/release.20draft-deadbeef",
      );
    } finally {
      delete process.env.PENGUIN_PROJECT_ID;
    }

    stdout.length = 0;
    expect(
      await cli([
        "session",
        "log",
        "--project-id",
        "default_project",
        "--server",
        "http://[::1]:7399/ignored?secret=1",
        "--follow",
        "--timeout",
        "0",
        "id/-t-deadbeef",
      ]),
    ).toBe(0);
    expect(out()).toContain(
      'penguin session input --project-id default_project --server "http://[::1]:7399" id/-t-deadbeef',
    );
    expect(out()).not.toContain("secret=1");

    // Today's minute-precision short-offset timestamp (`T00:05+00`) is retained by `ls --days 2`
    // and rendered as a relative duration rather than a raw unparsed string in `ls`.
    const nowIsoDate = new Date().toISOString().slice(0, 10);
    const todayShortOffset = server.addSourcedSession({
      sessionId: "today-short-tz",
      agentId: "default_agent",
      source: "user",
      createdAt: `${nowIsoDate}T00:05+00`,
      lastActiveAt: `${nowIsoDate}T00:05+00`,
    });
    stdout.length = 0;
    expect(await cli(["session", "ls", "--days", "2", "--json"])).toBe(0);
    expect((JSON.parse(out()) as SessionInfo[]).map((r) => r.sessionId)).toContain(
      todayShortOffset.sessionId,
    );
    stdout.length = 0;
    expect(await cli(["session", "ls"])).toBe(0);
    expect(out()).not.toContain(`${nowIsoDate}T00:05+00`);

    // Ordinary `session ls` skips `404 agent_not_found`, while propagating `404 project_not_found`
    // and reporting `404 agent_not_found` on an explicit `--agent-id`.
    server.agents.unshift({
      agentId: "deleted_first_agent",
      name: "Deleted",
      description: "",
      sessionCount: 0,
      activeSessionCount: 0,
      sessionActivity: [],
    });
    let deletedCode = "agent_not_found";
    const origFetch = globalThis.fetch;
    globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      const u = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      if (u.includes("/agents/deleted_first_agent/sessions")) {
        return Response.json({ error: { code: deletedCode, message: "missing" } }, { status: 404 });
      }
      return origFetch(input, init);
    }) as typeof globalThis.fetch;
    try {
      stdout.length = 0;
      expect(await cli(["session", "ls", "--json"])).toBe(0);
      expect((JSON.parse(out()) as SessionInfo[]).map((r) => r.sessionId)).toContain(
        uniqueVisible.sessionId,
      );

      stdout.length = 0;
      expect(await cli(["session", "ls"])).toBe(0);
      expect(out()).toContain("cafe1234");

      stderr.length = 0;
      expect(await cli(["session", "ls", "--agent-id", "deleted_first_agent"])).toBe(1);
      expect(err()).toContain("agent_not_found");

      deletedCode = "project_not_found";
      stderr.length = 0;
      expect(await cli(["session", "ls", "--json"])).toBe(1);
      expect(err()).toContain("project_not_found");
    } finally {
      globalThis.fetch = origFetch;
    }
  });
});
