/**
 * Behavior tests for TUI Pi-parity session actions (`/fork`, `/clone`, `/tree`, `/name`, `/copy`,
 * `/export`) and their helpers (`src/tui/session-actions*.ts`).
 *
 * Scenarios:
 * - Given multi-turn, multi-shard history with intermediate tool narration, compaction summaries,
 *   subagent records, aborted requests, and a trailing `session_update`, when fork points are
 *   extracted, only completed final root assistant reply coordinates are exposed, each paired with
 *   its turn's visible user prompt.
 * - Given a live idle Session, when `/fork` runs and the user picks an earlier turn, it posts the
 *   chosen assistant `tracePosition` to `POST /api/sessions/:id/fork`, announces the fork, and
 *   resumes the newly created Session.
 * - Given `/fork` when the user cancels the picker or the action becomes stale (`isCurrent` turns
 *   false while fetching, picking, or forking), no fork request or resume occurs past the guard.
 * - Given a busy Session, an unstarted Session, a Session with no completed reply, or a server 409
 *   `task_in_progress`, `/fork` and `/clone` refuse cleanly in both English and Chinese without
 *   forging invalid fork requests.
 * - Given a live idle Session with multiple completed turns followed by an incomplete turn, `/clone`
 *   forks at the latest valid completed end without opening a picker and resumes the cloned Session.
 * - Given multiple Agent Sessions across workspaces and sources, `/tree` lists real server Sessions
 *   ordered same-workspace first without fabricating parent links, opens the selected branch via
 *   `resume`, avoids re-resuming the current Session, and respects cancel, empty lists, and stale
 *   guards.
 * - Given `/name <title>` or bare `/name` with `screen.promptInput`, it normalizes whitespace,
 *   PATCHes `/api/sessions/:id` with `{ title }`, rejects empty, overlong, or control/bidi titles
 *   before any HTTP call, falls back cleanly when `promptInput` is absent, and guards cancel/stale.
 * - Given a transcript with thinking, tool calls, subagent entries, and multiple assistant turns,
 *   `/copy` copies only the latest visible root assistant response via stdin with `shell: false`
 *   (never interpolating shell metacharacters into argv) across darwin, win32, and linux/WSL
 *   platforms, and reports missing clipboard tools or empty transcripts cleanly.
 * - Given `/export [path]`, it writes secret-redacted, user-visible Markdown or CSP-hardened
 *   escaped HTML inside the local export directory (respecting `getThinkingVisible()` and excluding
 *   harness injections), auto-names without clobbering collisions, and refuses bad extensions,
 *   overwrites, symlinks, `.git` paths, `~/` paths, external paths, and directory traversal.
 */
import type { SpawnSyncOptions, SpawnSyncReturns } from "node:child_process";
import fs from "node:fs";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {
  assistantText,
  compactionBegin,
  compactionEnd,
  imageUrlMessage,
  requestBegin,
  requestEnd,
  sessionMeta,
  sessionUpdate,
  taskBegin,
  taskEnd,
  thinkingMessage,
  tokenUsage,
  toolCall,
  toolCallOutput,
  userText,
  type AmspRecord,
  type SessionMetaPayload,
} from "@prismshadow/penguin-core";
import type { HistoryMessage, TracePosition } from "@prismshadow/penguin-server/api";
import {
  getMessages,
  resolveConnection,
  ServerClient,
  type SessionInfo,
} from "@prismshadow/penguin-server/cli";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { InteractiveBootstrap } from "@prismshadow/penguin-cli-runtime/interactive/bootstrap";
import { InteractiveSession } from "@prismshadow/penguin-cli-runtime/interactive/session";
import { SESSION_TITLE_MAX } from "@prismshadow/penguin-cli-runtime/server-session";
import { Transcript } from "@prismshadow/penguin-cli-runtime/transcript";
import type {
  NoticeTone,
  PenguinTuiScreen,
  PickerItem,
  PickerOptions,
  ScreenLocale,
} from "../src/screen/types.js";
import {
  copyTextToClipboard,
  extractForkPoints,
  extractLatestAssistantResponse,
  normalizeSessionTitle,
  redactSecrets,
  runSessionAction,
  type PromptInputOptions,
  type SessionActionCommand,
  type SessionActionRuntime,
} from "../src/session-actions.js";
import { FakeServer } from "@prismshadow/penguin-cli-runtime/testing";

const t = getMessages("en");
const SOURCE_SESSION_ID = "session-2026-12-14-10-00-00-aa11bb22";
const OTHER_SESSION_ID = "session-2026-12-14-11-00-00-cc33dd44";
const FORKED_SESSION_ID = "session-2026-12-14-12-00-00-ee55ff66";

function spawnResult(
  overrides: Partial<SpawnSyncReturns<string | Buffer>> = {},
): SpawnSyncReturns<string | Buffer> {
  return {
    pid: 4242,
    output: [null, "", ""],
    stdout: "",
    stderr: "",
    status: 0,
    signal: null,
    ...overrides,
  };
}

function makeMeta(sessionId: string, modelId = "gpt-5"): SessionMetaPayload {
  return {
    session_id: sessionId,
    provider: "openai",
    model_id: modelId,
    model_context_window: 128_000,
    system_prompt: "system prompt",
    agent_state: "/tmp/agent_state",
    workspace: "/work/app",
    source: "user",
  };
}

function tagShard(fileIndex: number, records: readonly AmspRecord[]): HistoryMessage[] {
  return records.map((rec, ordinal) => ({
    ...rec,
    tracePosition: { fileIndex, ordinal },
  }));
}

function withTimestamp<T extends AmspRecord>(timestamp: string, record: T): T {
  return { ...record, timestamp };
}

function makeSessionInfo(overrides: Partial<SessionInfo> = {}): SessionInfo {
  return {
    sessionId: SOURCE_SESSION_ID,
    projectId: "default_project",
    agentId: "default_agent",
    provider: "openai",
    modelId: "gpt-5",
    workspace: "/work/app",
    approvalMode: "allow-all",
    sandbox: { mode: "workspace-write", network: "none" },
    title: "Auth refactor",
    source: "user",
    createdAt: "2026-12-14T10:00:00.000Z",
    lastActiveAt: "2026-12-14T10:05:00.000Z",
    status: "idle",
    pendingApprovalCount: 0,
    pendingFollowUpCount: 0,
    hasTrace: true,
    archived: false,
    ...overrides,
  };
}

function createInteractiveSession(
  client: ServerClient,
  session: SessionInfo | null,
  opts: { workspace?: string } = {},
): InteractiveSession {
  const workspace = session?.workspace ?? opts.workspace ?? "/work/app";
  const bootstrap: InteractiveBootstrap = {
    client,
    projectId: session?.projectId ?? "default_project",
    agentId: session?.agentId ?? "default_agent",
    rawProjectId: undefined,
    rawAgentId: undefined,
    session,
    pending: session === null ? { workspace, provider: "openai", modelId: "gpt-5" } : null,
    models: undefined,
    projectDefault: undefined,
    resumed: session !== null,
    readinessNotice: null,
    banner: {
      agentId: session?.agentId ?? "default_agent",
      workspace,
      modelDisplay: session?.modelId ?? "gpt-5",
      connectionLabel: "local",
      readinessNotice: null,
      isNewConversation: session === null,
    },
  };
  return new InteractiveSession(bootstrap, t, { renderer: () => ({ handle() {} }) });
}

interface FakeScreenControls {
  readonly screen: PenguinTuiScreen;
  readonly pickerCalls: Array<PickerOptions<unknown>>;
  readonly promptCalls: PromptInputOptions[];
}

function createFakeScreen(
  opts: {
    thinkingVisible?: boolean;
    onPicker?: (
      options: PickerOptions<unknown>,
    ) => Promise<PickerItem<unknown> | null> | PickerItem<unknown> | null;
    onPromptInput?:
      ((options: PromptInputOptions) => Promise<string | null> | string | null) | null;
  } = {},
): FakeScreenControls {
  const pickerCalls: Array<PickerOptions<unknown>> = [];
  const promptCalls: PromptInputOptions[] = [];
  let thinkingVisible = opts.thinkingVisible === true;

  const base: PenguinTuiScreen = {
    start() {},
    stop() {},
    async dispose() {},
    isRunning: () => true,
    suspend() {},
    resume() {},
    async runSuspended<T>(fn: () => Promise<T> | T) {
      return await fn();
    },
    update() {},
    setBanner() {},
    setTranscript() {},
    upsertItem() {},
    removeItem() {},
    clearTranscript() {},
    setQueued() {},
    setActivity() {},
    setFooter() {},
    setCommands() {},
    setModels() {},
    setLocale() {},
    setWorkspace() {},
    setToolsExpanded() {},
    setThinkingVisible(visible: boolean) {
      thinkingVisible = visible;
    },
    getToolsExpanded: () => false,
    getThinkingVisible: () => thinkingVisible,
    getDraft: () => "",
    getExpandedDraft: () => "",
    setDraft() {},
    insertDraftText() {},
    addHistory() {},
    async requestApproval(req) {
      return { id: req.id, decision: "allow", optionId: "allow" };
    },
    setApproval() {},
    clearApproval() {},
    hasActiveApproval: () => false,
    async promptInput(promptOpts: PromptInputOptions): Promise<string | null> {
      promptCalls.push(promptOpts);
      if (!opts.onPromptInput) return null;
      return await opts.onPromptInput(promptOpts);
    },
    async openPicker<T = string>(options: PickerOptions<T>): Promise<PickerItem<T> | null> {
      pickerCalls.push(options as PickerOptions<unknown>);
      if (!opts.onPicker) return null;
      return (await opts.onPicker(options as PickerOptions<unknown>)) as PickerItem<T> | null;
    },
    async openModelPicker() {
      return null;
    },
    openHelp() {},
    closeOverlay() {},
    hasOverlay: () => false,
    onIntent: () => () => {},
    renderNow() {},
    requestRender() {},
    getRenderedLines: () => [],
  };

  if (opts.onPromptInput === null) {
    const partial = { ...base } as Partial<PenguinTuiScreen>;
    delete partial.promptInput;
    return { screen: partial as PenguinTuiScreen, pickerCalls, promptCalls };
  }

  return { screen: base, pickerCalls, promptCalls };
}

/**
 * Wraps FakeServer's stubbed fetch to serve `GET /messages` with `tracePosition` and
 * `POST /api/sessions/:id/fork` without modifying shared `fake-server.ts`.
 */
function installForkExtension(opts: {
  messagesBySession?: Map<string, HistoryMessage[]>;
  onFork?: (
    sessionId: string,
    position: TracePosition,
  ) => Promise<{ status: number; body: unknown }> | { status: number; body: unknown };
}): { forkRequests: Array<{ sessionId: string; position: TracePosition }> } {
  const baseFetch = globalThis.fetch;
  const forkRequests: Array<{ sessionId: string; position: TracePosition }> = [];

  vi.stubGlobal("fetch", async (input: string | URL | Request, init?: RequestInit) => {
    const rawUrl =
      typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    const url = new URL(rawUrl);
    const method = (init?.method ?? "GET").toUpperCase();

    const msgMatch = url.pathname.match(/^\/api\/sessions\/([^/]+)\/messages$/);
    if (msgMatch && method === "GET" && opts.messagesBySession) {
      const sid = decodeURIComponent(msgMatch[1]!);
      const custom = opts.messagesBySession.get(sid);
      if (custom !== undefined) {
        return new Response(JSON.stringify({ messages: custom }), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }
    }

    const forkMatch = url.pathname.match(/^\/api\/sessions\/([^/]+)\/fork$/);
    if (forkMatch && method === "POST") {
      const sid = decodeURIComponent(forkMatch[1]!);
      const parsed = JSON.parse(String(init?.body ?? "{}")) as { position: TracePosition };
      forkRequests.push({ sessionId: sid, position: parsed.position });
      const res = opts.onFork
        ? await opts.onFork(sid, parsed.position)
        : {
            status: 201,
            body: {
              session: makeSessionInfo({
                sessionId: FORKED_SESSION_ID,
                title: "Auth refactor (1)",
              }),
            },
          };
      return new Response(JSON.stringify(res.body), {
        status: res.status,
        headers: { "content-type": "application/json" },
      });
    }

    return await baseFetch(input as Parameters<typeof fetch>[0], init);
  });

  return { forkRequests };
}

describe("extractForkPoints", () => {
  it("keeps only completed final root assistant replies across shards and ignores tool narration, compactions, subagents, and aborted turns", () => {
    const shard1 = tagShard(1, [
      sessionMeta(makeMeta(SOURCE_SESSION_ID)),
      withTimestamp("2026-12-14T10:00:01.000Z", taskBegin()),
      withTimestamp("2026-12-14T10:00:01.000Z", userText("inspect photo")),
      withTimestamp("2026-12-14T10:00:01.100Z", imageUrlMessage("data:image/png;base64,aW5saW5l")),
      requestBegin(),
      assistantText("checking image..."),
      toolCall({ name: "read_file", arguments: '{"file_path":"a.txt"}', toolCallId: "tc-1" }),
      requestEnd("completed"),
      toolCallOutput({ output: "ok", toolCallId: "tc-1", status: "completed" }),
      requestBegin(),
      withTimestamp("2026-12-14T10:00:05.000Z", assistantText("Turn 1 final reply")),
      requestEnd("completed"),
      tokenUsage(
        { cache_read: 0, cache_write: 0, output: 20, total: 100 },
        { cache_read: 0, cache_write: 0, output: 20, total: 100 },
      ),
      taskEnd(),
      // Compaction span with hidden assistant summary must not become a fork point.
      compactionBegin({ mode: "summarize", reason: "manual", context: 100, turns: 1 }),
      userText("summarize conversation"),
      requestBegin(),
      assistantText("Hidden compaction summary"),
      requestEnd("completed"),
      compactionEnd({ mode: "summarize", reason: "manual", status: "completed" }),
    ]);

    // Subagent record mixed in with an origin chain and no tracePosition must be ignored.
    const subagentRecord: HistoryMessage = {
      ...assistantText("Subagent reply"),
      origin: ["session-sub-01"],
    };

    const shard2 = tagShard(2, [
      sessionMeta(makeMeta(SOURCE_SESSION_ID, "gpt-5.1")),
      userText("[context_summary]\nsummary text\n[/context_summary]"),
      withTimestamp("2026-12-14T10:05:00.000Z", userText("second question")),
      requestBegin(),
      withTimestamp("2026-12-14T10:05:03.000Z", assistantText("Shard 2 final reply")),
      requestEnd("completed"),
      // Pending model switch after reply does not invalidate the reply before it.
      sessionUpdate({ provider: "openai", model_id: "gpt-5.2" }),
      // Incomplete trailing turn must not appear as a fork point.
      userText("third interrupted question"),
      requestBegin(),
      assistantText("incomplete reply"),
      requestEnd("aborted"),
    ]);

    const points = extractForkPoints([...shard1, subagentRecord, ...shard2]);

    expect(points).toHaveLength(2);
    expect(points[0]).toMatchObject({
      turnNumber: 1,
      position: { fileIndex: 1, ordinal: 10 },
      userText: "inspect photo",
      assistantText: "Turn 1 final reply",
    });
    expect(points[1]).toMatchObject({
      turnNumber: 2,
      position: { fileIndex: 2, ordinal: 4 },
      userText: "second question",
      assistantText: "Shard 2 final reply",
    });
  });

  it("excludes an assistant narration whose trailing tool output was never answered", () => {
    const records = tagShard(1, [
      sessionMeta(makeMeta(SOURCE_SESSION_ID)),
      userText("run build"),
      requestBegin(),
      assistantText("Running build now..."),
      toolCall({ name: "exec_command", arguments: '{"cmd":"pnpm test"}', toolCallId: "tc-9" }),
      requestEnd("completed"),
      toolCallOutput({ output: "failed", toolCallId: "tc-9", status: "aborted" }),
    ]);

    expect(extractForkPoints(records)).toEqual([]);
  });
});

describe("runSessionAction — /fork, /clone, /tree, /name", () => {
  let server: FakeServer;
  let uninstall: () => void;
  let client: ServerClient;

  beforeEach(async () => {
    server = new FakeServer();
    uninstall = server.install();
    client = new ServerClient(await resolveConnection({}, t), t);
  });

  afterEach(() => {
    uninstall();
    vi.unstubAllGlobals();
  });

  function twoTurnHistory(): HistoryMessage[] {
    return tagShard(1, [
      sessionMeta(makeMeta(SOURCE_SESSION_ID)),
      withTimestamp("2026-12-14T10:00:01.000Z", userText("explain auth")),
      requestBegin(),
      withTimestamp("2026-12-14T10:00:02.000Z", assistantText("Auth uses session cookies.")),
      requestEnd("completed"),
      withTimestamp("2026-12-14T10:01:01.000Z", userText("add unit tests")),
      requestBegin(),
      withTimestamp("2026-12-14T10:01:02.000Z", assistantText("Added unit tests for auth.")),
      requestEnd("completed"),
    ]);
  }

  async function invoke(params: {
    command: SessionActionCommand;
    arg?: string;
    session: InteractiveSession;
    transcript?: Transcript;
    screen: PenguinTuiScreen;
    locale?: ScreenLocale;
    isCurrent?: () => boolean;
    runtime?: SessionActionRuntime;
  }) {
    const notices: Array<{ text: string; tone: NoticeTone | undefined }> = [];
    const resumed: string[] = [];
    await runSessionAction(
      {
        command: params.command,
        arg: params.arg ?? "",
        screen: params.screen,
        session: params.session,
        transcript:
          params.transcript ?? new Transcript({ sessionId: params.session.session?.sessionId }),
        locale: params.locale ?? "en",
        isCurrent: params.isCurrent ?? (() => true),
        notice: (text, tone) => {
          notices.push({ text, tone });
        },
        resume: async (id) => {
          resumed.push(id);
        },
      },
      params.runtime,
    );
    return { notices, resumed };
  }

  it("forks at the user-selected turn via POST /api/sessions/:id/fork and resumes the new fork", async () => {
    const { forkRequests } = installForkExtension({
      messagesBySession: new Map([[SOURCE_SESSION_ID, twoTurnHistory()]]),
    });
    const session = createInteractiveSession(client, makeSessionInfo());
    const { screen, pickerCalls } = createFakeScreen({
      onPicker: (options) => options.items[0] ?? null,
    });

    const { notices, resumed } = await invoke({
      command: "fork",
      arg: "1",
      session,
      screen,
    });

    expect(pickerCalls).toHaveLength(1);
    expect(pickerCalls[0]!.items).toHaveLength(2);
    expect(pickerCalls[0]!.initialSelectedId).toBe("1:3");
    expect(pickerCalls[0]!.items[0]!.label).toContain("explain auth");
    expect(forkRequests).toEqual([
      { sessionId: SOURCE_SESSION_ID, position: { fileIndex: 1, ordinal: 3 } },
    ]);
    expect(resumed).toEqual([FORKED_SESSION_ID]);
    expect(notices).toEqual([{ text: expect.stringContaining("ee55ff66"), tone: "success" }]);
  });

  it("does not post a fork or resume when the user cancels the /fork picker or when the action turns stale", async () => {
    const { forkRequests } = installForkExtension({
      messagesBySession: new Map([[SOURCE_SESSION_ID, twoTurnHistory()]]),
    });
    const session = createInteractiveSession(client, makeSessionInfo());

    // Case 1: picker canceled (returns null).
    const canceledScreen = createFakeScreen({ onPicker: () => null });
    const canceled = await invoke({
      command: "fork",
      session,
      screen: canceledScreen.screen,
    });
    expect(forkRequests).toHaveLength(0);
    expect(canceled.resumed).toEqual([]);
    expect(canceled.notices).toEqual([]);

    // Case 2: action becomes stale while picker is open.
    let current = true;
    const staleScreen = createFakeScreen({
      onPicker: (options) => {
        current = false;
        return options.items[0] ?? null;
      },
    });
    const stale = await invoke({
      command: "fork",
      session,
      screen: staleScreen.screen,
      isCurrent: () => current,
    });
    expect(forkRequests).toHaveLength(0);
    expect(stale.resumed).toEqual([]);
    expect(stale.notices).toEqual([]);
  });

  it("refuses /fork and /clone when no Session exists, when busy, when no reply exists, or on server 409 task_in_progress", async () => {
    const { forkRequests } = installForkExtension({
      messagesBySession: new Map([[SOURCE_SESSION_ID, twoTurnHistory()]]),
      onFork: () => ({
        status: 409,
        body: { error: { code: "task_in_progress", message: "Busy." } },
      }),
    });
    const { screen } = createFakeScreen();

    // Unstarted Session (zh copy).
    const noSession = createInteractiveSession(client, null);
    const noSessionRes = await invoke({
      command: "fork",
      session: noSession,
      screen,
      locale: "zh",
    });
    expect(noSessionRes.notices[0]).toEqual({
      text: expect.stringContaining("Session"),
      tone: "muted",
    });

    // Busy transcript refuses before hitting the server.
    const live = createInteractiveSession(client, makeSessionInfo());
    const busyTranscript = new Transcript({ sessionId: SOURCE_SESSION_ID });
    busyTranscript.onTaskState({ type: "task_state", state: "running" });
    const busyRes = await invoke({
      command: "clone",
      session: live,
      transcript: busyTranscript,
      screen,
      locale: "en",
    });
    expect(busyRes.notices[0]).toEqual({
      text: expect.stringContaining("/clone"),
      tone: "warning",
    });
    expect(forkRequests).toHaveLength(0);

    // Server-side 409 race maps to busy warning without resuming.
    const raceRes = await invoke({ command: "clone", session: live, screen, locale: "zh" });
    expect(forkRequests).toHaveLength(1);
    expect(raceRes.resumed).toEqual([]);
    expect(raceRes.notices[0]).toEqual({
      text: expect.stringContaining("运行中"),
      tone: "warning",
    });

    // Session with no completed assistant reply reports cleanly without posting a fork.
    installForkExtension({
      messagesBySession: new Map([
        [
          SOURCE_SESSION_ID,
          tagShard(1, [sessionMeta(makeMeta(SOURCE_SESSION_ID)), userText("only user")]),
        ],
      ]),
    });
    const noPointsRes = await invoke({ command: "fork", session: live, screen, locale: "en" });
    expect(noPointsRes.notices[0]).toEqual({
      text: expect.stringContaining("No completed"),
      tone: "muted",
    });
  });

  it("clones at the latest valid completed reply end without opening a picker and resumes the clone", async () => {
    const history: HistoryMessage[] = [
      ...twoTurnHistory(),
      ...tagShard(1, []).slice(0),
      {
        ...userText("unfinished follow-up"),
        tracePosition: { fileIndex: 1, ordinal: 9 },
      },
      {
        ...requestBegin(),
        tracePosition: { fileIndex: 1, ordinal: 10 },
      },
      {
        ...assistantText("partial cut off"),
        tracePosition: { fileIndex: 1, ordinal: 11 },
      },
      {
        ...requestEnd("aborted"),
        tracePosition: { fileIndex: 1, ordinal: 12 },
      },
    ];
    const { forkRequests } = installForkExtension({
      messagesBySession: new Map([[SOURCE_SESSION_ID, history]]),
    });
    const session = createInteractiveSession(client, makeSessionInfo());
    const { screen, pickerCalls } = createFakeScreen();

    const { notices, resumed } = await invoke({ command: "clone", session, screen });

    expect(pickerCalls).toHaveLength(0);
    expect(forkRequests).toEqual([
      { sessionId: SOURCE_SESSION_ID, position: { fileIndex: 1, ordinal: 7 } },
    ]);
    expect(resumed).toEqual([FORKED_SESSION_ID]);
    expect(notices[0]).toEqual({
      text: expect.stringContaining("Cloned"),
      tone: "success",
    });
  });

  it("navigates real Agent Sessions in /tree ordered same-workspace first without fabricating parent links", async () => {
    server.addSession({
      sessionId: "session-2026-12-14-13-00-00-11111111",
      title: "Other repo notes",
      workspace: "/work/other",
      lastActiveAt: "2026-12-14T13:00:00.000Z",
    });
    server.addSession({
      sessionId: SOURCE_SESSION_ID,
      title: "Auth refactor",
      workspace: "/work/app",
      lastActiveAt: "2026-12-14T10:05:00.000Z",
    });
    server.addSession({
      sessionId: OTHER_SESSION_ID,
      title: "Auth refactor (1)",
      workspace: "/work/app",
      source: "cli",
      archived: true,
      lastActiveAt: "2026-12-14T11:00:00.000Z",
    });

    const session = createInteractiveSession(client, makeSessionInfo());
    const { screen, pickerCalls } = createFakeScreen({
      onPicker: (options) => options.items.find((item) => item.id === OTHER_SESSION_ID) ?? null,
    });

    const { notices, resumed } = await invoke({ command: "tree", session, screen });

    expect(pickerCalls).toHaveLength(1);
    const picker = pickerCalls[0]!;
    // Honest subtitle: never claims parent links exist.
    expect(picker.subtitle).toMatch(/separate Sessions|no parent links/i);
    // Same-workspace sessions ordered before other workspace by activity.
    expect(picker.items.map((item) => item.id)).toEqual([
      OTHER_SESSION_ID,
      SOURCE_SESSION_ID,
      "session-2026-12-14-13-00-00-11111111",
    ]);
    // Preserves real title (no fake tree prefixes) and exposes real archived/source badges.
    expect(picker.items[0]!.label).toBe("Auth refactor (1)");
    expect(picker.items[0]!.badge).toContain("archived");
    expect(picker.items[0]!.badge).toContain("cli");
    expect(picker.items[0]!.detail).toContain("source=cli");
    expect(resumed).toEqual([OTHER_SESSION_ID]);
    expect(notices).toEqual([]);

    // Picking the already-current Session notifies cleanly without re-resuming.
    const samePickScreen = createFakeScreen({
      onPicker: (options) => options.items.find((item) => item.id === SOURCE_SESSION_ID) ?? null,
    });
    const same = await invoke({ command: "tree", session, screen: samePickScreen.screen });
    expect(same.resumed).toEqual([]);
    expect(same.notices[0]).toEqual({
      text: expect.stringContaining("aa11bb22"),
      tone: "muted",
    });

    // Query preselects matching session, and canceling / turning stale does not call resume.
    let alive = true;
    const queryScreen = createFakeScreen({
      onPicker: (options) => {
        alive = false;
        return options.items.find((item) => item.id === options.initialSelectedId) ?? null;
      },
    });
    const staleTree = await invoke({
      command: "tree",
      arg: "cc33dd44",
      session,
      screen: queryScreen.screen,
      isCurrent: () => alive,
    });
    expect(queryScreen.pickerCalls[0]!.initialSelectedId).toBe(OTHER_SESSION_ID);
    expect(staleTree.resumed).toEqual([]);

    // Empty agent session list notifies without opening a picker.
    const emptyServer = new FakeServer();
    const uninstallEmpty = emptyServer.install();
    try {
      const emptyClient = new ServerClient(await resolveConnection({}, t), t);
      const emptySession = createInteractiveSession(emptyClient, null);
      const emptyScreen = createFakeScreen();
      const emptyRes = await invoke({
        command: "tree",
        session: emptySession,
        screen: emptyScreen.screen,
        locale: "zh",
      });
      expect(emptyScreen.pickerCalls).toHaveLength(0);
      expect(emptyRes.notices[0]?.tone).toBe("muted");
    } finally {
      uninstallEmpty();
    }
  });

  it("renames directly with /name <title>, prompts via screen.promptInput when bare, and rejects invalid titles before HTTP", async () => {
    const serverSession = server.addSession({
      sessionId: SOURCE_SESSION_ID,
      title: "Old title",
    });
    const session = createInteractiveSession(client, makeSessionInfo({ title: "Old title" }));
    const { screen, promptCalls } = createFakeScreen({
      onPromptInput: () => "  Dialog   Title \n ",
    });

    // Inline arg normalizes whitespace and PATCHes.
    const inline = await invoke({
      command: "name",
      arg: "  Q4   Auth  Plan ",
      session,
      screen,
    });
    expect(serverSession.title).toBe("Q4 Auth Plan");
    expect(session.session?.title).toBe("Q4 Auth Plan");
    expect(inline.notices[0]).toEqual({
      text: expect.stringContaining("Q4 Auth Plan"),
      tone: "success",
    });
    expect(promptCalls).toHaveLength(0);

    // Bare /name opens promptInput prefilled with current title and PATCHes normalized result.
    const prompted = await invoke({ command: "name", arg: "", session, screen });
    expect(promptCalls).toHaveLength(1);
    expect(promptCalls[0]!.initialValue).toBe("Q4 Auth Plan");
    expect(serverSession.title).toBe("Dialog Title");
    expect(prompted.notices[0]?.tone).toBe("success");

    // Canceled dialog sends no PATCH.
    const patchesBeforeCancel = serverSession.patches.length;
    const cancelScreen = createFakeScreen({ onPromptInput: () => null });
    const canceled = await invoke({
      command: "name",
      arg: "",
      session,
      screen: cancelScreen.screen,
    });
    expect(serverSession.patches).toHaveLength(patchesBeforeCancel);
    expect(canceled.notices).toEqual([]);

    // Fallback when promptInput is not yet on screen reports usage without PATCH.
    const noPromptScreen = createFakeScreen({ onPromptInput: null });
    const fallback = await invoke({
      command: "name",
      arg: "",
      session,
      screen: noPromptScreen.screen,
      locale: "zh",
    });
    expect(serverSession.patches).toHaveLength(patchesBeforeCancel);
    expect(fallback.notices[0]).toEqual({
      text: expect.stringContaining("/name"),
      tone: "muted",
    });

    // Invalid titles (overlong and bidi override) fail client-side without PATCH.
    const tooLong = await invoke({
      command: "name",
      arg: "a".repeat(SESSION_TITLE_MAX + 1),
      session,
      screen,
    });
    const bidi = await invoke({
      command: "name",
      arg: "safe\u202eevil",
      session,
      screen,
    });
    expect(tooLong.notices[0]?.tone).toBe("error");
    expect(bidi.notices[0]?.tone).toBe("error");
    expect(serverSession.patches).toHaveLength(patchesBeforeCancel);
    expect(normalizeSessionTitle("   ")).toEqual({ ok: false, reason: "empty", length: 0 });

    // Unstarted Session and stale-during-prompt guards send no PATCH.
    const unstarted = await invoke({
      command: "name",
      arg: "Title",
      session: createInteractiveSession(client, null),
      screen,
    });
    expect(unstarted.notices[0]?.tone).toBe("muted");

    let current = true;
    const stalePrompt = createFakeScreen({
      onPromptInput: () => {
        current = false;
        return "Stale title";
      },
    });
    const staleRes = await invoke({
      command: "name",
      arg: "",
      session,
      screen: stalePrompt.screen,
      isCurrent: () => current,
    });
    expect(serverSession.patches).toHaveLength(patchesBeforeCancel);
    expect(staleRes.notices).toEqual([]);
  });
});

describe("/copy and clipboard helper", () => {
  let server: FakeServer;
  let uninstall: () => void;
  let client: ServerClient;

  beforeEach(async () => {
    server = new FakeServer();
    uninstall = server.install();
    client = new ServerClient(await resolveConnection({}, t), t);
  });

  afterEach(() => {
    uninstall();
    vi.unstubAllGlobals();
  });

  it("extracts only the latest visible root assistant response and pipes it via stdin with shell: false", async () => {
    const payload = "Result: $(rm -rf /) `whoami` \"quoted\" & 'single'\nline 2";
    const transcript = new Transcript({ sessionId: SOURCE_SESSION_ID });
    transcript.loadHistory([
      userText("first"),
      assistantText("Earlier reply"),
      userText("second"),
      thinkingMessage("hidden chain of thought"),
      assistantText("Checking files..."),
      toolCall({ name: "read_file", arguments: '{"file_path":"x.ts"}', toolCallId: "tc-1" }),
      toolCallOutput({ output: "contents", toolCallId: "tc-1", status: "completed" }),
      { ...assistantText("Subagent reply"), origin: ["session-child-1"] },
      assistantText(payload),
    ]);

    expect(extractLatestAssistantResponse(transcript.entries)).toBe(payload);

    const calls: Array<{ command: string; args: readonly string[]; options: SpawnSyncOptions }> =
      [];
    const session = createInteractiveSession(client, makeSessionInfo());
    const { screen } = createFakeScreen();
    const notices: Array<{ text: string; tone?: NoticeTone }> = [];

    await runSessionAction(
      {
        command: "copy",
        arg: "",
        screen,
        session,
        transcript,
        locale: "en",
        isCurrent: () => true,
        notice: (text, tone) => notices.push({ text, ...(tone ? { tone } : {}) }),
        resume: async () => {},
      },
      {
        clipboard: {
          platform: "darwin",
          env: {},
          spawn: (command, args, options) => {
            calls.push({ command, args, options });
            return spawnResult({ status: 0 });
          },
        },
      },
    );

    expect(calls).toHaveLength(1);
    expect(calls[0]!.command).toBe("pbcopy");
    expect(calls[0]!.args).toEqual([]);
    expect(calls[0]!.options.shell).toBe(false);
    expect(calls[0]!.options.input).toBe(payload);
    expect(notices[0]).toEqual({
      text: expect.stringContaining(`${payload.length}`),
      tone: "success",
    });
  });

  it("selects platform clipboard binaries cleanly and falls back when a command is missing", () => {
    // Linux Wayland tries wl-copy first, falls back to xclip on ENOENT.
    const linuxTried: string[] = [];
    const linuxRes = copyTextToClipboard("hello", {
      platform: "linux",
      env: { WAYLAND_DISPLAY: "wayland-0", DISPLAY: ":0" },
      spawn: (cmd, _args, options) => {
        linuxTried.push(cmd);
        expect(options.shell).toBe(false);
        if (cmd === "wl-copy") {
          const err = Object.assign(new Error("not found"), { code: "ENOENT" });
          return spawnResult({ status: null, error: err });
        }
        return spawnResult({ status: 0 });
      },
    });
    expect(linuxRes).toEqual({ ok: true, tool: "xclip" });
    expect(linuxTried).toEqual(["wl-copy", "xclip"]);

    // Windows non-ASCII prefers static PowerShell stdin UTF-8 script (never interpolating payload).
    const winArgs: Array<{ cmd: string; args: readonly string[]; input: unknown }> = [];
    const winRes = copyTextToClipboard("中文回答 $(calc)", {
      platform: "win32",
      env: {},
      spawn: (cmd, args, options) => {
        winArgs.push({ cmd, args, input: options.input });
        expect(options.shell).toBe(false);
        return spawnResult({ status: 0 });
      },
    });
    expect(winRes).toEqual({ ok: true, tool: "powershell.exe" });
    expect(winArgs[0]!.args.join(" ")).not.toContain("中文回答");
    expect(winArgs[0]!.args.join(" ")).not.toContain("calc");
    expect(winArgs[0]!.input).toBe("中文回答 $(calc)");

    // No tools installed returns unavailable.
    const missing = copyTextToClipboard("hello", {
      platform: "linux",
      env: {},
      spawn: () =>
        spawnResult({
          status: null,
          error: Object.assign(new Error("ENOENT"), { code: "ENOENT" }),
        }),
    });
    expect(missing).toEqual({ ok: false, reason: "unavailable" });

    // Windows ASCII uses clip.exe first, and WSL falls back to clip.exe when xclip/xsel/wl-copy are absent.
    const winAscii = copyTextToClipboard("plain ascii", {
      platform: "win32",
      env: {},
      spawn: (cmd) => {
        expect(cmd).toBe("clip.exe");
        return spawnResult({ status: 0 });
      },
    });
    expect(winAscii).toEqual({ ok: true, tool: "clip.exe" });

    const wslTried: string[] = [];
    const wslRes = copyTextToClipboard("from wsl", {
      platform: "linux",
      env: { WSL_DISTRO_NAME: "Ubuntu" },
      spawn: (cmd) => {
        wslTried.push(cmd);
        if (cmd !== "clip.exe") {
          return spawnResult({
            status: null,
            error: Object.assign(new Error("ENOENT"), { code: "ENOENT" }),
          });
        }
        return spawnResult({ status: 0 });
      },
    });
    expect(wslRes).toEqual({ ok: true, tool: "clip.exe" });
    expect(wslTried).toEqual(["xclip", "xsel", "wl-copy", "clip.exe"]);

    // Non-zero clipboard exit returns failed detail; empty transcript notifies without spawning.
    const failed = copyTextToClipboard("hello", {
      platform: "darwin",
      env: {},
      spawn: () => spawnResult({ status: 1 }),
    });
    expect(failed).toEqual({ ok: false, reason: "failed", detail: "pbcopy: exit code 1" });
  });

  it("handles empty transcript and clipboard failure cleanly in /copy", async () => {
    const session = createInteractiveSession(client, makeSessionInfo());
    const { screen } = createFakeScreen();
    const spawn = vi.fn(() => spawnResult({ status: 1 }));
    const notices: Array<{ text: string; tone?: NoticeTone }> = [];

    // Empty transcript never spawns clipboard binary.
    await runSessionAction(
      {
        command: "copy",
        arg: "",
        screen,
        session,
        transcript: new Transcript(),
        locale: "zh",
        isCurrent: () => true,
        notice: (text, tone) => notices.push({ text, ...(tone ? { tone } : {}) }),
        resume: async () => {},
      },
      { clipboard: { platform: "darwin", env: {}, spawn } },
    );
    expect(spawn).not.toHaveBeenCalled();
    expect(notices[0]?.tone).toBe("muted");

    // Non-empty transcript with unavailable clipboard warns cleanly.
    const transcript = new Transcript();
    transcript.loadHistory([assistantText("ready")]);
    await runSessionAction(
      {
        command: "copy",
        arg: "",
        screen,
        session,
        transcript,
        locale: "en",
        isCurrent: () => true,
        notice: (text, tone) => notices.push({ text, ...(tone ? { tone } : {}) }),
        resume: async () => {},
      },
      {
        clipboard: {
          platform: "linux",
          env: {},
          spawn: () =>
            spawnResult({
              status: null,
              error: Object.assign(new Error("ENOENT"), { code: "ENOENT" }),
            }),
        },
      },
    );
    expect(notices[1]?.tone).toBe("warning");
  });
});

describe("/export and secret redaction", () => {
  let server: FakeServer;
  let uninstall: () => void;
  let client: ServerClient;
  let exportDir: string;
  let outsideDir: string;

  beforeEach(async () => {
    server = new FakeServer();
    uninstall = server.install();
    client = new ServerClient(await resolveConnection({}, t), t);
    exportDir = await fsp.mkdtemp(path.join(os.tmpdir(), "penguin-export-root-"));
    outsideDir = await fsp.mkdtemp(path.join(os.tmpdir(), "penguin-export-outside-"));
  });

  afterEach(async () => {
    uninstall();
    vi.unstubAllGlobals();
    await fsp.rm(exportDir, { recursive: true, force: true });
    await fsp.rm(outsideDir, { recursive: true, force: true });
  });

  function sampleTranscriptWithSecrets(): Transcript {
    const transcript = new Transcript({ sessionId: SOURCE_SESSION_ID });
    transcript.loadHistory([
      userText("internal goal harness prompt", "harness"),
      userText(
        "Check key sk-proj-abcdefghijklmnopqrstuvwxyz123456 and https://alice:s3cr3tpass@example.com/repo",
      ),
      thinkingMessage("private reasoning about penguin_abcdefghijklmnopqrstuvwxyz1234567890"),
      toolCall({ name: "exec_command", arguments: '{"cmd":"env"}', toolCallId: "tc-1" }),
      toolCallOutput({
        output: [
          "OPENAI_API_KEY=sk-live-secretvalue1234567890123456",
          "Authorization: Bearer eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTYifQ.signature1234567890",
          "Cookie: sid=supersecretcookievalue",
          "-----BEGIN PRIVATE KEY-----",
          "MIIEvQIBADANBgkqhkiG9w0BAQEFAASCBKcw",
          "-----END PRIVATE KEY-----",
        ].join("\n"),
        toolCallId: "tc-1",
        status: "completed",
      }),
      assistantText("Use `<script>alert('xss')</script>` safely.\nDone."),
    ]);
    return transcript;
  }

  it("exports user-visible redacted Markdown and CSP-hardened escaped HTML without leaking secrets, harness prompts, or hidden thinking", async () => {
    const session = createInteractiveSession(client, makeSessionInfo({ title: "Security review" }));
    const transcript = sampleTranscriptWithSecrets();
    const { screen } = createFakeScreen({ thinkingVisible: false });
    const notices: Array<{ text: string; tone?: NoticeTone }> = [];
    const fixedNow = new Date("2026-12-14T10:20:30.000Z");

    // 1. Default auto-named Markdown export (thinking hidden).
    await runSessionAction(
      {
        command: "export",
        arg: "",
        screen,
        session,
        transcript,
        locale: "en",
        isCurrent: () => true,
        notice: (text, tone) => notices.push({ text, ...(tone ? { tone } : {}) }),
        resume: async () => {},
      },
      { exportDir, now: () => fixedNow },
    );

    expect(notices[0]?.tone).toBe("success");
    const createdFiles = await fsp.readdir(exportDir);
    expect(createdFiles).toHaveLength(1);
    expect(createdFiles[0]).toMatch(/^penguin-session-aa11bb22-\d{8}-\d{6}\.md$/);

    const md = await fsp.readFile(path.join(exportDir, createdFiles[0]!), "utf8");
    expect(md).toContain("# Security review");
    expect(md).not.toContain("internal goal harness prompt");
    expect(md).not.toContain("private reasoning");
    expect(md).not.toContain("sk-proj-abcdefghijklmnopqrstuvwxyz123456");
    expect(md).not.toContain("s3cr3tpass");
    expect(md).not.toContain("sk-live-secretvalue1234567890123456");
    expect(md).not.toContain("signature1234567890");
    expect(md).not.toContain("supersecretcookievalue");
    expect(md).not.toContain("MIIEvQIBADANBgkqhkiG9w0BAQEFAASCBKcw");
    expect(md).toContain("[REDACTED]");
    expect(md).toContain("[REDACTED PRIVATE KEY]");

    // 2. HTML export with thinking visible: escapes HTML, sets strict CSP, and redacts thinking too.
    screen.setThinkingVisible(true);
    await runSessionAction(
      {
        command: "export",
        arg: "reports/review.html",
        screen,
        session,
        transcript,
        locale: "zh",
        isCurrent: () => true,
        notice: (text, tone) => notices.push({ text, ...(tone ? { tone } : {}) }),
        resume: async () => {},
      },
      { exportDir, now: () => fixedNow },
    );

    const htmlPath = path.join(exportDir, "reports", "review.html");
    const html = await fsp.readFile(htmlPath, "utf8");
    expect(html).toContain("Content-Security-Policy");
    expect(html).toContain("default-src 'none'");
    expect(html).not.toContain("<script>");
    expect(html).toContain("&lt;script&gt;alert(&#39;xss&#39;)&lt;/script&gt;");
    expect(html).toContain("private reasoning");
    expect(html).not.toContain("penguin_abcdefghijklmnopqrstuvwxyz1234567890");

    // 3. Running bare /export again at the exact same timestamp never overwrites the first file.
    await runSessionAction(
      {
        command: "export",
        arg: "",
        screen,
        session,
        transcript,
        locale: "en",
        isCurrent: () => true,
        notice: (text, tone) => notices.push({ text, ...(tone ? { tone } : {}) }),
        resume: async () => {},
      },
      { exportDir, now: () => fixedNow },
    );
    const mdFiles = (await fsp.readdir(exportDir)).filter((f) => f.endsWith(".md"));
    expect(mdFiles).toHaveLength(2);
  });

  it("refuses disallowed extensions, overwriting existing files/symlinks, and external or traversal paths", async () => {
    const session = createInteractiveSession(client, makeSessionInfo());
    const transcript = new Transcript({ sessionId: SOURCE_SESSION_ID });
    transcript.loadHistory([userText("hi"), assistantText("hello")]);
    const { screen } = createFakeScreen();

    const existing = path.join(exportDir, "existing.md");
    await fsp.writeFile(existing, "original content", "utf8");
    const symlinkDir = path.join(exportDir, "link-out");
    await fsp.symlink(outsideDir, symlinkDir);
    const symlinkFile = path.join(exportDir, "link-file.md");
    await fsp.symlink(path.join(outsideDir, "victim.md"), symlinkFile);

    const cases: Array<{ arg: string; expectedPattern: RegExp }> = [
      { arg: "notes.txt", expectedPattern: /\.md|\.html/i },
      { arg: "script.sh", expectedPattern: /\.md|\.html/i },
      { arg: "noext", expectedPattern: /\.md|\.html/i },
      { arg: "existing.md", expectedPattern: /exists|overwrite/i },
      { arg: "link-file.md", expectedPattern: /exists|overwrite/i },
      { arg: "../escape.md", expectedPattern: /local directory|inside/i },
      { arg: path.join(outsideDir, "abs-escape.md"), expectedPattern: /local directory|inside/i },
      { arg: "~/home-escape.md", expectedPattern: /local directory|inside/i },
      { arg: ".git/config.md", expectedPattern: /local directory|inside/i },
      { arg: "link-out/via-symlink.md", expectedPattern: /local directory|inside/i },
    ];

    for (const tc of cases) {
      const notices: Array<{ text: string; tone?: NoticeTone }> = [];
      await runSessionAction(
        {
          command: "export",
          arg: tc.arg,
          screen,
          session,
          transcript,
          locale: "en",
          isCurrent: () => true,
          notice: (text, tone) => notices.push({ text, ...(tone ? { tone } : {}) }),
          resume: async () => {},
        },
        { exportDir },
      );
      expect(notices).toHaveLength(1);
      expect(notices[0]!.tone).toBe("error");
      expect(notices[0]!.text).toMatch(tc.expectedPattern);
    }

    // Nothing outside exportDir was written and existing.md stayed intact.
    expect(await fsp.readFile(existing, "utf8")).toBe("original content");
    expect(await fsp.readdir(outsideDir)).toEqual([]);
    expect(fs.existsSync(path.join(exportDir, "~"))).toBe(false);

    // Empty transcript writes no file and notifies cleanly.
    const emptyNotices: Array<{ text: string; tone?: NoticeTone }> = [];
    await runSessionAction(
      {
        command: "export",
        arg: "empty.md",
        screen,
        session,
        transcript: new Transcript(),
        locale: "zh",
        isCurrent: () => true,
        notice: (text, tone) => emptyNotices.push({ text, ...(tone ? { tone } : {}) }),
        resume: async () => {},
      },
      { exportDir },
    );
    expect(emptyNotices[0]?.tone).toBe("muted");
    expect(fs.existsSync(path.join(exportDir, "empty.md"))).toBe(false);
  });

  it("preserves safe placeholders while redacting real secret values", () => {
    const safe = "OPENAI_API_KEY=<your-key> token=${API_TOKEN} header=****";
    expect(redactSecrets(safe)).toBe(safe);

    const leaked = 'password: "correct horse battery" ghp_1234567890abcdefghij123456';
    const scrubbed = redactSecrets(leaked);
    expect(scrubbed).not.toContain("correct horse battery");
    expect(scrubbed).not.toContain("ghp_1234567890");
    expect(scrubbed).toContain('password: "[REDACTED]"');
  });
});
