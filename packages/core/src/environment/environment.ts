/**
 * Environment —— executes approved tool calls inside the Workspace.
 *
 * Environment has no knowledge of any specific tool: it only assembles the tool names supported
 * by ToolConfig into BuiltinTool instances (see `environment/tools/`), and dispatches execution
 * by looking up the tool name. Adding a new built-in tool only requires implementing BuiltinTool
 * and registering it — no changes to this file needed. Tools from configured MCP Servers join
 * through the same BuiltinTool shape (see `environment/mcp/`) under `mcp__<server>__<tool>`
 * names, so the execution contract below applies to them unchanged. Tool call **rendering** is
 * not core's concern; it's handled by the CLI / Web frontend.
 *
 * The **framing and finalization** of the tool stream is handled uniformly by Environment:
 * - Entering execution immediately emits `start`; the tool only needs to yield output deltas
 *   (its own start/stop are ignored);
 * - Output is bounded online by maxOutputLength as **head and tail windows**: the budget splits
 *   in half, the head window streams live, and text past it is withheld into a fixed-capacity
 *   rolling tail flushed at finalization — verbatim when the total stayed within budget, or as
 *   a truncation marker carrying kept/total counts followed by the last tail window when it did
 *   not. The marker, the tool's self-reported end marker (`ToolResult.note`, e.g. exit code —
 *   appended outside the budget, never lost even when long output is truncated), and
 *   timeout/interruption/error markers are all emitted as part of the stream — **the content
 *   produced by concatenating streamed chunks matches the full message exactly**;
 * - Nested session messages carrying an origin marker (e.g. forwarded from run_subagent) pass
 *   through unchanged, taking no part in this tool's output or finalization;
 * - Argument parsing failures, unknown tool names, tool throws, and other exceptions all
 *   collapse into an explanatory, complete `tool_call_output` — never throws — and **output is
 *   never empty under any circumstance**.
 * Docs: /docs/tools § "Execution contract".
 */
import path from "node:path";
import { partialToolCallOutput, toolCallOutput, userText } from "@prismshadow/amsp/records";
import type { McpServerConnectResult, AmspRecord, ToolStatus } from "@prismshadow/amsp/records";
import type {
  ApproveFn,
  BackgroundCommandInfo,
  BackgroundSubagentInfo,
  BackgroundTaskDoneEvent,
  EnvironmentConfig,
  EnvironmentInterface,
  EnvironmentServices,
  SubagentMessageOptions,
  SubagentMessageOutcome,
  SubagentRunner,
  ThinkingLevelName,
  SpawnConfiner,
  ToolConfig,
  ToolDefinition,
  ToolDetachResult,
  ToolCallListing,
  ToolExecutionRequest,
  ToolPermission,
  VisionDescriberService,
} from "../interfaces/index.js";
import type { BuiltinTool, ToolResult } from "./tools/types.js";
import { BUILTIN_TOOL_FACTORIES } from "./tools/registry.js";
import { SandboxedFsHost, fsWorkerArgv } from "./tools/fs-worker.js";
import { lazyToolFs, localFsPort } from "./tools/fs-port.js";
import type { ToolFs } from "./tools/fs-port.js";
import { McpToolProvider } from "./mcp/provider.js";
import { CommandSessionManager } from "./tools/command/index.js";
import { SubagentSessionManager } from "./tools/subagent/index.js";
import { ReplacedEnvironments, hasBackgroundWork } from "./replaced-environments.js";
import {
  TRUNCATED_TOOL_OUTPUT_FILE_LIMIT_BYTES,
  TruncatedToolOutputArchive,
  type TruncatedToolOutputArchiveSaveResult,
  type TruncatedToolOutputCapture,
} from "./truncated-tool-output-archive.js";
import { modelVisiblePath } from "../internal/model-visible-path.js";

/** Default cap on tool output truncation (characters). */
const DEFAULT_MAX_OUTPUT_LENGTH = 16000;

/** Default timeout cap for a single tool call (milliseconds); <=0 disables it (every tool must be bound by timeoutMs). */
const DEFAULT_TOOL_TIMEOUT_MS = 120000;

/** Marker appended to the result when a tool is interrupted by the user. */
const TOOL_ABORTED_NOTE = "[interrupted: tool aborted by user]";

/** Placeholder marker used when a tool produces no output at all (tool_call_output content is never empty). */
const TOOL_EMPTY_NOTE = "[no output]";

/** Primary target keys inspected on tool call arguments to summarize what a running call is acting on. */
const DETAIL_ARG_KEYS = [
  "cmd",
  "command",
  "file_path",
  "path",
  "process_id",
  "subagent_id",
  "url",
  "query",
] as const;

function extractToolCallMeta(args: Record<string, unknown>): {
  detail?: string;
  description?: string;
} {
  let detail: string | undefined;
  for (const key of DETAIL_ARG_KEYS) {
    const val = args[key];
    if (typeof val === "string" && val.trim().length > 0) {
      detail = val.trim();
      break;
    }
  }
  const rawDesc = args["description"];
  const description =
    typeof rawDesc === "string" && rawDesc.trim().length > 0 ? rawDesc.trim() : undefined;
  return {
    ...(detail !== undefined ? { detail } : {}),
    ...(description !== undefined ? { description } : {}),
  };
}

/**
 * Explanation for a failed argument JSON parse. The normal pipeline never reaches this: bad
 * JSON already throws during MMSP's parsing stage, and the LLM layer finalizes it as
 * malformed for the engine to reconnect (see generative-model.ts) — it's never dispatched into
 * Environment as a completed tool_call. This function is only a defensive fallback for the
 * public interface.
 */
function describeArgumentsError(name: string, raw: string, err: unknown): string {
  const detail = err instanceof Error ? err.message : String(err);
  if (raw.trim() === "") {
    return `Tool call "${name}" failed: the arguments field is empty. Re-issue the call with a complete JSON object.`;
  }
  return `Tool call "${name}" failed: the arguments are not valid JSON (${detail}). Re-issue the call with one complete, valid JSON object.`;
}

/** Appends a marker after existing content: newline-joins if content is non-empty, otherwise just returns the marker. */
function appendNote(base: string, note: string): string {
  return base ? `${base}\n${note}` : note;
}

/** The delta needed to stream out `note` on top of existing content `base` (includes separator, same basis as appendNote). */
function noteSuffix(base: string, note: string): string {
  return base ? `\n${note}` : note;
}

/** UTF-16 surrogate probes for budget cuts: the visible windows must not end or start mid-pair. */
function isHighSurrogate(code: number): boolean {
  return code >= 0xd800 && code <= 0xdbff;
}

function isLowSurrogate(code: number): boolean {
  return code >= 0xdc00 && code <= 0xdfff;
}

/** The truncation marker placed between the kept head and tail windows; the total lets the model judge whether the recovery file is worth reading. */
function truncationMarker(headLen: number, tailLen: number, totalLen: number): string {
  return `[output truncated: kept first ${headLen} and last ${tailLen} of ${totalLen} chars]`;
}

/** Joins visible windows around the marker; empty sides drop out so a zero head budget does not lead with a blank line. */
function joinVisibleParts(head: string, marker: string, tail: string): string {
  return [head, marker, tail].filter((part) => part !== "").join("\n");
}

/**
 * Bounds one complete string (the compatibility full-message basis) to the visible budget:
 * head and tail windows around a counting marker, with surrogate pairs kept whole at both cuts.
 */
function boundVisible(
  text: string,
  headBudget: number,
  tailBudget: number,
): { visible: string; truncated: boolean } {
  const cap = headBudget + tailBudget;
  if (text.length <= cap) return { visible: text, truncated: false };
  let head = text.slice(0, headBudget);
  if (head !== "" && isHighSurrogate(head.charCodeAt(head.length - 1))) head = head.slice(0, -1);
  let tail = text.slice(text.length - tailBudget);
  if (tail !== "" && isLowSurrogate(tail.charCodeAt(0))) tail = tail.slice(1);
  return {
    visible: joinVisibleParts(head, truncationMarker(head.length, tail.length, text.length), tail),
    truncated: true,
  };
}

export class Environment implements EnvironmentInterface {
  private readonly workspaceDir: string;
  /** The running model context's tool configuration; replaced as a whole by `reconfigure`. */
  private toolConfig!: ToolConfig;
  /**
   * Truncated-output recovery, derived from the generic `sessionScratchpadDir` config; null for
   * standalone embedders without a Session directory (legacy truncation-only behavior).
   */
  private readonly truncatedToolOutputArchive: TruncatedToolOutputArchive | null;
  /** Assembled built-in tools of the running context: tool name -> BuiltinTool. Only tools supported by the registry and present in config. */
  private tools!: Map<string, BuiltinTool>;
  /** MCP Server bridge of the running context (null when its config lists no servers): lazily connects and exposes `mcp__<server>__<tool>` entries. */
  private mcp!: McpToolProvider | null;
  /** Long-running command session registry: constructed within this Environment and shared between exec_command / input_command. */
  private readonly commandSessions: CommandSessionManager;
  /** Background subagent session registry: constructed within this Environment and shared between run_subagent / input_subagent. */
  private readonly subagentSessions: SubagentSessionManager;
  /** The Environments this one replaced, while background work is left there (see takeOver). */
  private readonly replaced = new ReplacedEnvironments();
  /** The injected child-agent runner (null for embedders without one): the host resume fallback needs it outside any tool call. */
  private readonly subagentRunner: SubagentRunner | null;
  /** The runtime services every tool factory receives — Session-lifetime registries and sinks, so each context's toolset is assembled onto the same ones. */
  private readonly services: EnvironmentServices;
  /** The Session's scratchpad, writable beside the Workspace under a workspace-write policy. */
  private readonly sessionScratchpadDir: string | null;
  /** The Session's confiner getter (see EnvironmentConfig.confineSpawn), for the stdio MCP servers and the file helper this Environment starts; commands take it through their session manager. */
  private readonly confineSpawn: (() => SpawnConfiner | null) | undefined;
  /** The file tools' sandboxed helper (see tools/fs-worker.ts): started at the first confined file operation, kept for the Session, restarted when the confiner's answer changes. */
  private readonly fsHost = new SandboxedFsHost();

  constructor(config: EnvironmentConfig) {
    this.workspaceDir = config.workspaceDir;
    this.truncatedToolOutputArchive = config.sessionScratchpadDir
      ? new TruncatedToolOutputArchive({
          rootDir: path.join(config.sessionScratchpadDir, "truncated-tool-output"),
        })
      : null;
    // The background session registry is created alongside Environment (one per Session) and
    // injected into whichever tools need it; all sessions are finalized together on dispose.
    // The vault environment variables are injected into child processes by the command session
    // registry at spawn time (which also applies the proxyEnv policy — strip or inject).
    this.commandSessions = new CommandSessionManager({
      ...(config.vault !== undefined ? { vault: config.vault } : {}),
      ...(config.proxyEnv !== undefined ? { proxyEnv: config.proxyEnv } : {}),
      ...(config.controlEnv !== undefined ? { controlEnv: config.controlEnv } : {}),
      ...(config.pathPrepend !== undefined ? { pathPrepend: config.pathPrepend } : {}),
      ...(config.confineSpawn !== undefined ? { confineSpawn: config.confineSpawn } : {}),
      workspaceDir: config.workspaceDir,
      ...(config.sessionScratchpadDir !== undefined
        ? { scratchpadDir: config.sessionScratchpadDir }
        : {}),
    });
    this.sessionScratchpadDir = config.sessionScratchpadDir ?? null;
    this.confineSpawn = config.confineSpawn;
    this.subagentSessions = new SubagentSessionManager();
    this.subagentSessions.endReplacedRound = (childSessionId, signal) =>
      this.replaced.endRound(childSessionId, signal);
    // Background-task liveness fans in from both registries and from the subagent run-state
    // pings: the host's background-state listener hears every change of "what is still
    // running in the background", while its run-state listener hears only the rounds.
    this.commandSessions.onChange(() => this.emitBackgroundState());
    this.subagentSessions.onChange(() => this.emitBackgroundState());
    this.subagentSessions.setStateListener(() => {
      if (this.bgDisposed) return;
      this.subagentStateListener?.();
      this.emitBackgroundState();
    });
    this.subagentRunner = config.services?.subagentRunner ?? null;
    this.services = {
      ...config.services,
      commandSessions: this.commandSessions,
      subagentSessions: this.subagentSessions,
      // Completion reports of run_in_background launches converge here; the Session attaches
      // the single consumer via setBackgroundTaskListener (events before that are buffered).
      backgroundDone: (event: BackgroundTaskDoneEvent) => this.emitBackgroundDone(event),
      // Live-forwarded background-subagent messages, same single-consumer pattern.
      backgroundForward: (msg: AmspRecord) => this.emitBackgroundForward(msg),
    };
    this.equip(config.toolConfig);
    this.mcp = this.newMcpProvider(config.toolConfig.mcpServers, config.vault ?? {});
  }

  /**
   * Assembles the builtin half of a model context's toolset from its configuration: the
   * tools supported by the registry become BuiltinTool instances (unrecognized tool names
   * are skipped — neither exposed to the LLM nor executable). The MCP half is the provider:
   * `newMcpProvider` at construction, `reconfigure`'s reconciliation of the live one later.
   */
  private equip(toolConfig: ToolConfig): void {
    this.toolConfig = toolConfig;
    this.tools = new Map();
    for (const def of toolConfig.customTools) {
      const factory = BUILTIN_TOOL_FACTORIES[def.name];
      if (factory) this.tools.set(def.name, factory(def, this.services));
    }
  }

  /**
   * The MCP bridge for a server list (null without servers). MCP Servers bridge in lazily —
   * construction only records the config; connecting and tool discovery happen on the first
   * listTools()/executeTool() (see McpToolProvider). The vault is handed over only to fill the
   * entries' explicit `${KEY}` references: server processes still see only the SDK's safe env
   * defaults plus the entry's own env, never the vault as a whole.
   */
  private newMcpProvider(
    servers: ToolConfig["mcpServers"],
    vault: Readonly<Record<string, string>>,
  ): McpToolProvider | null {
    return servers.length > 0
      ? new McpToolProvider(servers, {
          workspaceDir: this.workspaceDir,
          vault,
          // A stdio server is started under the Session's sandbox like a command, with the
          // same confiner and scope (see McpToolProviderOptions.confineSpawn).
          ...(this.confineSpawn !== undefined ? { confineSpawn: this.confineSpawn } : {}),
          ...(this.sessionScratchpadDir !== null
            ? { scratchpadDir: this.sessionScratchpadDir }
            : {}),
        })
      : null;
  }

  /**
   * The port the file tools work through: the sandboxed helper's when the Session is
   * confined, this process's when it is not. The confiner is asked for the helper's argv at
   * every call that touches a file, like for a command at every spawn: an answer that
   * leaves the argv alone is the confiner's word for "unconfined" (see SpawnConfiner), and
   * the tools then work in this process; any other answer names the sandboxed helper to
   * work through, started from that very answer (see fs-worker.ts).
   */
  private fileSystem(): ToolFs {
    const confiner = this.confineSpawn?.() ?? null;
    if (confiner === null) return localFsPort;
    const argv = fsWorkerArgv();
    const confined = confiner(argv, {
      cwd: this.workspaceDir,
      workspaceDir: this.workspaceDir,
      ...(this.sessionScratchpadDir !== null ? { scratchpadDir: this.sessionScratchpadDir } : {}),
    });
    const unchanged =
      confined.env === undefined &&
      confined.argv.length === argv.length &&
      confined.argv.every((arg, i) => arg === argv[i]);
    return unchanged ? localFsPort : this.fsHost.portFor(confined);
  }

  /**
   * Re-equips the Environment for a new model context (the composition layer calls it when a
   * compaction opens one): the toolset — builtin entries and MCP Servers — and the vault are
   * replaced as a whole with what the Agent State says now. MCP connections are cached by
   * config: a server whose entry is unchanged keeps its live connection and discovered tools
   * (a Session that compacts every turn must not respawn its servers every turn), a removed
   * or changed one is closed, and a new or changed one connects lazily on the next
   * listTools() — `pendingMcpServerNames()` names those. The vault reaches every command
   * spawned from now on, while processes already running keep the environment they were
   * started with, and fills the MCP entries' `${KEY}` references (a changed value reconnects
   * that server). The Session-lifetime parts — background command processes, subagent child
   * sessions, the listeners, the Workspace and the scratchpad — are untouched. Concrete-class
   * surface, not part of EnvironmentInterface.
   *
   * `visionDescriber` is the new context's answer to "does the session model view images"
   * (see EnvironmentServices.visionDescriber): a service when that context's model has no
   * vision, `null` when it views images itself — a model switch can move either way — and
   * absent leaves the running answer in place. Applied before the toolset is re-equipped, so
   * the new context's read_file is built on it.
   */
  reconfigure(config: {
    toolConfig: ToolConfig;
    vault: Record<string, string>;
    visionDescriber?: VisionDescriberService | null;
  }): void {
    const servers = config.toolConfig.mcpServers;
    if (this.mcp && servers.length > 0) {
      this.mcp.reconfigure(servers, config.vault);
    } else {
      this.mcp?.closeQuietly();
      this.mcp = this.newMcpProvider(servers, config.vault);
    }
    if (config.visionDescriber !== undefined) {
      if (config.visionDescriber === null) delete this.services.visionDescriber;
      else this.services.visionDescriber = config.visionDescriber;
    }
    this.equip(config.toolConfig);
    this.commandSessions.setVault(config.vault);
  }

  /** Configured MCP servers the next listTools() will contact — those without a live connection (never connected, failed, or changed by `reconfigure`); empty once every configured server is connected. Concrete-class surface for the composition layer's connect events. */
  pendingMcpServerNames(): string[] {
    return this.mcp?.pendingServerNames() ?? [];
  }

  /** Releases runtime resources held by Environment: finalizes all managed background sessions (command and subagent), closes MCP clients (stdio server processes included) and stops the file tools' sandboxed helper. Idempotent. */
  dispose(): Promise<void> {
    // Suppress completion reports first: dispose kills the remaining background sessions, and
    // their exits must not masquerade as task completions after the Session has ended.
    this.bgDisposed = true;
    this.bgBuffer = [];
    this.bgFwdBuffer = [];
    this.commandSessions.dispose();
    const settled = [this.subagentSessions.dispose(), this.replaced.disposeAll()];
    this.mcp?.closeQuietly();
    this.fsHost.dispose();
    return Promise.all(settled).then(() => {});
  }

  /** Lets go of the Environments in which background work is left, this one among them (see EnvironmentInterface.handOver). */
  handOver(): EnvironmentInterface[] {
    const environments = this.replaced.give();
    if (!hasBackgroundWork(this)) return environments;
    // Only calls for that work still come here, and they need neither.
    this.mcp?.closeQuietly();
    this.fsHost.dispose();
    return [...environments, this];
  }

  /** Goes on with the background work of the Environments this one replaces (see EnvironmentInterface.takeOver). */
  takeOver(environments: readonly EnvironmentInterface[]): void {
    this.replaced.take(environments, {
      done: (event) => this.emitBackgroundDone(event),
      message: (msg) => this.emitBackgroundForward(msg),
      subagentState: () => {
        if (!this.bgDisposed) this.subagentStateListener?.();
      },
      backgroundState: () => this.emitBackgroundState(),
    });
  }

  // Background completion reports: a single listener (the owning Session), with events fired
  // before the attach buffered so a fast completion is never lost between construction and wiring.
  private bgListener: ((event: BackgroundTaskDoneEvent) => void) | null = null;
  private bgBuffer: BackgroundTaskDoneEvent[] = [];
  private bgDisposed = false;
  /** Host subagent run-state listener (see setSubagentStateListener); null until a host subscribes. */
  private subagentStateListener: (() => void) | null = null;
  /** Host background-task state listener (see setBackgroundStateListener); null until a host subscribes. */
  private bgStateListener: (() => void) | null = null;

  private emitBackgroundState(): void {
    if (this.bgDisposed) return;
    this.bgStateListener?.();
  }

  private emitBackgroundDone(event: BackgroundTaskDoneEvent): void {
    if (this.bgDisposed) return;
    if (this.bgListener) this.bgListener(event);
    else this.bgBuffer.push(event);
  }

  /** Attaches the single background-completion listener, flushing buffered events (see EnvironmentInterface). */
  setBackgroundTaskListener(listener: (event: BackgroundTaskDoneEvent) => void): void {
    this.bgListener = listener;
    const buffered = this.bgBuffer;
    this.bgBuffer = [];
    for (const event of buffered) this.emitBackgroundDone(event);
  }

  // Live-forwarded background-subagent messages: same single-listener + buffer-until-attach
  // pattern as the completion reports above.
  private bgFwdListener: ((msg: AmspRecord) => void) | null = null;
  private bgFwdBuffer: AmspRecord[] = [];

  private emitBackgroundForward(msg: AmspRecord): void {
    if (this.bgDisposed) return;
    if (this.bgFwdListener) this.bgFwdListener(msg);
    else this.bgFwdBuffer.push(msg);
  }

  /** Attaches the single background-message listener, flushing buffered messages (see EnvironmentInterface). */
  setBackgroundMessageListener(listener: (msg: AmspRecord) => void): void {
    this.bgFwdListener = listener;
    const buffered = this.bgFwdBuffer;
    this.bgFwdBuffer = [];
    for (const msg of buffered) this.emitBackgroundForward(msg);
  }

  /** Background command processes registered by exec_command (still-listed exited ones included; the host UI filters as it sees fit). */
  listBackgroundCommands(): BackgroundCommandInfo[] {
    const own = this.commandSessions.list().map(({ processId, session }) => ({
      processId,
      pid: session.pid,
      cmd: session.cmd,
      cwd: session.cwd,
      startedAt: session.startedAt,
      running: session.running,
      ...(session.serviceUrl !== null ? { serviceUrl: session.serviceUrl } : {}),
    }));
    return [...this.replaced.all((env) => env.listBackgroundCommands?.()), ...own];
  }

  /** Refreshes the listen-port probes behind serviceUrl (running sessions only; each internally TTL-cached and time-bounded — see EnvironmentInterface). */
  async probeBackgroundCommandServices(): Promise<void> {
    await Promise.all([
      ...this.commandSessions.list().map(({ session }) => session.refreshServiceProbe()),
      ...this.replaced.all((env) => [env.probeBackgroundCommandServices?.()]),
    ]);
  }

  async disposeSubagents(reason?: unknown): Promise<void> {
    await Promise.all([
      this.subagentSessions.dispose(reason),
      ...this.replaced.all((env) => [env.disposeSubagents?.(reason)]),
    ]);
  }

  hasRunningBackgroundSubagents(): boolean {
    return (
      this.subagentSessions.hasRunning() ||
      this.replaced.some((env) => env.hasRunningBackgroundSubagents?.())
    );
  }

  /** Whether a command or child that will report its completion is still running (see EnvironmentInterface.hasReportingBackgroundWork). */
  hasReportingBackgroundWork(): boolean {
    return (
      this.commandSessions.hasReporting() ||
      this.subagentSessions.hasReportingRound() ||
      this.replaced.some((env) => env.hasReportingBackgroundWork?.())
    );
  }

  /** All live subagent child sessions, foreground-window ones included (see EnvironmentInterface.listBackgroundSubagents). */
  listBackgroundSubagents(): BackgroundSubagentInfo[] {
    return [...this.subagentSessions.listLive(), ...this.replaced.runningSubagents()];
  }

  /**
   * Host-initiated message to one child session — a user's input on the child, whatever its
   * state: steering mid-run, a follow-up run when idle, a revival through the runner when the
   * session is no longer live (see EnvironmentInterface.sendToBackgroundSubagent). Converges
   * on the same managed-session channel input_subagent uses, taking the same AmspRecord list;
   * the caller's messages carry no sender (human origin), unlike the model path's
   * "parent_agent" — and they reach both branches unchanged, so a steered round and a started
   * round record the same author. The child runs every round at its own context's thinking
   * level (pinned on the child Session, or inherited at spawn) — a message never changes it.
   */
  async sendToBackgroundSubagent(
    childSessionId: string,
    messages: AmspRecord[],
    opts?: SubagentMessageOptions,
  ): Promise<SubagentMessageOutcome> {
    const host = this.replaced.hostOf(childSessionId);
    if (host) return (await host.sendToBackgroundSubagent?.(childSessionId, messages)) ?? "gone";
    const session = this.subagentSessions.bySessionId(childSessionId);
    if (!session) return this.resumeAndRun(childSessionId, messages, opts);
    this.attachHostTap(session);
    if (session.steer(messages)) return "steered";
    if (session.running) return "busy";
    try {
      // A host round is the user's own conversation with the child, not work the model
      // dispatched: it must not fire a background completion notice at the parent.
      session.startRun(messages, { suppressDoneReport: true });
    } catch {
      return "gone";
    }
    return "started";
  }

  /**
   * The resume fallback of sendToBackgroundSubagent: revives the released child Session
   * (resumeSession semantics via SubagentRunner.resume), re-manages it — live index,
   * background registration (so the model can address it again by subagent_id), forwarding
   * tap, and the host approval fallback via track — and starts its next round with the messages.
   */
  private async resumeAndRun(
    childSessionId: string,
    messages: AmspRecord[],
    opts?: SubagentMessageOptions,
  ): Promise<SubagentMessageOutcome> {
    const { agentId, subagentId, thinkingLevel } = opts?.resume ?? {};
    const runner = this.subagentRunner;
    if (agentId === undefined || !runner?.resume || this.subagentSessions.isDisposed) {
      return "gone";
    }
    // Same admission rule as a spawn: never evict a running child to make room.
    if (!this.subagentSessions.makeRoom()) return "busy";
    const session = await this.subagentSessions
      .restore(
        {
          sessionId: childSessionId,
          agentId,
          ...(thinkingLevel !== undefined ? { thinkingLevel } : {}),
        },
        runner,
        subagentId,
      )
      .catch(() => null);
    if (!session) return "gone";
    if (session.steer(messages)) return "steered";
    if (session.running) return "busy";
    this.attachHostTap(session);
    try {
      // Host-initiated like the started path: no completion notice at the parent.
      session.startRun(messages, { suppressDoneReport: true });
    } catch {
      return "gone";
    }
    return "resumed";
  }

  setSubagentResolver(resolve: import("../interfaces/index.js").SubagentResolver): void {
    this.subagentSessions.resolveHistorical = resolve;
    this.replaced.each((env) => env.setSubagentResolver?.(resolve));
  }

  /** Host-initiated abort of one child session's current run (see EnvironmentInterface.abortBackgroundSubagentRun). */
  abortBackgroundSubagentRun(childSessionId: string, stoppedBy?: string): boolean {
    const host = this.replaced.hostOf(childSessionId);
    if (host) return host.abortBackgroundSubagentRun?.(childSessionId, stoppedBy) ?? false;
    const session = this.subagentSessions.bySessionId(childSessionId);
    if (!session) return this.subagentSessions.abortNestedRun(childSessionId, stoppedBy);
    this.attachHostTap(session);
    return session.abortRun(stoppedBy);
  }

  /** Executing tool calls of one live subagent child session. */
  listSubagentToolCalls(childSessionId: string): ToolCallListing[] {
    const host = this.replaced.hostOf(childSessionId);
    if (host) return host.listSubagentToolCalls?.(childSessionId) ?? [];
    return this.subagentSessions.listToolCalls(childSessionId);
  }

  /** Background command processes owned by one live subagent child session. */
  listSubagentBackgroundCommands(childSessionId: string): BackgroundCommandInfo[] {
    const host = this.replaced.hostOf(childSessionId);
    if (host) return host.listSubagentBackgroundCommands?.(childSessionId) ?? [];
    return this.subagentSessions.listBackgroundCommands(childSessionId);
  }

  /** Kills one background command process of one live subagent child session. */
  killSubagentBackgroundCommand(childSessionId: string, processId: string): boolean {
    const host = this.replaced.hostOf(childSessionId);
    if (host) return host.killSubagentBackgroundCommand?.(childSessionId, processId) ?? false;
    return this.subagentSessions.killBackgroundCommand(childSessionId, processId);
  }

  /** Detaches one executing tool call of one live subagent child session. */
  detachSubagentToolCall(childSessionId: string, toolCallId: string): ToolDetachResult {
    const host = this.replaced.hostOf(childSessionId);
    if (host) return host.detachSubagentToolCall?.(childSessionId, toolCallId) ?? "not_running";
    return this.subagentSessions.detachToolCall(childSessionId, toolCallId);
  }

  /** Host-initiated pin of one live child session's thinking level (see EnvironmentInterface.setBackgroundSubagentThinkingLevel). */
  setBackgroundSubagentThinkingLevel(childSessionId: string, level: ThinkingLevelName): boolean {
    const host = this.replaced.hostOf(childSessionId);
    if (host) return host.setBackgroundSubagentThinkingLevel?.(childSessionId, level) ?? false;
    return this.subagentSessions.bySessionId(childSessionId)?.setThinkingLevel(level) ?? false;
  }

  /** Attaches the single subagent run-state listener (see EnvironmentInterface.setSubagentStateListener); the manager's own listener is installed at construction and fans out to it. */
  setSubagentStateListener(listener: () => void): void {
    this.subagentStateListener = listener;
  }

  /** Attaches the single background-task state listener (see EnvironmentInterface.setBackgroundStateListener). Not buffered: the ping carries nothing, and a host reads the registries when it attaches. */
  setBackgroundStateListener(listener: () => void): void {
    this.bgStateListener = listener;
  }

  /** Attaches the host's session-lifetime fallback approval sink for child sessions (see EnvironmentInterface.setSubagentApprovalFallback). */
  setSubagentApprovalFallback(approve: ApproveFn): void {
    this.subagentSessions.setApprovalFallback((toolCall, context) =>
      this.bgDisposed
        ? Promise.resolve("deny")
        : context === undefined
          ? approve(toolCall)
          : approve(toolCall, context),
    );
    this.replaced.each((env) => env.setSubagentApprovalFallback?.(approve));
  }

  /**
   * A host touching a child proves a live-forwarding consumer exists, so attach the message
   * tap on first touch: the child's messages then reach the frontend the moment they are
   * produced instead of waiting for the model's next poll. Model-facing text buffering and
   * poll semantics are unchanged; background launches already attached this tap at launch.
   */
  private attachHostTap(session: {
    hasMessageTap: boolean;
    setMessageTap(tap: (msg: AmspRecord) => void): void;
  }): void {
    if (session.hasMessageTap) return;
    session.setMessageTap((msg) => this.emitBackgroundForward(msg));
  }

  /** Kills one background command process (whole process group) and drops it from the registry; false when the id is unknown (see EnvironmentInterface.killBackgroundCommand). */
  killBackgroundCommand(processId: string, opts?: { quiet?: boolean }): boolean {
    return (
      this.commandSessions.kill(processId, opts) ||
      this.replaced.some((env) => env.killBackgroundCommand?.(processId, opts))
    );
  }

  /**
   * Detach channels of the calls currently executing, keyed by tool_call_id: the only handle
   * a host has on one call. An entry lives exactly as long as its call — `executeTool`
   * registers one on entry and deletes it in its finalization — so an id that is not here is
   * a call that is not running. `detachable` is the tool's own declaration; a call whose tool
   * has no background form still gets an entry, so the registry can tell "nothing is running"
   * apart from "that tool cannot be detached".
   */
  private readonly inFlight = new Map<
    string,
    {
      detach: AbortController;
      detachable: boolean;
      name: string;
      startedAtMs: number;
      args: Record<string, unknown>;
      pid?: number | null;
      subagentSessionId?: string;
    }
  >();

  /**
   * Asks one executing call to continue as a background task (see
   * EnvironmentInterface.detachToolCall). Firing the controller is the whole action: the tool
   * observes it, registers its work and returns a handle. Idempotent — a second click on a
   * call still winding down fires an already-aborted controller and changes nothing.
   */
  detachToolCall(toolCallId: string): ToolDetachResult {
    const entry = this.inFlight.get(toolCallId);
    if (!entry) return this.replaced.detachToolCall(toolCallId);
    if (!entry.detachable) return "not_detachable";
    entry.detach.abort();
    return "detached";
  }

  /**
   * The calls currently executing (EnvironmentInterface.listToolCalls): what a task monitor
   * reads. Order is unspecified — the registry is a map; a render layer orders by its own key.
   * Argument metadata (`detail`, `description`) is extracted lazily here so normal tool execution
   * pays zero overhead when no task monitor is reading.
   */
  listToolCalls(): ToolCallListing[] {
    const own = [...this.inFlight.entries()].map(([toolCallId, entry]) => ({
      toolCallId,
      name: entry.name,
      startedAtMs: entry.startedAtMs,
      ...extractToolCallMeta(entry.args),
      ...(entry.pid !== undefined ? { pid: entry.pid } : {}),
      ...(entry.subagentSessionId !== undefined
        ? { subagentSessionId: entry.subagentSessionId }
        : {}),
    }));
    return [...own, ...this.replaced.all((env) => env.listToolCalls?.())];
  }

  /**
   * Lists tools available to the current Session, for context_engine to initialize GenerativeModel.
   * Only lists tools that have been assembled (i.e. supported by the registry) — tool names
   * unrecognized in config are not exposed to the LLM (consistent with the constructor);
   * the definition (description/parameters) treats **the config entry as the single source of
   * truth** — factories must not rewrite the definition at runtime; a tool whose behavior
   * depends on the session model reads the injected services instead (read_file consults
   * `services.visionDescriber`), and a config that wants separate entries per model class
   * annotates them with `forModel`.
   * Only exposes `{name, description, parameters}`, dropping permission/maxOutputLength.
   * MCP Server tools follow the builtin list: the first call connects the configured
   * servers and appends their discovered tools as `mcp__<server>__<tool>` entries
   * (unreachable servers are skipped with a stderr warning; see environment/mcp/).
   */
  async listTools(): Promise<ToolDefinition[]> {
    const builtin = this.toolConfig.customTools
      .filter((tool) => this.tools.has(tool.name))
      .map((tool) => ({
        name: tool.name,
        description: tool.description,
        ...(tool.parameters !== undefined ? { parameters: tool.parameters } : {}),
      }));
    if (!this.mcp) return builtin;
    return [...builtin, ...(await this.mcp.listTools())];
  }

  /** Per-server MCP connect outcomes, populated by the first listTools(); empty before it or without MCP. Feeds the mcp_connect_end event. */
  mcpConnectResults(): McpServerConnectResult[] {
    return this.mcp?.connectResults() ?? [];
  }

  /** Cancels an in-flight MCP connect attempt (user abort mid-connect): the next listTools() reconnects from scratch. No-op without MCP or when nothing is in flight. */
  cancelMcpConnect(): void {
    this.mcp?.cancelConnect();
  }

  /** Looks up a tool's permission level (for the frontend's permission-mode decisions); returns undefined for an unknown tool. MCP tools answer from their entry's `permission` after discovery, or from their own `readOnlyHint` annotation when the entry sets none. */
  toolPermission(name: string): ToolPermission | undefined {
    return (
      this.toolConfig.customTools.find((t) => t.name === name)?.permission ??
      this.mcp?.toolPermission(name)
    );
  }

  /**
   * Executes an approved tool call, streaming `partial_tool_call_output` and a final
   * `tool_call_output`; nested messages carrying origin pass through unchanged. Dispatches by
   * looking up the tool name; any exception collapses into an explanatory output — never throws.
   *
   * The priority for deciding the result's status is: user interruption > timeout > tool
   * throw > tool self-report. Interruption is determined by the `signal` held by Environment,
   * and is compatible with both a tool self-reporting aborted and an AbortError raised by the
   * interruption. An internal abort raised by a timeout does not count as a user interruption —
   * it's finalized as failed, with the timeout reason written into the output.
   * Docs: /docs/tools § "Execution contract".
   */
  async *executeTool(request: ToolExecutionRequest): AsyncGenerator<AmspRecord> {
    const host = this.replaced.hostOfCall(request.toolCall);
    if (host) return yield* this.replaced.execute(host, request);

    const payload = request.toolCall.payload;
    // tool_call_id is passed through unchanged, so context_engine and the LLM can associate the
    // request with its result.
    const toolCallId = payload.tool_call_id;
    const name = payload.name;

    // Every path is framed uniformly by Environment: entering execution emits start; the end
    // uniformly emits stop + the full message.
    yield partialToolCallOutput({ eventType: "start", toolCallId });

    // Builtin lookup first; an MCP-prefixed name resolves through the provider (which
    // connects on demand — resolution failures fall through to the unknown-tool reply).
    const tool = this.tools.get(name) ?? (await this.mcp?.resolveTool(name));
    if (!tool) {
      yield* emitFailure(toolCallId, `Unknown tool: ${name}`);
      return;
    }

    // Parse the tool's argument JSON; a parse failure collapses into an explanatory output
    // (also streamed, so the frontend can render it).
    let parsed: unknown;
    try {
      parsed = JSON.parse(payload.arguments);
    } catch (err) {
      yield* emitFailure(toolCallId, describeArgumentsError(name, payload.arguments, err));
      return;
    }

    const args =
      parsed !== null && typeof parsed === "object" ? (parsed as Record<string, unknown>) : {};

    const maxOutputLength = tool.definition.maxOutputLength ?? DEFAULT_MAX_OUTPUT_LENGTH;
    const timeoutMs = tool.definition.timeoutMs ?? DEFAULT_TOOL_TIMEOUT_MS;
    const signal = request.signal;

    // User interruption and tool timeout are merged into a single internal signal handed to the
    // tool: either one triggers abortion of execution.
    // The timeout constraint is enforced uniformly by Environment for all tools; the
    // tool only needs to respond to signal.
    const ac = new AbortController();
    if (signal?.aborted) ac.abort();
    const onAbort = (): void => ac.abort();
    signal?.addEventListener("abort", onAbort, { once: true });
    // Per-call detach channel, minted here so something outside the engine can reach ONE call
    // (see detachToolCall). Kept separate from `ac`: that signal means "stop", this one means
    // "hand your work back and let the turn close".
    const detachCtrl = new AbortController();
    this.inFlight.set(toolCallId, {
      detach: detachCtrl,
      detachable: tool.detachable === true,
      name,
      startedAtMs: Date.now(),
      args,
    });
    let timedOut = false;
    const timer =
      timeoutMs > 0
        ? setTimeout(() => {
            timedOut = true;
            ac.abort();
          }, timeoutMs)
        : null;
    timer?.unref?.();

    // Consume the tool stream: the head window is forwarded live, text past it is withheld into
    // a bounded rolling tail; nested messages pass through; manual iteration to capture the
    // generator's return value.
    // maxOutputLength <= 0 disables the budget entirely (same semantics as timeoutMs).
    const truncationEnabled = maxOutputLength > 0;
    const headBudget = truncationEnabled
      ? Math.floor(maxOutputLength / 2)
      : Number.POSITIVE_INFINITY;
    const tailBudget = truncationEnabled ? maxOutputLength - headBudget : 0;
    // Tail window plus slack: one char for the head's surrogate retraction and one more so a
    // run that ends exactly on the budget boundary never evicts — a within-budget run must
    // flush its withheld text verbatim.
    const withheldCapacity = tailBudget + 2;
    let streamed = ""; // Head window forwarded so far (<= headBudget)
    let headClosed = false; // Once true, nothing more streams live; all further text is withheld
    let withheld = ""; // Rolling buffer of text past the head window (<= withheldCapacity)
    let contentLen = 0; // Total length of content produced by the tool (including evicted parts)
    let toolOutput: string | null = null; // Fallback: content basis when the tool produces a full message itself
    let selfReported: ToolStatus | undefined; // Tool's self-reported status (return value takes priority over the full message)
    let selfNote: string | null = null; // Tool's self-reported end marker (e.g. exit code), appended outside truncation
    let selfImages: string[] | undefined; // Tool's self-reported images (data URL), carried via a single streamed delta and the full message
    let thrown: unknown = null;
    // Created lazily on the first delta that takes the total past the budget when this
    // Environment has a Session scratchpad. It captures the tool's complete text before the
    // rolling tail evicts the middle, but does not alter the model/frontend stream.
    let archiveCapture: TruncatedToolOutputCapture | null = null;
    const gen = tool.execute(args, {
      workspaceDir: this.workspaceDir,
      toolCallId,
      signal: ac.signal,
      detachSignal: detachCtrl.signal,
      // The file system a file tool works through, decided from the Session's confiner
      // when the tool first touches a file (see fileSystem below).
      fs: lazyToolFs(() => this.fileSystem()),
      onSpawnPid: (pid) => {
        const entry = this.inFlight.get(toolCallId);
        if (entry) entry.pid = pid;
      },
      onSubagentSession: (subagentSessionId) => {
        const entry = this.inFlight.get(toolCallId);
        if (entry) entry.subagentSessionId = subagentSessionId;
      },
      // Pass through the parent's approve callback (run_subagent uses it so the child Session
      // inherits the parent's approval mode; other tools ignore it).
      ...(request.approve ? { approve: request.approve } : {}),
    });
    try {
      for (;;) {
        const res = await gen.next();
        if (res.done) {
          const result: ToolResult | void = res.value;
          if (result?.status) selfReported = result.status;
          if (result?.note) selfNote = result.note;
          if (result?.images && result.images.length > 0) selfImages = result.images;
          break;
        }
        const out = res.value;
        if (out.origin && out.origin.length > 0) {
          yield out; // Nested session message: pass through unchanged, not part of this tool's output/finalization
          continue;
        }
        const p = out.payload as {
          type?: string;
          event_type?: string;
          status?: string;
          output?: string;
        };
        if (p.type === "partial_tool_call_output") {
          // Only takes delta content; start/stop are ignored (framing is uniformly handled by Environment).
          if (p.event_type !== "delta" || !p.output) continue;
          contentLen += p.output.length;
          if (
            truncationEnabled &&
            contentLen > maxOutputLength &&
            this.truncatedToolOutputArchive
          ) {
            if (!archiveCapture) {
              archiveCapture = this.truncatedToolOutputArchive.startCapture();
              // `streamed` then `withheld` is exactly the tool text accepted before this delta:
              // forwarding stops for good once the head window closes, so the two segments are
              // contiguous. Appending them once, then every complete current/future delta,
              // reconstructs the pre-truncation tool text without changing what is forwarded.
              archiveCapture.append(streamed);
              archiveCapture.append(withheld);
            }
            archiveCapture.append(p.output);
          }
          let rest = p.output;
          if (!headClosed) {
            const room = headBudget - streamed.length;
            if (rest.length < room) {
              streamed += rest;
              // Rebuild the delta: tool_call_id is uniformly enforced by Environment, never trusting the tool's own value.
              yield partialToolCallOutput({
                eventType: "delta",
                output: rest,
                toolCallId,
              });
              rest = "";
            } else {
              headClosed = true;
              let chunk = rest.slice(0, room);
              // The closed head must not end on a pairable high surrogate: its low half would
              // otherwise sit across the marker or in the dropped middle. Withholding it keeps
              // the pair whole — the finalization flush reunites the two halves whenever the
              // boundary region survives.
              if (chunk !== "" && isHighSurrogate(chunk.charCodeAt(chunk.length - 1))) {
                chunk = chunk.slice(0, -1);
              }
              if (chunk !== "") {
                streamed += chunk;
                yield partialToolCallOutput({
                  eventType: "delta",
                  output: chunk,
                  toolCallId,
                });
              }
              rest = rest.slice(chunk.length);
            }
          }
          if (rest !== "") {
            withheld += rest;
            if (withheld.length > withheldCapacity) {
              withheld = withheld.slice(withheld.length - withheldCapacity);
            }
          }
        } else if (p.type === "tool_call_output") {
          // Fallback: if the tool still produces a full message, use it as the basis for content and status (not needed under the new contract).
          toolOutput = p.output ?? "";
          if (
            maxOutputLength > 0 &&
            toolOutput.length > maxOutputLength &&
            this.truncatedToolOutputArchive
          ) {
            if (!archiveCapture) {
              archiveCapture = this.truncatedToolOutputArchive.startCapture();
            }
            // A compatibility tool's complete message is Environment's content basis, so it
            // also becomes the recovery basis instead of any deltas it happened to emit.
            archiveCapture.replace(toolOutput);
          }
          if (selfReported === undefined && p.status) {
            selfReported = p.status as ToolStatus;
          }
        } else {
          // Other message types without origin: protocol misuse, ignore and warn (keep the parent stream clean).
          process.stderr.write(
            `[penguin] tool "${name}" yielded unexpected message type "${p.type}"; ignored.\n`,
          );
        }
      }
    } catch (err) {
      // A tool throw also collapses into the uniform finalization: keep already-streamed content, don't discard produced output.
      thrown = err;
    } finally {
      if (timer) clearTimeout(timer);
      signal?.removeEventListener("abort", onAbort);
      // The call is over: a detach arriving from here on has nothing to act on and must
      // answer "not running" rather than firing a controller nobody is listening to.
      this.inFlight.delete(toolCallId);
    }

    // Uniform finalization. Content basis = the tool's self-produced full message (fallback
    // path) or the forwarded head plus the withheld tail. A within-budget run flushes the
    // withheld text verbatim; an over-budget run keeps the head and tail windows around a
    // counting marker. Markers and notes are then appended in turn, all made up via streamed
    // deltas — streamed concatenation == the full message.
    let visible: string;
    let truncated: boolean;
    if (toolOutput !== null) {
      ({ visible, truncated } = boundVisible(toolOutput, headBudget, tailBudget));
    } else if (!truncationEnabled || contentLen <= maxOutputLength) {
      // The rolling buffer never evicts within budget, so this is the complete tool text.
      visible = streamed + withheld;
      truncated = false;
    } else {
      let tail = withheld.slice(withheld.length - tailBudget);
      if (tail !== "" && isLowSurrogate(tail.charCodeAt(0))) tail = tail.slice(1);
      visible = joinVisibleParts(
        streamed,
        truncationMarker(streamed.length, tail.length, contentLen),
        tail,
      );
      truncated = true;
    }
    // Freeze the tool's terminal facts before auxiliary archive I/O. A user abort arriving
    // while the file is being written must not reclassify an already-finished tool.
    const aborted =
      signal?.aborted === true ||
      (!timedOut &&
        (selfReported === "aborted" ||
          (thrown as { name?: string } | null)?.name === "AbortError"));
    let archiveResult: TruncatedToolOutputArchiveSaveResult | null = null;
    if (truncated && archiveCapture) {
      // Both truncation paths initialize this capture at the exact point they first exceed the
      // visible cap, so a truncated call with a Session scratchpad always has one to save. A
      // standalone Environment has no capture and retains truncation-only behavior.
      archiveResult = await archiveCapture.save(name, toolCallId);
    } else {
      archiveCapture?.cancel();
    }

    let status: ToolStatus;
    const notes: string[] = [];
    if (truncated) {
      if (archiveResult?.status === "saved") {
        const archivePath = modelVisiblePath(archiveResult.path);
        if (archiveResult.archiveTruncated) {
          const limitMiB = Math.ceil(TRUNCATED_TOOL_OUTPUT_FILE_LIMIT_BYTES / (1024 * 1024));
          notes.push(
            `[output archived (${limitMiB} MiB limit; head and tail kept): ${archivePath}]`,
          );
        } else {
          notes.push(`[output archived: ${archivePath}]`);
        }
      } else if (archiveResult?.status === "failed") {
        notes.push(`[output archive failed: ${archiveResult.code}]`);
      }
    }
    // The tool's self-reported end marker (e.g. exit code): appended outside the budget — as a
    // content delta it could be evicted from the tail window by trailing output, and the model
    // would misread a command that failed after printing lots of output as successful.
    if (selfNote) {
      notes.push(selfNote);
    }
    if (aborted) {
      status = "aborted";
      notes.push(TOOL_ABORTED_NOTE);
    } else if (timedOut) {
      // A tool timeout or error is definitive for this call — nothing in the harness
      // retries a tool, so the result is fed back to the model as fatal.
      status = "fatal";
      notes.push(`[tool timeout: exceeded ${timeoutMs}ms]`);
    } else if (thrown != null) {
      status = "fatal";
      notes.push(`[tool error] ${thrown instanceof Error ? thrown.message : String(thrown)}`);
    } else {
      status = selfReported ?? "completed";
    }
    // The tool's reply must never be empty: an empty tool_result leaves the model unable to
    // tell "silent success" apart from "call failed", and some Providers outright reject empty
    // content blocks.
    if (visible === "" && notes.length === 0) {
      notes.push(TOOL_EMPTY_NOTE);
    }
    const noteText = notes.join("\n");
    const fullOutput = noteText ? appendNote(visible, noteText) : visible;

    // Compensating content delta: everything in the visible content beyond the already-forwarded
    // head — the withheld flush, the marker plus the tail window, or a fallback full message (if
    // the tool is internally inconsistent, the full message wins — no further reconciliation).
    const compensation = visible.startsWith(streamed) ? visible.slice(streamed.length) : "";
    if (compensation) {
      yield partialToolCallOutput({
        eventType: "delta",
        output: compensation,
        toolCallId,
      });
    }
    if (noteText) {
      yield partialToolCallOutput({
        eventType: "delta",
        output: noteSuffix(visible, noteText),
        toolCallId,
      });
    }
    // Images are made up via streaming: images are not delta'd — a single delta carries them
    // all at once right before stop, and the full message carries them again — satisfying
    // "streamed concatenation == full message" the same way text does (truncation only applies
    // to text, never touches images).
    // Only carried on normal completion; interruption/timeout/error paths carry no images, to keep finalization simple.
    const images = status === "completed" ? selfImages : undefined;
    if (images) {
      yield partialToolCallOutput({ eventType: "delta", toolCallId, images });
    }
    yield partialToolCallOutput({ eventType: "stop", toolCallId });
    yield toolCallOutput({
      output: fullOutput,
      toolCallId,
      status,
      ...(images ? { images } : {}),
    });
  }
}

/** Upfront failure (unknown tool/argument parse failure): delta(explanation) -> stop -> full failed output (start already emitted by the caller). */
function* emitFailure(toolCallId: string, message: string): Generator<AmspRecord> {
  yield partialToolCallOutput({ eventType: "delta", output: message, toolCallId });
  yield partialToolCallOutput({ eventType: "stop", toolCallId });
  yield toolCallOutput({ output: message, toolCallId, status: "fatal" });
}
