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
 * The **framing and finalization** of the tool stream is handled uniformly by Environment, with
 * one concern per file in `execution/`:
 * - Entering execution immediately emits `start`; the tool only needs to yield output deltas
 *   (its own start/stop are ignored);
 * - A call starts after the earlier file writes of its turn that it can see; all else runs side
 *   by side (`call-order.ts`);
 * - The call ends with its tool, or without it when the tool does not heed a stop or its
 *   timeout (`running-call.ts`);
 * - Output is bounded online by maxOutputLength as head and tail windows (`output-window.ts`).
 *   The truncation marker, the tool's self-reported end marker (`ToolResult.note`, e.g. exit
 *   code), and timeout/interruption/error markers (`outcome.ts`) are all emitted as part of the
 *   stream — **the content produced by concatenating streamed chunks matches the full message
 *   exactly**;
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
import { lazyToolFs } from "./tools/fs-port.js";
import type { ToolFs } from "./tools/fs-port.js";
import { hostFs } from "./tools/host-fs.js";
import { McpToolProvider } from "./mcp/provider.js";
import { CommandSessionManager } from "./tools/command/index.js";
import { SubagentSessionManager } from "./tools/subagent/index.js";
import { CallOrder } from "./execution/call-order.js";
import { archiveMarker, closingText, judge } from "./execution/outcome.js";
import { OutputWindow } from "./execution/output-window.js";
import { RunningCall } from "./execution/running-call.js";
import { TruncatedToolOutputArchive } from "./truncated-tool-output-archive.js";

/** Default cap on tool output truncation (characters). */
const DEFAULT_MAX_OUTPUT_LENGTH = 16000;

/** Default timeout cap for a single tool call (milliseconds); <=0 disables it (every tool must be bound by timeoutMs). */
const DEFAULT_TOOL_TIMEOUT_MS = 120000;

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
 * The call's argument object, and what is wrong with it when it is not JSON. The normal
 * pipeline never meets such a fault: bad JSON already throws during MMSP's parsing stage, and
 * the LLM layer finalizes it as malformed for the engine to reconnect (see
 * generative-model.ts). This is the public interface's own fallback.
 */
function parseArguments(
  name: string,
  json: string,
): { args: Record<string, unknown>; fault?: string } {
  try {
    const parsed: unknown = JSON.parse(json);
    const isObject = parsed !== null && typeof parsed === "object";
    return { args: isObject ? (parsed as Record<string, unknown>) : {} };
  } catch (err) {
    const fault =
      json.trim() === ""
        ? "the arguments field is empty. Re-issue the call with a complete JSON object."
        : `the arguments are not valid JSON (${err instanceof Error ? err.message : String(err)}). Re-issue the call with one complete, valid JSON object.`;
    return { args: {}, fault: `Tool call "${name}" failed: ${fault}` };
  }
}

/** How long the spare file helper stays without work (ms): a process is not kept for a disk that is well again. */
const SPARE_HELPER_IDLE_MS = 60_000;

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
  /** The file tools' helper outside the sandbox: at work only while this process's file threads hang (see tools/host-fs.ts). */
  private readonly spareFsHost = new SandboxedFsHost(undefined, SPARE_HELPER_IDLE_MS);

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
   * work through, started from that very answer (see fs-worker.ts). The port is for one call:
   * its operations end with `signal`.
   */
  private fileSystem(signal: AbortSignal): ToolFs {
    const argv = fsWorkerArgv();
    const host = hostFs(() => this.spareFsHost.portFor({ argv }, signal), signal);
    const confiner = this.confineSpawn?.() ?? null;
    if (confiner === null) return host;
    const confined = confiner(argv, {
      cwd: this.workspaceDir,
      workspaceDir: this.workspaceDir,
      ...(this.sessionScratchpadDir !== null ? { scratchpadDir: this.sessionScratchpadDir } : {}),
    });
    const unchanged =
      confined.env === undefined &&
      confined.argv.length === argv.length &&
      confined.argv.every((arg, i) => arg === argv[i]);
    if (unchanged) return host;
    return {
      ...this.fsHost.portFor(confined, signal),
      sandboxed: true,
      hostRealpath: host.realpath,
    };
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

  /** Releases runtime resources held by Environment: finalizes all managed background sessions (command and subagent), closes MCP clients (stdio server processes included) and stops the file tools' helpers. Idempotent. */
  dispose(): Promise<void> {
    // Suppress completion reports first: dispose kills the remaining background sessions, and
    // their exits must not masquerade as task completions after the Session has ended.
    this.bgDisposed = true;
    this.bgBuffer = [];
    this.bgFwdBuffer = [];
    this.commandSessions.dispose();
    const settled = this.subagentSessions.dispose();
    this.mcp?.closeQuietly();
    this.fsHost.dispose();
    this.spareFsHost.dispose();
    return settled;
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
    return this.commandSessions.list().map(({ processId, session }) => ({
      processId,
      pid: session.pid,
      cmd: session.cmd,
      cwd: session.cwd,
      startedAt: session.startedAt,
      running: session.running,
      ...(session.serviceUrl !== null ? { serviceUrl: session.serviceUrl } : {}),
    }));
  }

  /** Refreshes the listen-port probes behind serviceUrl (running sessions only; each internally TTL-cached and time-bounded — see EnvironmentInterface). */
  async probeBackgroundCommandServices(): Promise<void> {
    await Promise.all(
      this.commandSessions.list().map(({ session }) => session.refreshServiceProbe()),
    );
  }

  disposeSubagents(reason?: unknown): Promise<void> {
    return this.subagentSessions.dispose(reason);
  }

  hasRunningBackgroundSubagents(): boolean {
    return this.subagentSessions.hasRunning();
  }

  /** Whether a command or child that will report its completion is still running (see EnvironmentInterface.hasReportingBackgroundWork). */
  hasReportingBackgroundWork(): boolean {
    const command = this.commandSessions
      .list()
      .some(({ session }) => session.running && session.hasExitReport);
    return command || this.subagentSessions.hasReportingRound();
  }

  /** All live subagent child sessions, foreground-window ones included (see EnvironmentInterface.listBackgroundSubagents). */
  listBackgroundSubagents(): BackgroundSubagentInfo[] {
    return this.subagentSessions.listLive();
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
    const agentId = opts?.resume?.agentId;
    const runner = this.subagentRunner;
    if (agentId === undefined || !runner?.resume || this.subagentSessions.isDisposed) {
      return "gone";
    }
    // Same admission rule as a spawn: never evict a running child to make room.
    if (!this.subagentSessions.makeRoom()) return "busy";
    const session = await this.subagentSessions
      .restore({ sessionId: childSessionId, agentId }, runner, opts?.resume?.subagentId)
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
  }

  /** Host-initiated abort of one child session's current run (see EnvironmentInterface.abortBackgroundSubagentRun). */
  abortBackgroundSubagentRun(childSessionId: string): boolean {
    const session = this.subagentSessions.bySessionId(childSessionId);
    if (!session) return this.subagentSessions.abortNestedRun(childSessionId);
    this.attachHostTap(session);
    return session.abortRun();
  }

  /** Executing tool calls of one live subagent child session. */
  listSubagentToolCalls(childSessionId: string): ToolCallListing[] {
    return this.subagentSessions.listToolCalls(childSessionId);
  }

  /** Background command processes owned by one live subagent child session. */
  listSubagentBackgroundCommands(childSessionId: string): BackgroundCommandInfo[] {
    return this.subagentSessions.listBackgroundCommands(childSessionId);
  }

  /** Kills one background command process of one live subagent child session. */
  killSubagentBackgroundCommand(childSessionId: string, processId: string): boolean {
    return this.subagentSessions.killBackgroundCommand(childSessionId, processId);
  }

  /** Detaches one executing tool call of one live subagent child session. */
  detachSubagentToolCall(childSessionId: string, toolCallId: string): ToolDetachResult {
    return this.subagentSessions.detachToolCall(childSessionId, toolCallId);
  }

  /** Host-initiated pin of one live child session's thinking level (see EnvironmentInterface.setBackgroundSubagentThinkingLevel). */
  setBackgroundSubagentThinkingLevel(childSessionId: string, level: ThinkingLevelName): boolean {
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

  /** Kills one background command process (whole process group) and drops it from the registry; false when the id is unknown. */
  killBackgroundCommand(processId: string): boolean {
    return this.commandSessions.kill(processId);
  }

  /**
   * The calls currently executing, keyed by tool_call_id: the only handle a host has on one
   * call. An entry lives exactly as long as its call — `executeTool` registers one before the
   * tool starts and deletes it when the tool is done — so an id that is not here is a call that
   * is not running. A call whose tool has no background form still gets an entry, so the
   * registry can tell "nothing is running" apart from "that tool cannot be detached".
   */
  private readonly inFlight = new Map<string, RunningCall>();

  /** The place of each unfinished call among the calls of its turn (see execution/call-order.ts). */
  private readonly callOrder = new CallOrder();

  /**
   * Asks one executing call to continue as a background task (see
   * EnvironmentInterface.detachToolCall). Firing the controller is the whole action: the tool
   * observes it, registers its work and returns a handle. Idempotent — a second click on a
   * call still winding down fires an already-aborted controller and changes nothing.
   */
  detachToolCall(toolCallId: string): ToolDetachResult {
    const entry = this.inFlight.get(toolCallId);
    if (!entry) return "not_running";
    if (!entry.detachable) return "not_detachable";
    entry.detach();
    return "detached";
  }

  /**
   * The calls currently executing (EnvironmentInterface.listToolCalls): what a task monitor
   * reads. Order is unspecified — the registry is a map; a render layer orders by its own key.
   * Argument metadata (`detail`, `description`) is extracted lazily here so normal tool execution
   * pays zero overhead when no task monitor is reading.
   */
  listToolCalls(): ToolCallListing[] {
    return [...this.inFlight.entries()].map(([toolCallId, entry]) => ({
      toolCallId,
      name: entry.name,
      startedAtMs: entry.startedAtMs,
      ...extractToolCallMeta(entry.args),
      ...(entry.pid !== undefined ? { pid: entry.pid } : {}),
      ...(entry.subagentSessionId !== undefined
        ? { subagentSessionId: entry.subagentSessionId }
        : {}),
    }));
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
   * How the result's status is decided is `judge`'s (execution/outcome.ts).
   * Docs: /docs/tools § "Execution contract".
   */
  async *executeTool(request: ToolExecutionRequest): AsyncGenerator<AmspRecord> {
    // tool_call_id is passed through unchanged, so context_engine and the LLM can associate the
    // request with its result.
    const { tool_call_id: toolCallId, name, arguments: json } = request.toolCall.payload;
    const delta = (output: string): AmspRecord =>
      partialToolCallOutput({ eventType: "delta", output, toolCallId });
    const { args, fault } = parseArguments(name, json);
    // Nothing may be awaited before this line: the engine starts a turn's calls in the order
    // the model wrote them, and that is the order places are given in.
    const place = this.callOrder.enter(
      this.tools.get(name)?.fileAccess?.(args, this.workspaceDir) ?? "any",
    );
    const call = new RunningCall(name, args, request.signal);
    const end = (): void => {
      call.end();
      // A detach arriving from here on has nothing to act on and must answer "not running".
      if (this.inFlight.get(toolCallId) === call) this.inFlight.delete(toolCallId);
      place.leave();
    };

    try {
      // Every path is framed uniformly by Environment: entering execution emits start; the end
      // uniformly emits stop + the full message.
      yield partialToolCallOutput({ eventType: "start", toolCallId });

      // Builtin lookup first; an MCP-prefixed name resolves through the provider (which
      // connects on demand — a server that does not answer leaves the name unknown).
      let tool: BuiltinTool | undefined;
      let failure: string | undefined;
      try {
        tool = this.tools.get(name) ?? (await this.mcp?.resolveTool(name));
        failure = tool ? fault : `Unknown tool: ${name}`;
      } catch (err) {
        failure = `[tool error] ${err instanceof Error ? err.message : String(err)}`;
      }
      if (!tool || failure !== undefined) {
        const output = failure ?? "";
        yield delta(output);
        yield partialToolCallOutput({ eventType: "stop", toolCallId });
        yield toolCallOutput({ output, toolCallId, status: "fatal" });
        return;
      }

      if (place.turn) await call.wait(place.turn);
      // Known to the host only now: a call that waits for its turn has nothing to hand over yet.
      call.detachable = tool.detachable === true;
      this.inFlight.set(toolCallId, call);
      const run = tool.execute(args, {
        workspaceDir: this.workspaceDir,
        toolCallId,
        signal: call.signal,
        detachSignal: call.detachSignal,
        // The file system a file tool works through, decided from the Session's confiner
        // when the tool first touches a file (see fileSystem below).
        fs: lazyToolFs(() => this.fileSystem(call.signal)),
        onSpawnPid: (pid) => (call.pid = pid),
        onSubagentSession: (sessionId) => (call.subagentSessionId = sessionId),
        // Pass through the parent's approve callback (run_subagent uses it so the child Session
        // inherits the parent's approval mode; other tools ignore it).
        ...(request.approve ? { approve: request.approve } : {}),
      });
      // Every tool is bound by a time limit, enforced here for all of them: the tool only needs
      // to respond to its signal.
      call.begin(run, tool.definition.timeoutMs ?? DEFAULT_TOOL_TIMEOUT_MS);

      const output = new OutputWindow(
        tool.definition.maxOutputLength ?? DEFAULT_MAX_OUTPUT_LENGTH,
        this.truncatedToolOutputArchive,
      );
      let result: ToolResult | undefined;
      let thrown: unknown = null;
      let messageStatus: ToolStatus | undefined; // The status of a complete message the tool made itself
      try {
        // Iterated by hand for the generator's return value.
        for (;;) {
          const step = await call.next();
          if (step === null) break; // The tool heeds no signal: the call ends without it
          if (step.done) {
            result = step.value ?? undefined;
            break;
          }
          const out = step.value;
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
            // Only takes delta content; start/stop are ignored (framing is uniformly handled by
            // Environment). The delta is rebuilt: tool_call_id is uniformly enforced by
            // Environment, never trusting the tool's own value.
            if (p.event_type !== "delta" || !p.output) continue;
            const live = output.push(p.output);
            if (live !== "") yield delta(live);
          } else if (p.type === "tool_call_output") {
            // Fallback: if the tool still produces a full message, use it as the basis for content and status (not needed under the new contract).
            output.replace(p.output ?? "");
            messageStatus ??= p.status as ToolStatus | undefined;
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
      }
      end();

      // The outcome is settled before the archive is written: a stop that arrives meanwhile must
      // not reclassify a call whose tool has finished.
      const { status, marker } = judge({
        stopped: call.stopped,
        timedOutAfterMs: call.timedOutAfterMs,
        thrown,
        reported: result?.status ?? messageStatus,
      });
      const { visible, rest, capture } = output.close();
      const markers: string[] = [];
      if (capture) markers.push(archiveMarker(await capture.save(name, toolCallId)));
      if (result?.note) markers.push(result.note);
      if (marker !== undefined) markers.push(marker);
      const closing = closingText(visible, markers);
      if (rest !== "") yield delta(rest);
      if (closing !== "") yield delta(closing);
      // Images are not delta'd: a single delta carries them all right before stop, and the full
      // message carries them again. Only a call that completed has any.
      const images = status === "completed" && result?.images?.length ? result.images : undefined;
      if (images) yield partialToolCallOutput({ eventType: "delta", toolCallId, images });
      yield partialToolCallOutput({ eventType: "stop", toolCallId });
      yield toolCallOutput({
        output: visible + closing,
        toolCallId,
        status,
        ...(images ? { images } : {}),
      });
    } finally {
      end(); // For a caller that stopped listening halfway
    }
  }
}
