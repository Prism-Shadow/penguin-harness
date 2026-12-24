/**
 * One step of a round as a kit `Trace` line, the way an agent's steps read in the chat: an icon in
 * the colour the timeline gives the same thing, what happened in the reader's words, a one-line
 * preview, how long it took and when it began. A step may join several records (trace-steps.ts): a
 * call with the decision on it and its output, a request with its usage and its end.
 *
 * Opened, the line lists the names the file gives its records, then the records themselves (text
 * and thinking through Markdown, tool arguments and output in a code block, usage as a bucket
 * table, session_meta as its fields and its system prompt, a toolset as a list of tools) instead
 * of raw JSON. A step that failed marks its line as an error and says so; one that completed
 * carries no mark.
 *
 * Linked highlighting with the timeline: a matched line gets the accent fill, never an outline;
 * only one line lights up at a time (each has its own rowKey).
 */
import { useState, type ComponentType, type ReactNode, type SVGProps } from "react";
import {
  Badge,
  CodeBlock,
  CodeBlockContent,
  DescriptionList,
  DescriptionListDetails,
  DescriptionListItem,
  DescriptionListTerm,
  ImageLightbox,
  ImageLightboxContent,
  ImageLightboxTrigger,
  Markdown,
  MetaLine,
  MetaLineItem,
  Status,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  Trace,
  TraceCollapsible,
  TraceCollapsibleContent,
  TraceCollapsibleTrigger,
  TraceDescription,
  TraceMeta,
  TraceTarget,
  TraceIcon,
  TraceLine,
  TraceTitle,
  type RunStatus,
} from "@prismshadow/penguin-kit";
import {
  ArrowLeftIcon,
  ArrowRightIcon,
  BotIcon,
  BracesIcon,
  ChartColumnIcon,
  CircleAlertIcon,
  CircleStopIcon,
  FileTextIcon,
  FishingHookIcon,
  ImageIcon,
  LightbulbIcon,
  MessageSquareTextIcon,
  PlayIcon,
  PlugIcon,
  ShieldCheckIcon,
  ShrinkIcon,
  SlidersHorizontalIcon,
  SquareTerminalIcon,
  TargetIcon,
  WrenchIcon,
} from "lucide-react";
import {
  S,
  formatTime,
  humanizeDuration,
  humanizeTokens,
  toolDisplayName,
} from "@prismshadow/penguin-web/internal";
import {
  toolHeaderDetails,
  toolRowDetails,
} from "@prismshadow/penguin-library-session/web/chat/tool-call-card";
import { updatedModel } from "@prismshadow/amsp";
import { parseAudioFileReference } from "@prismshadow/amsp/records";
import type { AmspRecord } from "@prismshadow/amsp";
import { levelChangeText, type LevelChange } from "./trace-levels";
import {
  beginOf,
  partOf,
  payloadOf,
  stepDurationMs,
  stepState,
  typeOf,
  type StepState,
  type TraceStep,
} from "./trace-steps";

/**
 * The icon of each event type; a type not listed wears the circled exclamation. Where the chat
 * already has a mark for the same thing, the event wears it: the stopped circle for an abort,
 * the squeeze for compaction, the bot for a subagent.
 */
const TYPE_ICON: Record<string, ComponentType<SVGProps<SVGSVGElement>>> = {
  text: MessageSquareTextIcon,
  thinking: LightbulbIcon,
  image_url: ImageIcon,
  inline_data: ImageIcon,
  tool_call: WrenchIcon,
  tool_call_output: SquareTerminalIcon,
  token_usage: ChartColumnIcon,
  request_begin: ArrowRightIcon,
  request_end: ArrowLeftIcon,
  // A Task's pair: it starts, and it reached its end (however it ended — the records inside say).
  task_begin: PlayIcon,
  task_end: TargetIcon,
  approval_decision: ShieldCheckIcon,
  compaction_begin: ShrinkIcon,
  compaction_end: ShrinkIcon,
  abort: CircleStopIcon,
  subagent: BotIcon,
  // A hook's answer: the hook the settings tab and the harness card use.
  hook: FishingHookIcon,
  // MCP connect pair: a plug; tool_list_ready reuses the wrench (a toolset record).
  mcp_connect_begin: PlugIcon,
  mcp_connect_end: PlugIcon,
  tool_list_ready: WrenchIcon,
  // A Session setting changed: the settings sliders.
  session_update: SlidersHorizontalIcon,
};

/** The timeline's colours (timeline-chart.tsx), so a row and its bar are seen to be the same thing. */
const TYPE_KIND: Readonly<Record<string, 1 | 4 | 6>> = {
  thinking: 4,
  tool_call: 1,
  tool_call_output: 1,
};

const kindOf = (msg: AmspRecord): 1 | 4 | 6 | undefined =>
  typeOf(msg) === "text" && payloadOf(msg)["role"] === "assistant" ? 6 : TYPE_KIND[typeOf(msg)];

function TypeIcon({ type }: { type: string }) {
  const Icon = TYPE_ICON[type] ?? CircleAlertIcon;
  return <Icon />;
}

/** What a step's line says after its icon. */
export interface StepLine {
  /** What happened, in the reader's words. */
  title: string;
  /** What it was about, on one line. */
  target: string;
  /** The target is code (a command, a path). */
  code?: boolean;
}

const oneLine = (text: string): string => text.slice(0, 400).replace(/\s+/g, " ").trim();

const words = (parts: readonly unknown[]): string =>
  parts
    .filter((p) => p !== undefined && p !== null && p !== false && p !== "")
    .map(String)
    .join(" · ");

/** A thinking level by its name in the reader's language; a level this app does not know as recorded. */
const levelName = (level: string): string => S.chat.thinkingLevelNames[level] ?? level;

/** A step's title and preview. `change`: the thinking level its request is the first to go out at. */
export function stepLine(step: TraceStep, aliased: boolean, change?: LevelChange): StepLine {
  const T = S.traces.steps;
  const first = step.records[0]!;
  const p = payloadOf(first);
  switch (typeOf(first)) {
    case "session_meta":
      return { title: T.sessionMeta, target: String(p["model_id"] ?? "") };
    case "task_begin":
      return { title: T.taskBegin, target: "" };
    case "task_end":
      return { title: T.taskEnd, target: "" };
    case "text":
      return {
        title: p["role"] === "assistant" ? S.traces.kindModelReply : T.userMessage,
        target: oneLine(String(p["text"] ?? "")),
      };
    case "thinking":
      return { title: S.traces.kindThinking, target: oneLine(String(p["thinking"] ?? "")) };
    case "image_url":
      return { title: T.image, target: "" };
    case "inline_data": {
      const mime = String(p["mime_type"] ?? "");
      if (!mime.startsWith("audio/")) return { title: T.image, target: mime };
      // A clip recorded by reference names its scratchpad file (PRFC-0041).
      return { title: T.audio, target: parseAudioFileReference(String(p["data"] ?? "")) ?? mime };
    }
    case "tool_call": {
      const name = String(p["name"] ?? "");
      const args = p["arguments"];
      const json = typeof args === "string" ? args : JSON.stringify(args ?? {});
      const { description, target } = toolRowDetails(name, json).shown;
      // The whole path is in the arguments, one press away.
      const path = toolHeaderDetails(name, json).path;
      return {
        title: toolDisplayName(name, aliased) || S.chat.unknownTool,
        target: words([description, path?.short ?? target?.text]),
        code: description === undefined && target?.code === true,
      };
    }
    case "tool_call_output":
      return { title: T.toolOutput, target: oneLine(String(p["output"] ?? "")) };
    case "approval_decision":
      return { title: T.approval, target: decisionWord(p["decision"]) };
    case "request_begin": {
      const usage = partOf(step, "token_usage");
      const used = usage && (payloadOf(usage)["request"] as Record<string, number> | undefined);
      return {
        title: T.request,
        target: words([
          oneLine(String(failureOf(step) ?? "")),
          change && `${S.chat.thinkingLevel} ${levelChangeText(change, levelName)}`,
          used && `${T.input} ${humanizeTokens((used.cache_read ?? 0) + (used.cache_write ?? 0))}`,
          used && `${T.output} ${humanizeTokens(used.output ?? 0)}`,
        ]),
      };
    }
    case "request_end":
      return { title: T.requestEnd, target: "" };
    case "token_usage": {
      const total = (p["request"] as { total?: number } | undefined)?.total ?? 0;
      return { title: T.usage, target: humanizeTokens(total) };
    }
    case "compaction_begin":
    case "compaction_end":
      return { title: S.chat.compactionTitle(String(p["mode"])), target: "" };
    case "mcp_connect_begin":
    case "mcp_connect_end": {
      const end = partOf(step, "mcp_connect_end");
      const results = end ? payloadOf(end)["results"] : undefined;
      const servers = Array.isArray(p["servers"])
        ? p["servers"].map(String)
        : Array.isArray(results)
          ? (results as { server?: string }[]).map((r) => String(r.server))
          : [];
      return { title: T.mcpConnect, target: servers.join(", ") };
    }
    case "tool_list_ready":
      return {
        title: T.toolList,
        target: Array.isArray(p["tools"]) ? T.toolCount(p["tools"].length) : "",
      };
    case "abort":
      // Live events carry the unified pair; legacy Traces spell the cause as `reason` prose.
      return {
        title: S.chat.workStopped,
        target: oneLine(words([p["error_message"] ?? p["reason"] ?? p["error_code"]])),
      };
    case "hook":
      return {
        title: S.traces.steps.hook,
        target: oneLine(words([p["name"], p["reason"]])),
      };
    case "subagent":
      return { title: S.chat.toolAliases["run_subagent"]!, target: String(p["session_id"] ?? "") };
    case "session_update": {
      // The one setting it carries today: the model the conversation's next context opens on.
      const model = updatedModel(first);
      return {
        title: S.traces.sessionUpdate,
        target: model ? `${model.provider} / ${model.model_id}` : "",
      };
    }
    default:
      // A record this app does not know has no other word than its own.
      return { title: typeOf(first), target: "" };
  }
}

/** Why a request did not go through, as the provider or the network said it. */
const failureOf = (step: TraceStep): unknown => {
  const end = partOf(step, "request_end");
  return end && (payloadOf(end)["error_message"] ?? payloadOf(end)["error_code"]);
};

function decisionWord(decision: unknown): string {
  switch (decision) {
    case "allow":
      return S.chat.approved;
    case "deny":
      return S.chat.denied;
    case "forbidden":
      return S.chat.deniedByRule;
    default:
      return String(decision ?? "");
  }
}

/** How each state stands on a row and in the opened step: a shape and a word, never a colour alone. */
function stateLook(state: StepState): { status: RunStatus; word: string } {
  switch (state) {
    case "failed":
      return { status: "error", word: S.chat.workStepsFailed };
    case "stopped":
      return { status: "stopped", word: S.chat.workStopped };
    case "refused":
      return { status: "warning", word: S.chat.denied };
    case "forbidden":
      return { status: "warning", word: S.chat.deniedByRule };
    case "waiting":
      return { status: "pending", word: S.chat.approvalWaiting };
    case "running":
      return { status: "running", word: S.chat.workRunning };
    case "open":
      return { status: "idle", word: S.traces.steps.noEnd };
  }
}

function StepStatus({ state }: { state: StepState }) {
  const { status, word } = stateLook(state);
  return <Status status={status}>{word}</Status>;
}

/** The end a step's records name, as recorded: `timeout`, `aborted`; undefined where none does. */
const recordedStatus = (step: TraceStep): string | undefined =>
  step.records
    .map((r) => (r.payload as { status?: string }).status)
    .find((status) => status !== undefined);

/** A record's raw text (tool arguments and output, a short event's fields), wrapped and capped. */
function Code({ children }: { children: string }) {
  return (
    <CodeBlock size="sm">
      <CodeBlockContent wrap className="max-h-72">
        {children}
      </CodeBlockContent>
    </CodeBlock>
  );
}

/** A picture in a record, opening larger over the page. */
function TraceImage({ src }: { src: string }) {
  return (
    <ImageLightbox>
      <ImageLightboxTrigger className="block max-w-full overflow-hidden rounded-md">
        <img src={src} alt="trace" className="max-h-48 max-w-full rounded-md" />
      </ImageLightboxTrigger>
      <ImageLightboxContent src={src} alt="trace" />
    </ImageLightbox>
  );
}

/** token_usage bucket table (a single event only reports exact numbers; the donut ring only appears in the top-right of the Task card, so it isn't redrawn here). */
function UsageTable({ p }: { p: Record<string, unknown> }) {
  const req = (p.request ?? {}) as Record<string, number>;
  const ses = (p.session ?? {}) as Record<string, number>;
  const row = (label: string, r: Record<string, number>) => (
    <TableRow>
      <TableCell className="text-muted-foreground">{label}</TableCell>
      <TableCell className="text-right tabular-nums">{humanizeTokens(r.cache_read ?? 0)}</TableCell>
      <TableCell className="text-right tabular-nums">
        {humanizeTokens(r.cache_write ?? 0)}
      </TableCell>
      <TableCell className="text-right tabular-nums">{humanizeTokens(r.output ?? 0)}</TableCell>
      <TableCell className="text-right tabular-nums">{humanizeTokens(r.total ?? 0)}</TableCell>
    </TableRow>
  );
  return (
    <Table className="text-xs">
      <TableHeader>
        <TableRow>
          <TableHead />
          <TableHead className="text-right">{S.chat.usagePartCacheRead}</TableHead>
          <TableHead className="text-right">{S.chat.usagePartCacheWrite}</TableHead>
          <TableHead className="text-right">{S.chat.usagePartOutput}</TableHead>
          <TableHead className="text-right">{S.traces.steps.total}</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {row(S.traces.steps.thisRequest, req)}
        {row(S.traces.steps.soFar, ses)}
      </TableBody>
    </Table>
  );
}

/** A fold inside an open record (the system prompt, a tool): a line of its own that opens it. */
function Disclosure({
  icon: Icon,
  title,
  description,
  children,
}: {
  icon: ComponentType<SVGProps<SVGSVGElement>>;
  title: ReactNode;
  /** A line after the title, cut to the row's width. */
  description?: string;
  children: ReactNode;
}) {
  return (
    <TraceCollapsible>
      <TraceCollapsibleTrigger>
        <TraceLine>
          <TraceIcon>
            <Icon />
          </TraceIcon>
          <TraceTitle>{title}</TraceTitle>
          {description !== undefined && (
            <TraceDescription className="min-w-0 shrink truncate" title={description}>
              {description}
            </TraceDescription>
          )}
        </TraceLine>
      </TraceCollapsibleTrigger>
      <TraceCollapsibleContent className="space-y-2">{children}</TraceCollapsibleContent>
    </TraceCollapsible>
  );
}

/** session_meta: a field table + system prompt (Markdown) + tool definition list. */
function SessionMetaBody({ p }: { p: Record<string, unknown> }) {
  const T = S.traces.steps;
  const rows: Array<[string, string]> = [
    [T.sessionId, String(p.session_id ?? "")],
    // The Session's source as the record carries it; a Trace from before the source was
    // required has none and shows the empty dash.
    [T.source, String(p.source ?? "")],
    [T.provider, String(p.provider ?? "")],
    [T.model, String(p.model_id ?? "")],
    [T.contextWindow, String(p.model_context_window ?? "")],
    // Legacy metas only: current traces no longer record a thinking level (it is a
    // per-request Session parameter), but old traces still carry the field — keep showing
    // it for them (loose read) instead of losing the display.
    ...(typeof p.thinking_level === "string" && p.thinking_level
      ? ([[S.chat.thinkingLevel, p.thinking_level]] as Array<[string, string]>)
      : []),
    [T.agentState, String(p.agent_state ?? "")],
    [T.workspace, String(p.workspace ?? "")],
  ];
  const prompt = String(p.system_prompt ?? "");
  // Pre-split traces embedded `tools` here; per the explicit-incompatibility decision the
  // legacy field is not rendered — the toolset view is the tool_list_ready event.
  return (
    <div className="space-y-3">
      <DescriptionList size="sm">
        {rows.map(([k, v]) => (
          <DescriptionListItem key={k}>
            <DescriptionListTerm>{k}</DescriptionListTerm>
            <DescriptionListDetails className="font-mono">{v || "—"}</DescriptionListDetails>
          </DescriptionListItem>
        ))}
      </DescriptionList>

      {prompt.trim() && (
        <Trace>
          <Disclosure icon={FileTextIcon} title={S.traces.systemPrompt}>
            <Markdown size="sm">{prompt}</Markdown>
          </Disclosure>
        </Trace>
      )}
    </div>
  );
}

/**
 * A JSON-Schema object rendered as a property table (name / type / required / description)
 * — the form a tool schema is actually read in; non-object schemas fall back to JSON.
 */
function ParamsTable({ schema }: { schema: Record<string, unknown> }) {
  const props =
    schema["properties"] !== null && typeof schema["properties"] === "object"
      ? (schema["properties"] as Record<string, Record<string, unknown>>)
      : null;
  if (!props || Object.keys(props).length === 0) {
    return <Code>{JSON.stringify(schema, null, 2)}</Code>;
  }
  const required = new Set(
    Array.isArray(schema["required"]) ? (schema["required"] as unknown[]).map(String) : [],
  );
  /** Compact type label: plain `type`, enum value lists, and array item types; anything else reads "object". */
  const typeOf = (s: Record<string, unknown>): string => {
    if (Array.isArray(s["enum"])) return (s["enum"] as unknown[]).map(String).join(" | ");
    const t = typeof s["type"] === "string" ? s["type"] : "object";
    if (t === "array") {
      const items = s["items"];
      const inner =
        items !== null && typeof items === "object"
          ? typeOf(items as Record<string, unknown>)
          : "unknown";
      return `${inner}[]`;
    }
    return t;
  };
  return (
    <Table>
      <TableBody>
        {Object.entries(props).map(([name, s]) => (
          <TableRow key={name} className="align-top">
            <TableCell className="font-mono">
              {name}
              {/* A required parameter: the asterisk in the muted ink, with its word for a reader. */}
              {required.has(name) && (
                <span className="ms-0.5 text-muted-foreground">
                  <span aria-hidden>*</span>
                  <span className="sr-only">{S.traces.requiredParam}</span>
                </span>
              )}
            </TableCell>
            <TableCell className="font-mono text-muted-foreground">{typeOf(s)}</TableCell>
            <TableCell className="min-w-48 whitespace-normal text-muted-foreground">
              {typeof s["description"] === "string" ? s["description"] : ""}
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

/**
 * tool_list_ready: the Session's resolved toolset as a structured list — name + the
 * description's first line on each tool's row, the whole description and the parameter schema
 * (as a property table) behind a per-tool disclosure (raw JSON dumps read terribly for tool schemas of this size).
 */
function ToolListReadyBody({ p }: { p: Record<string, unknown> }) {
  const tools = Array.isArray(p.tools)
    ? (p.tools as Array<{ name?: string; description?: string; parameters?: unknown }>)
    : [];
  if (tools.length === 0) return <p>—</p>;
  return (
    <Trace>
      {tools.map((t, i) => (
        <Disclosure
          key={i}
          icon={WrenchIcon}
          title={<code className="font-mono">{t.name ?? "—"}</code>}
          // What the tool does reads on its line, folded or not; the fold holds the whole
          // description and the parameters.
          {...(t.description ? { description: t.description } : {})}
        >
          {t.description && <p>{t.description}</p>}
          {t.parameters !== null && typeof t.parameters === "object" && (
            <ParamsTable schema={t.parameters as Record<string, unknown>} />
          )}
        </Disclosure>
      ))}
    </Trace>
  );
}

/**
 * A user audio clip (PRFC-0041): inline bytes play here; a clip recorded by reference — or
 * blanked on its way out (`data: ""`) — is a file in the Session scratchpad, named by the
 * message text's `[attached file: …]` line, so only its type and name are shown.
 */
function AudioRecordBody({ p }: { p: Record<string, unknown> }) {
  const mime = String(p.mime_type ?? "");
  const data = String(p.data ?? "");
  const name = parseAudioFileReference(data);
  if (name === null && data !== "") {
    return <audio controls preload="metadata" src={`data:${mime};base64,${data}`} />;
  }
  return (
    <p className="font-mono text-xs text-muted-foreground">
      {mime}
      {name !== null ? ` · ${name}` : ""}
    </p>
  );
}

/** Expanded-area content: rendered per type (no raw JSON dump). */
function EventBody({ msg }: { msg: AmspRecord }) {
  const p = msg.payload as Record<string, unknown> & { type?: string };
  if (msg.type === "session_meta") return <SessionMetaBody p={p} />;
  if (p.type === "tool_list_ready") return <ToolListReadyBody p={p} />;
  switch (p.type) {
    case "text":
    case "thinking": {
      const md = String(p.text ?? p.thinking ?? "");
      if (!md.trim()) return <p>—</p>;
      return <Markdown size="sm">{md}</Markdown>;
    }
    case "image_url":
      return <TraceImage src={String(p.image_url ?? "")} />;
    case "inline_data":
      if (String(p.mime_type ?? "").startsWith("audio/")) return <AudioRecordBody p={p} />;
      // base64 bytes + mime → render directly as a data URL.
      return (
        <TraceImage src={`data:${String(p.mime_type ?? "")};base64,${String(p.data ?? "")}`} />
      );
    case "tool_call":
      return <Code>{String(p.arguments ?? "")}</Code>;
    case "tool_call_output": {
      // Tool output carrying images (e.g. read_file on an image): render images below the text code block.
      const images = Array.isArray(p.images) ? (p.images as string[]) : [];
      if (images.length === 0) return <Code>{String(p.output ?? "")}</Code>;
      return (
        <div className="space-y-1.5">
          <Code>{String(p.output ?? "")}</Code>
          <div className="flex flex-wrap gap-2">
            {images.map((src, i) => (
              <TraceImage key={i} src={src} />
            ))}
          </div>
        </div>
      );
    }
    case "token_usage":
      return <UsageTable p={p} />;
    default:
      // Short events like compaction / abort / request_*: key-value pairs are enough (session_meta is already rendered separately above).
      return <Code>{JSON.stringify(p, null, 2)}</Code>;
  }
}

/** What the opened step says of itself before its records: the names the file gives them, and what they add in a word. */
function StepFacts({ step, state }: { step: TraceStep; state: StepState | undefined }) {
  const T = S.traces.steps;
  const first = payloadOf(step.records[0]!);
  const decision = partOf(step, "approval_decision");
  const waited =
    decision && Date.parse(decision.timestamp) - Date.parse(step.records[0]!.timestamp);
  const code = (text: string) => <span className="font-mono">{text}</span>;
  const facts: (readonly [string, ReactNode])[] = [];
  if (state !== undefined) {
    const recorded = recordedStatus(step);
    facts.push([
      T.outcome,
      <MetaLine key="outcome">
        <MetaLineItem>
          <StepStatus state={state} />
        </MetaLineItem>
        {recorded !== undefined && <MetaLineItem>{code(recorded)}</MetaLineItem>}
      </MetaLine>,
    ]);
  }
  const failure = failureOf(step);
  if (failure !== undefined) facts.push([T.reason, String(failure)]);
  if (decision !== undefined) {
    // The record holds the answer and its time; who gave it is not written down, only a rule is.
    facts.push([
      T.approval,
      words([
        decisionWord(payloadOf(decision)["decision"]),
        formatTime(decision.timestamp),
        waited !== undefined && waited > 0 && T.waited(humanizeDuration(waited)),
      ]),
    ]);
  }
  if (step.kind === "tool") {
    facts.push([T.toolName, code(String(first["name"] ?? ""))]);
  } else if (typeof first["role"] === "string") {
    facts.push([T.role, code(first["role"])]);
  }
  if (typeof first["tool_call_id"] === "string") {
    facts.push([T.callId, code(first["tool_call_id"])]);
  }
  facts.push([T.recordedAs, code(step.records.map(typeOf).join(", "))]);
  return (
    <DescriptionList size="sm">
      {facts.map(([term, value]) => (
        <DescriptionListItem key={term}>
          <DescriptionListTerm>{term}</DescriptionListTerm>
          <DescriptionListDetails>{value}</DescriptionListDetails>
        </DescriptionListItem>
      ))}
    </DescriptionList>
  );
}

/** The records whose whole content is in the step's facts, or in its records as written. */
const NO_BODY: ReadonlySet<string> = new Set([
  "approval_decision",
  "task_begin",
  "task_end",
  "request_begin",
  "request_end",
]);

/** The names of a joined step's parts, where two code blocks stand under each other. */
const partLabel = (msg: AmspRecord): string | undefined =>
  ({ tool_call: S.traces.steps.arguments, tool_call_output: S.traces.steps.toolOutput })[
    typeOf(msg)
  ];

export function EventRow({
  step,
  rowKey,
  matched,
  toolAliases,
  live,
  onHighlight,
  levelChange,
}: {
  step: TraceStep;
  /** This row's unique identifier (the scroll target for timeline jumps, and also the basis for "only one row lights up"). */
  rowKey: string;
  matched: boolean;
  /** Name the built-in tools in words (the Appearance switch), as the conversation does. */
  toolAliases: boolean;
  /** The conversation runs and this is its newest round: what has not ended is still going. */
  live: boolean;
  onHighlight?: (h: { ts: string; rowKey: string; key?: string } | null) => void;
  /** The thinking level changes with this request: its line says so. */
  levelChange?: LevelChange;
}) {
  const [open, setOpen] = useState(false);
  const first = step.records[0]!;
  const state = stepState(step, live);
  const { title, target, code } = stepLine(step, toolAliases, levelChange);
  // A refused call never ran, so it has no run time, not one of 0.
  const duration = state === "refused" || state === "forbidden" ? undefined : stepDurationMs(step);
  // A call lights the bar of its run, once it has one; everything else the bar at its time.
  const output = partOf(step, "tool_call_output");
  const id = payloadOf(first)["tool_call_id"];
  const link =
    step.kind === "tool" && output !== undefined
      ? { ts: output.timestamp, rowKey, key: `e-${String(id)}` }
      : { ts: beginOf(step), rowKey };
  return (
    <TraceCollapsible data-trace-row={rowKey} open={open} onOpenChange={setOpen}>
      <TraceCollapsibleTrigger
        matched={matched}
        onMouseEnter={() => onHighlight?.(link)}
        onMouseLeave={() => onHighlight?.(null)}
        className="max-w-full"
      >
        <TraceLine>
          <TraceIcon kind={kindOf(first)}>
            <TypeIcon type={typeOf(first)} />
          </TraceIcon>
          {/* What was said and done stands out; the book-keeping between it stays quiet. */}
          <TraceTitle className={first.type === "model_msg" ? "text-foreground" : undefined}>
            {title}
          </TraceTitle>
          {first.origin && first.origin.length > 0 && (
            <Badge variant="secondary">{S.chat.toolAliases["run_subagent"]}</Badge>
          )}
          {/* The preview takes the row's free width and is what gives way, so the time and the
              chevron after it are one column down the list, whatever each preview's length. */}
          <TraceTarget className={code ? "font-mono" : undefined}>{target}</TraceTarget>
          {/* How it stands, how long it ran, and when: apart, so that two figures are not read as one. */}
          <TraceMeta className="gap-4">
            {state !== undefined && <StepStatus state={state} />}
            {duration !== undefined && (
              <span className="text-foreground">{humanizeDuration(duration)}</span>
            )}
            <span>{formatTime(beginOf(step))}</span>
          </TraceMeta>
        </TraceLine>
      </TraceCollapsibleTrigger>
      {/* Built only while open: a rendered record (Markdown, a code block, a table) costs
          something, and a Trace has hundreds of rows the reader never opens. */}
      <TraceCollapsibleContent className="space-y-3">
        <StepFacts step={step} state={state} />
        {step.records
          .filter((msg) => !NO_BODY.has(typeOf(msg)))
          .map((msg, i) => (
            <div key={i} className="space-y-1.5">
              {step.kind === "tool" && <p>{partLabel(msg)}</p>}
              <EventBody msg={msg} />
            </div>
          ))}
        <Trace>
          <Disclosure icon={BracesIcon} title={S.traces.steps.asRecorded}>
            {step.records.map((msg, i) => (
              <Code key={i}>{JSON.stringify(msg, null, 2)}</Code>
            ))}
          </Disclosure>
        </Trace>
      </TraceCollapsibleContent>
    </TraceCollapsible>
  );
}
