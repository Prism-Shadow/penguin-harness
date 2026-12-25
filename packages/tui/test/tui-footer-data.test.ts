/**
 * Authoritative footer metadata (`footer-data.ts`) and `createScreenSync` footer wiring (`chrome.ts`).
 *
 * - Given a local git repo, a subdirectory, a linked worktree, a detached HEAD checkout, a non-git
 *   directory, and a missing path, when `readLocalGitBranch` reads each workspace, it resolves the
 *   actual workspace's branch or `detached@<short-sha>` (independent of `process.cwd()`) and
 *   quietly returns `undefined` outside git repos without writing lock files.
 * - Given a local root-discovered server vs an explicit `--server` target (remote or loopback),
 *   when the footer controller observes a git workspace, it inspects local git only for the local
 *   root-discovered server and never for `--server`.
 * - Given `GET /api/projects/:projectId/usage?groupBy=session&agentId=:agentId`, when the server
 *   reports priced USD (including tiny positive costs like `$0.000012`), real zero cost, partial
 *   pricing, unpriced usage (en/zh), a missing session row, or 403 project-access refusal, cost
 *   formatting preserves real `$0`, emits compact `costLabel` on all positive prices alongside
 *   `costUsd`, shows `$0.012+` or `unpriced`/`未定价`, and omits unknown cost without inventing `$0`.
 * - Given streaming frames, repeated idle syncs, and background subagent runtime transitions on an
 *   active session, refreshes run lazily on attach/session change, idle after tasks, and once when
 *   a background child finishes or is removed while the parent is idle (combined with existing
 *   edges, never per event), and never mutate `session.session`.
 * - Given a lazy draft without a live session or pending approval mode, `buildFooterState` renders
 *   the localized server-default label (`en`/`zh`) without altering `activeApprovalMode`.
 * - Given in-flight auto-title, cost, and branch lookups, when `/name` renames the session, the
 *   session or workspace changes, or the controller is disposed, stale results are dropped without
 *   overwriting live facts or triggering updates; resumed titles render immediately with no extra
 *   title GET.
 * - Given `createScreenSync` with active subagents, extended usage metrics (`speedTrend`, cache,
 *   tps/ttft), `approvalMode`, and async footer data, `screen.update` reacts to every new field,
 *   skips rerenders when values match across fresh references, and drops in-flight refreshes after
 *   `cancelPending()`.
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  partialText,
  requestBegin,
  requestEnd,
  tokenUsage,
  type AmspRecord,
} from "@prismshadow/penguin-core";
import {
  getMessages,
  ServerClient,
  type Connection,
  type SessionInfo,
} from "@prismshadow/penguin-server/cli";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { InteractiveBootstrap } from "@prismshadow/penguin-cli-runtime/interactive/bootstrap";
import { InteractiveSession } from "@prismshadow/penguin-cli-runtime/interactive/session";
import { Transcript } from "@prismshadow/penguin-cli-runtime/transcript";
import { activeApprovalMode, buildFooterState, createScreenSync } from "../src/chrome.js";
import type { PluginModeDescriptor } from "../src/commands.js";
import { getTuiCopy } from "../src/copy.js";
import {
  createFooterDataController,
  fetchSessionUsageRow,
  formatSessionCost,
  isLocalWorkspaceAccessible,
  readLocalGitBranch,
  type SessionCostRow,
} from "../src/footer-data.js";
import type { LocalNotice } from "../src/projection.js";
import type { PenguinTuiScreen, ScreenState } from "../src/screen/types.js";

interface Deferred<T> {
  readonly promise: Promise<T>;
  readonly resolve: (value: T) => void;
  readonly reject: (reason?: unknown) => void;
}

function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function makeConnection(overrides: Partial<Connection> = {}): Connection {
  return {
    baseUrl: "http://127.0.0.1:7369",
    root: "/tmp/penguin-test-root",
    autoStarted: false,
    loopback: true,
    fromRoot: true,
    ...overrides,
  };
}

function makeSessionInfo(overrides: Partial<SessionInfo> = {}): SessionInfo {
  return {
    sessionId: "session-2026-12-14-01-00-00-aaaabbbb",
    projectId: "proj-1",
    agentId: "agent-1",
    provider: "anthropic",
    modelId: "claude-sonnet-4",
    workspace: "/tmp/workspace-a",
    approvalMode: "always-ask",
    sandbox: { mode: "workspace-write", network: "none" },
    createdAt: "2026-12-14T00:00:00.000Z",
    lastActiveAt: "2026-12-14T00:00:00.000Z",
    status: "idle",
    pendingApprovalCount: 0,
    pendingFollowUpCount: 0,
    hasTrace: true,
    archived: false,
    ...overrides,
  };
}

function makeInteractiveSession(opts: {
  readonly conn?: Partial<Connection>;
  readonly session?: SessionInfo | null;
  readonly workspace?: string;
  readonly approvalMode?: string;
  readonly projectId?: string;
  readonly agentId?: string;
}): InteractiveSession {
  const t = getMessages("en");
  const client = new ServerClient(makeConnection(opts.conn), t);
  const live = opts.session === undefined ? null : opts.session;
  const workspace = live?.workspace ?? opts.workspace ?? "/tmp/workspace-a";
  const boot: InteractiveBootstrap = {
    client,
    projectId: live?.projectId ?? opts.projectId ?? "proj-1",
    agentId: live?.agentId ?? opts.agentId ?? "agent-1",
    rawProjectId: undefined,
    rawAgentId: undefined,
    session: live,
    pending:
      live === null
        ? {
            workspace,
            ...(opts.approvalMode !== undefined ? { approvalMode: opts.approvalMode } : {}),
          }
        : null,
    models: undefined,
    projectDefault: undefined,
    resumed: live !== null,
    readinessNotice: null,
    banner: {
      agentId: live?.agentId ?? opts.agentId ?? "agent-1",
      workspace,
      modelDisplay: "claude-sonnet-4",
      connectionLabel: client.conn.baseUrl,
      readinessNotice: null,
      isNewConversation: live === null,
    },
  };
  return new InteractiveSession(boot, t, {
    renderer: () => ({ handle() {} }),
    approvalPrompt: async () => "allow",
  });
}

function git(cwd: string, args: readonly string[]): string {
  return execFileSync(
    "git",
    [
      "-c",
      "commit.gpgsign=false",
      "-c",
      "user.name=Test",
      "-c",
      "user.email=test@example.com",
      ...args,
    ],
    {
      cwd,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
      env: {
        ...process.env,
        GIT_TERMINAL_PROMPT: "0",
      },
    },
  ).trim();
}

function at<T extends AmspRecord>(ts: string, rec: T): T {
  return { ...rec, timestamp: ts };
}

function flushMicrotasks(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

describe("footer-data and chrome footer wiring", () => {
  let tmpRoot: string;
  let mainRepo: string;
  let nestedDir: string;
  let linkedWorktree: string;
  let detachedRepo: string;
  let detachedShortSha: string;
  let plainDir: string;

  beforeAll(() => {
    tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "penguin-footer-data-"));
    mainRepo = path.join(tmpRoot, "repo");
    fs.mkdirSync(mainRepo, { recursive: true });
    git(mainRepo, ["init", "-b", "main"]);
    fs.writeFileSync(path.join(mainRepo, "README.md"), "hello\n");
    git(mainRepo, ["add", "README.md"]);
    git(mainRepo, ["commit", "-m", "init"]);

    nestedDir = path.join(mainRepo, "packages", "sub");
    fs.mkdirSync(nestedDir, { recursive: true });

    linkedWorktree = path.join(tmpRoot, "wt-feature");
    git(mainRepo, ["worktree", "add", "-b", "feat/worktree-branch", linkedWorktree]);

    detachedRepo = path.join(tmpRoot, "wt-detached");
    git(mainRepo, ["worktree", "add", "--detach", detachedRepo, "HEAD"]);
    detachedShortSha = git(detachedRepo, ["rev-parse", "--short", "HEAD"]);

    plainDir = path.join(tmpRoot, "not-a-repo");
    fs.mkdirSync(plainDir, { recursive: true });
  });

  afterAll(() => {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("reads branch from the active workspace (repo, subdir, linked worktree, detached HEAD) and stays quiet outside git", async () => {
    expect(await readLocalGitBranch(mainRepo)).toBe("main");
    expect(await readLocalGitBranch(nestedDir)).toBe("main");
    expect(await readLocalGitBranch(linkedWorktree)).toBe("feat/worktree-branch");
    expect(await readLocalGitBranch(detachedRepo)).toBe(`detached@${detachedShortSha}`);
    expect(await readLocalGitBranch(plainDir)).toBeUndefined();
    expect(await readLocalGitBranch(path.join(tmpRoot, "does-not-exist"))).toBeUndefined();
    expect(await readLocalGitBranch("   ")).toBeUndefined();
  });

  it("inspects local git only for root-discovered local servers and never for explicit --server targets", async () => {
    const gitCalls: string[] = [];
    const readGitBranch = async (ws: string): Promise<string | undefined> => {
      gitCalls.push(ws);
      return "feat/local";
    };
    const state = new Transcript().snapshot();

    const remoteSession = makeInteractiveSession({
      conn: { baseUrl: "https://remote.example", loopback: false, fromRoot: false },
      workspace: mainRepo,
    });
    const loopbackExplicitSession = makeInteractiveSession({
      conn: { baseUrl: "http://127.0.0.1:9999", loopback: true, fromRoot: false },
      workspace: mainRepo,
    });
    const localSession = makeInteractiveSession({
      conn: { loopback: true, fromRoot: true },
      workspace: mainRepo,
    });

    expect(isLocalWorkspaceAccessible(remoteSession, true)).toBe(false);
    expect(isLocalWorkspaceAccessible(loopbackExplicitSession, false)).toBe(false);
    expect(isLocalWorkspaceAccessible(localSession, false)).toBe(true);

    const ctrl = createFooterDataController({ onChange: () => {}, readGitBranch });
    ctrl.observe({
      session: remoteSession,
      state,
      workspace: mainRepo,
      remote: true,
      locale: "en",
    });
    ctrl.observe({
      session: loopbackExplicitSession,
      state,
      workspace: mainRepo,
      remote: false,
      locale: "en",
    });
    await flushMicrotasks();
    expect(gitCalls).toEqual([]);

    ctrl.observe({
      session: localSession,
      state,
      workspace: mainRepo,
      remote: false,
      locale: "en",
    });
    await flushMicrotasks();
    expect(gitCalls).toEqual([mainRepo]);
    expect(
      ctrl.observe({
        session: localSession,
        state,
        workspace: mainRepo,
        remote: false,
        locale: "en",
      }).branch,
    ).toBe("feat/local");
    ctrl.dispose();
  });

  it("queries authoritative per-session usage GET and distinguishes priced, real zero, partial, unpriced, missing, and 403 refusal", async () => {
    const urls: string[] = [];
    let nextResponse: () => Response = () =>
      new Response(JSON.stringify({ groupBy: "session", groups: [] }), { status: 200 });

    vi.stubGlobal("fetch", async (input: string | URL) => {
      urls.push(String(input));
      return nextResponse();
    });

    const client = new ServerClient(makeConnection({ fromRoot: false }), getMessages("en"));
    const target = { sessionId: "session-target", agentId: "agent/special" };

    // Missing session row -> null -> omitted cost (never invented $0).
    nextResponse = () =>
      new Response(
        JSON.stringify({
          groupBy: "session",
          groups: [{ key: "session-other", cost: 0.99, hasUncosted: false }],
        }),
        { status: 200 },
      );
    const missing = await fetchSessionUsageRow(client, "proj/a", target);
    expect(missing).toBeNull();
    expect(formatSessionCost(missing, "en")).toEqual({});
    expect(urls[0]).toBe(
      "http://127.0.0.1:7369/api/projects/proj%2Fa/usage?groupBy=session&agentId=agent%2Fspecial",
    );

    // Real server-reported zero cost stays $0 (distinct from missing).
    nextResponse = () =>
      new Response(
        JSON.stringify({
          groupBy: "session",
          groups: [{ key: "session-target", cost: 0, hasUncosted: false }],
        }),
        { status: 200 },
      );
    const zeroRow = await fetchSessionUsageRow(client, "proj/a", target);
    expect(zeroRow).toEqual({ cost: 0, hasUncosted: false });
    expect(formatSessionCost(zeroRow, "en")).toEqual({ costUsd: 0 });

    // Fully priced USD (including tiny positive costs that would round to $0.0000 at 4 decimals).
    expect(formatSessionCost({ cost: 0.045, hasUncosted: false }, "en")).toEqual({
      costUsd: 0.045,
      costLabel: "$0.045",
    });
    expect(formatSessionCost({ cost: 0.000012, hasUncosted: false }, "en")).toEqual({
      costUsd: 0.000012,
      costLabel: "$0.000012",
    });

    // Partially priced USD -> preserves costUsd and emits '+' costLabel.
    expect(formatSessionCost({ cost: 0.012, hasUncosted: true }, "en")).toEqual({
      costUsd: 0.012,
      costLabel: "$0.012+",
    });

    // Reported unpriced (cost null, hasUncosted true) -> localized label, no costUsd.
    expect(formatSessionCost({ cost: null, hasUncosted: true }, "en")).toEqual({
      costLabel: "unpriced",
    });
    expect(formatSessionCost({ cost: null, hasUncosted: true }, "zh")).toEqual({
      costLabel: "未定价",
    });

    // 403 project-access refusal rejects on direct fetch, and controller swallows it without inventing $0.
    nextResponse = () =>
      new Response(JSON.stringify({ error: { code: "forbidden", message: "No access" } }), {
        status: 403,
      });
    const session = makeInteractiveSession({
      conn: { fromRoot: false },
      session: makeSessionInfo({ sessionId: "session-target", agentId: "agent/special" }),
    });
    const ctrl = createFooterDataController({ onChange: () => {} });
    const snap = ctrl.observe({
      session,
      state: new Transcript().snapshot(),
      workspace: session.session!.workspace,
      remote: false,
      locale: "en",
    });
    await flushMicrotasks();
    expect(snap.costUsd).toBeUndefined();
    expect(snap.costLabel).toBeUndefined();
    ctrl.dispose();
  });

  it("refreshes lazily on attach and idle after tasks, skips streaming frames, and never mutates session.session", async () => {
    let usageCalls = 0;
    let infoCalls = 0;
    let branchCalls = 0;
    let changes = 0;

    let usageAnswer: SessionCostRow | null = null;
    let infoTitle: string | undefined;
    let currentBranch = "main";

    const live = Object.freeze(makeSessionInfo({ workspace: mainRepo }));
    const session = makeInteractiveSession({ session: live });
    const transcript = new Transcript({ sessionId: live.sessionId });

    const ctrl = createFooterDataController({
      onChange: () => {
        changes += 1;
      },
      readGitBranch: async () => {
        branchCalls += 1;
        return currentBranch;
      },
      readSessionUsage: async () => {
        usageCalls += 1;
        return usageAnswer;
      },
      readSessionInfo: async () => {
        infoCalls += 1;
        return { ...live, ...(infoTitle !== undefined ? { title: infoTitle } : {}) };
      },
    });

    // Initial idle attach -> 1 usage GET, 1 title GET (untitled), 1 branch read.
    ctrl.observe({
      session,
      state: transcript.snapshot(),
      workspace: mainRepo,
      remote: false,
      locale: "en",
    });
    await flushMicrotasks();
    expect({ usageCalls, infoCalls, branchCalls }).toEqual({
      usageCalls: 1,
      infoCalls: 1,
      branchCalls: 1,
    });

    // Repeated idle syncs trigger zero extra calls.
    for (let i = 0; i < 5; i += 1) {
      ctrl.observe({
        session,
        state: transcript.snapshot(),
        workspace: mainRepo,
        remote: false,
        locale: "en",
      });
    }
    await flushMicrotasks();
    expect({ usageCalls, infoCalls, branchCalls }).toEqual({
      usageCalls: 1,
      infoCalls: 1,
      branchCalls: 1,
    });

    // Streaming frames while busy trigger zero extra calls.
    transcript.onTaskState({ type: "task_state", state: "running" });
    for (let i = 0; i < 10; i += 1) {
      transcript.handle(at("2026-12-14T00:00:01.000Z", partialText("delta", "x")));
      ctrl.observe({
        session,
        state: transcript.snapshot(),
        workspace: mainRepo,
        remote: false,
        locale: "en",
      });
    }
    await flushMicrotasks();
    expect({ usageCalls, infoCalls, branchCalls }).toEqual({
      usageCalls: 1,
      infoCalls: 1,
      branchCalls: 1,
    });

    // Settling to idle after task refreshes cost, auto-title, and branch without mutating frozen `live`.
    usageAnswer = { cost: 0.025, hasUncosted: false };
    infoTitle = "Auto-titled chat";
    currentBranch = "feat/after-task";
    transcript.onTaskState({ type: "task_state", state: "idle" });
    ctrl.observe({
      session,
      state: transcript.snapshot(),
      workspace: mainRepo,
      remote: false,
      locale: "en",
    });
    await flushMicrotasks();

    expect({ usageCalls, infoCalls, branchCalls }).toEqual({
      usageCalls: 2,
      infoCalls: 2,
      branchCalls: 2,
    });
    expect(changes).toBeGreaterThan(0);
    expect(live.title).toBeUndefined();
    const after = ctrl.observe({
      session,
      state: transcript.snapshot(),
      workspace: mainRepo,
      remote: false,
      locale: "en",
    });
    expect(after).toEqual({
      title: "Auto-titled chat",
      branch: "feat/after-task",
      costUsd: 0.025,
      costLabel: "$0.025",
    });
    ctrl.dispose();
  });

  it("refreshes cost once when a background child finishes or is removed while parent is idle and combines simultaneous edges", async () => {
    let usageCalls = 0;
    let infoCalls = 0;
    let branchCalls = 0;
    let usageAnswer: SessionCostRow = { cost: 0.000012, hasUncosted: false };

    const live = makeSessionInfo({ workspace: mainRepo });
    const session = makeInteractiveSession({ session: live });
    const transcript = new Transcript({ sessionId: live.sessionId });
    const ctrl = createFooterDataController({
      onChange: () => {},
      readGitBranch: async () => {
        branchCalls += 1;
        return "main";
      },
      readSessionInfo: async () => {
        infoCalls += 1;
        return live;
      },
      readSessionUsage: async () => {
        usageCalls += 1;
        return usageAnswer;
      },
    });
    const observe = () =>
      ctrl.observe({
        session,
        state: transcript.snapshot(),
        workspace: mainRepo,
        remote: false,
        locale: "en",
      });

    observe();
    await flushMicrotasks();
    expect({ usageCalls, infoCalls, branchCalls }).toEqual({
      usageCalls: 1,
      infoCalls: 1,
      branchCalls: 1,
    });

    // Running child + nested streaming events trigger zero extra refreshes.
    transcript.onTaskState({
      type: "task_state",
      state: "idle",
      subagents: [{ sessionId: "sub-1", subagentId: "worker", running: true }],
    });
    observe();
    for (let i = 0; i < 3; i += 1) {
      transcript.handle(
        at("2026-12-14T00:00:02.000Z", { ...partialText("delta", "x"), origin: ["sub-1"] }),
      );
      observe();
    }
    await flushMicrotasks();
    expect(usageCalls).toBe(1);

    // Child finishes (running: true -> false) while parent idle -> 1 cost refresh only.
    usageAnswer = { cost: 0.0025, hasUncosted: false };
    transcript.onTaskState({
      type: "task_state",
      state: "idle",
      subagents: [{ sessionId: "sub-1", subagentId: "worker", running: false }],
    });
    observe();
    await flushMicrotasks();
    expect({ usageCalls, infoCalls, branchCalls }).toEqual({
      usageCalls: 2,
      infoCalls: 1,
      branchCalls: 1,
    });
    expect(observe()).toMatchObject({ costUsd: 0.0025, costLabel: "$0.0025" });

    // Pruning the already-finished child triggers zero extra refreshes.
    transcript.onTaskState({ type: "task_state", state: "idle", subagents: [] });
    observe();
    await flushMicrotasks();
    expect(usageCalls).toBe(2);

    // Direct removal of a running child while idle triggers 1 cost refresh.
    transcript.onTaskState({
      type: "task_state",
      state: "idle",
      subagents: [{ sessionId: "sub-2", subagentId: "worker", running: true }],
    });
    observe();
    transcript.onTaskState({ type: "task_state", state: "idle", subagents: [] });
    observe();
    await flushMicrotasks();
    expect(usageCalls).toBe(3);

    // Parent idle-after-task coinciding with child completion combines into 1 cost refresh.
    transcript.onTaskState({
      type: "task_state",
      state: "running",
      subagents: [{ sessionId: "sub-3", subagentId: "worker", running: true }],
    });
    observe();
    transcript.onTaskState({ type: "task_state", state: "idle", subagents: [] });
    observe();
    await flushMicrotasks();
    expect(usageCalls).toBe(4);
    ctrl.dispose();
  });

  it("shows localized server-default approval label in buildFooterState only for drafts without pending mode", () => {
    const transcript = new Transcript();
    const state = transcript.snapshot();
    const draft = makeInteractiveSession({ session: null });

    expect(activeApprovalMode(draft)).toBeUndefined();
    expect(
      buildFooterState({
        session: draft,
        transcript,
        state,
        t: getMessages("en"),
        pluginModes: [],
        remote: false,
        copy: getTuiCopy("en"),
      }).approvalMode,
    ).toBe("server default");
    expect(
      buildFooterState({
        session: draft,
        transcript,
        state,
        t: getMessages("zh"),
        pluginModes: [],
        remote: false,
        copy: getTuiCopy("zh"),
      }).approvalMode,
    ).toBe("服务端默认");

    const draftWithMode = makeInteractiveSession({ session: null, approvalMode: "always-ask" });
    expect(activeApprovalMode(draftWithMode)).toBe("always-ask");
    expect(
      buildFooterState({
        session: draftWithMode,
        transcript,
        state,
        t: getMessages("en"),
        pluginModes: [],
        remote: false,
        copy: getTuiCopy("en"),
      }).approvalMode,
    ).toBe("always-ask");
  });

  it("drops stale auto-title/cost/branch results across /name renames, session switches, and disposal", async () => {
    const titleDeferred = deferred<SessionInfo>();
    const costDeferred = deferred<SessionCostRow | null>();
    const branchDeferred = deferred<string | undefined>();
    let changes = 0;

    const liveA = makeSessionInfo({
      sessionId: "session-a",
      workspace: mainRepo,
    });
    const sessionA = makeInteractiveSession({ session: liveA });
    const transcript = new Transcript({ sessionId: "session-a" });

    const ctrl = createFooterDataController({
      onChange: () => {
        changes += 1;
      },
      readSessionInfo: () => titleDeferred.promise,
      readSessionUsage: () => costDeferred.promise,
      readGitBranch: () => branchDeferred.promise,
    });

    ctrl.observe({
      session: sessionA,
      state: transcript.snapshot(),
      workspace: mainRepo,
      remote: false,
      locale: "en",
    });

    // /name updates `liveA.title` while the auto-title GET is still in flight.
    liveA.title = "Manual Name";
    const renamed = ctrl.observe({
      session: sessionA,
      state: transcript.snapshot(),
      workspace: mainRepo,
      remote: false,
      locale: "en",
    });
    expect(renamed.title).toBe("Manual Name");

    titleDeferred.resolve({ ...liveA, title: "Stale Auto Title" });
    await flushMicrotasks();
    expect(changes).toBe(0);
    expect(
      ctrl.observe({
        session: sessionA,
        state: transcript.snapshot(),
        workspace: mainRepo,
        remote: false,
        locale: "en",
      }).title,
    ).toBe("Manual Name");

    // Switching to a resumed session with a title drops prior session's in-flight cost & branch and skips title GET.
    ctrl.dispose();
    let resumedTitleFetches = 0;
    let changes2 = 0;
    const costA2 = deferred<SessionCostRow | null>();
    const branchA2 = deferred<string | undefined>();
    const liveB = makeSessionInfo({
      sessionId: "session-b",
      title: "Resumed Title",
      workspace: linkedWorktree,
    });
    const sessionB = makeInteractiveSession({ session: liveB });
    const costB = deferred<SessionCostRow | null>();
    const branchB = deferred<string | undefined>();

    const ctrl2 = createFooterDataController({
      onChange: () => {
        changes2 += 1;
      },
      readSessionInfo: async () => {
        resumedTitleFetches += 1;
        return liveB;
      },
      readSessionUsage: (_c, _p, s) =>
        s.sessionId === "session-a" ? costA2.promise : costB.promise,
      readGitBranch: (ws) => (ws === mainRepo ? branchA2.promise : branchB.promise),
    });

    ctrl2.observe({
      session: sessionA,
      state: transcript.snapshot(),
      workspace: mainRepo,
      remote: false,
      locale: "en",
    });
    const switched = ctrl2.observe({
      session: sessionB,
      state: new Transcript({ sessionId: "session-b" }).snapshot(),
      workspace: linkedWorktree,
      remote: false,
      locale: "en",
    });
    expect(switched.title).toBe("Resumed Title");
    expect(resumedTitleFetches).toBe(0);

    // Late results for session A / workspace A are ignored.
    costA2.resolve({ cost: 9.99, hasUncosted: false });
    branchA2.resolve("stale-branch");
    await flushMicrotasks();
    expect(changes2).toBe(0);

    // Disposal drops in-flight session B results too.
    ctrl2.dispose();
    costB.resolve({ cost: 0.5, hasUncosted: false });
    branchB.resolve("feat/worktree-branch");
    await flushMicrotasks();
    expect(changes2).toBe(0);
  });

  it("wires title, branch, approvalMode, active agents, cost, and extended usage fields into createScreenSync without duplicate rerenders", async () => {
    const usageDeferred = deferred<Response>();
    vi.stubGlobal("fetch", async (input: string | URL) => {
      const url = String(input);
      if (url.includes("/usage?")) return usageDeferred.promise;
      return new Response(
        JSON.stringify({
          session: makeSessionInfo({
            sessionId: "session-sync",
            title: "Fetched Title",
            workspace: linkedWorktree,
            approvalMode: "read-only",
          }),
        }),
        { status: 200 },
      );
    });

    const live = makeSessionInfo({
      sessionId: "session-sync",
      workspace: linkedWorktree,
      approvalMode: "read-only",
    });
    const session = makeInteractiveSession({ session: live, conn: { fromRoot: true } });
    const transcript = new Transcript({ sessionId: live.sessionId });
    const localNotices: LocalNotice[] = [];
    const pluginModes: PluginModeDescriptor[] = [];
    const updates: ScreenState[] = [];
    const stubScreen = {
      update: (patch: ScreenState) => updates.push(patch),
      setCommands: () => {},
    } as unknown as PenguinTuiScreen;

    const sync = createScreenSync({
      version: "0.2.22",
      t: getMessages("en"),
      copy: getTuiCopy("en"),
      getScreen: () => stubScreen,
      getSession: () => session,
      getTranscript: () => transcript,
      getLocalNotices: () => localNotices,
      getCachedModels: () => undefined,
      getPluginModes: () => pluginModes,
      getActivityOverride: () => null,
      isRemote: () => false,
      isLeaving: () => false,
    });

    const initial = sync.buildInitialState({ toolsExpanded: false });
    expect(initial.footer?.approvalMode).toBe("read-only");
    expect(initial.footer?.agents).toEqual([]);

    // Wait for real local worktree git branch & auto-title to settle.
    await vi.waitFor(() => {
      const lastFooter = updates.at(-1)?.footer;
      expect(lastFooter?.branch).toBe("feat/worktree-branch");
      expect(lastFooter?.title).toBe("Fetched Title");
    });

    // Resolve server session cost (partial pricing -> costUsd + costLabel).
    usageDeferred.resolve(
      new Response(
        JSON.stringify({
          groupBy: "session",
          groups: [{ key: "session-sync", cost: 0.012, hasUncosted: true }],
        }),
        { status: 200 },
      ),
    );
    await vi.waitFor(() => {
      const lastFooter = updates.at(-1)?.footer;
      expect(lastFooter?.usage?.costUsd).toBe(0.012);
      expect(lastFooter?.usage?.costLabel).toBe("$0.012+");
    });

    // Repeated sync with unchanged state produces zero extra screen updates.
    const updatesBeforeIdle = updates.length;
    sync.sync();
    sync.sync();
    expect(updates.length).toBe(updatesBeforeIdle);

    // Adding an active subagent updates footer.agents; unchanged re-sync stays silent.
    transcript.onTaskState({
      type: "task_state",
      state: "idle",
      subagents: [
        {
          sessionId: "sub-12345678",
          subagentId: "research",
          running: true,
        },
      ],
    });
    sync.sync();
    expect(updates.at(-1)?.footer?.agents).toEqual([{ id: "sub-12345678", label: "research" }]);
    const updatesAfterAgent = updates.length;
    sync.sync();
    expect(updates.length).toBe(updatesAfterAgent);

    // Extended usage metrics (input/output/cache/cacheHitPercent/speed) trigger a footer patch.
    transcript.handle(at("2026-12-14T00:00:01.000Z", requestBegin()));
    transcript.handle(at("2026-12-14T00:00:01.500Z", partialText("delta", "hello")));
    transcript.handle(
      at(
        "2026-12-14T00:00:03.500Z",
        tokenUsage(
          { cache_read: 800, cache_write: 200, output: 200, total: 1200 },
          { cache_read: 800, cache_write: 200, output: 200, total: 1200 },
        ),
      ),
    );
    transcript.handle(at("2026-12-14T00:00:03.500Z", requestEnd("completed")));
    sync.sync();
    const usage = updates.at(-1)?.footer?.usage;
    expect(usage?.inputTokens).toBe(1000);
    expect(usage?.outputTokens).toBe(200);
    expect(usage?.cacheRead).toBe(800);
    expect(usage?.cacheWrite).toBe(200);
    expect(usage?.cacheHitPercent).toBe(80);
    expect(usage?.ttftMs).toBe(500);
    expect(usage?.tps).toBe(100);
    expect(usage?.tpsEstimated).toBe(false);
    expect(usage?.speedTrend).toEqual([100]);
    expect(usage?.tpsMean).toBe(100);
    expect(usage?.tpsP10).toBe(100);
    expect(usage?.tpsP95).toBe(100);
    expect(usage?.costLabel).toBe("$0.012+");

    // Repeated sync with equal speedTrend values emits no duplicate update.
    const updatesAfterUsage = updates.length;
    sync.sync();
    expect(updates.length).toBe(updatesAfterUsage);

    // Direct buildFooterState also reflects live title + approvalMode without footerData.
    live.title = "Direct Rename";
    const direct = buildFooterState({
      session,
      transcript,
      state: transcript.snapshot(),
      t: getMessages("en"),
      pluginModes,
      remote: false,
      copy: getTuiCopy("en"),
    });
    expect(direct.title).toBe("Direct Rename");
    expect(direct.approvalMode).toBe("read-only");
    expect(direct.agents).toEqual([{ id: "sub-12345678", label: "research" }]);

    // cancelPending disposes in-flight refreshes cleanly.
    sync.cancelPending();
    const countAfterCancel = updates.length;
    await flushMicrotasks();
    expect(updates.length).toBe(countAfterCancel);
  });
});
