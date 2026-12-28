/**
 * Behavior tests for `/permissions` and `/tasks` in the PenguinHarness full-screen TUI (`runTui`):
 *
 * Scenarios:
 * - Given `/` slash command parsing and autocomplete in `en` and `zh`, `/permissions` (bare, valid
 *   modes, and invalid args) and `/tasks` parse cleanly without colliding with prefix lookalikes,
 *   and both commands appear in the localized slash catalog with mode argument completions.
 * - Given a fresh lazy TUI session with no server Session created yet, `/permissions` shows all
 *   four modes with clear meanings, cancels cleanly on Esc without HTTP requests, updates the
 *   pending approval preference preserving lazy creation (forwarded on first message), and requires
 *   explicit deliberate confirmation before broadening to `allow-all`.
 * - Given a live resumed Session, `/permissions` highlights the current mode, skips `PATCH` when
 *   re-selecting the current mode, sends `PATCH /api/sessions/:id { approvalMode }` and adopts the
 *   server's returned `SessionInfo` on explicit selection (updating footer chrome), requires
 *   deliberate confirmation before broadening to `allow-all`, rejects invalid arguments without
 *   sending chat text, and renders `zh` copy.
 * - Given busy runs, active tool approvals, session resets/switches (generation changes), or
 *   out-of-order late `PATCH` replies, `/permissions` refuses while busy or under pending approval
 *   and discards stale/late replies without corrupting current session state or chrome.
 * - Given subagent state across `Transcript.subagentRuntime`, `Transcript.subagents`, and
 *   `Transcript.pendingApprovals`, `/tasks` keys entries by full id (even when short ids collide),
 *   orders active subagents first (`waiting` -> `running` -> `idle`), surfaces action/usage/waiting
 *   where known, never infers success from idle, opens read-only child details with zero kill or
 *   message actions, and remains accessible even while the main turn is busy (in `en` and `zh`).
 * - Given `/permissions` and `/tasks` wired into `runTui`, `/agent` switching, `Shift+Tab`
 *   thinking cycling, and `/settings` shortcuts (including Permissions) remain intact.
 */
import { stripTerminalSequences, type Terminal } from "@earendil-works/pi-tui";
import {
  assistantText,
  sessionMeta,
  taskBegin,
  taskEnd,
  tokenUsage,
  toolCall,
  toolCallOutput,
  userText,
} from "@prismshadow/penguin-core";
import { getMessages } from "@prismshadow/penguin-server/cli";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { InteractiveLaunchOptions } from "@prismshadow/penguin-cli-runtime/interactive/types";
import { Transcript } from "@prismshadow/penguin-cli-runtime/transcript";
import { runTui, type TuiRuntimeOptions } from "../src/app.js";
import { buildTuiSlashCommands, parseTuiSlashCommand } from "../src/commands.js";
import { getTuiCopy } from "../src/copy.js";
import { projectFooterAgents } from "../src/footer-agents.js";
import { buildAllowAllConfirmOptions, buildPermissionsPickerOptions } from "../src/permissions.js";
import {
  buildTaskDetailPickerOptions,
  buildTasksPickerOptions,
  collectSubagentTasks,
} from "../src/tasks.js";
import { FakeServer } from "@prismshadow/penguin-cli-runtime/testing";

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

  outputSince(offset: number): string {
    return stripTerminalSequences(this.writes.slice(offset).join(""));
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
  const done = runTui(
    {
      approvalMode: "allow-all",
      verbose: false,
      ...opts,
    },
    getMessages(lang),
    {
      terminal: term,
      out: { write: () => true },
      color: false,
      spinnerIntervalMs: 0,
      approvalGuardMs: 0,
      processHooks: false,
      ...runtime,
    },
  );
  return { term, done };
}

async function closeOverlayAndWait(term: FakeTerminal): Promise<void> {
  const mark = term.mark();
  term.send("\x1b");
  await vi.waitFor(() => expect(term.writes.length).toBeGreaterThan(mark));
}

let server: FakeServer;
let uninstall: () => void;

beforeEach(() => {
  server = new FakeServer();
  uninstall = server.install();
});

afterEach(() => {
  vi.useRealTimers();
  uninstall();
  vi.restoreAllMocks();
});

describe("/permissions and /tasks slash command discovery and parsing", () => {
  it("parses /permissions (bare, valid modes, invalid args) and /tasks cleanly without prefix collisions, and exposes both in en/zh catalogs", async () => {
    expect(parseTuiSlashCommand("/permissions")).toEqual({
      kind: "permissions",
      result: { ok: true, mode: null },
    });
    expect(parseTuiSlashCommand("/permissions   read-only")).toEqual({
      kind: "permissions",
      result: { ok: true, mode: "read-only" },
    });
    expect(parseTuiSlashCommand("/permissions nope")).toEqual({
      kind: "permissions",
      result: { ok: false, value: "nope" },
    });
    expect(parseTuiSlashCommand("/tasks")).toEqual({ kind: "tasks" });

    for (const nonCommand of ["/permissionsx", "/permission", "/tasks2", "/task", "/tasks list"]) {
      expect(parseTuiSlashCommand(nonCommand)).toBeNull();
    }

    for (const locale of ["en", "zh"] as const) {
      const catalog = buildTuiSlashCommands({ copy: getTuiCopy(locale), getModels: () => [] });
      const permCmd = catalog.find((c) => c.name === "permissions");
      const tasksCmd = catalog.find((c) => c.name === "tasks");
      expect(permCmd?.description?.length).toBeGreaterThan(0);
      expect(tasksCmd?.description?.length).toBeGreaterThan(0);
      const allCompletions = await permCmd?.getArgumentCompletions?.("");
      expect(allCompletions?.map((o) => o.value)).toEqual([
        "always-ask",
        "read-only",
        "allow-all",
        "deny-all",
      ]);
      const readCompletions = await permCmd?.getArgumentCompletions?.("read");
      expect(readCompletions?.map((o) => o.value)).toEqual(["read-only"]);
    }
  });
});

describe("/permissions pending lazy session and live PATCH flows", () => {
  it("preserves lazy session creation when updating pending preference, cancels cleanly on Esc, and requires deliberate confirm before allow-all", async () => {
    server.onTask = () => [taskBegin(), userText("hi"), assistantText("ok"), taskEnd()];
    const tui = launchTui({ workspace: "/tmp/lazy-perm" });
    await vi.waitFor(() => expect(tui.term.started).toBe(true));

    // Open /permissions -> displays all 4 modes + clear meanings, Esc makes no change or HTTP call.
    const markOpen = tui.term.mark();
    tui.term.pasteAndSubmit("/permissions");
    await vi.waitFor(() => expect(tui.term.outputSince(markOpen)).toContain("read-only"));
    const openFrame = tui.term.outputSince(markOpen);
    expect(openFrame).toContain("always-ask");
    expect(openFrame).toContain("read-only");
    expect(openFrame).toContain("allow-all");
    expect(openFrame).toContain("deny-all");
    expect(openFrame).toContain("Project command policy still applies");
    await closeOverlayAndWait(tui.term);

    // Still lazy: zero session create or patch requests.
    expect(server.sessions.size).toBe(0);

    // Pick read-only (index 1 from default always-ask): sets pending preference and updates chrome lazily.
    const markReadOnly = tui.term.mark();
    tui.term.pasteAndSubmit("/permissions");
    await vi.waitFor(() => expect(tui.term.outputSince(markReadOnly)).toContain("always-ask"));
    tui.term.send("\x1b[B"); // Down -> read-only
    tui.term.send("\r");
    await vi.waitFor(() => expect(tui.term.outputSince(markReadOnly)).toContain("next Session"));
    expect(server.sessions.size).toBe(0);
    expect(server.requests.some((r) => r.method === "PATCH")).toBe(false);

    // Broadening to allow-all opens deliberate confirm defaulting to Cancel:
    // hitting Enter immediately cancels without changing pending mode.
    const markConfirmCancel = tui.term.mark();
    tui.term.pasteAndSubmit("/permissions allow-all");
    await vi.waitFor(() =>
      expect(tui.term.outputSince(markConfirmCancel)).toContain("Confirm allow-all"),
    );
    const markCancelSubmit = tui.term.mark();
    tui.term.send("\r"); // Default selected is Cancel
    await vi.waitFor(() => expect(tui.term.writes.length).toBeGreaterThan(markCancelSubmit));

    // Sending first message creates the Session lazily with the preserved `read-only` mode.
    tui.term.pasteAndSubmit("hi");
    await vi.waitFor(() => expect(server.sessions.size).toBe(1));
    const created = [...server.sessions.values()][0]!;
    expect(created.approvalMode).toBe("read-only");

    tui.term.pasteAndSubmit("/exit");
    await tui.done;
  });

  it("PATCHes live Session on explicit selection, adopts returned SessionInfo, confirms broadening to allow-all, skips no-op PATCH, and localizes zh", async () => {
    const seeded = server.addSession({
      sessionId: "sess-perm-live",
      approvalMode: "read-only",
      workspace: "/tmp/live-perm",
    });

    const tui = launchTui({ resume: seeded.sessionId });
    await vi.waitFor(() => expect(tui.term.started).toBe(true));

    // Current mode highlighted in picker; re-selecting current mode sends NO PATCH.
    const pickerOpts = buildPermissionsPickerOptions("read-only", false, "en");
    expect(pickerOpts.items.find((i) => i.id === "read-only")?.current).toBe(true);
    expect(pickerOpts.initialSelectedId).toBe("read-only");
    expect(buildAllowAllConfirmOptions("read-only", "en").initialSelectedId).toBe("cancel");

    const markSame = tui.term.mark();
    tui.term.pasteAndSubmit("/permissions");
    await vi.waitFor(() => expect(tui.term.outputSince(markSame)).toContain("read-only"));
    tui.term.send("\r"); // Re-select current (read-only)
    await vi.waitFor(() => expect(tui.term.outputSince(markSame)).toContain("already read-only"));
    expect(seeded.patches).toHaveLength(0);

    // Invalid arg reports error without sending a task or PATCH.
    const markInvalid = tui.term.mark();
    tui.term.pasteAndSubmit("/permissions yolo");
    await vi.waitFor(() =>
      expect(tui.term.outputSince(markInvalid)).toContain('Unknown approval mode "yolo"'),
    );
    expect(seeded.patches).toHaveLength(0);
    expect(seeded.tasks).toHaveLength(0);

    // Narrowing/switching to deny-all sends PATCH and updates chrome without extra confirm.
    const markDeny = tui.term.mark();
    tui.term.pasteAndSubmit("/permissions deny-all");
    await vi.waitFor(() => expect(seeded.patches).toEqual([{ approvalMode: "deny-all" }]));
    await vi.waitFor(() => expect(tui.term.outputSince(markDeny)).toContain("deny-all"));

    // Broadening from deny-all to allow-all: Esc on confirm cancels with no PATCH.
    const markBroadEsc = tui.term.mark();
    tui.term.pasteAndSubmit("/permissions allow-all");
    await vi.waitFor(() =>
      expect(tui.term.outputSince(markBroadEsc)).toContain("Confirm allow-all"),
    );
    await closeOverlayAndWait(tui.term);
    expect(seeded.patches).toHaveLength(1);
    expect(seeded.approvalMode).toBe("deny-all");

    // Deliberate Down + Enter confirms broadening to allow-all and updates chrome via returned info.
    const markBroadOk = tui.term.mark();
    tui.term.pasteAndSubmit("/permissions allow-all");
    await vi.waitFor(() =>
      expect(tui.term.outputSince(markBroadOk)).toContain("Confirm allow-all"),
    );
    tui.term.send("\x1b[B"); // Down -> Enable allow-all
    tui.term.send("\r");
    await vi.waitFor(() => expect(seeded.approvalMode).toBe("allow-all"));
    expect(seeded.patches).toEqual([{ approvalMode: "deny-all" }, { approvalMode: "allow-all" }]);
    await vi.waitFor(() => expect(tui.term.outputSince(markBroadOk)).toContain("allow-all"));

    tui.term.pasteAndSubmit("/exit");
    await tui.done;

    // Bilingual zh check: picker renders Chinese copy cleanly.
    const zhSeeded = server.addSession({
      sessionId: "sess-perm-zh",
      approvalMode: "read-only",
      workspace: "/tmp/zh-perm",
    });
    const zhTui = launchTui({ resume: zhSeeded.sessionId }, {}, "zh");
    await vi.waitFor(() => expect(zhTui.term.started).toBe(true));

    const markZh = zhTui.term.mark();
    zhTui.term.pasteAndSubmit("/permissions");
    await vi.waitFor(() => expect(zhTui.term.outputSince(markZh)).toContain("权限模式"));
    expect(zhTui.term.outputSince(markZh)).toContain("Project 命令策略仍然生效");
    await closeOverlayAndWait(zhTui.term);

    zhTui.term.pasteAndSubmit("/exit");
    await zhTui.done;
  });

  it("guards /permissions against busy runs, pending approvals, generation changes, and out-of-order late PATCH replies", async () => {
    const seeded = server.addSession({
      sessionId: "sess-perm-guards",
      approvalMode: "always-ask",
      workspace: "/tmp/guard-perm",
    });
    server.hangTasks = true;
    server.onTask = () => [taskBegin(), userText("work")];

    const tui = launchTui({ resume: seeded.sessionId });
    await vi.waitFor(() => expect(tui.term.started).toBe(true));

    // Start a busy turn: /permissions must refuse cleanly without PATCH.
    tui.term.pasteAndSubmit("work");
    await vi.waitFor(() => expect(seeded.status).toBe("running"));

    const markBusy = tui.term.mark();
    tui.term.pasteAndSubmit("/permissions read-only");
    await vi.waitFor(() =>
      expect(tui.term.outputSince(markBusy)).toContain("/permissions is unavailable while a run"),
    );
    expect(seeded.patches).toHaveLength(0);

    // While an approval is pending, approval prompt stays in control and answering works cleanly.
    const pendingCall = toolCall({
      toolCallId: "tc-guard-1",
      name: "exec_command",
      arguments: JSON.stringify({ cmd: "ls" }),
    });
    const markApproval = tui.term.mark();
    server.emit(seeded.sessionId, pendingCall);
    server.emitServerEvent(seeded.sessionId, {
      type: "approval_request",
      toolCall: pendingCall,
    });
    await vi.waitFor(() =>
      expect(tui.term.outputSince(markApproval)).toContain("Run this command?"),
    );
    tui.term.send("y");
    await vi.waitFor(() =>
      expect(
        server.requests.some(
          (r) => r.method === "POST" && r.path.endsWith("/approvals/tc-guard-1"),
        ),
      ).toBe(true),
    );

    const markFinish = tui.term.mark();
    server.finishRun(seeded.sessionId, [assistantText("done"), taskEnd()]);
    await vi.waitFor(() => expect(tui.term.outputSince(markFinish)).toContain("done"));
    await vi.waitFor(() => expect(tui.term.outputSince(markFinish)).toContain("/ for commands"));

    // An approval arriving while the /permissions picker is open closes it cleanly without patching.
    const markRaceOpen = tui.term.mark();
    tui.term.pasteAndSubmit("/permissions");
    await vi.waitFor(() => expect(tui.term.outputSince(markRaceOpen)).toContain("always-ask"));
    const raceCall = toolCall({
      toolCallId: "tc-guard-race",
      name: "exec_command",
      arguments: JSON.stringify({ cmd: "pwd" }),
    });
    seeded.status = "running";
    server.emitServerEvent(seeded.sessionId, { type: "task_state", state: "running" });
    server.emit(seeded.sessionId, taskBegin());
    server.emit(seeded.sessionId, raceCall);
    server.emitServerEvent(seeded.sessionId, {
      type: "approval_request",
      toolCall: raceCall,
    });
    await vi.waitFor(() =>
      expect(tui.term.outputSince(markRaceOpen)).toContain("Run this command?"),
    );
    tui.term.send("y");
    await vi.waitFor(() =>
      expect(
        server.requests.some(
          (r) => r.method === "POST" && r.path.endsWith("/approvals/tc-guard-race"),
        ),
      ).toBe(true),
    );
    const markRaceFinish = tui.term.mark();
    server.finishRun(seeded.sessionId, [assistantText("race-done"), taskEnd()]);
    await vi.waitFor(() => expect(tui.term.outputSince(markRaceFinish)).toContain("race-done"));
    await vi.waitFor(() =>
      expect(tui.term.outputSince(markRaceFinish)).toContain("/ for commands"),
    );
    expect(seeded.patches).toHaveLength(0);

    // Serialized PATCH queue: second update waits behind a delayed first PATCH instead of racing,
    // and queued /clear runs in order after the prior PATCH completes.
    const realFetch = globalThis.fetch;
    let releaseFirstPatch!: () => void;
    let patchCallCount = 0;
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      if (init?.method === "PATCH" && url.includes(`/api/sessions/${seeded.sessionId}`)) {
        patchCallCount += 1;
        if (patchCallCount === 1) {
          const firstRes = await realFetch(input, init);
          await new Promise<void>((res) => {
            releaseFirstPatch = res;
          });
          return firstRes;
        }
      }
      return realFetch(input, init);
    });

    tui.term.pasteAndSubmit("/permissions read-only");
    await vi.waitFor(() => expect(patchCallCount).toBe(1));

    // Issue newer update while first PATCH is still in flight: queued behind PATCH #1.
    const markSecond = tui.term.mark();
    tui.term.pasteAndSubmit("/permissions deny-all");
    await Promise.resolve();
    await Promise.resolve();
    expect(patchCallCount).toBe(1);

    // Release first PATCH: second PATCH runs next and leaves server + /session at deny-all.
    releaseFirstPatch();
    await vi.waitFor(() => expect(patchCallCount).toBe(2));
    await vi.waitFor(() => expect(seeded.approvalMode).toBe("deny-all"));
    await vi.waitFor(() => expect(tui.term.outputSince(markSecond)).toContain("deny-all"));

    const markAfterSerialized = tui.term.mark();
    tui.term.pasteAndSubmit("/session");
    await vi.waitFor(() => expect(tui.term.outputSince(markAfterSerialized)).toContain("deny-all"));

    // Queued /clear waits for an in-flight PATCH, then starts a fresh conversation inheriting it.
    patchCallCount = 0;
    tui.term.pasteAndSubmit("/permissions read-only");
    await vi.waitFor(() => expect(patchCallCount).toBe(1));
    const markClear = tui.term.mark();
    tui.term.pasteAndSubmit("/clear");
    releaseFirstPatch();
    await vi.waitFor(() => expect(tui.term.outputSince(markClear)).toContain("[clear]"));
    const markPostClearSession = tui.term.mark();
    tui.term.pasteAndSubmit("/session");
    await vi.waitFor(() =>
      expect(tui.term.outputSince(markPostClearSession)).toContain("read-only"),
    );

    fetchSpy.mockRestore();
    tui.term.pasteAndSubmit("/exit");
    await tui.done;
  });
});

describe("/tasks subagent projection and read-only busy inspection", () => {
  it("merges subagentRuntime + subagents keyed by full id, sorts active first, shows waiting/action/usage, and never infers success from idle", () => {
    const transcript = new Transcript({ sessionId: "sess-root" });
    transcript.onTaskState({
      type: "task_state",
      state: "running",
      subagents: [
        { sessionId: "child_aaa_11111111", subagentId: "worker-idle", running: false },
        { sessionId: "child_bbb_11111111", subagentId: "worker-run", running: true },
        { sessionId: "child_ccc_22222222", subagentId: "worker-wait", running: true },
      ],
    });

    // Two subagents deliberately share the exact same shortId ("111") to prove full-id keying.
    transcript.handle({
      ...sessionMeta({
        session_id: "child_bbb_11111111",
        workspace: "/tmp/ws",
        provider: "openai",
        model_id: "gpt-5",
        model_context_window: 128_000,
        system_prompt: "",
        agent_state: "/a",
        source: "subagent",
      }),
      origin: ["child_bbb_11111111"],
    });
    transcript.handle({
      ...toolCall({
        toolCallId: "tc-run",
        name: "read_file",
        arguments: JSON.stringify({ file_path: "src/app.ts" }),
      }),
      origin: ["child_bbb_11111111"],
    });
    transcript.handle({
      ...tokenUsage(
        { cache_read: 500, cache_write: 1000, output: 200, total: 1700 },
        { cache_read: 500, cache_write: 1000, output: 200, total: 1700 },
      ),
      origin: ["child_bbb_11111111"],
    });

    // Idle child has completed tool + assistant output: MUST remain truthfully `idle`, never `succeeded`/`done`.
    transcript.handle({
      ...toolCall({
        toolCallId: "tc-idle",
        name: "read_file",
        arguments: JSON.stringify({ file_path: "README.md" }),
      }),
      origin: ["child_aaa_11111111"],
    });
    transcript.handle({
      ...toolCallOutput({ toolCallId: "tc-idle", output: "ok", status: "completed" }),
      origin: ["child_aaa_11111111"],
    });
    transcript.handle({
      ...assistantText("Finished reading README."),
      origin: ["child_aaa_11111111"],
    });

    // Waiting child has an unresolved approval on transcript.pendingApprovals.
    const waitCall = {
      ...toolCall({
        toolCallId: "tc-wait",
        name: "write_file",
        arguments: JSON.stringify({ file_path: "out.txt", content: "hi" }),
      }),
      origin: ["child_ccc_22222222"],
    };
    transcript.onApprovalRequest({
      type: "approval_request",
      toolCall: waitCall,
      origin: ["child_ccc_22222222"],
      reason: { kind: "policy", rule: "require-write-approval" },
    });

    // History-only child present in `transcript.subagents` but absent from `subagentRuntime`.
    transcript.handle({
      ...assistantText("Earlier child output"),
      origin: ["child_ddd_33333333"],
    });

    const tasks = collectSubagentTasks(transcript, "en");
    expect(tasks.map((t) => [t.sessionId, t.status])).toEqual([
      ["child_ccc_22222222", "waiting"],
      ["child_bbb_11111111", "running"],
      ["child_aaa_11111111", "idle"],
      ["child_ddd_33333333", "idle"],
    ]);

    expect(tasks[0]!.action).toContain("Waiting approval: write_file");
    expect(tasks[1]!.action).toContain("Running read_file");
    expect(tasks[1]!.usageSummary).toContain("1.7k tokens");
    expect(tasks[1]!.modelLabel).toBe("gpt-5 (openai)");

    // Picker disambiguates colliding shortIds with full ids and exposes zero mutating actions.
    const picker = buildTasksPickerOptions(tasks, "en");
    expect(picker.items.map((i) => i.id)).toEqual([
      "child_ccc_22222222",
      "child_bbb_11111111",
      "child_aaa_11111111",
      "child_ddd_33333333",
    ]);
    expect(picker.items[1]!.label).toContain("child_bbb_11111111");
    expect(picker.items[2]!.label).toContain("child_aaa_11111111");
    expect(picker.items[2]!.badge).toBe("idle");
    expect(picker.items[2]!.badge).not.toMatch(/success|done|complete/i);

    // Child detail view is strictly read-only (only "info" and "back", never kill/message).
    const idleDetail = buildTaskDetailPickerOptions(tasks[2]!, "en");
    expect(idleDetail.items.every((i) => i.value === "info" || i.value === "back")).toBe(true);
    const detailText = idleDetail.items
      .map((i) => `${i.label} ${i.description ?? ""} ${i.detail ?? ""}`)
      .join("\n");
    expect(detailText).toContain("child_aaa_11111111");
    expect(detailText).toContain("not inferred from idle");
    expect(detailText).not.toMatch(/\b(kill|terminate|send message|steer)\b/i);

    // Waiting child detail includes policy rule reason.
    const waitDetail = buildTaskDetailPickerOptions(tasks[0]!, "zh");
    expect(waitDetail.items.some((i) => i.description?.includes("require-write-approval"))).toBe(
      true,
    );
  });

  it("never cross-binds concurrent run_subagent prompts or resurrects omitted idle subagents while parent is busy", () => {
    const transcript = new Transcript({ sessionId: "sess-root" });
    transcript.handle(taskBegin());
    // Concurrent run_subagent calls A, B followed by A, B child frames bind parent calls in reverse.
    transcript.handle(
      toolCall({
        toolCallId: "spawn-a",
        name: "run_subagent",
        arguments: JSON.stringify({ agent_id: "wrong-a", description: "Wrong A", prompt: "Do A" }),
      }),
    );
    transcript.handle(
      toolCall({
        toolCallId: "spawn-b",
        name: "run_subagent",
        arguments: JSON.stringify({ agent_id: "wrong-b", description: "Wrong B", prompt: "Do B" }),
      }),
    );
    transcript.handle({
      ...userText("internal harness prompt", "harness"),
      origin: ["child_a_001"],
    });
    transcript.handle({
      ...userText("Inspect auth middleware", "parent_agent"),
      origin: ["child_a_001"],
    });
    transcript.handle({
      ...toolCall({
        toolCallId: "tc-b-open",
        name: "read_file",
        arguments: JSON.stringify({ file_path: "b.ts" }),
      }),
      origin: ["child_b_002"],
    });
    transcript.onTaskState({
      type: "task_state",
      state: "running",
      subagents: [
        { sessionId: "child_a_001", subagentId: "sub-a", running: true },
        { sessionId: "child_b_002", subagentId: "sub-b", running: true },
      ],
    });

    const liveTasks = collectSubagentTasks(transcript, "en");
    const taskA = liveTasks.find((t) => t.sessionId === "child_a_001")!;
    const taskB = liveTasks.find((t) => t.sessionId === "child_b_002")!;
    expect(taskA.taskPrompt).toBe("Inspect auth middleware");
    expect(taskA.action).toBe("Inspect auth middleware");
    expect(taskB.taskPrompt).toBeUndefined();
    expect(taskB.action).toBe("Running read_file b.ts");
    expect(projectFooterAgents(transcript, "en")).toEqual([
      {
        id: "child_a_001",
        label: "sub-a",
        task: "Inspect auth middleware",
        detail: "Inspect auth middleware",
        startedAtMs: expect.any(Number),
      },
      {
        id: "child_b_002",
        label: "sub-b",
        detail: "read_file b.ts",
        toolCount: 1,
        startedAtMs: expect.any(Number),
      },
    ]);

    // Runtime marks child B running:false, then a later snapshot omits B while parent stays busy;
    // even an unclosed tool call on an omitted child must never resurrect running status.
    transcript.onTaskState({
      type: "task_state",
      state: "running",
      subagents: [{ sessionId: "child_b_002", subagentId: "sub-b", running: false }],
    });
    transcript.onTaskState({
      type: "task_state",
      state: "running",
      subagents: [],
    });
    transcript.handle({
      ...toolCall({
        toolCallId: "tc-b-stray",
        name: "read_file",
        arguments: JSON.stringify({ file_path: "c.ts" }),
      }),
      origin: ["child_b_002"],
    });

    expect(projectFooterAgents(transcript, "en")).toEqual([]);
    const idleTasks = collectSubagentTasks(transcript, "en");
    expect(idleTasks.map((t) => [t.sessionId, t.status])).toEqual([
      ["child_a_001", "idle"],
      ["child_b_002", "idle"],
    ]);
    const idleB = idleTasks.find((t) => t.sessionId === "child_b_002")!;
    expect(idleB.action).toBe("Last tool: read_file c.ts");
    const idleBDetail = buildTaskDetailPickerOptions(idleB, "en");
    expect(idleBDetail.items.some((i) => i.badge === "running")).toBe(false);

    // A pending approval for omitted child B transitions BOTH /tasks and footer to waiting,
    // and resolving it returns both to idle/empty.
    transcript.onApprovalRequest({
      type: "approval_request",
      origin: ["child_b_002"],
      toolCall: {
        ...toolCall({
          toolCallId: "tc-b-wait",
          name: "exec_command",
          arguments: JSON.stringify({ cmd: "pwd" }),
        }),
        origin: ["child_b_002"],
      },
    });
    expect(collectSubagentTasks(transcript, "en")[0]).toMatchObject({
      sessionId: "child_b_002",
      status: "waiting",
    });
    expect(projectFooterAgents(transcript, "en")).toEqual([
      {
        id: "child_b_002",
        label: "Subagent 002",
        detail: "waiting approval: exec_command",
        toolCount: 3,
        startedAtMs: expect.any(Number),
        waiting: true,
      },
    ]);
    transcript.resolvePendingApproval("tc-b-wait", "allow", ["child_b_002"]);
    expect(projectFooterAgents(transcript, "en")).toEqual([]);
    expect(
      collectSubagentTasks(transcript, "en").find((t) => t.sessionId === "child_b_002")?.status,
    ).toBe("idle");
  });

  it("opens /tasks even while the main Session is busy, inspects child details read-only, and renders empty state in zh", async () => {
    const seeded = server.addSession({
      sessionId: "sess-tasks-busy",
      workspace: "/tmp/tasks-ws",
    });
    server.hangTasks = true;
    server.onTask = () => [taskBegin(), userText("run subagents")];

    const tui = launchTui({ resume: seeded.sessionId });
    await vi.waitFor(() => expect(tui.term.started).toBe(true));

    tui.term.pasteAndSubmit("run subagents");
    await vi.waitFor(() => expect(seeded.status).toBe("running"));

    // Push live subagent runtime + child activity while main session stays running.
    const markSubEmit = tui.term.mark();
    server.emitServerEvent(seeded.sessionId, {
      type: "task_state",
      state: "running",
      subagents: [
        { sessionId: "sub_idle_aaaa1111", subagentId: "explorer", running: false },
        { sessionId: "sub_live_bbbb2222", subagentId: "builder", running: true },
      ],
    });
    server.emit(seeded.sessionId, {
      ...toolCall({
        toolCallId: "tc-sub-1",
        name: "exec_command",
        arguments: JSON.stringify({ cmd: "vitest" }),
      }),
      origin: ["sub_live_bbbb2222"],
    });
    server.emit(seeded.sessionId, {
      ...tokenUsage(
        { cache_read: 200, cache_write: 800, output: 100, total: 1100 },
        { cache_read: 200, cache_write: 800, output: 100, total: 1100 },
      ),
      origin: ["sub_live_bbbb2222"],
    });
    await vi.waitFor(() => expect(tui.term.outputSince(markSubEmit)).toContain("vitest"));

    const requestsBefore = server.requests.length;

    // `/tasks` MUST open while busy (no busy refusal) and show active builder before idle explorer.
    const markTasks = tui.term.mark();
    tui.term.pasteAndSubmit("/tasks");
    await vi.waitFor(() => expect(tui.term.outputSince(markTasks)).toContain("Subagent tasks"));
    const listFrame = tui.term.outputSince(markTasks);
    expect(listFrame).not.toContain("unavailable while a run");
    expect(listFrame.indexOf("builder")).toBeLessThan(listFrame.indexOf("explorer"));
    expect(listFrame).toContain("running");
    expect(listFrame).toContain("idle");
    expect(listFrame).toContain("1.1k tokens");

    // Enter inspects the active child read-only; first Esc returns to the focused list, second Esc closes cleanly.
    const markDetail = tui.term.mark();
    tui.term.send("\r");
    await vi.waitFor(() => expect(tui.term.outputSince(markDetail)).toContain("sub_live_bbbb2222"));
    const markBackToList = tui.term.mark();
    tui.term.send("\x1b");
    await vi.waitFor(() =>
      expect(tui.term.outputSince(markBackToList)).toContain("Subagent tasks"),
    );
    await closeOverlayAndWait(tui.term);

    // Read-only invariant: zero new requests (no abort, no subagent message, no PATCH).
    expect(server.requests.length).toBe(requestsBefore);
    expect(seeded.aborts).toBe(0);

    server.finishRun(seeded.sessionId, [assistantText("all set"), taskEnd()]);
    await vi.waitFor(() => expect(seeded.status).toBe("idle"));

    tui.term.pasteAndSubmit("/exit");
    await tui.done;

    // Empty zh `/tasks` view.
    const zhTui = launchTui({ workspace: "/tmp/tasks-zh" }, {}, "zh");
    await vi.waitFor(() => expect(zhTui.term.started).toBe(true));
    const markZh = zhTui.term.mark();
    zhTui.term.pasteAndSubmit("/tasks");
    await vi.waitFor(() => expect(zhTui.term.outputSince(markZh)).toContain("子 Agent 任务"));
    expect(zhTui.term.outputSince(markZh)).toContain("尚未记录到子 Agent");
    await closeOverlayAndWait(zhTui.term);

    zhTui.term.pasteAndSubmit("/exit");
    await zhTui.done;
  });
});

describe("Preserved TUI workflows: /agent switching, Shift+Tab thinking, and /settings shortcuts", () => {
  it("keeps /agent switching, Shift+Tab thinking cycling, and /settings -> Permissions working together", async () => {
    server.agents = [
      {
        agentId: "default_agent",
        name: "Default Agent",
        description: "",
        sessionCount: 1,
        activeSessionCount: 0,
        sessionActivity: [],
      },
      {
        agentId: "reviewer",
        name: "Reviewer",
        description: "Code reviewer",
        sessionCount: 0,
        activeSessionCount: 0,
        sessionActivity: [],
      },
    ];
    const seeded = server.addSession({
      sessionId: "sess-preserve",
      approvalMode: "always-ask",
      workspace: "/tmp/preserve-ws",
    });

    const tui = launchTui({ resume: seeded.sessionId });
    await vi.waitFor(() => expect(tui.term.started).toBe(true));

    // 1. Shift+Tab cycles thinking level via PATCH.
    tui.term.send("\x1b[Z");
    await vi.waitFor(() =>
      expect(seeded.patches.some((p) => typeof p.thinkingLevel === "string")).toBe(true),
    );

    // 2. /settings -> Permissions opens the /permissions picker and updates approvalMode.
    const markSettings = tui.term.mark();
    tui.term.pasteAndSubmit("/settings");
    await vi.waitFor(() => expect(tui.term.outputSince(markSettings)).toContain("Permissions"));
    tui.term.type("Permissions");
    tui.term.send("\r");
    await vi.waitFor(() =>
      expect(tui.term.outputSince(markSettings)).toContain("Permissions (approval mode)"),
    );
    tui.term.send("\x1b[B"); // Down from always-ask -> read-only
    tui.term.send("\r");
    await vi.waitFor(() => expect(seeded.approvalMode).toBe("read-only"));

    // 3. /agent switching still works cleanly and carries active approval mode.
    const markAgent = tui.term.mark();
    tui.term.pasteAndSubmit("/agent reviewer");
    await vi.waitFor(() =>
      expect(tui.term.outputSince(markAgent)).toContain("Switched to Agent reviewer"),
    );

    tui.term.pasteAndSubmit("/exit");
    await tui.done;
  });
});
