/**
 * Behavior tests for Pi-clean `/model` selection, `Ctrl+S` Project default saving, ready-only
 * model argument completions, `/model provider/model` setup routing, and session-local per-Project
 * `/scoped-models` cycling (`Ctrl+P` / `Shift+Ctrl+P`).
 *
 * Scenarios:
 * - Given a Project with 200+ inaccessible unready presets, a ready non-chat tool model, and 2
 *   ready chat models where active differs from Project default, `/model` shows ONLY the 2 ready
 *   chat rows plus one `Add or connect model` row, marks `current` distinctly from focus and
 *   badges `project default`, and exposes localized `Ctrl+S` save-default hint in `en` and `zh`.
 * - Given a Project with zero ready chat models (empty or only unready/tool rows), `/model` shows
 *   ONLY `Add or connect model` focused initially, describes `/login`, omits `saveHint`, ignores
 *   `Ctrl+S`, and pressing Enter launches `/login`.
 * - Given mixed ready, unready, and tool-only models, `/model` and `/switch-model` slash-command
 *   argument completions suggest ready chat models only, `/login` still sees unready chat models,
 *   and `/scoped-models` suggests `reset`.
 * - Given a live Session on ready model A, pressing `Ctrl+S` on ready model B in `/model` requires
 *   explicit confirmation before sending `PUT /api/projects/:p/models/default`, cancelling writes
 *   nothing, confirming saves default and reloads without switching the live Session, pressing
 *   `Ctrl+S` on `Add or connect model` writes nothing, and ordinary Enter switches only without
 *   changing the Project default.
 * - Given `/model <target>`, a ready chat target switches directly, an unready or unconfigured
 *   target opens `/login` targeted at that model, and a non-chat tool model is refused cleanly.
 * - Given 3 ready chat models plus unready and tool-only rows, `/scoped-models` lets the user
 *   multi-toggle ready models (preserving focus, preventing empty selection, closing via `Esc` or
 *   `Done`), scopes `Ctrl+P` and `Shift+Ctrl+P` (including when active is outside scope), supports
 *   quick reset in the picker and `/scoped-models reset`, keeps state isolated per Project for
 *   this TUI session only without server writes, and handles single-scoped / all-scoped-unready /
 *   invalid-arg / `zh` flows cleanly.
 * - Given an empty draft in `runTui`, pressing `Ctrl+X` dispatches cleanly without leaking `/copy`
 *   as a chat message before `/copy` is registered.
 */
import type { Terminal } from "@earendil-works/pi-tui";
import {
  assistantText,
  compactionBegin,
  compactionEnd,
  sessionUpdate,
  taskBegin,
  taskEnd,
  userText,
} from "@prismshadow/penguin-core";
import type { ModelInfo, ModelsResponse } from "@prismshadow/penguin-server/api";
import { getMessages } from "@prismshadow/penguin-server/cli";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { InteractiveLaunchOptions } from "@prismshadow/penguin-cli-runtime/interactive/types";
import { runTui, type TuiRuntimeOptions } from "../src/app.js";
import { buildTuiSlashCommands, parseTuiSlashCommand } from "../src/commands.js";
import { getTuiCopy } from "../src/copy.js";
import type { ModelSetupRunner } from "../src/model-actions.js";
import { buildModelChoices, buildModelPickerOptions } from "../src/pickers.js";
import { createScopedModelsStore } from "../src/scoped-models.js";
import { FakeServer } from "@prismshadow/penguin-cli-runtime/testing";
import { fullscreenPlainText } from "./tui-frame.js";

const tEn = getMessages("en");
const tZh = getMessages("zh");

/** Kitty CSI-u sequence for Shift+Ctrl+P (matched by `matchesKey(data, "shift+ctrl+p")`). */
const SHIFT_CTRL_P = "\x1b[112;6u";
const CTRL_L = "\x0c";
const CTRL_P = "\x10";
const CTRL_S = "\x13";
const CTRL_X = "\x18";
const ARROW_DOWN = "\x1b[B";
const ESC = "\x1b";

class FakeTerminal implements Terminal {
  columns: number;
  rows: number;
  kittyProtocolActive = false;
  started = false;
  writes: string[] = [];
  private onInput?: (data: string) => void;

  constructor(columns = 110, rows = 30) {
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
    return this.outputSince(0);
  }

  outputSince(offset: number): string {
    return fullscreenPlainText(this.writes.slice(offset).join(""));
  }

  normalizedSince(offset: number): string {
    return this.outputSince(offset).replace(/\s+/g, " ");
  }

  mark(): number {
    return this.writes.length;
  }
}

function makeModelRow(
  provider: string,
  modelId: string,
  opts: {
    readonly ready?: boolean;
    readonly chatEligible?: boolean;
    readonly isDefault?: boolean;
    readonly envKey?: string;
  } = {},
): ModelInfo {
  const ready = opts.ready ?? true;
  return {
    provider,
    modelId,
    ...(opts.chatEligible === false ? { chatEligible: false } : {}),
    ...(opts.envKey !== undefined ? { envKey: opts.envKey } : {}),
    effective: {
      apiKeySource: ready ? "provider" : "none",
      baseUrlSource: "none",
      clientTypeSource: "none",
    },
    isDefault: opts.isDefault ?? false,
  };
}

let server: FakeServer;
let uninstallServer: () => void;
let defaultPuts: Array<{ projectId: string; provider: string; modelId: string }> = [];
let stdoutChunks: string[] = [];

/**
 * Wraps the installed FakeServer fetch stub to add `PUT /api/projects/:p/models/default`
 * without modifying shared `fake-server.ts`.
 */
function enableDefaultModelRoute(fakeServer: FakeServer): void {
  const baseFetch = globalThis.fetch;
  globalThis.fetch = (async (
    input: string | URL | Request,
    init?: RequestInit,
  ): Promise<Response> => {
    const url = new URL(
      typeof input === "string" ? input : input instanceof URL ? input.href : input.url,
    );
    const method = (init?.method ?? "GET").toUpperCase();
    const match = /^\/api\/projects\/([^/]+)\/models\/default$/.exec(url.pathname);
    if (match && method === "PUT") {
      const projectId = decodeURIComponent(match[1]!);
      const body = JSON.parse(String(init?.body ?? "{}")) as {
        provider: string;
        modelId: string;
      };
      defaultPuts.push({ projectId, provider: body.provider, modelId: body.modelId });
      fakeServer.defaultModel = { provider: body.provider, modelId: body.modelId };
      if (fakeServer.projectModels) {
        fakeServer.projectModels = fakeServer.projectModels.map((row) => ({
          ...row,
          isDefault: row.provider === body.provider && row.modelId === body.modelId,
        }));
      }
      return new Response(JSON.stringify({ defaultModel: fakeServer.defaultModel }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }
    return baseFetch(input, init);
  }) as typeof globalThis.fetch;
}

function launchTui(
  opts: Partial<InteractiveLaunchOptions> = {},
  runtime: Partial<TuiRuntimeOptions> = {},
  lang: "en" | "zh" = "en",
): { term: FakeTerminal; done: Promise<void> } {
  const term = new FakeTerminal();
  const done = runTui(
    {
      approvalMode: "allow-all",
      verbose: false,
      ...opts,
    },
    lang === "zh" ? tZh : tEn,
    {
      terminal: term,
      out: { write: (s: string) => stdoutChunks.push(s) },
      color: false,
      spinnerIntervalMs: 0,
      processHooks: false,
      ...runtime,
    },
  );
  return { term, done };
}

beforeEach(() => {
  server = new FakeServer();
  uninstallServer = server.install();
  defaultPuts = [];
  stdoutChunks = [];
  process.exitCode = undefined;
  enableDefaultModelRoute(server);
  server.switchModel = (_s, target) => ({
    completed: true,
    messages: [
      compactionBegin({ reason: "manual", mode: "summarize", context: 1000, turns: 1 }),
      compactionEnd({ reason: "manual", mode: "summarize", status: "completed" }),
      sessionUpdate({ provider: target.provider, model_id: target.modelId }),
    ],
  });
});

afterEach(() => {
  uninstallServer();
  vi.restoreAllMocks();
  process.exitCode = undefined;
});

describe("Pi-clean /model picker options and argument completions", () => {
  it("shows only ready chat models plus one Add/connect row, hiding 200+ inaccessible presets and tool-only models while marking current, project default, and localized saveHint", () => {
    const presetUnreadyRows = Array.from({ length: 220 }, (_, i) =>
      makeModelRow("catalog-locked", `locked-preset-${i}`, {
        ready: false,
        envKey: "LOCKED_API_KEY",
      }),
    );
    const models: ModelsResponse = {
      defaultModel: { provider: "anthropic", modelId: "claude-opus-5" },
      providers: {},
      models: [
        makeModelRow("anthropic", "claude-opus-5", { ready: true, isDefault: true }),
        makeModelRow("openai", "gpt-5", { ready: true }),
        makeModelRow("openai", "gpt-image-1", { ready: true, chatEligible: false }),
        ...presetUnreadyRows,
      ],
    };

    const enCopy = getTuiCopy("en");
    const enPicker = buildModelPickerOptions(
      models,
      { provider: "openai", modelId: "gpt-5" },
      enCopy,
    );
    expect(enPicker.items).toHaveLength(3);
    expect(enPicker.items.map((item) => item.id)).toEqual([
      "anthropic/claude-opus-5",
      "openai/gpt-5",
      "__add_model__",
    ]);
    // Active model is marked current and initially focused; project default is badged distinctly.
    expect(enPicker.initialSelectedId).toBe("openai/gpt-5");
    expect(enPicker.items[0]!.current).toBe(false);
    expect(enPicker.items[0]!.badge).toBe("project default");
    expect(enPicker.items[1]!.current).toBe(true);
    expect(enPicker.items[1]!.badge).toBeUndefined();
    expect(enPicker.saveHint).toBe("Ctrl+S save project default");

    const zhCopy = getTuiCopy("zh");
    const zhPicker = buildModelPickerOptions(
      models,
      { provider: "openai", modelId: "gpt-5" },
      zhCopy,
    );
    expect(zhPicker.items[0]!.badge).toBe("项目默认");
    expect(zhPicker.saveHint).toBe("Ctrl+S 设为项目默认");
  });

  it("focuses Add/connect, describes /login clearly, and omits saveHint when zero ready chat models exist", async () => {
    const unreadyOnly: ModelsResponse = {
      providers: {},
      models: [
        makeModelRow("deepseek", "deepseek-locked", { ready: false, envKey: "DEEPSEEK_API_KEY" }),
        makeModelRow("openai", "gpt-image-1", { ready: true, chatEligible: false }),
      ],
    };
    const picker = buildModelPickerOptions(unreadyOnly, undefined, getTuiCopy("en"));
    expect(picker.items).toHaveLength(1);
    expect(picker.items[0]!.value).toEqual({ kind: "add" });
    expect(picker.initialSelectedId).toBe(picker.items[0]!.id);
    expect(picker.subtitle).toContain("/login");
    expect(picker.items[0]!.description).toContain("/login");
    expect(picker.saveHint).toBeUndefined();

    // End-to-end in runTui: Ctrl+L opens Add focused, Ctrl+S does nothing, Enter invokes /login.
    server.defaultModel = null;
    server.projectModels = [
      {
        provider: "deepseek",
        modelId: "deepseek-locked",
        effective: { apiKeySource: "none" },
        envKey: "DEEPSEEK_API_KEY",
      },
      {
        provider: "openai",
        modelId: "gpt-image-1",
        chatEligible: false,
        effective: { apiKeySource: "provider" },
      },
    ];
    const setupCalls: Array<{ mode: string; target?: { provider: string; modelId: string } }> = [];
    const modelSetup: ModelSetupRunner = async (opts) => {
      setupCalls.push({ mode: opts.mode, ...(opts.target ? { target: opts.target } : {}) });
      return null;
    };

    const tui = launchTui({}, { modelSetup });
    await vi.waitFor(() => expect(tui.term.started).toBe(true));

    const mark = tui.term.mark();
    tui.term.send(CTRL_L);
    await vi.waitFor(() => expect(tui.term.outputSince(mark)).toContain("Add or connect model"));
    const rendered = tui.term.outputSince(mark);
    expect(rendered).not.toContain("deepseek-locked");
    expect(rendered).not.toContain("gpt-image-1");
    expect(rendered).not.toContain("Ctrl+S");
    expect(rendered).toContain("/login");

    // Ctrl+S does nothing when no ready models exist; Enter opens /login.
    tui.term.send(CTRL_S);
    expect(setupCalls).toHaveLength(0);
    tui.term.send("\r");
    await vi.waitFor(() => expect(setupCalls).toEqual([{ mode: "login" }]));

    tui.term.pasteAndSubmit("/exit");
    await tui.done;
  });

  it("restricts /model and /switch-model argument completions to ready chat models only while exposing /scoped-models reset", async () => {
    const models: ModelsResponse = {
      defaultModel: { provider: "anthropic", modelId: "claude-opus-5" },
      providers: {},
      models: [
        makeModelRow("anthropic", "claude-opus-5", { ready: true, isDefault: true }),
        makeModelRow("openai", "gpt-5", { ready: true }),
        makeModelRow("deepseek", "deepseek-locked", { ready: false, envKey: "DEEPSEEK_API_KEY" }),
        makeModelRow("openai", "gpt-image-1", { ready: true, chatEligible: false }),
      ],
    };
    const copy = getTuiCopy("en");
    const choices = buildModelChoices(
      models,
      { provider: "anthropic", modelId: "claude-opus-5" },
      copy,
    );
    const commands = buildTuiSlashCommands({ copy, getModels: () => choices });

    const modelCmd = commands.find((c) => c.name === "model")!;
    const switchCmd = commands.find((c) => c.name === "switch-model")!;
    const loginCmd = commands.find((c) => c.name === "login")!;
    const scopedCmd = commands.find((c) => c.name === "scoped-models")!;

    const modelOptions = await modelCmd.getArgumentCompletions!("");
    const switchOptions = await switchCmd.getArgumentCompletions!("");
    const loginOptions = await loginCmd.getArgumentCompletions!("");
    const scopedOptions = await scopedCmd.getArgumentCompletions!("");

    expect(modelOptions?.map((o) => o.value)).toEqual(["anthropic/claude-opus-5", "openai/gpt-5"]);
    expect(switchOptions?.map((o) => o.value)).toEqual(["anthropic claude-opus-5", "openai gpt-5"]);
    // /login still completes unready chat models, but never tool-only models.
    expect(loginOptions?.map((o) => o.value)).toEqual([
      "anthropic/claude-opus-5",
      "openai/gpt-5",
      "deepseek/deepseek-locked",
    ]);
    expect(scopedOptions?.map((o) => o.value)).toEqual(["reset"]);
    expect(parseTuiSlashCommand("/scoped-models")).toEqual({
      kind: "scoped-models",
      action: "open",
    });
    expect(parseTuiSlashCommand("/scoped-models reset")).toEqual({
      kind: "scoped-models",
      action: "reset",
    });
    expect(parseTuiSlashCommand("/scoped-models bogus")).toEqual({
      kind: "scoped-models",
      action: "invalid",
    });
  });
});

describe("runTui: Ctrl+S project default vs Enter switch and /model target setup", () => {
  it("saves Project default on Ctrl+S with explicit confirmation and reload without switching the live Session, while Enter switches only", async () => {
    server.defaultModel = { provider: "prov-default", modelId: "model-default" };
    server.projectModels = [
      {
        provider: "prov-default",
        modelId: "model-default",
        effective: { apiKeySource: "provider" },
        isDefault: true,
      },
      {
        provider: "prov-b",
        modelId: "model-b",
        effective: { apiKeySource: "provider" },
      },
      {
        provider: "deepseek",
        modelId: "deepseek-locked",
        effective: { apiKeySource: "none" },
        envKey: "DEEPSEEK_API_KEY",
      },
    ];
    server.onTask = () => [taskBegin(), userText("hi"), assistantText("hello"), taskEnd()];

    const tui = launchTui();
    await vi.waitFor(() => expect(tui.term.started).toBe(true));

    // Create live Session on prov-default/model-default.
    tui.term.pasteAndSubmit("hi");
    await vi.waitFor(() => expect(server.sessions.size).toBe(1));
    await vi.waitFor(() => expect(tui.term.plainOutput()).toContain("hello"));
    const [session] = [...server.sessions.values()];
    expect(session!.modelId).toBe("model-default");

    // 1) Open /model, move focus to model-b, press Ctrl+S -> confirmation modal; cancel writes nothing.
    const markCancel = tui.term.mark();
    tui.term.pasteAndSubmit("/model");
    await vi.waitFor(() =>
      expect(tui.term.outputSince(markCancel)).toContain("Ctrl+S save project default"),
    );
    const pickerView = tui.term.outputSince(markCancel);
    expect(pickerView).toContain("project default");
    expect(pickerView).not.toContain("deepseek-locked");
    tui.term.send(ARROW_DOWN); // model-default -> model-b
    const markConfirmCancel = tui.term.mark();
    tui.term.send(CTRL_S);
    await vi.waitFor(() =>
      expect(tui.term.outputSince(markConfirmCancel)).toContain("Confirm Project default model"),
    );
    const markAfterCancel = tui.term.mark();
    tui.term.send(ESC); // cancel confirmation
    await vi.waitFor(() => expect(tui.term.outputSince(markAfterCancel).length).toBeGreaterThan(0));
    expect(defaultPuts).toHaveLength(0);
    expect(session!.modelId).toBe("model-default");

    // 2) Open /model, highlight Add/connect, press Ctrl+S -> ignored (no PUT, no /login).
    const markAddCtrlS = tui.term.mark();
    tui.term.pasteAndSubmit("/model");
    await vi.waitFor(() =>
      expect(tui.term.outputSince(markAddCtrlS)).toContain("Add or connect model"),
    );
    tui.term.send(ARROW_DOWN); // model-b
    tui.term.send(ARROW_DOWN); // Add or connect model
    const markAfterAddCtrlS = tui.term.mark();
    tui.term.send(CTRL_S);
    await vi.waitFor(() =>
      expect(tui.term.outputSince(markAfterAddCtrlS).length).toBeGreaterThan(0),
    );
    expect(defaultPuts).toHaveLength(0);

    // 3) Open /model, highlight model-b, press Ctrl+S -> confirm -> PUT /models/default + reload,
    //    live Session remains on model-default (no POST /switch-model).
    const markSave = tui.term.mark();
    tui.term.pasteAndSubmit("/model");
    await vi.waitFor(() =>
      expect(tui.term.outputSince(markSave)).toContain("Ctrl+S save project default"),
    );
    tui.term.send(ARROW_DOWN); // model-b
    const markConfirm = tui.term.mark();
    tui.term.send(CTRL_S);
    await vi.waitFor(() =>
      expect(tui.term.outputSince(markConfirm)).toContain("Confirm Project default model"),
    );
    tui.term.send("\r"); // confirm default change

    await vi.waitFor(() => expect(defaultPuts).toHaveLength(1));
    expect(defaultPuts[0]).toEqual({
      projectId: "default_project",
      provider: "prov-b",
      modelId: "model-b",
    });
    await vi.waitFor(() =>
      expect(tui.term.plainOutput()).toContain("Project default model set to prov-b/model-b."),
    );
    // Live session was NOT switched.
    expect(session!.modelId).toBe("model-default");
    expect(server.requests.filter((r) => r.path.endsWith("/switch-model"))).toHaveLength(0);

    // 4) Re-open /model: reloaded models now badge model-b as project default while model-default stays current;
    //    pressing ordinary Enter on model-b switches the live Session without another PUT /models/default.
    const markEnter = tui.term.mark();
    tui.term.pasteAndSubmit("/model");
    await vi.waitFor(() => expect(tui.term.outputSince(markEnter)).toContain("model-b"));
    const refreshedLines = tui.term.outputSince(markEnter).split("\n");
    const modelBLine = refreshedLines.find((line) => line.includes("model-b"));
    const modelALine = refreshedLines.find((line) => line.includes("model-default"));
    expect(modelBLine).toContain("project default");
    expect(modelALine).toContain("current");
    expect(modelALine).not.toContain("project default");

    tui.term.send(ARROW_DOWN); // focus model-b
    tui.term.send("\r"); // ordinary Enter -> switch only
    await vi.waitFor(() =>
      expect(tui.term.plainOutput()).toContain(
        tEn.switchModelDone("model-default (prov-default)", "model-b (prov-b)"),
      ),
    );
    expect(session!.modelId).toBe("model-b");
    expect(defaultPuts).toHaveLength(1);

    tui.term.pasteAndSubmit("/exit");
    await tui.done;
  });

  it("keeps /model provider/model routing ready models to switch, unready or unconfigured models to /login setup, and refusing tool-only models", async () => {
    server.defaultModel = { provider: "prov-a", modelId: "model-a" };
    server.projectModels = [
      {
        provider: "prov-a",
        modelId: "model-a",
        effective: { apiKeySource: "provider" },
        isDefault: true,
      },
      {
        provider: "prov-b",
        modelId: "model-b",
        effective: { apiKeySource: "provider" },
      },
      {
        provider: "deepseek",
        modelId: "deepseek-locked",
        effective: { apiKeySource: "none" },
        envKey: "DEEPSEEK_API_KEY",
      },
      {
        provider: "openai",
        modelId: "gpt-image-1",
        chatEligible: false,
        effective: { apiKeySource: "provider" },
      },
    ];

    const setupCalls: Array<{ mode: string; target?: { provider: string; modelId: string } }> = [];
    const modelSetup: ModelSetupRunner = async (opts) => {
      setupCalls.push({ mode: opts.mode, ...(opts.target ? { target: opts.target } : {}) });
      if (opts.target) {
        server.projectModels = [
          ...(server.projectModels ?? []).filter(
            (r) => !(r.provider === opts.target!.provider && r.modelId === opts.target!.modelId),
          ),
          {
            provider: opts.target.provider,
            modelId: opts.target.modelId,
            effective: { apiKeySource: "provider" },
          },
        ];
        return opts.target;
      }
      return null;
    };

    const tui = launchTui({}, { modelSetup });
    await vi.waitFor(() => expect(tui.term.started).toBe(true));

    // Ready chat model switches directly (pending hold) without invoking setup.
    const markReady = tui.term.mark();
    tui.term.pasteAndSubmit("/model prov-b/model-b");
    await vi.waitFor(() =>
      expect(tui.term.normalizedSince(markReady)).toContain(
        tEn.switchModelHeld("model-b (prov-b)"),
      ),
    );
    expect(setupCalls).toHaveLength(0);

    // Keyless unready model routes to /login setup with that target.
    const markLocked = tui.term.mark();
    tui.term.pasteAndSubmit("/model deepseek/deepseek-locked");
    await vi.waitFor(() =>
      expect(tui.term.normalizedSince(markLocked)).toContain(
        tEn.switchModelHeld("deepseek-locked (deepseek)"),
      ),
    );
    expect(setupCalls).toEqual([
      { mode: "login", target: { provider: "deepseek", modelId: "deepseek-locked" } },
    ]);

    // Unconfigured gateway target (preserving inner slash) routes to /login setup with target.
    const markMissing = tui.term.mark();
    tui.term.pasteAndSubmit("/model openrouter/anthropic/claude-opus-5");
    await vi.waitFor(() =>
      expect(tui.term.normalizedSince(markMissing)).toContain(
        tEn.switchModelHeld("anthropic/claude-opus-5 (openrouter)"),
      ),
    );
    expect(setupCalls[1]).toEqual({
      mode: "login",
      target: { provider: "openrouter", modelId: "anthropic/claude-opus-5" },
    });

    // Non-chat tool model is refused clearly without switching or launching login.
    const markTool = tui.term.mark();
    tui.term.pasteAndSubmit("/model openai/gpt-image-1");
    await vi.waitFor(() => expect(tui.term.normalizedSince(markTool)).toContain("tool-only model"));
    expect(setupCalls).toHaveLength(2);

    tui.term.pasteAndSubmit("/exit");
    await tui.done;
  });
});

describe("runTui: /scoped-models multi-toggle, Ctrl+P / Shift+Ctrl+P cycling, and quick reset", () => {
  it("multi-toggles ready models in /scoped-models, respects scope on Ctrl+P and Shift+Ctrl+P, prevents empty scope, and resets via picker and command", async () => {
    server.defaultModel = { provider: "p1", modelId: "model-1" };
    server.projectModels = [
      {
        provider: "p1",
        modelId: "model-1",
        effective: { apiKeySource: "provider" },
        isDefault: true,
      },
      { provider: "p2", modelId: "model-2", effective: { apiKeySource: "provider" } },
      { provider: "p3", modelId: "model-3", effective: { apiKeySource: "provider" } },
      { provider: "locked", modelId: "model-locked", effective: { apiKeySource: "none" } },
      {
        provider: "tools",
        modelId: "img-tool",
        chatEligible: false,
        effective: { apiKeySource: "provider" },
      },
    ];

    const tui = launchTui();
    await vi.waitFor(() => expect(tui.term.started).toBe(true));

    // Open /scoped-models: shows only the 3 ready chat models (all checked) with session-only note.
    const markOpen = tui.term.mark();
    tui.term.pasteAndSubmit("/scoped-models");
    await vi.waitFor(() =>
      expect(tui.term.outputSince(markOpen)).toContain("Scoped models (Ctrl+P cycle)"),
    );
    const firstFrame = tui.term.outputSince(markOpen);
    expect(firstFrame).toContain("[x] model-1");
    expect(firstFrame).toContain("[x] model-2");
    expect(firstFrame).toContain("[x] model-3");
    expect(firstFrame).toContain("this TUI session only");
    expect(firstFrame).not.toContain("model-locked");
    expect(firstFrame).not.toContain("img-tool");

    // Toggle model-2 OFF -> re-opens focused on model-2 showing [ ] model-2 and 2 of 3.
    tui.term.send(ARROW_DOWN); // model-1 -> model-2
    const markToggle1 = tui.term.mark();
    tui.term.send("\r");
    await vi.waitFor(() =>
      expect(tui.term.outputSince(markToggle1)).toContain("2 of 3 ready models in cycle"),
    );
    expect(tui.term.outputSince(markToggle1)).toContain("[ ] model-2");

    // Toggle model-3 OFF -> 1 of 3 (only model-1 left).
    tui.term.send(ARROW_DOWN); // model-2 -> model-3
    const markToggle2 = tui.term.mark();
    tui.term.send("\r");
    await vi.waitFor(() =>
      expect(tui.term.outputSince(markToggle2)).toContain("1 of 3 ready models in cycle"),
    );

    // Attempt to toggle model-1 (the last remaining model) OFF -> blocked with clear hint.
    tui.term.send(ARROW_DOWN); // model-3 -> Reset
    tui.term.send(ARROW_DOWN); // Reset -> Done
    tui.term.send(ARROW_DOWN); // Done -> wraps to model-1
    const markKeepOne = tui.term.mark();
    tui.term.send("\r");
    await vi.waitFor(() =>
      expect(tui.term.outputSince(markKeepOne)).toContain("Keep at least one model in scope"),
    );

    // Toggle model-3 back ON -> scope is {model-1, model-3} (2 of 3), then press Esc to close.
    tui.term.send(ARROW_DOWN); // model-1 -> model-2
    tui.term.send(ARROW_DOWN); // model-2 -> model-3
    const markToggle3 = tui.term.mark();
    tui.term.send("\r");
    await vi.waitFor(() =>
      expect(tui.term.outputSince(markToggle3)).toContain("2 of 3 ready models in cycle"),
    );
    const markClose = tui.term.mark();
    tui.term.send(ESC);
    await vi.waitFor(() =>
      expect(tui.term.normalizedSince(markClose)).toContain(
        "Ctrl+P cycle scope updated for this session: 2 of 3 ready models.",
      ),
    );
    // Purely local TUI session state: zero server write requests.
    expect(server.requests.filter((r) => r.method !== "GET")).toHaveLength(0);

    // Forward Ctrl+P skips model-2: model-1 -> model-3 -> model-1.
    const markCycle1 = tui.term.mark();
    tui.term.send(CTRL_P);
    await vi.waitFor(() =>
      expect(tui.term.normalizedSince(markCycle1)).toContain(tEn.switchModelHeld("model-3 (p3)")),
    );
    const markCycle2 = tui.term.mark();
    tui.term.send(CTRL_P);
    await vi.waitFor(() =>
      expect(tui.term.normalizedSince(markCycle2)).toContain(tEn.switchModelHeld("model-1 (p1)")),
    );

    // Reverse Shift+Ctrl+P also skips model-2: model-1 -> model-3.
    const markReverse = tui.term.mark();
    tui.term.send(SHIFT_CTRL_P);
    await vi.waitFor(() =>
      expect(tui.term.normalizedSince(markReverse)).toContain(tEn.switchModelHeld("model-3 (p3)")),
    );

    // When active model is outside scope (model-2), forward jumps to first scoped (model-1),
    // and reverse jumps to last scoped (model-3).
    const markHold2 = tui.term.mark();
    tui.term.pasteAndSubmit("/model p2/model-2");
    await vi.waitFor(() =>
      expect(tui.term.normalizedSince(markHold2)).toContain(tEn.switchModelHeld("model-2 (p2)")),
    );
    const markOutRev = tui.term.mark();
    tui.term.send(SHIFT_CTRL_P);
    await vi.waitFor(() =>
      expect(tui.term.normalizedSince(markOutRev)).toContain(tEn.switchModelHeld("model-3 (p3)")),
    );

    // Quick reset via picker item restores all 3 models.
    const markReopen = tui.term.mark();
    tui.term.pasteAndSubmit("/scoped-models");
    await vi.waitFor(() =>
      expect(tui.term.outputSince(markReopen)).toContain("Reset to all ready models"),
    );
    tui.term.type("Reset to all");
    const markPickerReset = tui.term.mark();
    tui.term.send("\r");
    await vi.waitFor(() =>
      expect(tui.term.normalizedSince(markPickerReset)).toContain(
        "Ctrl+P cycle scope reset to all ready models for this session.",
      ),
    );

    // After reset, Ctrl+P from model-3 wraps to model-1, then moves to model-2.
    const markAfterReset1 = tui.term.mark();
    tui.term.send(CTRL_P);
    await vi.waitFor(() =>
      expect(tui.term.normalizedSince(markAfterReset1)).toContain(
        tEn.switchModelHeld("model-1 (p1)"),
      ),
    );
    const markAfterReset2 = tui.term.mark();
    tui.term.send(CTRL_P);
    await vi.waitFor(() =>
      expect(tui.term.normalizedSince(markAfterReset2)).toContain(
        tEn.switchModelHeld("model-2 (p2)"),
      ),
    );

    // /scoped-models reset when already unscoped reports already using all.
    const markAlreadyAll = tui.term.mark();
    tui.term.pasteAndSubmit("/scoped-models reset");
    await vi.waitFor(() =>
      expect(tui.term.normalizedSince(markAlreadyAll)).toContain(
        "Ctrl+P cycling already includes all ready models for this session.",
      ),
    );

    // /scoped-models invalid arg shows usage error.
    const markBad = tui.term.mark();
    tui.term.pasteAndSubmit("/scoped-models bogus");
    await vi.waitFor(() =>
      expect(tui.term.normalizedSince(markBad)).toContain("Usage: /scoped-models [reset]"),
    );

    tui.term.pasteAndSubmit("/exit");
    await tui.done;
  });

  it("isolates scoped models per Project ID and handles single-scoped or all-scoped-unready edge cases plus zh locale", async () => {
    const store = createScopedModelsStore();
    const ready = [makeModelRow("p1", "m1"), makeModelRow("p2", "m2"), makeModelRow("p3", "m3")];
    store.toggle("project-alpha", { provider: "p2", modelId: "m2" }, ready);
    expect(store.effectiveModels("project-alpha", ready).models.map((m) => m.modelId)).toEqual([
      "m1",
      "m3",
    ]);
    // Different Project remains completely unaffected.
    expect(store.effectiveModels("project-beta", ready).scoped).toBe(false);
    expect(store.effectiveModels("project-beta", ready).models.map((m) => m.modelId)).toEqual([
      "m1",
      "m2",
      "m3",
    ]);

    // End-to-end in zh: single-scoped model notice, then all-scoped-unready warning, then /scoped-models reset.
    server.defaultModel = { provider: "p1", modelId: "m1" };
    server.projectModels = [
      { provider: "p1", modelId: "m1", effective: { apiKeySource: "provider" }, isDefault: true },
      { provider: "p2", modelId: "m2", effective: { apiKeySource: "provider" } },
    ];
    const tui = launchTui({}, {}, "zh");
    await vi.waitFor(() => expect(tui.term.started).toBe(true));

    // Verify zh /model picker shows localized project default badge and Ctrl+S hint.
    const markZhModel = tui.term.mark();
    tui.term.send(CTRL_L);
    await vi.waitFor(() =>
      expect(tui.term.outputSince(markZhModel)).toContain("Ctrl+S 设为项目默认"),
    );
    expect(tui.term.outputSince(markZhModel)).toContain("项目默认");
    tui.term.send(ESC);

    // Scope to ONLY m1 via /scoped-models (toggle m2 off, select Done).
    const markZhScoped = tui.term.mark();
    tui.term.pasteAndSubmit("/scoped-models");
    await vi.waitFor(() =>
      expect(tui.term.outputSince(markZhScoped)).toContain("模型轮换范围（Ctrl+P）"),
    );
    tui.term.send(ARROW_DOWN); // m1 -> m2
    const markZhToggle = tui.term.mark();
    tui.term.send("\r");
    await vi.waitFor(() =>
      expect(tui.term.outputSince(markZhToggle)).toContain("已选 1/2 个可用模型参与轮换"),
    );
    tui.term.send(ARROW_DOWN); // m2 -> Reset
    tui.term.send(ARROW_DOWN); // Reset -> Done
    const markZhDone = tui.term.mark();
    tui.term.send("\r");
    await vi.waitFor(() =>
      expect(tui.term.normalizedSince(markZhDone)).toContain("已选 1/2 个可用模型"),
    );

    // Ctrl+P while already on the only scoped model emits zh scoped single-model notice.
    const markSingle = tui.term.mark();
    tui.term.send(CTRL_P);
    await vi.waitFor(() =>
      expect(tui.term.normalizedSince(markSingle)).toContain("轮换范围仅包含一个模型"),
    );

    // If m1 loses its key on the server while m2 stays ready, Ctrl+P warns and points to /scoped-models reset.
    server.projectModels = [
      { provider: "p1", modelId: "m1", effective: { apiKeySource: "none" }, isDefault: true },
      { provider: "p2", modelId: "m2", effective: { apiKeySource: "provider" } },
    ];
    const markNoneReady = tui.term.mark();
    tui.term.send(CTRL_P);
    await vi.waitFor(() =>
      expect(tui.term.normalizedSince(markNoneReady)).toContain("/scoped-models reset"),
    );

    // /scoped-models reset clears scope so Ctrl+P immediately activates m2.
    const markResetZh = tui.term.mark();
    tui.term.pasteAndSubmit("/scoped-models reset");
    await vi.waitFor(() =>
      expect(tui.term.normalizedSince(markResetZh)).toContain("已重置为全部可用模型"),
    );
    const markCycleM2 = tui.term.mark();
    tui.term.send(CTRL_P);
    await vi.waitFor(() =>
      expect(tui.term.normalizedSince(markCycleM2)).toContain(tZh.switchModelHeld("m2 (p2)")),
    );

    tui.term.pasteAndSubmit("/exit");
    await tui.done;
  });

  it("handles Ctrl+X copy-last intent cleanly without ever sending /copy as a chat message", async () => {
    server.defaultModel = { provider: "p1", modelId: "m1" };
    server.projectModels = [
      { provider: "p1", modelId: "m1", effective: { apiKeySource: "provider" }, isDefault: true },
    ];
    const tui = launchTui();
    await vi.waitFor(() => expect(tui.term.started).toBe(true));

    tui.term.send(CTRL_X);
    await Promise.resolve();
    // Must never create a Session or post "/copy" as an LLM prompt.
    expect(server.sessions.size).toBe(0);

    tui.term.pasteAndSubmit("/exit");
    await tui.done;
  });
});
