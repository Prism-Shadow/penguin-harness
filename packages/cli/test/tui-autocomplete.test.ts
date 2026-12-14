/**
 * Penguin TUI slash and workspace autocomplete behavior.
 *
 * Scenarios:
 * - Given a mixed command catalog with aliases and plugin modes, when bare `/` is typed,
 *   `/login`, `/model`, `/settings`, `/resume`, and `/hotkeys` appear first in that exact order
 *   where present, and every remaining command stays accessible afterward in its original order.
 * - Given a catalog missing some or all priority commands (or containing malformed/ANSI names),
 *   when bare `/` is typed, absent priority commands are never fabricated, empty names are ignored,
 *   and present commands keep their relative priority and stable order.
 * - Given commands with `argumentHint` and `description`, when suggestions are returned and
 *   rendered in the screen menu, each row shows a short `/name` label (never argument syntax when a
 *   description is present) followed by an aligned plain description column, falling back to
 *   `argumentHint` only when no description is provided.
 * - Given `/model` alongside `/scoped-models`, `/models`, and `/switch-model`, when the user types
 *   `/model` (or `/MODEL` / `/mod`), exact name matches rank ahead of prefix matches, which rank
 *   ahead of fuzzy name matches and description matches; confirming `/model` with Enter or Tab
 *   never expands to `/scoped-models`.
 * - Given fuzzy queries against command names or descriptions, matching commands are easy to find,
 *   while path-like (`//`, `/tmp/model`), whitespace-only (`/\t`, `/ `), or unknown queries return
 *   no slash suggestions.
 * - Given commands with aliases, plugin modes, and argument completers, argument completion and
 *   `@` workspace completion (local temp dir, remote isolation, custom provider, quoted paths)
 *   continue to work intact.
 */
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { stripTerminalSequences, type Terminal } from "@earendil-works/pi-tui";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PenguinAutocompleteProvider } from "../src/tui/screen/autocomplete.js";
import {
  createTuiScreen,
  type PenguinTuiScreen,
  type ScreenIntent,
  type ScreenSlashCommand,
} from "../src/tui/screen/index.js";

class FakeTerminal implements Terminal {
  columns: number;
  rows: number;
  kittyProtocolActive = false;
  writes: string[] = [];
  private onInput?: (data: string) => void;
  private onResize?: () => void;

  constructor(columns = 90, rows = 28) {
    this.columns = columns;
    this.rows = rows;
  }

  start(onInput: (data: string) => void, onResize: () => void): void {
    this.onInput = onInput;
    this.onResize = onResize;
  }

  stop(): void {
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

  type(text: string): void {
    for (const ch of text) {
      this.send(ch);
    }
  }

  resize(columns: number, rows: number): void {
    this.columns = columns;
    this.rows = rows;
    this.onResize?.();
  }
}

async function flushMicrotasks(): Promise<void> {
  for (let i = 0; i < 10; i += 1) {
    await Promise.resolve();
  }
}

const activeScreens: PenguinTuiScreen[] = [];
const tempDirs: string[] = [];

function trackScreen(screen: PenguinTuiScreen): PenguinTuiScreen {
  activeScreens.push(screen);
  return screen;
}

afterEach(async () => {
  while (activeScreens.length > 0) {
    await activeScreens.pop()!.dispose();
  }
  while (tempDirs.length > 0) {
    await rm(tempDirs.pop()!, { recursive: true, force: true });
  }
});

const signal = new AbortController().signal;

describe("TUI autocomplete", () => {
  it("orders bare `/` with /login /model /settings /resume /hotkeys first and keeps all other commands accessible in stable order", async () => {
    const extraPlugins: ScreenSlashCommand[] = Array.from({ length: 28 }, (_, idx) => ({
      name: `plugin-${idx + 1}`,
      description: `Run plugin mode ${idx + 1}`,
    }));

    const commands: ScreenSlashCommand[] = [
      { name: "compact", description: "Compact the current context" },
      { name: "hotkeys", description: "Show keyboard shortcuts" },
      { name: "quit", description: "Leave TUI" },
      { name: "resume", description: "Resume another Session", argumentHint: "[session_id]" },
      { name: "exit", description: "Leave TUI" },
      {
        name: "model",
        description: "Pick or switch the model",
        argumentHint: "[provider/model_id]",
      },
      { name: "settings", description: "Open settings" },
      { name: "new", description: "Start a fresh conversation" },
      { name: "clear", description: "Start a fresh conversation" },
      { name: "login", description: "Sign in or configure provider", argumentHint: "[provider]" },
      { name: "help", description: "Show keyboard shortcuts" },
      ...extraPlugins,
    ];

    const provider = new PenguinAutocompleteProvider({ commands });
    const suggestions = await provider.getSuggestions(["/"], 0, 1, { signal });

    expect(suggestions).not.toBeNull();
    expect(suggestions!.prefix).toBe("/");
    const values = suggestions!.items.map((item) => item.value);
    expect(values.slice(0, 5)).toEqual(["login", "model", "settings", "resume", "hotkeys"]);
    expect(values.slice(5)).toEqual([
      "compact",
      "quit",
      "exit",
      "new",
      "clear",
      "help",
      ...extraPlugins.map((p) => p.name),
    ]);
    // More than 30 registered commands stay reachable when scrolling bare `/`.
    expect(values).toHaveLength(commands.length);
  });

  it("includes only present priority commands in order, strips leading slashes/ANSI, and ignores empty names", async () => {
    const subsetProvider = new PenguinAutocompleteProvider({
      commands: [
        { name: "   ", description: "Ignored blank" },
        { name: "///", description: "Ignored slashes" },
        { name: "compact", description: "Compact context" },
        { name: "/resume", description: "Resume session" },
        { name: "\x1b[36m/login\x1b[0m", description: "Sign in" },
        { name: "clear", description: "Clear chat" },
      ],
    });
    const subset = await subsetProvider.getSuggestions(["/"], 0, 1, { signal });
    expect(subset!.items.map((i) => i.value)).toEqual(["login", "resume", "compact", "clear"]);

    // When none of the priority commands exist, original order stays intact.
    const noPriorityProvider = new PenguinAutocompleteProvider({
      commands: [
        { name: "zeta", description: "Last alphabetically" },
        { name: "alpha", description: "First alphabetically" },
      ],
    });
    const noPriority = await noPriorityProvider.getSuggestions(["/"], 0, 1, { signal });
    expect(noPriority!.items.map((i) => i.value)).toEqual(["zeta", "alpha"]);

    // Catalog containing only malformed empty names or zero commands produces null.
    const emptyOnlyProvider = new PenguinAutocompleteProvider({
      commands: [{ name: "/" }],
    });
    expect(await emptyOnlyProvider.getSuggestions(["/"], 0, 1, { signal })).toBeNull();

    const emptyCatalogProvider = new PenguinAutocompleteProvider({ commands: [] });
    expect(await emptyCatalogProvider.getSuggestions(["/"], 0, 1, { signal })).toBeNull();
  });

  it("displays short /name without syntax when description is present and aligns plain descriptions in the rendered menu", async () => {
    const commands: ScreenSlashCommand[] = [
      { name: "login", description: "Sign in to server", argumentHint: "[provider/model_id]" },
      {
        name: "model",
        description: "Pick or switch the model",
        argumentHint: "[provider/model_id]",
      },
      {
        name: "switch-model",
        description: "Switch active model",
        argumentHint: "<provider> <model_id>",
      },
      {
        name: "thinking",
        description: "Show or set thinking level",
        argumentHint: "[off|minimal|low|medium|high|xhigh]",
      },
      { name: "deploy", argumentHint: "<env>" },
      { name: "blank-desc", description: "   ", argumentHint: "[flag]" },
      { name: "plan" },
    ];

    const provider = new PenguinAutocompleteProvider({ commands });
    const suggestions = await provider.getSuggestions(["/"], 0, 1, { signal });
    expect(suggestions!.items).toEqual([
      { value: "login", label: "/login", description: "Sign in to server" },
      { value: "model", label: "/model", description: "Pick or switch the model" },
      { value: "switch-model", label: "/switch-model", description: "Switch active model" },
      { value: "thinking", label: "/thinking", description: "Show or set thinking level" },
      { value: "deploy", label: "/deploy", description: "<env>" },
      { value: "blank-desc", label: "/blank-desc", description: "[flag]" },
      { value: "plan", label: "/plan" },
    ]);

    // Verify rendered alignment inside a live screen at width 90.
    const term = new FakeTerminal(90, 24);
    const screen = trackScreen(
      createTuiScreen({
        terminal: term,
        color: false,
        initialState: { commands },
      }),
    );
    screen.start();
    term.type("/");
    await flushMicrotasks();

    const plainLines = screen.getRenderedLines(90).map((line) => stripTerminalSequences(line));
    const menuRows = [
      { cmd: "/login", desc: "Sign in to server" },
      { cmd: "/model", desc: "Pick or switch the model" },
      { cmd: "/switch-model", desc: "Switch active model" },
      { cmd: "/thinking", desc: "Show or set thinking level" },
      { cmd: "/deploy", desc: "<env>" },
    ];
    const descColumns = menuRows.map(({ cmd, desc }) => {
      const row = plainLines.find((line) => line.includes(cmd) && line.includes(desc));
      expect(row).toBeDefined();
      expect(row).not.toContain("[provider/model_id]");
      expect(row).not.toContain("<provider> <model_id>");
      expect(row).not.toContain("[off|minimal");
      return row!.indexOf(desc);
    });

    // Every visible row starts its plain description at the exact same aligned column.
    expect(new Set(descColumns).size).toBe(1);
  });

  it("ranks exact name ahead of prefix, fuzzy name, and description matches so /model never expands to /scoped-models", async () => {
    const commands: ScreenSlashCommand[] = [
      { name: "scoped-models", description: "Enable/disable models for cycling" },
      { name: "models", description: "List available models" },
      { name: "switch-model", description: "Switch model and compact" },
      { name: "compact", description: "Compact current model context" },
      {
        name: "model",
        description: "Pick or switch the model",
        argumentHint: "[provider/model_id]",
      },
    ];

    const provider = new PenguinAutocompleteProvider({ commands });

    // Exact match `model` wins over prefix `models`, fuzzy name `scoped-models`/`switch-model`,
    // and description match `compact`, regardless of catalog order or letter case.
    const exactQuery = await provider.getSuggestions(["/model"], 0, 6, { signal });
    expect(exactQuery!.items.map((i) => i.value)).toEqual([
      "model",
      "models",
      "scoped-models",
      "switch-model",
      "compact",
    ]);

    const upperExact = await provider.getSuggestions(["/MODEL"], 0, 6, { signal });
    expect(upperExact!.items[0]!.value).toBe("model");

    // Prefix query `/mod` ranks prefix matches (`model`, `models`) ahead of fuzzy matches.
    const prefixQuery = await provider.getSuggestions(["/mod"], 0, 4, { signal });
    expect(prefixQuery!.items.map((i) => i.value).slice(0, 2)).toEqual(["model", "models"]);
    expect(prefixQuery!.items.map((i) => i.value).slice(2)).toContain("scoped-models");

    // Prefix query `/scoped` resolves directly to `scoped-models`.
    const scopedPrefix = await provider.getSuggestions(["/scoped"], 0, 7, { signal });
    expect(scopedPrefix!.items.map((i) => i.value)).toEqual(["scoped-models"]);

    // End-to-end in the screen: typing `/model` + Enter submits `/model`, and Tab completes `/model `.
    const term = new FakeTerminal(90, 24);
    const intents: ScreenIntent[] = [];
    const screen = trackScreen(
      createTuiScreen({
        terminal: term,
        color: false,
        initialState: { commands },
        onIntent: (intent) => intents.push(intent),
      }),
    );
    screen.start();

    term.type("/model");
    await flushMicrotasks();
    term.send("\r");
    expect(intents).toEqual([{ type: "submit", text: "/model" }]);

    term.type("/model");
    await flushMicrotasks();
    term.send("\t");
    expect(screen.getDraft()).toBe("/model ");
  });

  it("supports fuzzy discovery by name or description and returns null for path-like, blank, or unmatched queries", async () => {
    const provider = new PenguinAutocompleteProvider({
      commands: [
        { name: "scoped-models", description: "Enable/disable models for cycling" },
        { name: "switch-model", description: "Switch active model" },
        { name: "hotkeys", description: "Show keyboard shortcuts" },
        { name: "help", description: "Show keyboard shortcuts" },
        { name: "skill:review", description: "Review pending diff" },
      ],
    });

    // Fuzzy name initials find hyphenated and namespaced commands.
    const initials = await provider.getSuggestions(["/sm"], 0, 3, { signal });
    expect(initials!.items.map((i) => i.value)).toContain("scoped-models");
    expect(initials!.items.map((i) => i.value)).toContain("switch-model");

    const skillMatch = await provider.getSuggestions(["/rev"], 0, 4, { signal });
    expect(skillMatch!.items.map((i) => i.value)).toEqual(["skill:review"]);

    // Description search finds commands when name does not match, keeping priority order on ties.
    const byDescription = await provider.getSuggestions(["/shortcut"], 0, 9, { signal });
    expect(byDescription!.items.map((i) => i.value)).toEqual(["hotkeys", "help"]);

    // Name fuzzy match ranks ahead of description-only fuzzy match.
    const keyQuery = await provider.getSuggestions(["/key"], 0, 4, { signal });
    expect(keyQuery!.items[0]!.value).toBe("hotkeys");
    expect(keyQuery!.items.map((i) => i.value)).toContain("help");

    // Path-like inputs, bare double slash, tab-only query, leading space after slash, and misses return null.
    expect(await provider.getSuggestions(["//"], 0, 2, { signal })).toBeNull();
    expect(await provider.getSuggestions(["/tmp/model"], 0, 10, { signal })).toBeNull();
    expect(await provider.getSuggestions(["/\t"], 0, 2, { signal })).toBeNull();
    expect(await provider.getSuggestions(["/ "], 0, 2, { signal })).toBeNull();
    expect(await provider.getSuggestions(["/zzzz"], 0, 5, { signal })).toBeNull();

    // Commands without descriptions still fuzzy-match by name and handle empty description fallback cleanly.
    const noDescProvider = new PenguinAutocompleteProvider({
      commands: [{ name: "scoped-models" }, { name: "plan" }],
    });
    const noDescFuzzy = await noDescProvider.getSuggestions(["/sm"], 0, 3, { signal });
    expect(noDescFuzzy!.items.map((i) => i.value)).toEqual(["scoped-models"]);
    const allMatched = await noDescProvider.getSuggestions(["/plan"], 0, 5, { signal });
    expect(allMatched!.items.map((i) => i.value)).toEqual(["plan"]);
  });

  it("keeps command aliases, plugin commands, argument completions, and `@` workspace completions intact", async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), "penguin-autocomplete-"));
    tempDirs.push(dir);
    await mkdir(path.join(dir, "src"), { recursive: true });
    await mkdir(path.join(dir, "my docs"), { recursive: true });
    await mkdir(path.join(dir, ".git"), { recursive: true });
    await writeFile(path.join(dir, "src", "index.ts"), "export {};\n");
    await writeFile(path.join(dir, "my docs", "guide.md"), "# Guide\n");
    await writeFile(path.join(dir, ".git", "HEAD"), "ref: refs/heads/main\n");

    const commands: ScreenSlashCommand[] = [
      {
        name: "model",
        description: "Pick or switch the model",
        argumentHint: "[provider/model_id]",
        getArgumentCompletions: (prefix) =>
          [
            { value: "anthropic/claude-sonnet-4", description: "current" },
            { value: "openai/gpt-5" },
          ]
            .filter((entry) => entry.value.includes(prefix))
            .map((entry) => ({
              value: entry.value,
              label: entry.value,
              ...(entry.description ? { description: entry.description } : {}),
            })),
      },
      {
        name: "switch-model",
        description: "Switch model",
        getArgumentCompletions: (prefix) =>
          ["anthropic claude-sonnet-4"]
            .filter((entry) => entry.includes(prefix))
            .map((value) => ({ value, label: value })),
      },
      { name: "quit", description: "Leave TUI" },
      { name: "exit", description: "Leave TUI" },
      {
        name: "plan",
        description: "Toggle plan mode",
        getArgumentCompletions: (prefix) =>
          ["strict", "quick"]
            .filter((entry) => entry.startsWith(prefix))
            .map((value) => ({ value })),
      },
    ];

    const provider = new PenguinAutocompleteProvider({
      commands,
      workspacePath: dir,
      remote: false,
    });

    // Aliases and plugin commands complete cleanly.
    const quitMatch = await provider.getSuggestions(["/quit"], 0, 5, { signal });
    expect(quitMatch!.items[0]!.value).toBe("quit");
    const planMatch = await provider.getSuggestions(["/plan"], 0, 5, { signal });
    expect(planMatch!.items[0]!.value).toBe("plan");

    // Argument completions work for slash-separated model targets, space-separated aliases, and plugins.
    const modelArgs = await provider.getSuggestions(["/model anth"], 0, 11, { signal });
    expect(modelArgs).toEqual({
      prefix: "anth",
      items: [
        {
          value: "anthropic/claude-sonnet-4",
          label: "anthropic/claude-sonnet-4",
          description: "current",
        },
      ],
    });
    const appliedModelArg = provider.applyCompletion(
      ["/model anth"],
      0,
      11,
      modelArgs!.items[0]!,
      modelArgs!.prefix,
    );
    expect(appliedModelArg).toEqual({
      lines: ["/model anthropic/claude-sonnet-4"],
      cursorLine: 0,
      cursorCol: 32,
    });

    const switchArgs = await provider.getSuggestions(["/switch-model anth"], 0, 18, { signal });
    expect(switchArgs!.items[0]!.value).toBe("anthropic claude-sonnet-4");

    const pluginArgs = await provider.getSuggestions(["/plan st"], 0, 8, { signal });
    expect(pluginArgs!.items).toEqual([{ value: "strict", label: "strict" }]);
    expect(await provider.getSuggestions(["/plan zzz"], 0, 9, { signal })).toBeNull();
    expect(await provider.getSuggestions(["/quit extra"], 0, 11, { signal })).toBeNull();

    // Local `@` workspace completion skips `.git`, quotes spaces, and keeps directories open.
    const localFiles = await provider.getSuggestions(["read @guide"], 0, 11, { signal });
    expect(localFiles!.items[0]!.value).toBe('@"my docs/guide.md"');
    const gitFiles = await provider.getSuggestions(["read @HEAD"], 0, 10, { signal });
    expect(gitFiles).toBeNull();

    const dirSuggestion = await provider.getSuggestions(["check @src"], 0, 10, { signal });
    const srcDir = dirSuggestion!.items.find((item) => item.label === "src/");
    expect(srcDir).toBeDefined();
    const appliedDir = provider.applyCompletion(["check @src"], 0, 10, srcDir!, "@src");
    expect(appliedDir.lines[0]).toBe("check @src/");

    // Remote sessions never read local disk and defer exclusively to `workspacePathProvider`.
    const remoteNoProvider = new PenguinAutocompleteProvider({
      commands,
      workspacePath: dir,
      remote: true,
    });
    expect(await remoteNoProvider.getSuggestions(["read @index"], 0, 11, { signal })).toBeNull();

    const customProvider = vi.fn(() => [{ path: "remote/app.ts", description: "remote" }]);
    remoteNoProvider.setWorkspacePathProvider(customProvider);
    const remoteMatch = await remoteNoProvider.getSuggestions(["read @app"], 0, 9, { signal });
    expect(remoteMatch!.items).toEqual([
      { value: "@remote/app.ts", label: "remote/app.ts", description: "remote" },
    ]);
    expect(customProvider).toHaveBeenCalledTimes(1);
  });
});
