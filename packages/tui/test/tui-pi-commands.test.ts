/**
 * End-to-end behavior tests for Pi command dispatch in the PenguinHarness full-screen TUI (`runTui`):
 * `/fork`, `/clone`, `/tree`, `/copy` (and `Ctrl+X`), `/name [text]`, `/export [path]`, `/reload`,
 * `/model provider/model` + `/model provider model`, two-route `/login` method picker (`runProviderLogin`
 * vs `runModelSetup`), secret-safe `/login` argument handling, `/login [provider]`, and error redaction.
 *
 * Scenarios:
 * - Given `/` slash command parsing and keyboard autocomplete in `en` and `zh`, `/fork`, `/clone`,
 *   `/tree`, `/copy`, `/name [text]`, `/export [path]`, and `/reload` parse cleanly with localized
 *   descriptions while prefix lookalikes (`/forked`, `/copied`, `/reloaded`) do not match built-ins.
 * - Given a live Session with completed replies, `/fork` opens the fork picker, posts `POST /fork`,
 *   and resumes the new fork through the app resume flow; `/clone` forks at the latest reply and
 *   resumes it directly; `/tree` opens the branch picker and resumes a sibling Session.
 * - Given a live Session with an assistant reply, `/name <text>` and bare `/name` (via promptInput)
 *   rename via `PATCH /api/sessions/:id`, `/copy` and `Ctrl+X` copy the latest reply through the
 *   clipboard boundary, and `/export notes.md` writes a real Markdown transcript inside a temp dir.
 * - Given an active tool approval (or an approval arriving mid-picker), `/fork`, `/clone`, `/tree`,
 *   `/name`, `/copy`, and `/export` refuse cleanly without stealing focus or resuming stale targets.
 * - Given `/reload`, fresh Project models and Agent plugin commands are fetched in parallel to update
 *   `/` autocomplete and `/model` picker (including removals); a 404 plugin route still reloads models
 *   cleanly, 5xx errors with raw secrets are redacted, and stale in-flight reloads after a Session
 *   switch are discarded.
 * - Given normal `/login`, `Ctrl+L` "Add or connect model", and `/settings` "Model setup", every
 *   entry offers the same single two-route picker (`Sign in with account` via real `runProviderLogin`
 *   and `API key or local endpoint` via real `runModelSetup`) with no double menu, activates the
 *   signed-in model on return, renders `zh` copy, preserves `/logout` and `/default`, respects busy
 *   and approval guards, and redacts raw secrets from thrown account-login errors.
 * - Given `/login` with raw API keys, `=`, `:`, tabs, or extra tokens (idle or while busy), none is
 *   ever sent as a plain user message, parsed as an API key/model argument, or echoed on screen;
 *   known `/login <provider>` targets route gracefully without a usage error while unknown strings
 *   show usage without echoing the argument.
 * - Given a live Session with configured ready models (including gateway slashes), both
 *   `/model provider/model` and `/model provider model` switch the Session cleanly while malformed
 *   targets report usage errors safely.
 * - Given `/settings`, navigating into Thinking via Down x4 and pressing Esc returns to Settings on
 *   the same row (Enter reopens Thinking), a second Esc leaves Settings, and direct `/thinking` Esc
 *   returns straight to the composer.
 */
import { mkdtemp, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { stripTerminalSequences, type Terminal } from "@earendil-works/pi-tui";
import {
  assistantText,
  compactionBegin,
  compactionEnd,
  requestBegin,
  requestEnd,
  sessionUpdate,
  taskBegin,
  taskEnd,
  toolCall,
  userText,
  type AmspRecord,
} from "@prismshadow/penguin-core";
import type { HistoryMessage, TracePosition } from "@prismshadow/penguin-server/api";
import { getMessages } from "@prismshadow/penguin-server/cli";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { InteractiveLaunchOptions } from "@prismshadow/penguin-cli-runtime/interactive/types";
import { runTui, type TuiRuntimeOptions } from "../src/app.js";
import { buildTuiSlashCommands, parseTuiSlashCommand } from "../src/commands.js";
import { getTuiCopy } from "../src/copy.js";
import { FakeServer, type FakeSessionState } from "@prismshadow/penguin-cli-runtime/testing";

const t = getMessages("en");

class FakeTerminal implements Terminal {
  columns: number;
  rows: number;
  kittyProtocolActive = false;
  started = false;
  writes: string[] = [];
  private onInput?: (data: string) => void;

  constructor(columns = 120, rows = 34) {
    this.columns = columns;
    this.rows = rows;
  }

  start(onInput: (data: string) => void): void {
    this.started = true;
    this.onInput = onInput;
  }

  stop(): void {
    this.started = false;
    this.onInput = undefined;
  }

  async drainInput(): Promise<void> {}

  write(data: string): void {
    this.writes.push(data);
  }

  moveBy(): void {}
  hideCursor(): void {}
  showCursor(): void {}
  clearLine(): void {}
  clearFromCursor(): void {}
  clearScreen(): void {}
  setTitle(): void {}
  setProgress(): void {}
  setProgramStatus(): void {}

  send(data: string): void {
    this.onInput?.(data);
  }

  type(text: string): void {
    for (const ch of text) this.send(ch);
  }

  pasteAndSubmit(text: string): void {
    this.send(`\x1b[200~${text}\x1b[201~`);
    this.send("\r");
  }

  plainOutput(): string {
    return stripTerminalSequences(this.writes.join(""));
  }

  outputSince(offset: number): string {
    return stripTerminalSequences(this.writes.slice(offset).join(""));
  }

  normalizedSince(offset: number): string {
    return this.outputSince(offset).replace(/\s+/g, " ");
  }

  mark(): number {
    return this.writes.length;
  }
}

function launchTui(
  opts: Partial<InteractiveLaunchOptions> = {},
  runtime: Omit<TuiRuntimeOptions, "terminal" | "out"> = {},
  lang: "en" | "zh" = "en",
) {
  const term = new FakeTerminal();
  let stdoutText = "";
  const done = runTui(
    {
      approvalMode: "allow-all",
      verbose: false,
      ...opts,
    },
    getMessages(lang),
    {
      terminal: term,
      out: {
        write(chunk: string) {
          stdoutText += chunk;
          return true;
        },
      },
      color: false,
      spinnerIntervalMs: 0,
      approvalGuardMs: 0,
      processHooks: false,
      ...runtime,
    },
  );
  return { term, out: () => stdoutText, done };
}

function tagShard(records: AmspRecord[]): HistoryMessage[] {
  return records.map(
    (record, ordinal) =>
      ({
        ...record,
        tracePosition: { fileIndex: 1, ordinal },
      }) as HistoryMessage,
  );
}

let server: FakeServer;
let uninstall: () => void;
const tempDirs: string[] = [];

beforeEach(() => {
  server = new FakeServer();
  uninstall = server.install();
});

afterEach(async () => {
  vi.useRealTimers();
  uninstall();
  vi.restoreAllMocks();
  while (tempDirs.length > 0) {
    await rm(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe("Pi slash commands: parsing and bilingual autocomplete catalog", () => {
  it("parses session actions, /reload, /model (both syntaxes), and /login while ignoring prefix collisions", () => {
    expect(parseTuiSlashCommand("/fork")).toEqual({
      kind: "session-action",
      command: "fork",
      arg: "",
    });
    expect(parseTuiSlashCommand("/clone")).toEqual({
      kind: "session-action",
      command: "clone",
      arg: "",
    });
    expect(parseTuiSlashCommand("/tree   branch-a")).toEqual({
      kind: "session-action",
      command: "tree",
      arg: "branch-a",
    });
    expect(parseTuiSlashCommand("/copy")).toEqual({
      kind: "session-action",
      command: "copy",
      arg: "",
    });
    expect(parseTuiSlashCommand("/name Sprint 12 review")).toEqual({
      kind: "session-action",
      command: "name",
      arg: "Sprint 12 review",
    });
    expect(parseTuiSlashCommand("/export   notes/out.md")).toEqual({
      kind: "session-action",
      command: "export",
      arg: "notes/out.md",
    });
    expect(parseTuiSlashCommand("/reload")).toEqual({ kind: "reload" });

    // Prefix lookalikes never hijack built-in Pi commands.
    for (const nonCommand of [
      "/forked",
      "/cloned",
      "/trees",
      "/copied",
      "/named",
      "/exported",
      "/reloaded",
      "/loginx",
    ]) {
      expect(parseTuiSlashCommand(nonCommand)).toBeNull();
    }

    // `/login` rejects secret shapes (UUID, long hex, opaque base64-like, assignments) without
    // false-positiving on real hyphenated/mixed-case model IDs.
    for (const secretCmd of [
      "/login 550e8400-e29b-41d4-a716-446655440000",
      "/login 0123456789abcdef0123456789abcdef",
      "/login AbCdEf1234567890GhIjKlMnOpQr",
      "/login OPENAI_API_KEY=something",
    ]) {
      expect(parseTuiSlashCommand(secretCmd)).toEqual({
        kind: "login",
        result: { kind: "secret_rejected" },
      });
    }
    expect(parseTuiSlashCommand("/login custom/Meta-Llama-3.1-70B-Instruct")).toEqual({
      kind: "login",
      result: {
        kind: "target",
        target: { provider: "custom", modelId: "Meta-Llama-3.1-70B-Instruct" },
      },
    });
    expect(parseTuiSlashCommand("/login /bad")).toEqual({
      kind: "login",
      result: { kind: "usage_error" },
    });
    expect(parseTuiSlashCommand("/login trailing/")).toEqual({
      kind: "login",
      result: { kind: "usage_error" },
    });

    // Both `provider/model` (preserving nested gateway slashes) and `provider model` work.
    expect(parseTuiSlashCommand("/model openrouter/anthropic/claude-opus-5")).toEqual({
      kind: "model",
      result: {
        ok: true,
        target: { provider: "openrouter", modelId: "anthropic/claude-opus-5" },
      },
    });
    expect(parseTuiSlashCommand("/model\topenai\tgpt-5")).toEqual({
      kind: "model",
      result: { ok: true, target: { provider: "openai", modelId: "gpt-5" } },
    });

    // Autocomplete exposes all Pi commands with non-empty descriptions and expected hints in en/zh.
    for (const locale of ["en", "zh"] as const) {
      const catalog = buildTuiSlashCommands({ copy: getTuiCopy(locale), getModels: () => [] });
      const byName = new Map(catalog.map((cmd) => [cmd.name, cmd]));
      for (const name of ["fork", "clone", "tree", "copy", "name", "export", "reload"]) {
        expect(byName.get(name)?.description?.trim().length).toBeGreaterThan(0);
      }
      expect(byName.get("name")?.argumentHint).toBe("[text]");
      expect(byName.get("export")?.argumentHint).toBe("[path]");
    }
  });
});

describe("Pi session actions: /fork, /clone, /tree, /name, /copy, /export", () => {
  it("dispatches /fork, /clone, and /tree through runSessionAction and resumes via app resume flow", async () => {
    const baseSession = server.addSession({
      sessionId: "session-2026-12-14-10-00-00-11111111",
      title: "Root thread",
      status: "idle",
    });
    const siblingSession = server.addSession({
      sessionId: "session-2026-12-14-10-01-00-22222222",
      title: "Sibling branch",
      status: "idle",
    });
    const forkedSession = server.addSession({
      sessionId: "session-2026-12-14-10-02-00-33333333",
      title: "Forked branch",
      status: "idle",
    });
    const clonedSession = server.addSession({
      sessionId: "session-2026-12-14-10-03-00-44444444",
      title: "Cloned branch",
      status: "idle",
    });

    const baseHistory = tagShard([
      taskBegin(),
      userText("first question"),
      requestBegin(),
      assistantText("first answer"),
      requestEnd("completed"),
      taskEnd(),
      taskBegin(),
      userText("second question"),
      requestBegin(),
      assistantText("second answer"),
      requestEnd("completed"),
      taskEnd(),
    ]);
    const forkedHistory = tagShard([
      taskBegin(),
      userText("first question"),
      requestBegin(),
      assistantText("first answer"),
      requestEnd("completed"),
      taskEnd(),
    ]);
    const siblingHistory = tagShard([
      taskBegin(),
      userText("sibling question"),
      requestBegin(),
      assistantText("sibling answer"),
      requestEnd("completed"),
      taskEnd(),
    ]);
    const messagesBySession = new Map<string, HistoryMessage[]>([
      [baseSession.sessionId, baseHistory],
      [forkedSession.sessionId, forkedHistory],
      [clonedSession.sessionId, baseHistory],
      [siblingSession.sessionId, siblingHistory],
    ]);

    const baseFetch = globalThis.fetch;
    const forkPosts: Array<{ sessionId: string; position: TracePosition }> = [];
    let nextForkIndex = 0;
    const forkTargets = [forkedSession, clonedSession];
    vi.stubGlobal("fetch", async (input: string | URL | Request, init?: RequestInit) => {
      const url = new URL(
        typeof input === "string" ? input : input instanceof URL ? input.href : input.url,
      );
      const method = (init?.method ?? "GET").toUpperCase();
      const msgMatch = /^\/api\/sessions\/([^/]+)\/messages$/.exec(url.pathname);
      if (msgMatch && method === "GET") {
        const sid = decodeURIComponent(msgMatch[1]!);
        const custom = messagesBySession.get(sid);
        if (custom !== undefined) {
          return new Response(
            JSON.stringify({
              messages: custom,
              ...(url.searchParams.get("live") === "run"
                ? { liveRun: { running: false, omitted: 0, messages: [] } }
                : {}),
            }),
            { status: 200, headers: { "content-type": "application/json" } },
          );
        }
      }
      const forkMatch = /^\/api\/sessions\/([^/]+)\/fork$/.exec(url.pathname);
      if (forkMatch && method === "POST") {
        const body = JSON.parse(String(init?.body ?? "{}")) as { position: TracePosition };
        forkPosts.push({ sessionId: decodeURIComponent(forkMatch[1]!), position: body.position });
        const target = forkTargets[nextForkIndex++]!;
        return new Response(
          JSON.stringify({
            session: {
              sessionId: target.sessionId,
              projectId: target.projectId,
              agentId: target.agentId,
              provider: target.provider,
              modelId: target.modelId,
              workspace: target.workspace,
              approvalMode: target.approvalMode,
              title: target.title,
              archived: false,
              status: "idle",
              createdAt: target.createdAt,
              lastActiveAt: target.lastActiveAt,
            },
          }),
          { status: 201, headers: { "content-type": "application/json" } },
        );
      }
      return await baseFetch(input as Parameters<typeof fetch>[0], init);
    });

    const tui = launchTui({ resume: baseSession.sessionId });
    await vi.waitFor(() => expect(tui.term.plainOutput()).toContain("second answer"));

    // 1. /fork opens the fork picker; selecting the first reply posts /fork and resumes forkedSession.
    const markFork = tui.term.mark();
    tui.term.pasteAndSubmit("/fork");
    await vi.waitFor(() => expect(tui.term.outputSince(markFork)).toContain("first question"));
    tui.term.type("first question");
    tui.term.send("\r");
    await vi.waitFor(() =>
      expect(tui.term.normalizedSince(markFork)).toContain(forkedSession.sessionId),
    );
    expect(forkPosts).toHaveLength(1);
    expect(forkPosts[0]!.sessionId).toBe(baseSession.sessionId);

    // 2. /clone forks at the latest reply of the active (forked) session and resumes clonedSession.
    const markClone = tui.term.mark();
    tui.term.pasteAndSubmit("/clone");
    await vi.waitFor(() =>
      expect(tui.term.normalizedSince(markClone)).toContain(clonedSession.sessionId),
    );
    expect(forkPosts).toHaveLength(2);
    expect(forkPosts[1]!.sessionId).toBe(forkedSession.sessionId);

    // 3. /tree opens the session branch picker and resumes siblingSession.
    const markTree = tui.term.mark();
    tui.term.pasteAndSubmit("/tree");
    await vi.waitFor(() => expect(tui.term.outputSince(markTree)).toContain("Sibling branch"));
    tui.term.type("Sibling branch");
    tui.term.send("\r");
    await vi.waitFor(() => expect(tui.term.normalizedSince(markTree)).toContain("sibling answer"));

    tui.term.pasteAndSubmit("/exit");
    await tui.done;
    expect(tui.out()).toContain(siblingSession.sessionId);
  });

  it("handles /name [text], bare /name prompt, /copy, Ctrl+X, and /export [path] cleanly", async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), "penguin-pi-cmd-"));
    tempDirs.push(dir);
    const copiedTexts: string[] = [];
    let clipboardUnavailable = false;

    server.onTask = () => [
      taskBegin(),
      userText("summarize status"),
      assistantText("All checks are green."),
      taskEnd(),
    ];

    const tui = launchTui(
      {},
      {
        sessionAction: {
          exportDir: dir,
          clipboard: {
            platform: "darwin",
            spawn: (_cmd, _args, options) => {
              if (clipboardUnavailable) {
                const err = Object.assign(new Error("pbcopy missing"), { code: "ENOENT" });
                return {
                  pid: 0,
                  output: [null, "", ""],
                  stdout: "",
                  stderr: "",
                  status: null,
                  signal: null,
                  error: err,
                };
              }
              copiedTexts.push(String(options.input ?? ""));
              return {
                pid: 1,
                output: [null, "", ""],
                stdout: "",
                stderr: "",
                status: 0,
                signal: null,
              };
            },
          },
        },
      },
    );
    await vi.waitFor(() => expect(tui.term.started).toBe(true));

    tui.term.pasteAndSubmit("summarize status");
    await vi.waitFor(() => expect(tui.term.plainOutput()).toContain("All checks are green."));
    const [session] = [...server.sessions.values()];

    // 1. /name with inline text PATCHes the session title.
    const markName = tui.term.mark();
    tui.term.pasteAndSubmit("/name Release prep");
    await vi.waitFor(() =>
      expect(tui.term.normalizedSince(markName)).toContain('to "Release prep"'),
    );
    expect(session!.patches).toEqual([{ title: "Release prep" }]);

    // 2. Bare /name opens promptInput and renames on Enter.
    const markBareName = tui.term.mark();
    tui.term.pasteAndSubmit("/name");
    await vi.waitFor(() => expect(tui.term.outputSince(markBareName)).toContain("Rename Session"));
    tui.term.send("\x15"); // Ctrl+U clears initial value
    tui.term.type("Final review");
    tui.term.send("\r");
    await vi.waitFor(() =>
      expect(tui.term.normalizedSince(markBareName)).toContain('to "Final review"'),
    );
    expect(session!.patches).toEqual([{ title: "Release prep" }, { title: "Final review" }]);

    // 3. /copy and Ctrl+X flash copy confirmation transiently in footer, while missing clipboard warns persistently.
    const markCopy = tui.term.mark();
    tui.term.pasteAndSubmit("/copy");
    await vi.waitFor(() => {
      expect(copiedTexts).toEqual(["All checks are green."]);
      expect(tui.term.normalizedSince(markCopy)).toContain("Copied latest assistant response");
    });

    tui.term.send("\x18"); // Ctrl+X on empty draft
    await vi.waitFor(() => expect(copiedTexts).toHaveLength(2));

    clipboardUnavailable = true;
    const markWarn = tui.term.mark();
    tui.term.send("\x18"); // Ctrl+X with missing clipboard -> persistent warning notice
    await vi.waitFor(() =>
      expect(tui.term.normalizedSince(markWarn)).toContain("No local clipboard command found"),
    );

    // 4. /export writes a Markdown transcript inside the temp directory.
    const markExport = tui.term.mark();
    tui.term.pasteAndSubmit("/export review.md");
    await vi.waitFor(() =>
      expect(tui.term.normalizedSince(markExport)).toContain("Exported transcript to review.md"),
    );
    const exported = await readFile(path.join(dir, "review.md"), "utf8");
    expect(exported).toContain("summarize status");
    expect(exported).toContain("All checks are green.");

    tui.term.pasteAndSubmit("/exit");
    await tui.done;
  });

  it("blocks session actions during pending tool approval and discards stale pickers if approval arrives", async () => {
    const liveSession = server.addSession({
      sessionId: "session-2026-12-14-10-10-00-aaaaaaaa",
      title: "Active work",
      status: "idle",
    });
    server.addSession({
      sessionId: "session-2026-12-14-10-11-00-bbbbbbbb",
      title: "Other branch",
      status: "idle",
    });
    server.history = tagShard([
      taskBegin(),
      userText("hello"),
      requestBegin(),
      assistantText("world"),
      requestEnd("completed"),
      taskEnd(),
    ]);

    const tui = launchTui({ resume: liveSession.sessionId });
    await vi.waitFor(() => expect(tui.term.plainOutput()).toContain("world"));

    // Open /tree, then inject an external approval_request while /tree picker is open.
    const markTree = tui.term.mark();
    tui.term.pasteAndSubmit("/tree");
    await vi.waitFor(() => expect(tui.term.outputSince(markTree)).toContain("Other branch"));

    const call = toolCall({
      name: "exec_command",
      arguments: '{"cmd":"ls"}',
      toolCallId: "ap-tree-race",
    });
    liveSession.status = "running";
    server.emitServerEvent(liveSession.sessionId, { type: "task_state", state: "running" });
    server.emit(liveSession.sessionId, taskBegin());
    server.emit(liveSession.sessionId, call);
    server.emitServerEvent(liveSession.sessionId, { type: "approval_request", toolCall: call });
    await vi.waitFor(() => expect(tui.term.plainOutput()).toContain("Run this command?"));

    // Approval closed the /tree picker and did not resume the other branch; further session actions
    // (e.g. /copy via Ctrl+X) cannot steal approval focus while the approval prompt is active.
    tui.term.send("\x18"); // Ctrl+X while approval active
    expect(server.requests.some((r) => r.path.includes("bbbbbbbb"))).toBe(false);
    // Answering approval works cleanly.
    tui.term.send("y");
    await vi.waitFor(() =>
      expect(
        server.requests.some(
          (r) => r.method === "POST" && r.path.endsWith("/approvals/ap-tree-race"),
        ),
      ).toBe(true),
    );

    tui.term.pasteAndSubmit("/exit");
    await tui.done;
  });
});

describe("/reload: refreshes models and plugin lists for real with safe error and generation guards", () => {
  it("reloads models and plugin composer modes from the server, updates autocomplete, and handles 404 plugins, secret errors, and stale races", async () => {
    server.defaultModel = { provider: "openai", modelId: "gpt-5" };
    server.projectModels = [
      {
        provider: "openai",
        modelId: "gpt-5",
        effective: { apiKeySource: "provider" },
        isDefault: true,
      },
    ];
    server.plugins.library = [];
    server.plugins.agentHooks.set("default_project/default_agent", []);

    const tui = launchTui();
    await vi.waitFor(() => expect(tui.term.started).toBe(true));

    // Add a model and a plugin composer mode on the server after startup.
    server.projectModels = [
      {
        provider: "openai",
        modelId: "gpt-5",
        effective: { apiKeySource: "provider" },
        isDefault: true,
      },
      {
        provider: "anthropic",
        modelId: "claude-sonnet-4",
        effective: { apiKeySource: "provider" },
      },
    ];
    server.plugins.library = [
      {
        name: "plan-mode",
        package: "@prismshadow/plugin-plan",
        composerMode: true,
        composerCommand: "plan",
        description: "Plan before editing",
      },
    ];
    server.plugins.agentHooks.set("default_project/default_agent", ["plan-mode"]);

    const markReload = tui.term.mark();
    tui.term.pasteAndSubmit("/reload");
    await vi.waitFor(() =>
      expect(tui.term.normalizedSince(markReload)).toContain(
        "Reloaded 2 models and 1 plugin command.",
      ),
    );

    // `/` autocomplete now surfaces `/plan`, and `/model` picker surfaces `claude-sonnet-4`.
    const markPlanAc = tui.term.mark();
    tui.term.type("/pla");
    await vi.waitFor(() =>
      expect(tui.term.outputSince(markPlanAc)).toContain("Plan before editing"),
    );
    tui.term.send("\x1b"); // close autocomplete
    tui.term.send("\x03"); // clear draft

    const markModel = tui.term.mark();
    tui.term.pasteAndSubmit("/model");
    await vi.waitFor(() => expect(tui.term.outputSince(markModel)).toContain("claude-sonnet-4"));
    tui.term.send("\x1b");

    // Remove plugin and simulate 404 on /api/plugins (older server): models still reload cleanly.
    const baseFetch = globalThis.fetch;
    let mode: "ok" | "plugins-404" | "plugins-500-secret" | "models-500-secret" | "delay-models" =
      "plugins-404";
    let releaseDelayedReload: (() => void) | null = null;
    vi.stubGlobal("fetch", async (input: string | URL | Request, init?: RequestInit) => {
      const url = new URL(
        typeof input === "string" ? input : input instanceof URL ? input.href : input.url,
      );
      if (mode === "plugins-404" && url.pathname === "/api/plugins") {
        return new Response(
          JSON.stringify({ error: { code: "not_found", message: "Not found" } }),
          { status: 404, headers: { "content-type": "application/json" } },
        );
      }
      if (mode === "plugins-500-secret" && url.pathname === "/api/plugins") {
        return new Response(
          JSON.stringify({
            error: { code: "internal", message: "Plugin index failed api_key=plug-secret-888" },
          }),
          { status: 500, headers: { "content-type": "application/json" } },
        );
      }
      if (mode === "models-500-secret" && url.pathname.endsWith("/models")) {
        return new Response(
          JSON.stringify({
            error: {
              code: "internal",
              message: "Upstream failed with sk-proj-supersecretvalue999 and Bearer tok-hidden-777",
            },
          }),
          { status: 500, headers: { "content-type": "application/json" } },
        );
      }
      if (mode === "delay-models" && url.pathname.endsWith("/models")) {
        await new Promise<void>((res) => {
          releaseDelayedReload = res;
        });
      }
      return await baseFetch(input as Parameters<typeof fetch>[0], init);
    });

    const mark404 = tui.term.mark();
    tui.term.pasteAndSubmit("/reload");
    await vi.waitFor(() =>
      expect(tui.term.normalizedSince(mark404)).toContain("Reloaded 2 models."),
    );
    expect(tui.term.normalizedSince(mark404)).not.toContain("[error]");

    // A 500 error on plugins still applies fresh models and redacts raw secrets.
    mode = "plugins-500-secret";
    const markPluginErr = tui.term.mark();
    tui.term.pasteAndSubmit("/reload");
    await vi.waitFor(() => {
      const out = tui.term.normalizedSince(markPluginErr);
      expect(out).toContain("[REDACTED]");
      expect(out).toContain("Reloaded 2 models.");
    });
    expect(tui.term.outputSince(markPluginErr)).not.toContain("plug-secret-888");

    // A 500 error carrying raw secrets is caught and redacted cleanly.
    mode = "models-500-secret";
    const markErr = tui.term.mark();
    tui.term.pasteAndSubmit("/reload");
    await vi.waitFor(() => expect(tui.term.normalizedSince(markErr)).toContain("[REDACTED]"));
    expect(tui.term.outputSince(markErr)).not.toContain("sk-proj-supersecretvalue999");
    expect(tui.term.outputSince(markErr)).not.toContain("tok-hidden-777");

    // A stale /reload whose response lands after switching Agents is silently discarded.
    server.agents.push({ agentId: "other_agent", name: "Other Agent" });
    mode = "delay-models";
    tui.term.pasteAndSubmit("/reload");
    await vi.waitFor(() => expect(releaseDelayedReload).not.toBeNull());
    const releaseFirst = releaseDelayedReload!;
    releaseDelayedReload = null;
    mode = "ok";

    const markSwitch = tui.term.mark();
    tui.term.pasteAndSubmit("/agent other_agent");
    await vi.waitFor(() =>
      expect(tui.term.normalizedSince(markSwitch)).toContain("Switched to Agent other_agent"),
    );
    const markAfterSwitch = tui.term.mark();
    releaseFirst();
    for (let i = 0; i < 6; i += 1) await Promise.resolve();
    expect(tui.term.normalizedSince(markAfterSwitch)).not.toContain("Reloaded");

    tui.term.pasteAndSubmit("/exit");
    await tui.done;

    // Bilingual zh /reload renders localized summary.
    const zhTui = launchTui({}, {}, "zh");
    await vi.waitFor(() => expect(zhTui.term.started).toBe(true));
    mode = "ok";
    const markZh = zhTui.term.mark();
    zhTui.term.pasteAndSubmit("/reload");
    await vi.waitFor(() =>
      expect(zhTui.term.normalizedSince(markZh)).toContain("已刷新 2 个模型和 1 个插件命令。"),
    );
    zhTui.term.pasteAndSubmit("/exit");
    await zhTui.done;
  });
});

describe("/login method picker, secret safety, /login [provider], and /model syntax", () => {
  it("offers both Account sign-in and API key / local endpoint on /login, Ctrl+L add, and /settings connect with no double menu, activates returned model, and preserves /logout", async () => {
    server.defaultModel = { provider: "deepseek", modelId: "deepseek-chat" };
    server.projectModels = [
      {
        provider: "deepseek",
        modelId: "deepseek-chat",
        effective: { apiKeySource: "provider" },
        isDefault: true,
      },
    ];
    server.onTask = () => [taskBegin(), userText("hi"), assistantText("ok"), taskEnd()];

    const authorizeUrl =
      "https://tokendance.space/auth?callback_url=http%3A%2F%2F127.0.0.1%3A7364%2Fcb";
    const baseFetch = globalThis.fetch;
    vi.stubGlobal("fetch", async (input: string | URL | Request, init?: RequestInit) => {
      const url = new URL(
        typeof input === "string" ? input : input instanceof URL ? input.href : input.url,
      );
      const method = (init?.method ?? "GET").toUpperCase();
      if (method === "POST" && url.pathname === "/api/projects/default_project/model-oauth/start") {
        return new Response(JSON.stringify({ flowId: "flow-1", authorizeUrl, mode: "callback" }), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }
      if (method === "GET" && url.pathname === "/api/projects/default_project/model-oauth/flow-1") {
        server.projectModels = [
          ...(server.projectModels ?? []),
          {
            provider: "tokendance",
            modelId: "claude-sonnet-5.5",
            effective: { apiKeySource: "provider" },
          },
        ];
        return new Response(
          JSON.stringify({
            status: "done",
            provider: "tokendance",
            applied: 1,
            defaultOffer: {
              model: { provider: "tokendance", modelId: "claude-sonnet-5.5" },
              current: { provider: "deepseek", modelId: "deepseek-chat" },
            },
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      if (method === "PUT" && url.pathname === "/api/projects/default_project/models/default") {
        server.defaultModel = { provider: "tokendance", modelId: "claude-sonnet-5.5" };
        return new Response(JSON.stringify({ defaultModel: server.defaultModel }), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }
      return await baseFetch(input as Parameters<typeof fetch>[0], init);
    });

    const openedUrls: string[] = [];
    const tui = launchTui(
      {},
      {
        providerLoginOptions: {
          pollIntervalMs: 10,
          openBrowser: (url) => {
            openedUrls.push(url);
            return true;
          },
        },
      },
    );
    await vi.waitFor(() => expect(tui.term.started).toBe(true));

    // 1. Normal /login shows both choices; picking "Sign in with account" goes straight into
    // real runProviderLogin (no double menu), completes OAuth, and activates the returned model.
    const markLogin = tui.term.mark();
    tui.term.pasteAndSubmit("/login");
    await vi.waitFor(() => {
      const frame = tui.term.outputSince(markLogin);
      expect(frame).toContain("Sign in with account");
      expect(frame).toContain("API key or local endpoint");
    });

    const markAccount = tui.term.mark();
    tui.term.send("\r"); // Select "Sign in with account"
    await vi.waitFor(() => expect(tui.term.outputSince(markAccount)).toContain("TokenDance"));
    expect(tui.term.outputSince(markAccount)).not.toContain("API key or local endpoint");

    tui.term.send("\r"); // Pick TokenDance
    await vi.waitFor(() =>
      expect(tui.term.outputSince(markAccount)).toContain("Sign in to TokenDance"),
    );
    tui.term.send("\r"); // Confirm start OAuth
    await vi.waitFor(() =>
      expect(tui.term.outputSince(markAccount)).toContain("TokenDance connected"),
    );
    expect(tui.term.outputSince(markAccount)).toContain("Set claude-sonnet-5.5 as Project default");
    tui.term.send("\r"); // Accept default & activate tokendance/claude-sonnet-5.5

    await vi.waitFor(() =>
      expect(tui.term.normalizedSince(markAccount)).toContain(
        t.switchModelHeld("claude-sonnet-5.5 (tokendance)"),
      ),
    );

    // 2. Ctrl+L -> "Add or connect model" offers BOTH choices, and picking "API key or local endpoint"
    // enters real runModelSetup directly (no double menu).
    const markCtrlL = tui.term.mark();
    tui.term.send("\x0c"); // Ctrl+L
    await vi.waitFor(() =>
      expect(tui.term.outputSince(markCtrlL)).toContain("Add or connect model"),
    );
    tui.term.type("Add or connect model");
    tui.term.send("\r");
    await vi.waitFor(() => {
      const frame = tui.term.outputSince(markCtrlL);
      expect(frame).toContain("Sign in with account");
      expect(frame).toContain("API key or local endpoint");
    });

    const markApiRoute = tui.term.mark();
    tui.term.send("\x1b[B"); // Down -> "API key or local endpoint"
    tui.term.send("\r");
    await vi.waitFor(() =>
      expect(tui.term.outputSince(markApiRoute)).toContain("Custom OpenAI-compatible"),
    );
    tui.term.send("\x1b"); // Cancel runModelSetup cleanly

    // 3. /settings -> "Model setup" also offers BOTH choices.
    const markSettings = tui.term.mark();
    tui.term.pasteAndSubmit("/settings");
    await vi.waitFor(() => expect(tui.term.outputSince(markSettings)).toContain("Model setup"));
    tui.term.type("Model setup");
    tui.term.send("\r");
    await vi.waitFor(() => {
      const frame = tui.term.outputSince(markSettings);
      expect(frame).toContain("Sign in with account");
      expect(frame).toContain("API key or local endpoint");
    });
    tui.term.send("\x1b");

    // 4. /logout bypasses the login method picker and enters real logout flow directly.
    server.projectProviders = { deepseek: { apiKeyMasked: "sk-****1234" } };
    const markLogout = tui.term.mark();
    tui.term.pasteAndSubmit("/logout");
    await vi.waitFor(() => expect(tui.term.outputSince(markLogout)).toContain("sk-****1234"));
    expect(tui.term.outputSince(markLogout)).not.toContain("Sign in with account");
    tui.term.send("\x1b");

    tui.term.pasteAndSubmit("/exit");
    await tui.done;

    // 5. Bilingual zh method picker renders Chinese route labels cleanly.
    const zhTui = launchTui({}, {}, "zh");
    await vi.waitFor(() => expect(zhTui.term.started).toBe(true));
    const markZh = zhTui.term.mark();
    zhTui.term.pasteAndSubmit("/login");
    await vi.waitFor(() => {
      const frame = zhTui.term.outputSince(markZh);
      expect(frame).toContain("账号登录");
      expect(frame).toContain("API Key 或本地端点");
    });
    zhTui.term.send("\x1b");
    zhTui.term.pasteAndSubmit("/exit");
    await zhTui.done;
  });

  it("never parses /login keys as plain messages or arguments, handles /login [provider] gracefully, and redacts account-login errors", async () => {
    server.defaultModel = { provider: "deepseek", modelId: "deepseek-chat" };
    server.projectModels = [
      {
        provider: "deepseek",
        modelId: "deepseek-chat",
        effective: { apiKeySource: "none" },
        envKey: "DEEPSEEK_API_KEY",
        isDefault: true,
      },
    ];

    const secretPayloads = [
      "sk-proj-secret-never-leak-111",
      "sk-ant-api03-secret-222",
      "raw-second-token-secret-333",
      "AIzaSySecretKeyNeverLeak444444",
    ];

    const tui = launchTui(
      {},
      {
        providerLogin: async () => {
          throw new Error("OAuth failed for sk-proj-boom-secret-555");
        },
      },
    );
    await vi.waitFor(() => expect(tui.term.started).toBe(true));

    // 1. Every dangerous /login key variant is refused safely with zero POST /tasks and zero echo.
    const markSecrets = tui.term.mark();
    tui.term.pasteAndSubmit(`/login ${secretPayloads[0]}`);
    tui.term.pasteAndSubmit(`/login openai ${secretPayloads[1]}`);
    tui.term.pasteAndSubmit(`/login openai ${secretPayloads[2]}`);
    tui.term.pasteAndSubmit(`/login\t${secretPayloads[0]}`);
    tui.term.pasteAndSubmit(`/login=${secretPayloads[3]}`);
    tui.term.pasteAndSubmit(`/login:${secretPayloads[3]}`);
    tui.term.pasteAndSubmit(`/login openai/${secretPayloads[0]}`);
    tui.term.pasteAndSubmit("/login Bearer eyJhbGciOiJIUzI1NiJ9.payload.sig");
    await vi.waitFor(() =>
      expect(tui.term.normalizedSince(markSecrets)).toContain(
        "Do not enter API keys on the command line.",
      ),
    );

    expect(server.sessions.size).toBe(0);
    expect(server.requests.filter((r) => r.method !== "GET")).toEqual([]);
    const secretOutput = tui.term.outputSince(markSecrets);
    for (const secret of secretPayloads) {
      expect(secretOutput).not.toContain(secret);
    }
    expect(secretOutput).not.toContain("eyJhbGciOiJIUzI1NiJ9");

    // 2. Unknown /login arg reports usage without echoing it.
    const markUnknown = tui.term.mark();
    tui.term.pasteAndSubmit("/login mysterious-non-provider");
    await vi.waitFor(() =>
      expect(tui.term.normalizedSince(markUnknown)).toContain("Usage: /login [provider/model_id]"),
    );
    expect(tui.term.outputSince(markUnknown)).not.toContain("mysterious-non-provider");

    // 3. Known provider `/login deepseek` routes gracefully straight into key setup (no usage error),
    // and `/login openai` (catalog provider with zero configured models) opens API key setup directly.
    const markDeepseek = tui.term.mark();
    tui.term.pasteAndSubmit("/login deepseek");
    await vi.waitFor(() => expect(tui.term.outputSince(markDeepseek)).toContain("API key"));
    expect(tui.term.outputSince(markDeepseek)).not.toContain("Usage: /login");
    tui.term.send("\x1b");

    const markOpenai = tui.term.mark();
    tui.term.pasteAndSubmit("/login openai");
    await vi.waitFor(() =>
      expect(tui.term.outputSince(markOpenai)).toContain("Custom OpenAI-compatible"),
    );
    expect(tui.term.outputSince(markOpenai)).not.toContain("Sign in with account");
    tui.term.send("\x1b");

    // 4. Known account-login provider `/login tokendance` opens the 2-route picker naming tokendance,
    // and an error thrown by account login is caught and secret-redacted.
    const markTd = tui.term.mark();
    tui.term.pasteAndSubmit("/login tokendance");
    await vi.waitFor(() =>
      expect(tui.term.outputSince(markTd)).toContain("Choose how to connect tokendance"),
    );
    tui.term.send("\r"); // Pick "Sign in with account" -> throws error with embedded secret
    await vi.waitFor(() => expect(tui.term.normalizedSince(markTd)).toContain("[REDACTED]"));
    expect(tui.term.outputSince(markTd)).not.toContain("sk-proj-boom-secret-555");

    // 5. While a task is running, `/login <secret>` must NEVER steer the task and `/login` is busy-guarded.
    server.hangTasks = true;
    server.projectModels = [
      {
        provider: "deepseek",
        modelId: "deepseek-chat",
        effective: { apiKeySource: "provider" },
        isDefault: true,
      },
    ];
    server.onTask = () => [taskBegin(), userText("long work")];

    tui.term.pasteAndSubmit("long work");
    await vi.waitFor(() => expect(server.sessions.size).toBe(1));
    const [runningSession] = [...server.sessions.values()];
    await vi.waitFor(() => expect(runningSession!.tasks).toHaveLength(1));

    const markBusyLogin = tui.term.mark();
    tui.term.pasteAndSubmit("/login sk-proj-busy-secret-999");
    tui.term.pasteAndSubmit("/login");
    await vi.waitFor(() => {
      const out = tui.term.normalizedSince(markBusyLogin);
      expect(out).toContain("Do not enter API keys on the command line.");
      expect(out).toContain("/login is unavailable while a run is in progress");
    });
    expect(runningSession!.steers).toEqual([]);
    expect(tui.term.outputSince(markBusyLogin)).not.toContain("sk-proj-busy-secret-999");

    tui.term.pasteAndSubmit("/exit");
    await tui.done;
  });

  it("switches a live Session using both /model provider/model and /model provider model syntaxes", async () => {
    server.defaultModel = { provider: "prov-default", modelId: "model-default" };
    server.projectModels = [
      {
        provider: "prov-default",
        modelId: "model-default",
        effective: { apiKeySource: "provider" },
        isDefault: true,
      },
      {
        provider: "openrouter",
        modelId: "anthropic/claude-opus-5",
        effective: { apiKeySource: "provider" },
      },
    ];
    server.onTask = () => [taskBegin(), userText("hello"), assistantText("hi"), taskEnd()];
    server.switchModel = (_s, target) => ({
      completed: true,
      messages: [
        compactionBegin({ reason: "manual", mode: "summarize", context: 200, turns: 1 }),
        compactionEnd({ reason: "manual", mode: "summarize", status: "completed" }),
        sessionUpdate({ provider: target.provider, model_id: target.modelId }),
      ],
    });

    const tui = launchTui();
    await vi.waitFor(() => expect(tui.term.started).toBe(true));

    tui.term.pasteAndSubmit("hello");
    await vi.waitFor(() => expect(tui.term.plainOutput()).toContain("hi"));
    const [session] = [...server.sessions.values()];
    expect(session!.modelId).toBe("model-default");

    // 1. Slash syntax `/model provider/model` (with nested gateway slash).
    const markSlash = tui.term.mark();
    tui.term.pasteAndSubmit("/model openrouter/anthropic/claude-opus-5");
    await vi.waitFor(() =>
      expect(tui.term.normalizedSince(markSlash)).toContain(
        t.switchModelDone("model-default (prov-default)", "anthropic/claude-opus-5 (openrouter)"),
      ),
    );
    expect(session!.provider).toBe("openrouter");
    expect(session!.modelId).toBe("anthropic/claude-opus-5");

    // 2. Space syntax `/model provider model`.
    const markSpace = tui.term.mark();
    tui.term.pasteAndSubmit("/model prov-default model-default");
    await vi.waitFor(() =>
      expect(tui.term.normalizedSince(markSpace)).toContain(
        t.switchModelDone("anthropic/claude-opus-5 (openrouter)", "model-default (prov-default)"),
      ),
    );
    expect(session!.provider).toBe("prov-default");
    expect(session!.modelId).toBe("model-default");

    tui.term.pasteAndSubmit("/exit");
    await tui.done;
  });
});

describe("/settings back-navigation", () => {
  it("restores the /settings row on child Esc, exits on second Esc, and returns direct /thinking Esc to composer", async () => {
    server.defaultModel = { provider: "openai", modelId: "gpt-5" };
    server.projectModels = [
      {
        provider: "openai",
        modelId: "gpt-5",
        effective: { apiKeySource: "provider" },
        isDefault: true,
      },
    ];
    const settingsSubtitle = "Model, credentials, thinking";
    const thinkingSubtitle = "Applied from the next LLM request";
    const tui = launchTui();
    await vi.waitFor(() => expect(tui.term.started).toBe(true));

    const waitOutput = (mark: number, text: string) =>
      vi.waitFor(() => expect(tui.term.outputSince(mark)).toContain(text));

    // 1. Open /settings and enter Thinking via Down x4 + Enter.
    let mark = tui.term.mark();
    tui.term.pasteAndSubmit("/settings");
    await waitOutput(mark, settingsSubtitle);
    mark = tui.term.mark();
    for (let i = 0; i < 4; i += 1) tui.term.send("\x1b[B");
    tui.term.send("\r");
    await waitOutput(mark, thinkingSubtitle);

    // 2. Esc restores Settings on the Thinking row; Enter reopens Thinking.
    mark = tui.term.mark();
    tui.term.send("\x1b");
    await waitOutput(mark, settingsSubtitle);
    mark = tui.term.mark();
    tui.term.send("\r");
    await waitOutput(mark, thinkingSubtitle);

    // 3. Esc returns to Settings again; a second Esc leaves Settings to the composer.
    mark = tui.term.mark();
    tui.term.send("\x1b");
    await waitOutput(mark, settingsSubtitle);
    mark = tui.term.mark();
    tui.term.send("\x1b");
    await waitOutput(mark, "/ for commands");
    expect(tui.term.outputSince(mark)).not.toContain(settingsSubtitle);
    mark = tui.term.mark();
    tui.term.pasteAndSubmit("/session");
    await waitOutput(mark, "Session details");

    // 4. Direct /thinking Esc returns straight to the composer without opening Settings.
    mark = tui.term.mark();
    tui.term.pasteAndSubmit("/thinking");
    await waitOutput(mark, thinkingSubtitle);
    mark = tui.term.mark();
    tui.term.send("\x1b");
    await waitOutput(mark, "/ for commands");
    expect(tui.term.outputSince(mark)).not.toContain(settingsSubtitle);

    tui.term.pasteAndSubmit("/exit");
    await tui.done;
  });
});
