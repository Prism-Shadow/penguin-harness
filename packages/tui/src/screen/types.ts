import type { Terminal } from "@earendil-works/pi-tui";
import type { ToolCallMetrics } from "@prismshadow/penguin-cli-runtime/transcript";

/** Supported display locales for the TUI screen. */
export type ScreenLocale = "en" | "zh";

/** Visual tone for notices and inline status labels. */
export type NoticeTone = "info" | "muted" | "success" | "warning" | "error";

/** Execution status of a tool call shown in the transcript. */
export type ToolRunStatus =
  "pending" | "running" | "approved" | "denied" | "forbidden" | "done" | "error";

/** Session banner displayed at the top of the main-screen scrollback. */
export interface SessionBanner {
  readonly version?: string;
  readonly agent: string;
  readonly model?: string;
  readonly workspace?: string;
  readonly remote?: boolean;
  readonly connection?: string;
  readonly sessionId?: string;
  readonly setup?: "missing" | "unavailable" | "ready";
  /** Whether at least one chat-eligible Project model is ready to use right now. */
  readonly hasReadyModels?: boolean;
  readonly notices?: readonly {
    readonly text: string;
    readonly tone?: NoticeTone;
  }[];
}

/** User prompt or mid-run steering message in the transcript. */
export interface UserTranscriptItem {
  readonly id: string;
  readonly kind: "user";
  readonly text: string;
  readonly steering?: boolean;
  readonly timestamp?: string;
}

/** Assistant response with optional collapsible thinking block and Markdown body. */
export interface AssistantTranscriptItem {
  readonly id: string;
  readonly kind: "assistant";
  readonly text: string;
  readonly thinking?: string;
  readonly streaming?: boolean;
  readonly thinkingStreaming?: boolean;
}

/** Tool invocation and bounded collapsible output in the transcript. */
export interface ToolTranscriptItem {
  readonly id: string;
  readonly kind: "tool";
  readonly name: string;
  readonly summary?: string;
  /** Structured shell command extracted from tool call arguments (authoritative over `summary` heuristics). */
  readonly command?: string;
  /** Structured human description extracted from tool call arguments (never promoted to a shell command). */
  readonly description?: string;
  readonly origin?: string;
  /** Stable full origin-chain key for same-origin grouping when `origin` is shortened for display. */
  readonly originKey?: string;
  readonly status: ToolRunStatus;
  /** Raw output text (alternative to `lines`). */
  readonly output?: string;
  /** Pre-split output lines (takes precedence over `output` when provided). */
  readonly lines?: readonly string[];
  /** Optional total line count when the upstream projection already truncated output. */
  readonly totalLines?: number;
  /** Optional retained head line count before the omitted middle when upstream truncated output. */
  readonly headLines?: number;
  /** Force or suppress diff-aware highlighting; auto-detected when omitted. */
  readonly isDiff?: boolean;
  /** Structured live or settled execution metrics snapshot for this tool call. */
  readonly metrics?: ToolCallMetrics;
  /** Live metrics sampler queried on render ticks while this tool call is active. */
  readonly getMetrics?: () => ToolCallMetrics | undefined;
}

/** System or lifecycle notice (stats, compaction, abort, retry, error). */
export interface NoticeTranscriptItem {
  readonly id: string;
  readonly kind: "notice";
  readonly text: string;
  readonly tone?: NoticeTone;
}

/** One entry rendered inside the main-screen scrollback transcript. */
export type TranscriptItem =
  UserTranscriptItem | AssistantTranscriptItem | ToolTranscriptItem | NoticeTranscriptItem;

/** Queued steering or follow-up message awaiting delivery. */
export interface QueuedMessage {
  readonly id: string;
  readonly text: string;
  readonly mode: "steer" | "followup";
}

/** Current session activity shown above the composer while busy. */
export interface ScreenActivity {
  readonly status: "idle" | "running" | "compacting" | "connecting";
  readonly label?: string;
  readonly detail?: string;
  /** Whether Esc can interrupt this activity (defaults to true while busy). */
  readonly interruptible?: boolean;
  /** Local-clock anchor (epoch ms) for live per-turn elapsed display; omitted when timing is unknown. */
  readonly startedAtMs?: number;
}

/** Active background subagent entry displayed in the footer live group. */
export interface FooterAgent {
  readonly id: string;
  readonly label: string;
  /** Sanitized recognizable task summary (child's first user text without caller preamble). */
  readonly task?: string;
  readonly detail?: string;
  readonly toolCount?: number;
  readonly tokens?: number;
  /** Local-clock anchor (epoch ms) for live elapsed display; omitted when timing is unknown. */
  readonly startedAtMs?: number;
  readonly waiting?: boolean;
}

/** Token, context, cost, cache, and speed summary shown in the footer. */
export interface UsageSummary {
  readonly contextTokens?: number;
  readonly contextWindow?: number;
  readonly contextPercent?: number;
  readonly contextStale?: boolean;
  readonly totalTokens?: number;
  readonly inputTokens?: number;
  readonly outputTokens?: number;
  readonly cacheRead?: number;
  readonly cacheWrite?: number;
  readonly cacheHitPercent?: number;
  readonly costUsd?: number;
  readonly elapsed?: string;
  readonly tps?: number;
  readonly tpsEstimated?: boolean;
  readonly tpsLast?: true;
  readonly ttftMs?: number;
  readonly speedTrend?: readonly number[];
  readonly tpsMean?: number;
  readonly tpsP10?: number;
  readonly tpsP95?: number;
  readonly contextLabel?: string;
  readonly tokensLabel?: string;
  readonly costLabel?: string;
}

/** Footer metadata bar state. */
export interface FooterState {
  readonly agent: string;
  readonly model?: string;
  readonly thinkingLevel?: string;
  readonly workspace?: string;
  readonly title?: string;
  readonly branch?: string;
  readonly remote?: boolean;
  readonly connection?: string;
  readonly approvalMode?: string;
  readonly usage?: UsageSummary;
  readonly statusText?: string;
  readonly agents?: readonly FooterAgent[];
}

/** Transient status message rendered in the footer for a short duration. */
export interface FooterFlash {
  readonly text: string;
  readonly tone?: NoticeTone;
}

/** Options when displaying a transient footer flash notice. */
export interface FooterFlashOptions {
  readonly tone?: NoticeTone;
  readonly durationMs?: number;
}

/** Autocomplete candidate item for slash command arguments. */
export interface CompletionOption {
  readonly value: string;
  readonly label?: string;
  readonly description?: string;
}

/** Slash command entry offered by `/` completion in the editor. */
export interface ScreenSlashCommand {
  readonly name: string;
  readonly description?: string;
  readonly argumentHint?: string;
  readonly getArgumentCompletions?: (
    argumentPrefix: string,
  ) => Promise<readonly CompletionOption[] | null> | readonly CompletionOption[] | null;
}

/** Workspace path candidate entry for `@` path completion. */
export interface WorkspacePathEntry {
  readonly path: string;
  readonly isDirectory?: boolean;
  readonly description?: string;
}

/** Optional custom path lookup callback for `@` completion (safe for remote sessions). */
export type WorkspacePathProvider = (
  query: string,
  signal: AbortSignal,
) => Promise<readonly WorkspacePathEntry[] | null> | readonly WorkspacePathEntry[] | null;

/** Choice shown inside the inline approval selector. */
export interface ApprovalOption {
  readonly id: string;
  readonly label: string;
  readonly description?: string;
  readonly shortcut?: string;
  readonly decision: "allow" | "deny";
}

/** Active tool-call approval request rendered without disturbing the editor draft. */
export interface ApprovalRequest {
  readonly id: string;
  readonly toolName: string;
  readonly explanation?: string;
  readonly summary?: string;
  readonly origin?: string;
  /** Command-policy reason when a policy `ask` rule triggered approval; absent for normal approval mode. */
  readonly reason?: { readonly kind: "policy"; readonly rule: string };
  readonly payload?: string;
  readonly isDiff?: boolean;
  readonly options?: readonly ApprovalOption[];
  readonly defaultOptionId?: string;
}

/** Resolved decision returned by an approval prompt. */
export interface ApprovalResult {
  readonly id: string;
  readonly decision: "allow" | "deny";
  readonly optionId: string;
}

/** Selectable option in a generic filterable picker overlay. */
export interface PickerItem<T = string> {
  readonly id: string;
  readonly label: string;
  readonly value: T;
  readonly description?: string;
  readonly detail?: string;
  readonly badge?: string;
  readonly current?: boolean;
  readonly disabled?: boolean;
  readonly keywords?: readonly string[];
  readonly saveDefault?: boolean;
}

/** Configuration for opening the focused inline single-line prompt input. */
export interface PromptInputOptions {
  readonly title: string;
  readonly subtitle?: string;
  readonly placeholder?: string;
  readonly initialValue?: string;
  readonly secret?: boolean;
  readonly allowEmpty?: boolean;
}

/** Configuration for opening a generic picker overlay. */
export interface PickerOptions<T = string> {
  readonly title: string;
  readonly subtitle?: string;
  readonly placeholder?: string;
  readonly emptyMessage?: string;
  readonly items: readonly PickerItem<T>[];
  readonly initialSelectedId?: string;
  readonly maxVisible?: number;
  readonly searchable?: boolean;
  readonly saveHint?: string;
}

/** Model option shown in the Ctrl+L model selector. */
export interface ModelChoice {
  readonly provider: string;
  readonly modelId: string;
  readonly label?: string;
  readonly description?: string;
  readonly current?: boolean;
  readonly available?: boolean;
  readonly reason?: string;
  readonly saveDefault?: boolean;
}

/** Shortcut row displayed in the Help overlay. */
export interface HelpShortcut {
  readonly keys: string;
  readonly description: string;
}

/** Declarative state patch applied to the TUI screen. */
export interface ScreenState {
  readonly banner?: SessionBanner | null;
  readonly items?: readonly TranscriptItem[];
  readonly queued?: readonly QueuedMessage[];
  readonly activity?: ScreenActivity;
  readonly footer?: FooterState;
  readonly commands?: readonly ScreenSlashCommand[];
  readonly models?: readonly ModelChoice[];
  readonly approval?: ApprovalRequest | null;
  readonly toolsExpanded?: boolean;
  readonly thinkingVisible?: boolean;
  readonly editorPlaceholder?: string;
}

/** Typed user intents emitted by the screen for the session integration layer. */
export type ScreenIntent =
  | { readonly type: "submit"; readonly text: string }
  | { readonly type: "followup"; readonly text: string }
  | { readonly type: "recall"; readonly source: "queue" | "history"; readonly currentDraft: string }
  | { readonly type: "interrupt" }
  | { readonly type: "leave"; readonly reason: "ctrl-d" | "ctrl-c" | "eof" }
  | {
      readonly type: "approval";
      readonly id: string;
      readonly decision: "allow" | "deny";
      readonly optionId: string;
    }
  | { readonly type: "toggle-tools"; readonly expanded: boolean }
  | { readonly type: "toggle-thinking"; readonly visible: boolean }
  | { readonly type: "open-model-picker" }
  | { readonly type: "select-model"; readonly provider: string; readonly modelId: string }
  | { readonly type: "cycle-model"; readonly direction: 1 | -1 }
  | { readonly type: "cycle-thinking" }
  | { readonly type: "open-external-editor"; readonly draft: string }
  | { readonly type: "copy-last" }
  | { readonly type: "open-help" };

/** Construction options for `createTuiScreen`. */
export interface TuiScreenOptions {
  /** Custom or fake terminal implementation; defaults to `ProcessTerminal`. */
  readonly terminal?: Terminal;
  /** UI language (`en` or `zh`); defaults to `en`. */
  readonly locale?: ScreenLocale;
  /** Enable ANSI colors; defaults to auto-detection from TTY and env. */
  readonly color?: boolean;
  /** Environment used for color detection when `color` is omitted. */
  readonly env?: NodeJS.ProcessEnv;
  /** Primary listener for user intents. */
  readonly onIntent?: (intent: ScreenIntent) => void;
  /** Workspace root path for local `@` path completion (ignored when `remote` is true). */
  readonly workspacePath?: string;
  /** Whether the session targets a remote server/workspace; disables local fs lookups. */
  readonly remote?: boolean;
  /** Custom path provider for `@` completion (used for remote or custom listings). */
  readonly workspacePathProvider?: WorkspacePathProvider;
  /** Initial view-model snapshot. */
  readonly initialState?: ScreenState;
  /** Position hardware cursor for CJK IME candidate windows (defaults to true). */
  readonly showHardwareCursor?: boolean;
  /** Time window (ms) for confirming exit on a second Ctrl+C while idle (defaults to 2000). */
  readonly exitConfirmMs?: number;
  /** Time (ms) after an approval appears in which keys don't answer it (defaults to 500; 0 turns it off, and the wait after it closes). */
  readonly approvalGuardMs?: number;
  /** Default duration (ms) for transient footer flash notices (defaults to 3000). */
  readonly footerFlashMs?: number;
  /** Head lines shown in collapsed tool output (defaults to 4). */
  readonly toolCollapseHead?: number;
  /** Tail lines shown in collapsed tool output (defaults to 4). */
  readonly toolCollapseTail?: number;
  /** Maximum lines rendered when tool output is expanded (defaults to 400). */
  readonly maxExpandedToolLines?: number;
  /** Maximum lines retained per tool item in memory (defaults to 2000). */
  readonly maxStoredToolLines?: number;
  /** Automatically open the model picker on Ctrl+L when `models` are populated (defaults to true). */
  readonly autoOpenModelPicker?: boolean;
  /** Additional shortcut entries appended to the Help overlay. */
  readonly customShortcuts?: readonly HelpShortcut[];
  /** Register process cleanup hooks (defaults to true only when using `ProcessTerminal`). */
  readonly processHooks?: boolean;
  /** Animation interval for the running indicator in ms; 0 disables timer animation. */
  readonly spinnerIntervalMs?: number;
}

/** Options for opening the built-in model picker overlay. */
export interface OpenModelPickerOptions {
  readonly items?: readonly ModelChoice[];
  readonly title?: string;
  readonly currentProvider?: string;
  readonly currentModelId?: string;
  readonly saveHint?: string;
}

/** Public screen controller returned by `createTuiScreen`. */
export interface PenguinTuiScreen {
  start(): void;
  stop(options?: { readonly preserveScreen?: boolean }): void;
  dispose(): Promise<void>;
  isRunning(): boolean;
  suspend(): void;
  resume(): void;
  runSuspended<T>(fn: () => Promise<T> | T): Promise<T>;

  update(patch: ScreenState): void;
  setBanner(banner: SessionBanner | null): void;
  setTranscript(items: readonly TranscriptItem[]): void;
  upsertItem(item: TranscriptItem): void;
  removeItem(id: string): void;
  clearTranscript(): void;
  setQueued(queued: readonly QueuedMessage[]): void;
  setActivity(activity: ScreenActivity): void;
  setFooter(footer: FooterState): void;
  flashFooter?(text: string, options?: FooterFlashOptions): void;
  clearFooterFlash?(): void;
  setCommands(commands: readonly ScreenSlashCommand[]): void;
  setModels(models: readonly ModelChoice[]): void;
  setLocale(locale: ScreenLocale): void;
  setWorkspace(workspace: { readonly path?: string; readonly remote?: boolean }): void;
  setToolsExpanded(expanded: boolean): void;
  setThinkingVisible(visible: boolean): void;
  getToolsExpanded(): boolean;
  getThinkingVisible(): boolean;

  getDraft(): string;
  getExpandedDraft(): string;
  setDraft(text: string): void;
  insertDraftText(text: string): void;
  addHistory(text: string): void;

  /**
   * Opens the approval panel. When `keepOpen` returns true at the answer, the panel stays and takes
   * no keys until the next approval replaces it or `clearApproval()` closes it, so that the
   * composer doesn't get the focus in between.
   */
  requestApproval(request: ApprovalRequest, keepOpen?: () => boolean): Promise<ApprovalResult>;
  setApproval(request: ApprovalRequest | null): void;
  clearApproval(): void;
  hasActiveApproval(): boolean;

  promptInput(options: PromptInputOptions): Promise<string | null>;

  openPicker<T = string>(options: PickerOptions<T>): Promise<PickerItem<T> | null>;
  openModelPicker(options?: OpenModelPickerOptions): Promise<ModelChoice | null>;
  openHelp(): void;
  closeOverlay(): void;
  hasOverlay(): boolean;

  onIntent(listener: (intent: ScreenIntent) => void): () => void;
  renderNow(force?: boolean): void;
  requestRender(force?: boolean): void;
  getRenderedLines(width?: number): readonly string[];
}
