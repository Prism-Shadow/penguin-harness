/**
 * End-to-end behavior tests for TUI onboarding, model management, `/login`, `/logout`, `/default`,
 * Pi-like `/settings`, `/session`, `/new`, `/hotkeys`, `/model provider/model`, and model/thinking
 * cycling (`Ctrl+P`, `Shift+Ctrl+P`, `Shift+Tab`).
 *
 * Scenarios:
 * - Given a fresh Project with no models, a Project with ready models but no default, or a keyless
 *   default model naming `DEEPSEEK_API_KEY`, when `runTui` starts, then actionable `/login`,
 *   `/model`, `/default`, and env-var guidance render without legacy `penguin config` CLI warnings,
 *   zero server writes occur, and no auto-opened overlay interrupts normal first typing.
 * - Given `/login` backed by the real `runModelSetup` wizard (handling the initial account-vs-API-key
 *   choice modal when present), cancelling with `Esc` leaves zero writes and returns composer focus,
 *   while completing setup persists via `PUT /models/providers/:provider` and `PUT /models/default`,
 *   never echoes the raw secret, reloads models, and activates the model for the first message.
 * - Given an empty Project, when the user opens `/model` (`Ctrl+L`) with an active draft, then
 *   `Add or connect model` is offered without losing the draft; completing setup reloads models,
 *   activates the pending model (clearing the setup warning), and opening `/model` again refreshes
 *   models added externally on the server.
 * - Given a keyless unready model row alongside a ready model, `/model` hides the unavailable row
 *   while offering `Add or connect model`, and direct `/login provider/model` invokes `runModelSetup`
 *   with `mode: "login"` and that model's `target`, reloads models, and activates the configured
 *   model on a live Session (skipping compaction when already live on that model).
 * - Given `/login`, `/logout`, `/default`, and `/model provider/model` (including gateway ids with
 *   slashes), each routes the expected mode/target (routing keyless `/model provider/model` through
 *   targeted login and ready `/model provider/model` directly to `/switch-model`), `/logout` reloads
 *   and updates the unavailable banner, invalid arguments report usage errors, and unexpected wizard
 *   errors fail safely.
 * - Given a busy Task or pending tool approval, `/login`, `/logout`, `/default`, `/model`, `/new`,
 *   `/settings`, `Ctrl+P`, and `Shift+Tab` are guarded cleanly without stealing approval focus or
 *   activating stale wizard results after an approval invalidates `isCurrent()`.
 * - Given `/settings`, all management entries render live status and dispatch model/setup/default/
 *   logout/thinking/tools/reasoning/sessions controls cleanly.
 * - Given `/session`, `/new`, and `/hotkeys` (and bilingual `zh` locale), `/session` reports
 *   workspace and usage details, `/new` starts a fresh conversation, `/hotkeys` opens help, and
 *   `zh` renders Chinese labels for `/settings` and `/session`.
 * - Given `Ctrl+P`, `Shift+Ctrl+P`, and `Shift+Tab`, ready models cycle forward/backward skipping
 *   keyless models (handling 0 and 1 ready models cleanly), thinking levels cycle through the
 *   selectable ladder on pending and live Sessions, and open overlays suppress cycling.
 */
import type { Terminal } from "@earendil-works/pi-tui";
import {
  assistantText,
  compactionBegin,
  compactionEnd,
  sessionMeta,
  sessionUpdate,
  taskBegin,
  taskEnd,
  thinkingMessage,
  tokenUsage,
  toolCall,
  toolCallOutput,
  userText,
  withOrigin,
} from "@prismshadow/penguin-core";
import { getMessages } from "@prismshadow/penguin-server/cli";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { InteractiveLaunchOptions } from "@prismshadow/penguin-cli-runtime/interactive/types";
import { runTui, type TuiRuntimeOptions } from "../src/app.js";
import type { ModelSetupRunner } from "../src/model-actions.js";
import { FakeServer, type FakeSessionState } from "@prismshadow/penguin-cli-runtime/testing";
import { fullscreenPlainText } from "./tui-frame.js";

const t = getMessages("en");

class FakeTerminal implements Terminal {
  columns: number;
  rows: number;
  kittyProtocolActive = false;
  started = false;
  writes: string[] = [];
  private onInput?: (data: string) => void;

  constructor(columns = 100, rows = 30) {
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

  plainNormalized(): string {
    return this.plainOutput().replace(/\s+/g, " ");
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

function launchTui(
  opts: Partial<InteractiveLaunchOptions> = {},
  runtime: Omit<TuiRuntimeOptions, "terminal" | "out"> = {},
  lang: "en" | "zh" = "en",
  rows = 30,
) {
  const term = new FakeTerminal(100, rows);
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

async function waitForComposerReady(term: FakeTerminal): Promise<void> {
  await vi.waitFor(() => {
    expect(term.started).toBe(true);
    expect(term.plainOutput()).toMatch(/^› /m);
  });
}

const taskTexts = (s: FakeSessionState): string[] =>
  s.tasks.map((b) => (b.input as Array<{ text: string }>)[0]!.text);

const isApiKeyProviderPicker = (text: string): boolean =>
  text.includes("Configure model provider") || text.includes("Filter providers...");

const selectedPickerLine = (text: string): string => {
  const matches = [...text.matchAll(/(?:^|[\r\n])(?:[ \t]*│)?[ \t]*›[ \t]+([^\r\n│]+)/g)];
  return (
    matches
      .map((m) => m[1]!.trim())
      .filter((line) => line !== "/ for commands" && line !== "/ 查看命令")
      .at(-1) ?? ""
  );
};

const isApiKeyChoiceLine = (line: string): boolean =>
  /(?:api\s*key|custom endpoint|ollama|密钥)/i.test(line) &&
  !/(?:provider account|sign in|oauth|browser|账号登录)/i.test(line);

/**
 * Waits for `/login` to open its overlay; when the initial account-vs-API-key choice modal is
 * present, navigates to and selects the API key option to reach the provider picker.
 */
async function enterApiKeyLoginPicker(term: FakeTerminal, mark: number): Promise<boolean> {
  await vi.waitFor(() => expect(term.outputSince(mark)).toContain("Enter select"));
  const initialOut = term.outputSince(mark);
  if (isApiKeyProviderPicker(initialOut)) {
    return false;
  }

  expect(initialOut).toMatch(/account|sign in|账号/i);
  expect(initialOut).toMatch(/api\s*key|密钥/i);

  let latestFrame = initialOut;
  for (let step = 0; step < 6; step += 1) {
    if (isApiKeyChoiceLine(selectedPickerLine(latestFrame))) {
      break;
    }
    const moveMark = term.mark();
    term.send("\x1b[B"); // Down
    await vi.waitFor(() => expect(selectedPickerLine(term.outputSince(moveMark))).not.toBe(""));
    latestFrame = term.outputSince(moveMark);
  }

  const nextMark = term.mark();
  term.send("\r");
  await vi.waitFor(() => expect(isApiKeyProviderPicker(term.outputSince(nextMark))).toBe(true));
  return true;
}

/**
 * Wraps the installed FakeServer fetch stub to handle narrow `PUT /models/providers/:provider`
 * and `PUT /models/default` writes so real `runModelSetup` persistence can be exercised end-to-end
 * without modifying shared `fake-server.ts`.
 */
function enableModelPersistence(server: FakeServer): void {
  const baseFetch = globalThis.fetch;

  const maskKey = (key: string): string =>
    key.length <= 8 ? "****" : `${key.slice(0, 4)}...${key.slice(-4)}`;

  const modelsSnapshot = () => ({
    ...(server.defaultModel !== null ? { defaultModel: server.defaultModel } : {}),
    providers: server.projectProviders,
    models: server.projectModels ?? [],
  });

  globalThis.fetch = (async (input, init) => {
    const url = new URL(
      typeof input === "string" ? input : input instanceof URL ? input.href : input.url,
    );
    const method = (init?.method ?? "GET").toUpperCase();
    const body =
      typeof init?.body === "string" && init.body.length > 0
        ? (JSON.parse(init.body) as Record<string, unknown>)
        : undefined;

    const providerMatch = /^\/api\/projects\/([^/]+)\/models\/providers\/([^/]+)$/.exec(
      url.pathname,
    );
    if (providerMatch && method === "PUT") {
      const provider = decodeURIComponent(providerMatch[2]!);
      server.requests.push({ method, path: url.pathname, search: url.search, body });
      const prev = server.projectProviders[provider] ?? {};
      const next: Record<string, unknown> = { ...prev };
      if (typeof body?.apiKey === "string") {
        next.apiKeyMasked = maskKey(body.apiKey);
      } else if (body?.clearApiKey === true) {
        delete next.apiKeyMasked;
      }
      server.projectProviders[provider] = next;
      const hasProviderKey = typeof next.apiKeyMasked === "string";
      server.projectModels = (server.projectModels ?? []).map((row) =>
        row.provider === provider
          ? {
              ...row,
              effective: {
                ...(typeof row.effective === "object" && row.effective !== null
                  ? (row.effective as Record<string, unknown>)
                  : {}),
                apiKeySource: hasProviderKey ? "provider" : "none",
              },
            }
          : row,
      );
      return new Response(JSON.stringify(modelsSnapshot()), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }

    const defaultMatch = /^\/api\/projects\/([^/]+)\/models\/default$/.exec(url.pathname);
    if (defaultMatch && method === "PUT") {
      server.requests.push({ method, path: url.pathname, search: url.search, body });
      const provider = String(body?.provider ?? "");
      const modelId = String(body?.modelId ?? "");
      server.defaultModel = { provider, modelId };
      server.projectModels = (server.projectModels ?? []).map((row) => ({
        ...row,
        isDefault: row.provider === provider && row.modelId === modelId,
      }));
      return new Response(JSON.stringify({ defaultModel: server.defaultModel }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }

    return baseFetch(input, init);
  }) as typeof globalThis.fetch;
}

let server: FakeServer;
let uninstall: () => void;

beforeEach(() => {
  server = new FakeServer();
  uninstall = server.install();
});

afterEach(() => {
  uninstall();
  vi.restoreAllMocks();
});

describe("runTui onboarding: startup guidance and draft safety", () => {
  it("shows /login guidance on a fresh Project and /model + /default guidance when ready models lack a default, without auto-opening an overlay or interrupting typing", async () => {
    server.defaultModel = null;
    server.projectModels = [];

    const tui = launchTui();
    await waitForComposerReady(tui.term);

    const startup = tui.term.plainNormalized();
    expect(startup).toContain("No model configured");
    expect(startup).toContain("/login");
    expect(startup).toContain("/model");
    expect(startup).not.toContain("penguin config");

    // Normal first typing lands straight in the composer (no auto-opened modal stole focus).
    tui.term.type("draft before login");
    await vi.waitFor(() => expect(tui.term.plainOutput()).toContain("draft before login"));

    tui.term.send("\x03"); // clear draft
    tui.term.pasteAndSubmit("/exit");
    await tui.done;
    expect(server.requests.filter((r) => r.method !== "GET")).toEqual([]);

    // When ready models exist without a Project default, guide to /model and /default without legacy CLI warnings.
    server.defaultModel = null;
    server.projectModels = [
      {
        provider: "openai",
        modelId: "gpt-5",
        effective: { apiKeySource: "provider" },
      },
    ];

    const readyTui = launchTui();
    await waitForComposerReady(readyTui.term);

    const readyStartup = readyTui.term.plainNormalized();
    expect(readyStartup).toContain("No default model");
    expect(readyStartup).toContain("/model");
    expect(readyStartup).toContain("/default");
    expect(readyStartup).not.toContain("penguin config");

    readyTui.term.type("ready without default");
    await vi.waitFor(() => expect(readyTui.term.plainOutput()).toContain("ready without default"));

    readyTui.term.send("\x03");
    readyTui.term.pasteAndSubmit("/exit");
    await readyTui.done;
    expect(server.requests.filter((r) => r.method !== "GET")).toEqual([]);
  });

  it("shows unavailable setup guidance with /login, /model, and env var name when default model lacks a key", async () => {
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

    const tui = launchTui();
    await waitForComposerReady(tui.term);

    const startup = tui.term.plainNormalized();
    expect(startup).toContain("Model unavailable");
    expect(startup).toContain("deepseek-chat");
    expect(startup).toContain("/login");
    expect(startup).toContain("/model");
    expect(startup).toContain("DEEPSEEK_API_KEY");
    expect(startup).not.toContain("penguin config");

    tui.term.pasteAndSubmit("/exit");
    await tui.done;
    expect(server.requests.filter((r) => r.method !== "GET")).toEqual([]);
  });

  it("wires real runModelSetup on /login, cancels cleanly with Esc, and persists API key + default to activate the model", async () => {
    // 1. Esc cancel on fresh Project (advancing through initial account-vs-API-key choice if shown) writes nothing.
    server.defaultModel = null;
    server.projectModels = [];

    const cancelTui = launchTui();
    await waitForComposerReady(cancelTui.term);

    const cancelMark = cancelTui.term.mark();
    cancelTui.term.pasteAndSubmit("/login");
    await enterApiKeyLoginPicker(cancelTui.term, cancelMark);

    cancelTui.term.send("\x1b");
    cancelTui.term.type("still works");
    await vi.waitFor(() => expect(cancelTui.term.plainOutput()).toContain("still works"));

    cancelTui.term.send("\x03");
    cancelTui.term.pasteAndSubmit("/exit");
    await cancelTui.done;
    expect(server.requests.filter((r) => r.method !== "GET")).toEqual([]);

    // 2. Completing real /login persists key + default via server routes without leaking the secret and activates on first turn.
    const secret = "sk-tui-persist-secret-4242";
    server.defaultModel = null;
    server.projectModels = [
      {
        provider: "deepseek",
        modelId: "deepseek-chat",
        effective: { apiKeySource: "none" },
        envKey: "DEEPSEEK_API_KEY",
      },
    ];
    server.onTask = (_s, body) => [
      taskBegin(),
      userText((body.input as Array<{ text: string }>)[0]!.text),
      assistantText("persisted ok"),
      taskEnd(),
    ];
    enableModelPersistence(server);

    const tui = launchTui();
    await waitForComposerReady(tui.term);

    const markLogin = tui.term.mark();
    tui.term.pasteAndSubmit("/login");
    await enterApiKeyLoginPicker(tui.term, markLogin);

    const markModels = tui.term.mark();
    tui.term.type("deepseek");
    tui.term.send("\r");
    await vi.waitFor(() => expect(tui.term.outputSince(markModels)).toContain("Select model"));

    const markKeyPrompt = tui.term.mark();
    tui.term.type("deepseek-chat");
    tui.term.send("\r");
    await vi.waitFor(() => expect(tui.term.outputSince(markKeyPrompt)).toContain("API key for"));

    const markConfirm = tui.term.mark();
    tui.term.type(secret);
    tui.term.send("\r");
    await vi.waitFor(() =>
      expect(tui.term.outputSince(markConfirm)).toContain("Confirm model configuration"),
    );

    const markOfferDefault = tui.term.mark();
    tui.term.send("\r"); // Confirm save
    await vi.waitFor(() =>
      expect(tui.term.outputSince(markOfferDefault)).toContain("Set as Project default model?"),
    );

    const markAfterSave = tui.term.mark();
    tui.term.send("\r"); // Set as Project default
    await vi.waitFor(() =>
      expect(tui.term.normalizedSince(markAfterSave)).toContain(
        t.switchModelHeld("deepseek-chat (deepseek)"),
      ),
    );

    expect(
      server.requests.some(
        (r) =>
          r.method === "PUT" &&
          r.path === "/api/projects/default_project/models/providers/deepseek" &&
          r.body?.apiKey === secret,
      ),
    ).toBe(true);
    expect(
      server.requests.some(
        (r) =>
          r.method === "PUT" &&
          r.path === "/api/projects/default_project/models/default" &&
          r.body?.provider === "deepseek" &&
          r.body?.modelId === "deepseek-chat",
      ),
    ).toBe(true);
    expect(tui.term.plainOutput()).not.toContain(secret);

    tui.term.pasteAndSubmit("hello persisted");
    await vi.waitFor(() => expect(tui.term.plainOutput()).toContain("persisted ok"));
    const [session] = [...server.sessions.values()];
    expect(session!.provider).toBe("deepseek");
    expect(session!.modelId).toBe("deepseek-chat");
    expect(taskTexts(session!)).toEqual(["hello persisted"]);

    tui.term.pasteAndSubmit("/exit");
    await tui.done;
  });
});

describe("runTui onboarding: /model picker, setup reload, and activation", () => {
  it("always offers Add or connect model on empty /model (Ctrl+L), preserves draft, reloads after setup, and refreshes externally added models", async () => {
    server.defaultModel = null;
    server.projectModels = [];
    server.onTask = (_s, body) => [
      taskBegin(),
      userText((body.input as Array<{ text: string }>)[0]!.text),
      assistantText("ready now"),
      taskEnd(),
    ];

    const calls: Array<{ mode: string; target?: { provider: string; modelId: string } }> = [];
    const modelSetup: ModelSetupRunner = async (opts) => {
      calls.push({ mode: opts.mode, ...(opts.target ? { target: opts.target } : {}) });
      server.defaultModel = { provider: "openai", modelId: "gpt-5" };
      server.projectModels = [
        {
          provider: "openai",
          modelId: "gpt-5",
          effective: { apiKeySource: "provider" },
          isDefault: true,
        },
      ];
      opts.screen.upsertItem({
        id: "wizard-ok",
        kind: "notice",
        text: "Connected openai/gpt-5",
        tone: "success",
      });
      return { provider: "openai", modelId: "gpt-5" };
    };

    const tui = launchTui({}, { modelSetup });
    await waitForComposerReady(tui.term);

    // User types a draft, then presses Ctrl+L on empty project -> Add or connect model is shown.
    tui.term.type("hello after setup");
    const markPicker = tui.term.mark();
    tui.term.send("\x0c"); // Ctrl+L
    await vi.waitFor(() =>
      expect(tui.term.outputSince(markPicker)).toContain("Add or connect model"),
    );

    // Select Add or connect model -> runs setup, reloads models, activates pending, keeps wizard notice + draft.
    const markAfterSetup = tui.term.mark();
    tui.term.send("\r");
    await vi.waitFor(() =>
      expect(tui.term.normalizedSince(markAfterSetup)).toContain(
        t.switchModelHeld("gpt-5 (openai)"),
      ),
    );
    expect(calls).toEqual([{ mode: "login" }]);
    expect(tui.term.normalizedSince(markAfterSetup)).toContain("Connected openai/gpt-5");
    expect(tui.term.normalizedSince(markAfterSetup)).not.toContain("No model configured");
    expect(tui.term.normalizedSince(markAfterSetup)).not.toContain("has no API key yet");

    // Pressing Enter submits the preserved draft and creates the Session on openai/gpt-5.
    tui.term.send("\r");
    await vi.waitFor(() => expect(tui.term.plainOutput()).toContain("ready now"));
    const [session] = [...server.sessions.values()];
    expect(session!.provider).toBe("openai");
    expect(session!.modelId).toBe("gpt-5");
    expect(taskTexts(session!)).toEqual(["hello after setup"]);

    // Another client adds anthropic/claude-sonnet on the server; opening /model refreshes the list.
    server.projectModels = [
      ...(server.projectModels ?? []),
      {
        provider: "anthropic",
        modelId: "claude-sonnet",
        effective: { apiKeySource: "provider" },
      },
    ];
    const markRefresh = tui.term.mark();
    tui.term.pasteAndSubmit("/model");
    await vi.waitFor(() => expect(tui.term.outputSince(markRefresh)).toContain("claude-sonnet"));
    expect(tui.term.outputSince(markRefresh)).toContain("Add or connect model");
    tui.term.send("\x1b"); // close picker

    tui.term.pasteAndSubmit("/exit");
    await tui.done;
  });

  it("hides keyless unready rows in /model while offering Add or connect, and switches a live Session via targeted /login provider/model", async () => {
    server.defaultModel = { provider: "prov-default", modelId: "model-default" };
    server.projectModels = [
      {
        provider: "prov-default",
        modelId: "model-default",
        effective: { apiKeySource: "provider" },
        isDefault: true,
      },
      {
        provider: "deepseek",
        modelId: "deepseek-locked",
        effective: { apiKeySource: "none" },
        envKey: "DEEPSEEK_API_KEY",
      },
    ];
    server.onTask = () => [taskBegin(), userText("hi"), assistantText("ok"), taskEnd()];
    server.switchModel = (_s, target) => ({
      completed: true,
      messages: [
        compactionBegin({ reason: "manual", mode: "summarize", context: 500, turns: 1 }),
        compactionEnd({ reason: "manual", mode: "summarize", status: "completed" }),
        sessionUpdate({ provider: target.provider, model_id: target.modelId }),
      ],
    });

    const calls: Array<{ mode: string; target?: { provider: string; modelId: string } }> = [];
    const modelSetup: ModelSetupRunner = async (opts) => {
      calls.push({ mode: opts.mode, ...(opts.target ? { target: opts.target } : {}) });
      // Mark deepseek-locked ready on the server and return it for activation.
      server.projectModels = [
        {
          provider: "prov-default",
          modelId: "model-default",
          effective: { apiKeySource: "provider" },
          isDefault: true,
        },
        {
          provider: "deepseek",
          modelId: "deepseek-locked",
          effective: { apiKeySource: "provider" },
        },
      ];
      return opts.target ?? null;
    };

    const tui = launchTui({}, { modelSetup });
    await waitForComposerReady(tui.term);

    // Create a live Session on prov-default/model-default first.
    tui.term.pasteAndSubmit("hi");
    await vi.waitFor(() => expect(server.sessions.size).toBe(1));
    await vi.waitFor(() => expect(tui.term.plainOutput()).toContain("ok"));
    const [session] = [...server.sessions.values()];

    // Open /model: hides keyless deepseek-locked while showing ready rows and Add or connect model.
    const markPicker = tui.term.mark();
    tui.term.pasteAndSubmit("/model");
    await vi.waitFor(() => expect(tui.term.outputSince(markPicker)).toContain("Switch model"));
    const pickerOut = tui.term.outputSince(markPicker);
    expect(pickerOut).toContain("model-default");
    expect(pickerOut).toContain("Add or connect model");
    expect(pickerOut).not.toContain("deepseek-locked");
    expect(pickerOut).not.toContain("unavailable");
    tui.term.send("\x1b"); // close picker without triggering setup
    expect(calls).toEqual([]);

    // Direct /login provider/model targets the hidden unready model, reloads, and switches live Session.
    tui.term.pasteAndSubmit("/login deepseek/deepseek-locked");
    await vi.waitFor(() =>
      expect(tui.term.plainNormalized()).toContain(
        t.switchModelDone("model-default (prov-default)", "deepseek-locked (deepseek)"),
      ),
    );
    expect(calls).toEqual([
      { mode: "login", target: { provider: "deepseek", modelId: "deepseek-locked" } },
    ]);
    expect(session!.provider).toBe("deepseek");
    expect(session!.modelId).toBe("deepseek-locked");

    // Once configured, /model now lists deepseek-locked alongside Add or connect model.
    const markReadyPicker = tui.term.mark();
    tui.term.pasteAndSubmit("/model");
    await vi.waitFor(() =>
      expect(tui.term.outputSince(markReadyPicker)).toContain("deepseek-locked"),
    );
    expect(tui.term.outputSince(markReadyPicker)).toContain("Add or connect model");
    tui.term.send("\x1b");

    // Re-running /login on the already-active live model reports ready without posting /switch-model again.
    const switchPostsBefore = server.requests.filter((r) =>
      r.path.endsWith("/switch-model"),
    ).length;
    const markReauth = tui.term.mark();
    tui.term.pasteAndSubmit("/login deepseek/deepseek-locked");
    await vi.waitFor(() =>
      expect(tui.term.normalizedSince(markReauth)).toContain(
        "Model deepseek-locked (deepseek) is ready.",
      ),
    );
    expect(server.requests.filter((r) => r.path.endsWith("/switch-model")).length).toBe(
      switchPostsBefore,
    );

    tui.term.pasteAndSubmit("/exit");
    await tui.done;
  });

  it("supports /model provider/model (including gateway slashes), /logout reload, /default, and safe wizard error recovery", async () => {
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
    server.onTask = () => [taskBegin(), userText("ping"), assistantText("pong"), taskEnd()];

    let modeAction: "logout" | "default" | "login" | "throw" = "logout";
    const recorded: Array<{ mode: string; target?: { provider: string; modelId: string } }> = [];
    const modelSetup: ModelSetupRunner = async (opts) => {
      recorded.push({ mode: opts.mode, ...(opts.target ? { target: opts.target } : {}) });
      if (modeAction === "throw") {
        throw new Error("simulated wizard boom");
      }
      if (opts.mode === "logout") {
        // Removing key makes the default model unavailable.
        server.projectModels = [
          {
            provider: "prov-default",
            modelId: "model-default",
            effective: { apiKeySource: "none" },
            envKey: "PROV_DEFAULT_API_KEY",
            isDefault: true,
          },
          {
            provider: "openrouter",
            modelId: "anthropic/claude-opus-5",
            effective: { apiKeySource: "provider" },
          },
        ];
        return null;
      }
      if (opts.mode === "login" && opts.target) {
        server.projectModels = (server.projectModels ?? []).map((row) =>
          row.provider === opts.target!.provider && row.modelId === opts.target!.modelId
            ? { ...row, effective: { apiKeySource: "provider" } }
            : row,
        );
        return opts.target;
      }
      server.defaultModel = opts.target ?? {
        provider: "openrouter",
        modelId: "anthropic/claude-opus-5",
      };
      return server.defaultModel;
    };

    const tui = launchTui({}, { modelSetup });
    await waitForComposerReady(tui.term);

    // /logout returns null, reloads models, and surfaces unavailable setup warning with env key.
    const markLogout = tui.term.mark();
    tui.term.pasteAndSubmit("/logout");
    await vi.waitFor(() =>
      expect(tui.term.normalizedSince(markLogout)).toContain("PROV_DEFAULT_API_KEY"),
    );
    expect(tui.term.normalizedSince(markLogout)).not.toContain("penguin config");

    // /default with provider/model target updates default and activates pending cleanly.
    modeAction = "default";
    const markDefault = tui.term.mark();
    tui.term.pasteAndSubmit("/default openrouter/anthropic/claude-opus-5");
    await vi.waitFor(() =>
      expect(tui.term.normalizedSince(markDefault)).toContain(
        t.switchModelHeld("anthropic/claude-opus-5 (openrouter)"),
      ),
    );

    // Malformed /model, /login, /default report usage errors without crashing.
    const markUsage = tui.term.mark();
    tui.term.pasteAndSubmit("/model /bad");
    tui.term.pasteAndSubmit("/model trailing/");
    tui.term.pasteAndSubmit("/login bad-arg");
    tui.term.pasteAndSubmit("/default bad-arg");
    await vi.waitFor(() =>
      expect(tui.term.normalizedSince(markUsage)).toContain("Usage: /default [provider/model_id]"),
    );
    expect(tui.term.normalizedSince(markUsage)).toContain("Usage: /login [provider/model_id]");

    // Unexpected error inside wizard is caught safely without crashing the TUI.
    modeAction = "throw";
    const markErr = tui.term.mark();
    tui.term.pasteAndSubmit("/login");
    await vi.waitFor(() =>
      expect(tui.term.normalizedSince(markErr)).toContain("simulated wizard boom"),
    );

    // Direct /model provider/model on a keyless model routes to targeted login, then activates on the live Session.
    tui.term.pasteAndSubmit("ping");
    await vi.waitFor(() => expect(server.sessions.size).toBe(1));
    await vi.waitFor(() => expect(tui.term.plainOutput()).toContain("pong"));
    const [session] = [...server.sessions.values()];
    expect(session!.provider).toBe("openrouter");
    expect(session!.modelId).toBe("anthropic/claude-opus-5");

    modeAction = "login";
    tui.term.pasteAndSubmit("/model prov-default/model-default");
    await vi.waitFor(() =>
      expect(tui.term.plainNormalized()).toContain(
        t.switchModelDone("anthropic/claude-opus-5 (openrouter)", "model-default (prov-default)"),
      ),
    );
    expect(session!.modelId).toBe("model-default");

    // Direct /model provider/model (with gateway slash) on a ready model switches directly without running setup.
    const markDirectSwitch = tui.term.mark();
    tui.term.pasteAndSubmit("/model openrouter/anthropic/claude-opus-5");
    await vi.waitFor(() =>
      expect(tui.term.normalizedSince(markDirectSwitch)).toContain(
        t.switchModelDone("model-default (prov-default)", "anthropic/claude-opus-5 (openrouter)"),
      ),
    );
    expect(session!.provider).toBe("openrouter");
    expect(session!.modelId).toBe("anthropic/claude-opus-5");

    expect(recorded).toEqual([
      { mode: "logout" },
      {
        mode: "default",
        target: { provider: "openrouter", modelId: "anthropic/claude-opus-5" },
      },
      { mode: "login" },
      {
        mode: "login",
        target: { provider: "prov-default", modelId: "model-default" },
      },
    ]);

    tui.term.pasteAndSubmit("/exit");
    await tui.done;
  });
});

describe("runTui management: guards, /settings, /session, /new, /hotkeys, and cycling", () => {
  it("guards busy turns, pending approvals, and stale wizard completion without losing drafts", async () => {
    server.hangTasks = true;
    const call = toolCall({
      name: "exec_command",
      arguments: '{"cmd":"echo guarded"}',
      toolCallId: "appr-guard",
    });
    server.onTask = () => [taskBegin(), userText("run task"), call];

    let setupCalls = 0;
    let wizardIsCurrent: (() => boolean) | undefined;
    let releaseWizard!: () => void;
    const wizardGate = new Promise<void>((res) => {
      releaseWizard = res;
    });
    const modelSetup: ModelSetupRunner = async (opts) => {
      setupCalls += 1;
      wizardIsCurrent = opts.isCurrent;
      await wizardGate;
      return { provider: "openai", modelId: "gpt-5" };
    };

    // 1. Busy guards on a running turn.
    const busyTui = launchTui({}, { modelSetup });
    await waitForComposerReady(busyTui.term);

    busyTui.term.pasteAndSubmit("run task");
    await vi.waitFor(() => expect(server.sessions.size).toBe(1));
    const [session] = [...server.sessions.values()];
    await vi.waitFor(() => expect(busyTui.term.plainOutput()).toContain("echo guarded"));

    const markBusy = busyTui.term.mark();
    busyTui.term.pasteAndSubmit("/login");
    busyTui.term.pasteAndSubmit("/logout");
    busyTui.term.pasteAndSubmit("/default");
    busyTui.term.pasteAndSubmit("/new");
    busyTui.term.send("\x10"); // Ctrl+P cycle-model while busy
    await vi.waitFor(() =>
      expect(busyTui.term.normalizedSince(markBusy)).toContain(
        "/new is unavailable while a run is in progress",
      ),
    );
    expect(busyTui.term.normalizedSince(markBusy)).toContain("/login is unavailable");
    expect(busyTui.term.normalizedSince(markBusy)).toContain("/logout is unavailable");
    expect(busyTui.term.normalizedSince(markBusy)).toContain("/default is unavailable");
    expect(busyTui.term.normalizedSince(markBusy)).toContain(t.switchModelBusy());
    expect(setupCalls).toBe(0);

    // 2. Approval arrives: draft preserved, overlays blocked, Ctrl+P / Shift+Tab ignored.
    busyTui.term.type("keep draft");
    const markAppr = busyTui.term.mark();
    server.emitServerEvent(session!.sessionId, { type: "approval_request", toolCall: call });
    await vi.waitFor(() =>
      expect(busyTui.term.outputSince(markAppr)).toContain("Run this command?"),
    );
    busyTui.term.send("\x0c"); // Ctrl+L
    busyTui.term.send("\x10"); // Ctrl+P
    busyTui.term.send("\x1b[Z"); // Shift+Tab
    busyTui.term.send("y");
    await vi.waitFor(() =>
      expect(
        server.requests.some(
          (r) => r.method === "POST" && r.path.endsWith("/approvals/appr-guard"),
        ),
      ).toBe(true),
    );
    expect(session!.patches).toEqual([]); // Shift+Tab did not patch thinking during approval

    busyTui.term.send("\x03");
    busyTui.term.pasteAndSubmit("/exit");
    await busyTui.done;

    // 3. Approval arriving while wizard is in flight invalidates isCurrent() so stale result is discarded.
    const raceSession = server.addSession({
      sessionId: "session-2026-12-14-10-00-00-11223344",
      status: "idle",
    });
    const staleTui = launchTui({ resume: raceSession.sessionId }, { modelSetup });
    await waitForComposerReady(staleTui.term);

    staleTui.term.pasteAndSubmit("/login");
    await vi.waitFor(() => expect(setupCalls).toBe(1));
    expect(wizardIsCurrent?.()).toBe(true);

    // Another surface starts a run and triggers approval mid-wizard.
    raceSession.status = "running";
    server.emitServerEvent(raceSession.sessionId, { type: "task_state", state: "running" });
    server.emit(raceSession.sessionId, taskBegin());
    server.emit(raceSession.sessionId, call);
    server.emitServerEvent(raceSession.sessionId, { type: "approval_request", toolCall: call });
    await vi.waitFor(() => expect(wizardIsCurrent?.()).toBe(false));

    // Resolve wizard after approval arrived: stale return must NOT trigger POST /switch-model.
    releaseWizard();
    for (let i = 0; i < 8; i += 1) await Promise.resolve();
    expect(server.requests.some((r) => r.path.endsWith("/switch-model"))).toBe(false);

    staleTui.term.send("y");
    staleTui.term.pasteAndSubmit("/exit");
    await staleTui.done;
  });

  it("opens Pi-like /settings to toggle tool/reasoning visibility and dispatch model, setup, default, logout, thinking, and sessions", async () => {
    const longOutput = Array.from({ length: 12 }, (_, i) => `tool-row-${i + 1}`).join("\n");
    server.onTask = () => [
      taskBegin(),
      userText("check status"),
      thinkingMessage("hidden reasoning trace"),
      toolCall({ name: "exec_command", arguments: '{"cmd":"pwd"}', toolCallId: "tc-s1" }),
      toolCallOutput({ toolCallId: "tc-s1", output: longOutput, status: "completed" }),
      assistantText("All good."),
      taskEnd(),
    ];

    const setupModes: string[] = [];
    const modelSetup: ModelSetupRunner = async (opts) => {
      setupModes.push(opts.mode);
      return null;
    };

    const tui = launchTui({ workspace: "/tmp/demo-ws" }, { modelSetup }, "en", 36);
    await waitForComposerReady(tui.term);

    tui.term.pasteAndSubmit("check status");
    await vi.waitFor(() => expect(tui.term.plainOutput()).toContain("All good."));
    expect(tui.term.plainOutput()).toContain("hidden reasoning trace");

    // /settings shows all management rows; selecting Tool output expands tool output.
    const markSettings = tui.term.mark();
    tui.term.pasteAndSubmit("/settings");
    await vi.waitFor(() => expect(tui.term.outputSince(markSettings)).toContain("Settings"));
    const settingsFrame = tui.term.outputSince(markSettings);
    expect(settingsFrame).toContain("Model");
    expect(settingsFrame).toContain("Model setup");
    expect(settingsFrame).toContain("Default model");
    expect(settingsFrame).toContain("Thinking level");
    expect(settingsFrame).toContain("Tool output");
    expect(settingsFrame).toContain("Reasoning visibility");
    expect(settingsFrame).toContain("shown");
    expect(settingsFrame).toContain("Sessions");

    const markTools = tui.term.mark();
    tui.term.type("Tool output");
    tui.term.send("\r");
    await vi.waitFor(() => expect(tui.term.outputSince(markTools)).toContain("tool-row-6"));

    // /settings -> Reasoning visibility toggles default-shown reasoning off, then back on.
    const markHideReason = tui.term.mark();
    tui.term.pasteAndSubmit("/settings");
    await vi.waitFor(() => expect(tui.term.outputSince(markHideReason)).toContain("Settings"));
    tui.term.type("Reasoning");
    tui.term.send("\r");
    await vi.waitFor(() =>
      expect(tui.term.outputSince(markHideReason)).toContain("Reasoning blocks are now hidden"),
    );

    const markShowReason = tui.term.mark();
    tui.term.pasteAndSubmit("/settings");
    await vi.waitFor(() => {
      const frame = tui.term.outputSince(markShowReason);
      expect(frame).toContain("Settings");
      expect(frame).toContain("hidden");
    });
    tui.term.type("Reasoning");
    tui.term.send("\r");
    await vi.waitFor(() => {
      const frame = tui.term.outputSince(markShowReason);
      expect(frame).toContain("Reasoning blocks are now shown");
      expect(frame).toContain("hidden reasoning trace");
    });

    // /settings -> Default model, Model setup, and Remove API key invoke each setup mode.
    for (const [query, expected] of [
      ["Default model", ["default"]],
      ["Model setup", ["default", "login"]],
      ["Remove API key", ["default", "login", "logout"]],
    ] as const) {
      const mark = tui.term.mark();
      tui.term.pasteAndSubmit("/settings");
      await vi.waitFor(() => expect(tui.term.outputSince(mark)).toContain("Settings"));
      tui.term.type(query);
      tui.term.send("\r");
      await vi.waitFor(() => expect(setupModes).toEqual(expected));
    }

    // /settings -> Thinking level opens the thinking picker and /settings -> Sessions opens resume picker.
    const markThinkOpt = tui.term.mark();
    tui.term.pasteAndSubmit("/settings");
    await vi.waitFor(() => expect(tui.term.outputSince(markThinkOpt)).toContain("Settings"));
    tui.term.type("Thinking level");
    tui.term.send("\r");
    await vi.waitFor(() =>
      expect(tui.term.outputSince(markThinkOpt)).toContain("Applied from the next"),
    );
    tui.term.send("\x1b");

    const markSessOpt = tui.term.mark();
    tui.term.pasteAndSubmit("/settings");
    await vi.waitFor(() => expect(tui.term.outputSince(markSessOpt)).toContain("Settings"));
    tui.term.type("Sessions");
    tui.term.send("\r");
    await vi.waitFor(() => expect(tui.term.outputSince(markSessOpt)).toContain("Resume Session"));
    tui.term.send("\x1b");

    tui.term.pasteAndSubmit("/exit");
    await tui.done;
  });

  it("shows /session details with workspace and usage, aliases /new and /hotkeys, and renders zh copy", async () => {
    server.onTask = () => [
      taskBegin(),
      userText("check usage"),
      assistantText("Usage recorded."),
      tokenUsage(
        { cache_read: 100, cache_write: 300, output: 100, total: 500 },
        { cache_read: 100, cache_write: 300, output: 100, total: 500 },
      ),
      taskEnd(),
    ];

    const tui = launchTui({ workspace: "/tmp/demo-ws" }, {}, "en");
    await waitForComposerReady(tui.term);

    // /session before first message shows lazy status and workspace.
    const markLazySession = tui.term.mark();
    tui.term.pasteAndSubmit("/session");
    await vi.waitFor(() =>
      expect(tui.term.normalizedSince(markLazySession)).toContain("Not started yet"),
    );
    expect(tui.term.normalizedSince(markLazySession)).toContain("/tmp/demo-ws");
    expect(tui.term.normalizedSince(markLazySession)).toContain("No token usage yet");

    // Run one turn, then /session reports live session id, workspace, usage tokens, and resume hint.
    tui.term.pasteAndSubmit("check usage");
    await vi.waitFor(() => expect(tui.term.plainOutput()).toContain("Usage recorded."));
    const [firstSession] = [...server.sessions.values()];

    const markLiveSession = tui.term.mark();
    tui.term.pasteAndSubmit("/session");
    await vi.waitFor(() =>
      expect(tui.term.normalizedSince(markLiveSession)).toContain(firstSession!.sessionId),
    );
    expect(tui.term.normalizedSince(markLiveSession)).toContain("/tmp/demo-ws");
    expect(tui.term.normalizedSince(markLiveSession)).toContain("500 total tokens");
    expect(tui.term.normalizedSince(markLiveSession)).toContain(
      `penguin tui --resume ${firstSession!.sessionId}`,
    );

    // /hotkeys opens the Help overlay just like /help.
    const markHotkeys = tui.term.mark();
    tui.term.pasteAndSubmit("/hotkeys");
    await vi.waitFor(() =>
      expect(tui.term.outputSince(markHotkeys)).toContain("Keyboard shortcuts"),
    );
    tui.term.send("\x1b");

    // /new aliases /clear and starts a fresh lazy conversation keeping the old one resumable.
    const markNew = tui.term.mark();
    tui.term.pasteAndSubmit("/new");
    await vi.waitFor(() => expect(tui.term.outputSince(markNew)).toContain(t.clearDone()));
    expect(tui.term.outputSince(markNew)).toContain(
      `penguin tui --resume ${firstSession!.sessionId}`,
    );

    tui.term.pasteAndSubmit("/exit");
    await tui.done;

    // Bilingual zh check for /settings and /session.
    const zhTui = launchTui({ workspace: "/tmp/zh-ws" }, {}, "zh");
    await waitForComposerReady(zhTui.term);

    const markZhSession = zhTui.term.mark();
    zhTui.term.pasteAndSubmit("/session");
    await vi.waitFor(() => expect(zhTui.term.outputSince(markZhSession)).toContain("当前会话详情"));
    expect(zhTui.term.outputSince(markZhSession)).toContain("/tmp/zh-ws");

    const markZhSettings = zhTui.term.mark();
    zhTui.term.pasteAndSubmit("/settings");
    await vi.waitFor(() =>
      expect(zhTui.term.outputSince(markZhSettings)).toContain("思考过程显示"),
    );
    expect(zhTui.term.outputSince(markZhSettings)).toContain("模型配置");
    zhTui.term.send("\x1b");

    zhTui.term.pasteAndSubmit("/exit");
    await zhTui.done;
  });

  it("omits context 0% in /session when only child subagent usage exists and shows context once main usage arrives", async () => {
    let turn = 0;
    server.onTask = (session) => {
      turn += 1;
      if (turn === 1) {
        return [
          sessionMeta({
            session_id: session.sessionId,
            provider: "openai",
            model_id: "gpt-5",
            model_context_window: 128_000,
            system_prompt: "",
            agent_state: "/tmp/state",
            workspace: "/tmp/demo-ws",
            source: "cli",
          }),
          taskBegin(),
          userText("run child"),
          withOrigin(
            tokenUsage(
              { cache_read: 0, cache_write: 400, output: 100, total: 500 },
              { cache_read: 0, cache_write: 400, output: 100, total: 500 },
            ),
            "sub-1",
          ),
          assistantText("Child only done."),
          taskEnd(),
        ];
      }
      return [
        taskBegin(),
        userText("run main"),
        tokenUsage(
          { cache_read: 32_000, cache_write: 32_000, output: 0, total: 64_000 },
          { cache_read: 32_000, cache_write: 32_000, output: 0, total: 64_000 },
        ),
        assistantText("Main done."),
        taskEnd(),
      ];
    };

    const tui = launchTui({ workspace: "/tmp/demo-ws" }, {}, "en");
    await waitForComposerReady(tui.term);

    tui.term.pasteAndSubmit("run child");
    await vi.waitFor(() => expect(tui.term.plainOutput()).toContain("Child only done."));

    const markChildOnly = tui.term.mark();
    tui.term.pasteAndSubmit("/session");
    await vi.waitFor(() =>
      expect(tui.term.normalizedSince(markChildOnly)).toContain("500 total tokens"),
    );
    const childOnlyOut = tui.term.normalizedSince(markChildOnly);
    expect(childOnlyOut).not.toContain("0%");
    expect(childOnlyOut).not.toContain("context 0/");

    tui.term.pasteAndSubmit("run main");
    await vi.waitFor(() => expect(tui.term.plainOutput()).toContain("Main done."));

    const markMain = tui.term.mark();
    tui.term.pasteAndSubmit("/session");
    await vi.waitFor(() =>
      expect(tui.term.normalizedSince(markMain)).toContain("context 64k/128k (50%)"),
    );

    tui.term.pasteAndSubmit("/exit");
    await tui.done;
  });

  it("cycles ready models with Ctrl+P / Shift+Ctrl+P skipping keyless models, and cycles thinking with Shift+Tab", async () => {
    server.defaultModel = { provider: "p1", modelId: "m1" };
    server.projectModels = [
      { provider: "p1", modelId: "m1", effective: { apiKeySource: "provider" }, isDefault: true },
      {
        provider: "p-locked",
        modelId: "m-locked",
        effective: { apiKeySource: "none" },
        envKey: "LOCKED_KEY",
      },
      { provider: "p2", modelId: "m2", effective: { apiKeySource: "provider" } },
      { provider: "p3", modelId: "m3", effective: { apiKeySource: "provider" } },
    ];
    server.onTask = () => [taskBegin(), userText("start"), assistantText("ok"), taskEnd()];

    const tui = launchTui();
    await waitForComposerReady(tui.term);

    // Ctrl+P forward: m1 -> m2 (skipping keyless m-locked).
    const markFwd = tui.term.mark();
    tui.term.send("\x10"); // Ctrl+P
    await vi.waitFor(() =>
      expect(tui.term.normalizedSince(markFwd)).toContain(t.switchModelHeld("m2 (p2)")),
    );
    expect(tui.term.normalizedSince(markFwd)).not.toContain("m-locked");

    // Shift+Ctrl+P backward (Kitty CSI u): m2 -> m1.
    const markBack = tui.term.mark();
    tui.term.send("\x1b[112;6u"); // Shift+Ctrl+P
    await vi.waitFor(() =>
      expect(tui.term.normalizedSince(markBack)).toContain(t.switchModelHeld("m1 (p1)")),
    );

    // Shift+Ctrl+P wraps backward: m1 -> m3.
    const markWrap = tui.term.mark();
    tui.term.send("\x1b[112;6u");
    await vi.waitFor(() =>
      expect(tui.term.normalizedSince(markWrap)).toContain(t.switchModelHeld("m3 (p3)")),
    );

    // Shift+Tab cycles thinking on pending session (generic six-level fallback): unset -> none -> low.
    const markThink1 = tui.term.mark();
    tui.term.send("\x1b[Z"); // Shift+Tab
    await vi.waitFor(() =>
      expect(tui.term.normalizedSince(markThink1)).toContain(t.thinkingHeld("none")),
    );
    const markThink2 = tui.term.mark();
    tui.term.send("\x1b[Z");
    await vi.waitFor(() =>
      expect(tui.term.normalizedSince(markThink2)).toContain(t.thinkingHeld("low")),
    );

    // Open Help overlay: Ctrl+P and Shift+Tab must not cycle while overlay is open.
    const markHelp = tui.term.mark();
    tui.term.send("\x1bOP"); // F1
    await vi.waitFor(() => expect(tui.term.outputSince(markHelp)).toContain("Keyboard shortcuts"));
    tui.term.send("\x10");
    tui.term.send("\x1b[Z");
    tui.term.send("\x1b"); // close Help

    // Start live Session (inherits m3 + low), then Ctrl+P switches live Session to m1 and Shift+Tab pins medium.
    tui.term.pasteAndSubmit("start");
    await vi.waitFor(() => expect(server.sessions.size).toBe(1));
    await vi.waitFor(() => expect(tui.term.plainOutput()).toContain("ok"));
    const [session] = [...server.sessions.values()];
    expect(session!.modelId).toBe("m3");
    expect(session!.thinkingLevel).toBe("low");

    const markLiveModel = tui.term.mark();
    tui.term.send("\x10"); // wraps m3 -> m1 via POST /switch-model
    await vi.waitFor(() =>
      expect(tui.term.normalizedSince(markLiveModel)).toContain(
        t.switchModelDone("m3 (p3)", "m1 (p1)"),
      ),
    );
    expect(session!.modelId).toBe("m1");

    const markLiveThink = tui.term.mark();
    tui.term.send("\x1b[Z"); // low -> medium via PATCH
    await vi.waitFor(() =>
      expect(tui.term.normalizedSince(markLiveThink)).toContain(t.thinkingSet("medium")),
    );
    expect(session!.thinkingLevel).toBe("medium");

    // Edge cases: only 1 ready model -> muted notice; 0 ready models -> warning notice.
    server.projectModels = [
      { provider: "p1", modelId: "m1", effective: { apiKeySource: "provider" }, isDefault: true },
    ];
    const markSingle = tui.term.mark();
    tui.term.send("\x10");
    await vi.waitFor(() =>
      expect(tui.term.normalizedSince(markSingle)).toContain(
        "Only one ready model is configured: m1 (p1).",
      ),
    );

    server.projectModels = [];
    const markEmpty = tui.term.mark();
    tui.term.send("\x10");
    await vi.waitFor(() =>
      expect(tui.term.normalizedSince(markEmpty)).toContain("No ready models are configured"),
    );

    tui.term.pasteAndSubmit("/exit");
    await tui.done;
  });
});
