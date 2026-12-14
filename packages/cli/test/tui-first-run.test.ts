/**
 * First-run and model-readiness UX behavior for the PenguinHarness main-screen TUI.
 *
 * Scenarios:
 * - Given an empty Project with no configured models on an 80x24 English or 60x18 Chinese
 *   terminal, when `runTui` starts, then the welcome screen renders a text-only brand/version
 *   header (no pixel-art logo or frame), a single concise `/login` hint (no `penguin config` CLI
 *   wall, no repeated warning heading, no duplicated `/login` or workspace directory), all
 *   discoverable shortcuts (`/login`, `/model`, `Ctrl+L`, `/settings`, `/resume`, `F1`) in at
 *   most two compact rows, and a concise footer `/login` hint with zero
 *   `"none (the Project has no default model)"`.
 * - Given a Project with no default model and only non-chat tool models (`chatEligible: false`)
 *   keyed, when `runTui` starts, then it still guides the user to `/login` rather than offering
 *   the non-chat model as ready.
 * - Given a Project with at least one ready chat-eligible model but no Project default on 80x24
 *   English and 60x18 Chinese terminals, when `runTui` starts, then welcome and footer guide the
 *   user to `/model` (`Ctrl+L`) to choose and `/default` to set the Project default without
 *   implying that API keys are missing; when a model becomes ready later without setting a
 *   default, `createScreenSync` updates the banner in place.
 * - Given an unavailable default model (missing key, with or without `envKey`) or an
 *   unconfigured explicit model on local and remote servers, when `runTui` starts, then remote
 *   warnings and specific `envKey` fallbacks stay concise (zero `penguin config` directives)
 *   and unavailable hints adapt to whether another ready chat model exists.
 * - Given a ready model and an active conversation turn, when the first user message starts,
 *   then the welcome screen shrinks to the compact one-line header (preserving remote tags and
 *   `/model` vs `/login` compact setup cues); narrow widths and `NO_COLOR=1` stay strictly
 *   within terminal columns and emit zero ANSI escape sequences.
 */
import { stripTerminalSequences, visibleWidth, type Terminal } from "@earendil-works/pi-tui";
import { assistantText, taskBegin, taskEnd, userText } from "@prismshadow/penguin-core";
import { getMessages, type ModelsResponse } from "@prismshadow/penguin-server/cli";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { bootstrapInteractiveSession } from "../src/interactive/bootstrap.js";
import { InteractiveSession } from "../src/interactive/session.js";
import type { InteractiveLaunchOptions } from "../src/interactive/types.js";
import { Transcript } from "../src/transcript/index.js";
import { runTui, type TuiRuntimeOptions } from "../src/tui/app.js";
import {
  buildFooterState,
  buildSessionBanner,
  createScreenSync,
  hasReadyChatModel,
} from "../src/tui/chrome.js";
import { getTuiCopy } from "../src/tui/copy.js";
import { getScreenCopy } from "../src/tui/screen/copy.js";
import { createTuiScreen, type PenguinTuiScreen } from "../src/tui/screen/index.js";
import { createScreenTheme } from "../src/tui/screen/theme.js";
import { renderCompactBanner, renderWelcomeBanner } from "../src/tui/screen/welcome.js";
import { FakeServer } from "./fake-server.js";

const ANSI_SGR_RE = /\x1b\[[0-9;]*m/;
const LOGO_OR_FRAME_RE = /[▄▀█▌▐▾┌┐└┘]/;

class FakeTerminal implements Terminal {
  columns: number;
  rows: number;
  kittyProtocolActive = false;
  started = false;
  writes: string[] = [];
  private onInput?: (data: string) => void;
  private onResize?: () => void;

  constructor(columns = 80, rows = 24) {
    this.columns = columns;
    this.rows = rows;
  }

  start(onInput: (data: string) => void, onResize?: () => void): void {
    this.started = true;
    this.onInput = onInput;
    this.onResize = onResize;
  }

  stop(): void {
    this.started = false;
    this.onInput = undefined;
    this.onResize = undefined;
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

  resize(columns: number, rows = this.rows): void {
    this.columns = columns;
    this.rows = rows;
    this.onResize?.();
  }

  pasteAndSubmit(text: string): void {
    this.send(`\x1b[200~${text}\x1b[201~`);
    this.send("\r");
  }

  renderedFrameLines(): string[] {
    const raw = this.writes.join("");
    const startMarker = "\x1b[?2026h";
    const endMarker = "\x1b[?2026l";
    const startIdx = raw.lastIndexOf(startMarker);
    const endIdx = startIdx === -1 ? -1 : raw.indexOf(endMarker, startIdx + startMarker.length);
    const framePayload =
      startIdx !== -1 && endIdx !== -1 ? raw.slice(startIdx + startMarker.length, endIdx) : raw;
    return stripTerminalSequences(framePayload).split("\r\n");
  }

  rawLatestFrame(): string {
    const raw = this.writes.join("");
    const startMarker = "\x1b[?2026h";
    const endMarker = "\x1b[?2026l";
    const startIdx = raw.lastIndexOf(startMarker);
    const endIdx = startIdx === -1 ? -1 : raw.indexOf(endMarker, startIdx + startMarker.length);
    return startIdx !== -1 && endIdx !== -1
      ? raw.slice(startIdx + startMarker.length, endIdx)
      : raw;
  }
}

function launchTui(
  opts: {
    columns?: number;
    rows?: number;
    lang?: "en" | "zh";
    color?: boolean;
    launch?: Partial<InteractiveLaunchOptions>;
    runtime?: Omit<TuiRuntimeOptions, "terminal" | "out">;
  } = {},
) {
  const term = new FakeTerminal(opts.columns ?? 80, opts.rows ?? 24);
  const done = runTui(
    {
      approvalMode: "allow-all",
      verbose: false,
      workspace: "/Users/dev/penguin-harness-wt/tui",
      ...opts.launch,
    },
    getMessages(opts.lang ?? "en"),
    {
      terminal: term,
      out: { write: () => true },
      color: opts.color ?? false,
      spinnerIntervalMs: 0,
      processHooks: false,
      ...opts.runtime,
    },
  );
  return { term, done };
}

function occurrences(haystack: string, needle: string): number {
  return haystack.split(needle).length - 1;
}

function splitComposerFrame(lines: readonly string[]): { welcomeTop: string; footer: string } {
  let promptIdx = -1;
  for (let i = lines.length - 1; i >= 0; i -= 1) {
    if (lines[i]!.startsWith("› ")) {
      promptIdx = i;
      break;
    }
  }
  expect(promptIdx).toBeGreaterThan(0);
  return {
    welcomeTop: lines.slice(0, promptIdx - 1).join("\n"),
    footer: lines.slice(promptIdx + 2).join("\n"),
  };
}

let server: FakeServer;
let uninstall: () => void;
const activeScreens: PenguinTuiScreen[] = [];

beforeEach(() => {
  server = new FakeServer();
  uninstall = server.install();
});

afterEach(async () => {
  while (activeScreens.length > 0) {
    await activeScreens.pop()!.dispose();
  }
  uninstall();
  vi.restoreAllMocks();
});

describe("TUI first-run and model readiness UX", () => {
  it("renders a clean uncluttered 80x24 English and 60x18 Chinese first-run screen without CLI config walls or duplicated setup/workspace", async () => {
    server.defaultModel = null;
    server.projectModels = [];

    // 80x24 English first run
    const en = launchTui({ columns: 80, rows: 24, lang: "en", color: true });
    await vi.waitFor(() => expect(en.term.started).toBe(true));

    const enLines = en.term.renderedFrameLines();
    const enText = enLines.join("\n");
    const { welcomeTop: enWelcomeTop, footer: enFooter } = splitComposerFrame(enLines);

    expect(enLines).toHaveLength(24);
    for (const line of enLines) {
      expect(visibleWidth(line)).toBeLessThanOrEqual(80);
    }
    expect(enWelcomeTop).toContain("Penguin");
    expect(enWelcomeTop).not.toMatch(LOGO_OR_FRAME_RE);
    for (const token of ["/login", "/model", "Ctrl+L", "/settings", "/resume", "F1"]) {
      expect(enWelcomeTop).toContain(token);
    }
    // Single /login prompt in welcome (not duplicated into the guide), no duplicate workspace in welcome.
    expect(occurrences(enWelcomeTop, "/login")).toBe(1);
    expect(enWelcomeTop).not.toContain("penguin-harness-wt");
    expect(enWelcomeTop).not.toContain("Model setup required");
    expect(enWelcomeTop).not.toContain("·");
    expect(enText).not.toContain("penguin config");
    expect(enText).not.toContain("none (the Project has no default model)");
    // Footer carries concise /login hint and workspace directory once.
    expect(enFooter).toContain("/login");
    expect(enFooter).toContain("penguin-harness-wt/tui");
    expect(enFooter).not.toContain("none (the Project");
    // Setup cue uses yellow bold + cyan bold in color mode.
    const enRaw = en.term.rawLatestFrame();
    expect(enRaw).toContain("\x1b[1;33m");
    expect(enRaw).toContain("\x1b[1;36m/login\x1b[0m");

    en.term.pasteAndSubmit("/exit");
    await en.done;

    // 60x18 Chinese first run
    const zh = launchTui({ columns: 60, rows: 18, lang: "zh", color: false });
    await vi.waitFor(() => expect(zh.term.started).toBe(true));

    const zhLines = zh.term.renderedFrameLines();
    const zhText = zhLines.join("\n");
    const { welcomeTop: zhWelcomeTop, footer: zhFooter } = splitComposerFrame(zhLines);

    expect(zhLines).toHaveLength(18);
    for (const line of zhLines) {
      expect(visibleWidth(line)).toBeLessThanOrEqual(60);
    }
    expect(zhWelcomeTop).toContain("Penguin");
    expect(zhWelcomeTop).not.toMatch(LOGO_OR_FRAME_RE);
    for (const token of ["/login", "/model", "Ctrl+L", "/settings", "/resume", "F1"]) {
      expect(zhWelcomeTop).toContain(token);
    }
    expect(occurrences(zhWelcomeTop, "/login")).toBe(1);
    expect(zhWelcomeTop).not.toContain("penguin-harness-wt");
    expect(zhWelcomeTop).not.toContain("需要配置模型");
    expect(zhWelcomeTop).not.toContain("·");
    expect(zhText).not.toContain("penguin config");
    expect(zhText).not.toContain("Project 没有默认模型");
    expect(zhFooter).toContain("/login");
    expect(zhFooter).not.toContain("Project 没有默认模型");

    zh.term.pasteAndSubmit("/exit");
    await zh.done;
  });

  it("ignores keyed non-chat tool models (chatEligible: false) when checking ready chat models", async () => {
    server.defaultModel = null;
    server.projectModels = [
      {
        provider: "openai",
        modelId: "whisper-1",
        chatEligible: false,
        credential: { apiKeyMasked: "sk-…1234" },
        effective: { apiKeySource: "model", apiKeyMasked: "sk-…1234" },
      },
    ];

    const tui = launchTui({ columns: 80, rows: 24, lang: "en" });
    await vi.waitFor(() => expect(tui.term.started).toBe(true));

    const lines = tui.term.renderedFrameLines();
    const { welcomeTop, footer } = splitComposerFrame(lines);

    expect(welcomeTop).toContain("/login");
    expect(welcomeTop).not.toContain("/default");
    expect(footer).toContain("/login");

    tui.term.pasteAndSubmit("/exit");
    await tui.done;
  });

  it("guides to /model (Ctrl+L) and /default without implying missing keys when a ready chat model exists without a default, and re-syncs when readiness changes", async () => {
    server.defaultModel = null;
    server.projectModels = [
      {
        provider: "anthropic",
        modelId: "claude-opus-4",
        credential: { apiKeyMasked: "sk-ant-…9999" },
        effective: { apiKeySource: "model", apiKeyMasked: "sk-ant-…9999" },
      },
    ];

    // 80x24 English
    const en = launchTui({ columns: 80, rows: 24, lang: "en" });
    await vi.waitFor(() => expect(en.term.started).toBe(true));

    const enLines = en.term.renderedFrameLines();
    const { welcomeTop: enWelcomeTop, footer: enFooter } = splitComposerFrame(enLines);

    expect(enLines).toHaveLength(24);
    for (const line of enLines) expect(visibleWidth(line)).toBeLessThanOrEqual(80);
    expect(enWelcomeTop).toContain("No default model");
    expect(enWelcomeTop).toContain("/model");
    expect(enWelcomeTop).toContain("Ctrl+L");
    expect(enWelcomeTop).toContain("/default");
    for (const token of ["/login", "/settings", "/resume", "F1"]) {
      expect(enWelcomeTop).toContain(token);
    }
    expect(enWelcomeTop.toLowerCase()).not.toContain("api key");
    expect(enWelcomeTop).not.toContain("penguin config");
    expect(enFooter).toContain("/model");
    expect(enFooter).not.toContain("/login");
    expect(enFooter).not.toContain("none (the Project");

    en.term.pasteAndSubmit("/exit");
    await en.done;

    // 60x18 Chinese
    const zh = launchTui({ columns: 60, rows: 18, lang: "zh" });
    await vi.waitFor(() => expect(zh.term.started).toBe(true));

    const zhLines = zh.term.renderedFrameLines();
    const { welcomeTop: zhWelcomeTop, footer: zhFooter } = splitComposerFrame(zhLines);

    expect(zhLines).toHaveLength(18);
    for (const line of zhLines) expect(visibleWidth(line)).toBeLessThanOrEqual(60);
    expect(zhWelcomeTop).toContain("未设置默认模型");
    expect(zhWelcomeTop).toContain("/model");
    expect(zhWelcomeTop).toContain("Ctrl+L");
    expect(zhWelcomeTop).toContain("/default");
    for (const token of ["/login", "/settings", "/resume", "F1"]) {
      expect(zhWelcomeTop).toContain(token);
    }
    expect(zhWelcomeTop).not.toContain("API Key");
    expect(zhFooter).toContain("/model");
    expect(zhFooter).not.toContain("/login");

    zh.term.pasteAndSubmit("/exit");
    await zh.done;

    // `createScreenSync` detects `hasReadyModels` flipping from false -> true even while `setup` stays "missing".
    const boot = await bootstrapInteractiveSession(
      { approvalMode: "allow-all", verbose: false },
      getMessages("en"),
    );
    expect(boot.ok).toBe(true);
    if (!boot.ok) return;
    const session = new InteractiveSession(boot.bootstrap, getMessages("en"), {
      renderer: () => ({ handle() {} }),
      approvalPrompt: async () => "allow",
    });
    const transcript = new Transcript();
    let cachedModels: ModelsResponse | undefined = { providers: {}, models: [] };
    const updates: Array<Parameters<PenguinTuiScreen["update"]>[0]> = [];
    const stubScreen = {
      update: (patch: Parameters<PenguinTuiScreen["update"]>[0]) => updates.push(patch),
      setCommands: () => {},
    } as unknown as PenguinTuiScreen;

    const sync = createScreenSync({
      version: "0.2.22",
      t: getMessages("en"),
      copy: getTuiCopy("en"),
      getScreen: () => stubScreen,
      getSession: () => session,
      getTranscript: () => transcript,
      getLocalNotices: () => [],
      getCachedModels: () => cachedModels,
      getPluginModes: () => [],
      getActivityOverride: () => null,
      isRemote: () => false,
      isLeaving: () => false,
    });
    const initial = sync.buildInitialState({ toolsExpanded: false });
    expect(initial.banner?.setup).toBe("missing");
    expect(initial.banner?.hasReadyModels).toBe(false);
    expect(initial.footer?.model).toContain("/login");

    cachedModels = {
      providers: {},
      models: [
        {
          provider: "anthropic",
          modelId: "claude-opus-4",
          credential: { apiKeyMasked: "sk-…1234" },
          effective: {
            baseUrlSource: "none",
            clientTypeSource: "none",
            apiKeySource: "model",
            apiKeyMasked: "sk-…1234",
          },
          isDefault: false,
        },
      ],
    };
    sync.sync();
    expect(updates).toHaveLength(1);
    expect(updates[0]!.banner?.setup).toBe("missing");
    expect(updates[0]!.banner?.hasReadyModels).toBe(true);
    expect(updates[0]!.footer?.model).toContain("/model");
    expect(hasReadyChatModel(undefined)).toBe(false);
  });

  it("keeps unavailable envKey notices and remote warnings concise without CLI config directives", async () => {
    // Unavailable default with envKey (local) + no other ready models.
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

    const local = launchTui({ columns: 80, rows: 24, lang: "en" });
    await vi.waitFor(() => expect(local.term.started).toBe(true));
    const localText = local.term.renderedFrameLines().join("\n");
    expect(localText).toContain("deepseek-chat (deepseek)");
    expect(localText).toContain("DEEPSEEK_API_KEY");
    expect(localText).toContain("/login");
    expect(localText).toContain("/model");
    expect(localText).not.toContain("penguin config");
    expect(localText).not.toContain("Current model is unavailable");
    local.term.pasteAndSubmit("/exit");
    await local.done;

    // Direct chrome checks for remote envKey, no-envKey unavailable, and not_configured explicit models.
    const boot = await bootstrapInteractiveSession(
      {
        approvalMode: "allow-all",
        verbose: false,
        provider: "custom",
        modelId: "missing-model",
        thinking: "high",
      },
      getMessages("zh"),
    );
    expect(boot.ok).toBe(true);
    if (!boot.ok) return;
    const remoteBoot = {
      ...boot.bootstrap,
      client: Object.assign(
        Object.create(Object.getPrototypeOf(boot.bootstrap.client)),
        boot.bootstrap.client,
        {
          conn: {
            ...boot.bootstrap.client.conn,
            loopback: false,
            baseUrl: "https://remote.example",
          },
        },
      ),
      banner: { ...boot.bootstrap.banner, connectionLabel: "https://remote.example" },
    };
    const session = new InteractiveSession(remoteBoot, getMessages("zh"), {
      renderer: () => ({ handle() {} }),
      approvalPrompt: async () => "allow",
    });

    const remoteMissingModels: ModelsResponse = {
      providers: {},
      models: [
        {
          provider: "deepseek",
          modelId: "deepseek-chat",
          effective: { baseUrlSource: "none", clientTypeSource: "none", apiKeySource: "none" },
          envKey: "DEEPSEEK_API_KEY",
          isDefault: true,
        },
      ],
      defaultModel: { provider: "deepseek", modelId: "deepseek-chat" },
    };
    const notConfiguredBanner = buildSessionBanner({
      session,
      cachedModels: remoteMissingModels,
      version: "0.2.22",
      remote: true,
      t: getMessages("zh"),
    });
    expect(notConfiguredBanner.setup).toBe("missing");
    expect(notConfiguredBanner.notices?.[0]?.text).toContain("https://remote.example");
    expect(notConfiguredBanner.notices?.[0]?.text).not.toContain("penguin config");

    // Switch pending back to default (keyless with envKey) on remote server -> concise remote envKey notice.
    session.pending!.provider = undefined;
    session.pending!.modelId = undefined;
    const remoteNoKeyBanner = buildSessionBanner({
      session,
      cachedModels: remoteMissingModels,
      version: "0.2.22",
      remote: true,
      t: getMessages("zh"),
    });
    expect(remoteNoKeyBanner.setup).toBe("unavailable");
    expect(remoteNoKeyBanner.notices?.[0]?.text).toContain("DEEPSEEK_API_KEY");
    expect(remoteNoKeyBanner.notices?.[0]?.text).toContain("https://remote.example");
    expect(remoteNoKeyBanner.notices?.[0]?.text).not.toContain("penguin config");

    // Keyless without envKey emits no redundant notice line.
    const noEnvModels: ModelsResponse = {
      providers: {},
      models: [
        {
          provider: "custom",
          modelId: "private-llm",
          effective: { baseUrlSource: "model", clientTypeSource: "none", apiKeySource: "none" },
          isDefault: true,
        },
      ],
      defaultModel: { provider: "custom", modelId: "private-llm" },
    };
    const noEnvBanner = buildSessionBanner({
      session,
      cachedModels: noEnvModels,
      version: "0.2.22",
      remote: true,
      t: getMessages("en"),
    });
    expect(noEnvBanner.setup).toBe("unavailable");
    expect(noEnvBanner.notices).toBeUndefined();

    // Footer omits thinkingLevel when no model is selected so "/login to connect (high)" never renders.
    const emptyModels: ModelsResponse = { providers: {}, models: [] };
    const noModelFooter = buildFooterState({
      session,
      transcript: new Transcript(),
      state: new Transcript().snapshot(),
      cachedModels: emptyModels,
      t: getMessages("en"),
      pluginModes: [],
      remote: true,
      copy: getTuiCopy("en"),
    });
    expect(noModelFooter.model).toBe("/login to connect");
    expect(noModelFooter.thinkingLevel).toBeUndefined();
  });

  it("preserves compact one-line header after a conversation starts, keeps NO_COLOR ANSI-free, and fits narrow viewports", async () => {
    server.onTask = (_s, body) => [
      taskBegin(),
      userText((body.input as Array<{ text: string }>)[0]!.text),
      assistantText("All set."),
      taskEnd(),
    ];

    const tui = launchTui({ columns: 80, rows: 24, lang: "en", color: false });
    await vi.waitFor(() => expect(tui.term.started).toBe(true));

    // Before first message: clean text-only welcome with ready model and shortcuts (no pixel art).
    const beforeLines = tui.term.renderedFrameLines();
    const beforeText = beforeLines.join("\n");
    expect(beforeText).toContain("Penguin");
    expect(beforeText).toContain("model-default (prov-default)");
    expect(beforeText).toContain("/resume sessions");
    expect(beforeText).not.toMatch(LOGO_OR_FRAME_RE);

    // After task: compact one-line header preserved (row 0 stays "Penguin ..." in place; resize forces full redraw).
    tui.term.pasteAndSubmit("hello");
    await vi.waitFor(() => expect(tui.term.renderedFrameLines().join("\n")).toContain("All set."));
    tui.term.resize(79);
    await vi.waitFor(() => expect(tui.term.renderedFrameLines()).toHaveLength(24));
    const afterLines = tui.term.renderedFrameLines();
    expect(afterLines[0]).toContain("Penguin");
    expect(afterLines[1]).toBe("");
    expect(afterLines.join("\n")).not.toMatch(LOGO_OR_FRAME_RE);
    expect(afterLines.join("\n")).not.toContain("/resume sessions");

    tui.term.pasteAndSubmit("/exit");
    await tui.done;

    // Compact setup tag respects ready-without-default vs missing-key states.
    const noColorTheme = createScreenTheme(false);
    const enCopy = getScreenCopy("en");
    const zhCopy = getScreenCopy("zh");
    expect(
      renderCompactBanner(
        { version: "0.2.22", agent: "default", setup: "missing", hasReadyModels: true },
        80,
        noColorTheme,
        enCopy,
      )[0],
    ).toContain("/model to choose");
    expect(
      renderCompactBanner(
        { version: "0.2.22", agent: "default", setup: "missing", hasReadyModels: true },
        80,
        noColorTheme,
        zhCopy,
      )[0],
    ).toContain("/model 选择模型");

    // NO_COLOR screen + narrow width stress across welcome states (including remote + custom Agent).
    const screen = createTuiScreen({
      terminal: new FakeTerminal(60, 18),
      env: { NO_COLOR: "1" },
      locale: "zh",
      initialState: {
        banner: {
          version: "0.2.22",
          agent: "代码助手",
          remote: true,
          connection: "https://remote.example",
          setup: "missing",
          hasReadyModels: true,
        },
      },
    });
    activeScreens.push(screen);
    screen.start();
    const noColorLines = screen.getRenderedLines(60);
    expect(noColorLines).toHaveLength(18);
    for (const line of noColorLines) {
      expect(line).not.toMatch(ANSI_SGR_RE);
      expect(visibleWidth(line)).toBeLessThanOrEqual(60);
    }
    const noColorPlain = noColorLines.join("\n");
    expect(noColorPlain).toContain("远程");
    expect(noColorPlain).toContain("https://remote.example");
    expect(noColorPlain).toContain("代码助手");

    for (const width of [46, 36, 24, 16]) {
      for (const banner of [
        { version: "0.2.22", agent: "default", setup: "missing" as const, hasReadyModels: false },
        {
          version: "0.2.22",
          agent: "default",
          model: "custom-x (custom)",
          setup: "missing" as const,
          hasReadyModels: true,
          remote: true,
          connection: "https://remote.example",
        },
        {
          version: "0.2.22",
          agent: "default",
          model: "deepseek-chat (deepseek)",
          setup: "unavailable" as const,
          hasReadyModels: true,
        },
      ]) {
        const rendered = renderWelcomeBanner(banner, width, noColorTheme, enCopy);
        for (const line of rendered) {
          expect(line).not.toMatch(ANSI_SGR_RE);
          expect(visibleWidth(line)).toBeLessThanOrEqual(width);
        }
      }
    }
  });
});
