/**
 * Trace event row: one record of a round as a kit `Trace` line, the way an agent's steps read in
 * the chat — the record's type icon, a badge naming its kind (and the role where a kind's role
 * varies: `text (user)`, `text (assistant)`), drawn by the record's family (a `model_msg`
 * outlined, an `event_msg` filled), a one-line summary, and its time. Opening the line renders
 * the record (text and thinking through Markdown, tool arguments and output in a code block,
 * token_usage as a bucket table, session_meta as the Session's fields and its system prompt, a
 * toolset as a list of tools) instead of dumping raw JSON. A record whose `status` is not
 * `completed` (a request's end, a tool result, a compaction or MCP connect end) marks its line
 * as an error when it failed and names the status under its body; one that completed carries no
 * mark.
 * Linked highlighting with the timeline: a matched line gets the accent fill, never an outline;
 * only one line lights up at a time (each has its own rowKey, so adjacent records at the same
 * timestamp are not lit together).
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
} from "@prismshadow/penguin-kit";
import {
  ArrowLeftIcon,
  ArrowRightIcon,
  BotIcon,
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
import { S, formatTime, humanizeTokens, statusTone } from "@prismshadow/penguin-web/internal";
import { updatedModel } from "@prismshadow/amsp";
import { parseAudioFileReference } from "@prismshadow/amsp/records";
import type { AmspRecord } from "@prismshadow/amsp";
/**
 * A record family's badge, so the two families read apart at a glance down a round's rows: the
 * model's conversation (`model_msg`) outlined, the harness's events (`event_msg`) filled.
 */
function familyVariant(type: AmspRecord["type"]): "outline" | "secondary" {
  return type === "event_msg" ? "secondary" : "outline";
}

/** A record status's badge: a failure destructive, an abort a warning, a completion a success. */
function statusVariant(status: string): "success" | "warning" | "destructive" {
  const tone = statusTone(status);
  return tone === "success" ? "success" : tone === "attention" ? "warning" : "destructive";
}

/** The kinds whose role varies, so their pill names it: a text or an image is the user's or the model's. */
const ROLE_KINDS: ReadonlySet<string> = new Set(["text", "inline_data"]);

/**
 * What a row's pill says: the record's kind, plus its role for the kinds whose role varies —
 * `text (user)`, `text (assistant)`, `inline_data (user)`; every other kind is bare.
 */
function kindLabel(msg: AmspRecord): string {
  const p = msg.payload as { type?: string; role?: unknown };
  const kind = p.type ?? msg.type;
  return ROLE_KINDS.has(kind) && typeof p.role === "string" ? `${kind} (${p.role})` : kind;
}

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

function TypeIcon({ type }: { type: string }) {
  const Icon = TYPE_ICON[type] ?? CircleAlertIcon;
  return <Icon />;
}

/** One-line summary: pull key info per payload type (truncated to one line). */
export function summarizeEvent(msg: AmspRecord): string {
  const p = msg.payload as Record<string, unknown> & { type?: string };
  switch (p.type) {
    case undefined:
      return "";
    case "text":
      // The role is on the row's pill.
      return String(p["text"] ?? "").slice(0, 120);
    case "thinking":
      return String(p["thinking"] ?? "").slice(0, 120);
    case "image_url":
      return "[image]";
    case "inline_data": {
      const mime = String(p["mime_type"] ?? "");
      if (!mime.startsWith("audio/")) return `[image] ${mime}`;
      // A clip recorded by reference names its scratchpad file (PRFC-0041).
      const name = parseAudioFileReference(String(p["data"] ?? ""));
      return `[audio] ${mime}${name !== null ? ` ${name}` : ""}`;
    }
    case "tool_call":
      return `${String(p["name"])} ${String(p["arguments"] ?? "").slice(0, 100)}`;
    case "tool_call_output": {
      const text = String(p["output"] ?? "").slice(0, 120);
      // Tool output carrying an image: prefix the summary with [image] to flag it.
      return Array.isArray(p["images"]) && p["images"].length > 0 ? `[image] ${text}` : text;
    }
    case "token_usage": {
      const req = p["request"] as { total?: number } | undefined;
      const ses = p["session"] as { total?: number } | undefined;
      return `request.total=${req?.total ?? 0} session.total=${ses?.total ?? 0}`;
    }
    case "request_begin":
      // The level the request went out at; a Trace written before the field records none.
      return typeof p["thinking_level"] === "string" ? `thinking_level=${p["thinking_level"]}` : "";
    case "request_end":
      return `status=${String(p["status"])}`;
    case "approval_decision":
      return `${String(p["decision"])} · ${String(p["tool_call_id"])}`;
    case "compaction_begin":
    case "compaction_end":
      return `${String(p["mode"])} (${String(p["reason"])})${p["status"] ? ` · ${String(p["status"])}` : ""}`;
    case "mcp_connect_begin":
      return Array.isArray(p["servers"]) ? p["servers"].map(String).join(", ") : "";
    case "mcp_connect_end": {
      // The phase's total wall time is the pair's timestamp difference (shown by the
      // timeline span); the row summarizes the overall status and per-server outcomes.
      const results = Array.isArray(p["results"])
        ? (p["results"] as { server?: string; status?: string; duration_ms?: number }[])
        : [];
      const parts = results.map(
        (r) => `${String(r.server)}:${String(r.status)}(${String(r.duration_ms)}ms)`,
      );
      return [String(p["status"] ?? ""), parts.join(" ")].filter(Boolean).join(" · ");
    }
    case "tool_list_ready":
      return Array.isArray(p["tools"]) ? S.traces.toolDefs(p["tools"].length) : "";
    case "abort": {
      // Live events carry the unified pair; legacy Traces spell the cause as `reason` prose.
      const code = p["error_code"] != null ? String(p["error_code"]) : "";
      const detail = p["error_message"] != null ? String(p["error_message"]) : "";
      const legacy = p["reason"] != null ? String(p["reason"]) : "";
      return [code || legacy, detail].filter(Boolean).join(" · ");
    }
    case "hook": {
      // A hook's answer: its name, decision and reason, then its structured record as k=v.
      const output = p["output"];
      const record =
        output && typeof output === "object"
          ? Object.entries(output as Record<string, unknown>)
              .map(([k, v]) => `${k}=${String(v)}`)
              .join(" ")
          : "";
      return [
        p["name"] != null ? String(p["name"]) : "",
        p["decision"] != null ? String(p["decision"]) : "",
        p["reason"] != null ? String(p["reason"]) : "",
        record,
      ]
        .filter(Boolean)
        .join(" · ");
    }
    case "subagent":
      return String(p["session_id"] ?? "");
    case "session_update": {
      // What the record is, then the one setting it carries today: the model the Session's next
      // context opens on.
      const model = updatedModel(msg);
      return [S.traces.sessionUpdate, model ? `${model.provider} / ${model.model_id}` : ""]
        .filter(Boolean)
        .join(" · ");
    }
    default:
      if (msg.type === "session_meta") {
        return `${String(p["session_id"] ?? "")} · ${String(p["model_id"] ?? "")}`;
      }
      return "";
  }
}

/** The record's `status` (request_end, tool_call_output, compaction_end, mcp_connect_end); undefined if absent. */
function statusOf(msg: AmspRecord): string | undefined {
  return (msg.payload as { status?: string }).status;
}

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
          <TableHead className="text-right font-mono">cacheRead</TableHead>
          <TableHead className="text-right font-mono">cacheWrite</TableHead>
          <TableHead className="text-right font-mono">output</TableHead>
          <TableHead className="text-right font-mono">total</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {row("request", req)}
        {row("session", ses)}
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
  const rows: Array<[string, string]> = [
    ["session_id", String(p.session_id ?? "")],
    // The Session's source as the record carries it; a Trace from before the source was
    // required has none and shows the empty dash.
    ["source", String(p.source ?? "")],
    ["provider", String(p.provider ?? "")],
    ["model_id", String(p.model_id ?? "")],
    ["context_window", String(p.model_context_window ?? "")],
    // Legacy metas only: current traces no longer record a thinking level (it is a
    // per-request Session parameter), but old traces still carry the field — keep showing
    // it for them (loose read) instead of losing the display.
    ...(typeof p.thinking_level === "string" && p.thinking_level
      ? ([["thinking_level", p.thinking_level]] as Array<[string, string]>)
      : []),
    ["agent_state", String(p.agent_state ?? "")],
    ["workspace", String(p.workspace ?? "")],
  ];
  const prompt = String(p.system_prompt ?? "");
  // Pre-split traces embedded `tools` here; per the explicit-incompatibility decision the
  // legacy field is not rendered — the toolset view is the tool_list_ready event.
  return (
    <div className="space-y-3">
      <DescriptionList>
        {rows.map(([k, v]) => (
          <DescriptionListItem key={k}>
            <DescriptionListTerm className="font-mono">{k}</DescriptionListTerm>
            <DescriptionListDetails className="font-mono break-all">
              {v || "—"}
            </DescriptionListDetails>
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
      return (
        <div className="space-y-1.5">
          <p className="font-mono font-medium text-foreground">{String(p.name ?? "")}</p>
          <Code>{String(p.arguments ?? "")}</Code>
        </div>
      );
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

export function EventRow({
  msg,
  rowKey,
  matched,
  onHighlight,
  summary,
}: {
  msg: AmspRecord;
  /** This row's unique identifier (the scroll target for timeline jumps, and also the basis for "only one row lights up"). */
  rowKey: string;
  matched: boolean;
  onHighlight?: (h: { ts: string; rowKey: string } | null) => void;
  /** A summary the row's context computed in place of the record's own (a thinking-level change). */
  summary?: string;
}) {
  const [open, setOpen] = useState(false);
  const payloadType = (msg.payload as { type?: string }).type ?? msg.type;
  const status = statusOf(msg);
  const failed = status !== undefined && status !== "completed" && statusTone(status) === "danger";
  return (
    <TraceCollapsible data-trace-row={rowKey} open={open} onOpenChange={setOpen}>
      <TraceCollapsibleTrigger
        data-matched={matched || undefined}
        onMouseEnter={() => onHighlight?.({ ts: msg.timestamp, rowKey })}
        onMouseLeave={() => onHighlight?.(null)}
        className="max-w-full data-matched:bg-accent data-matched:text-accent-foreground"
      >
        <TraceLine status={failed ? "error" : undefined}>
          <TraceIcon>
            <TypeIcon type={payloadType} />
          </TraceIcon>
          {/* The file's head is not a stream record: it stands out as a solid tag. */}
          {msg.type === "session_meta" ? (
            <Badge className="font-mono">{payloadType}</Badge>
          ) : (
            <Badge variant={familyVariant(msg.type)} className="font-mono">
              {kindLabel(msg)}
            </Badge>
          )}
          {msg.origin && msg.origin.length > 0 && <Badge className="font-mono">origin</Badge>}
          {/* The preview takes the row's free width and is what gives way, so the time and the
              chevron after it are one column down the list, whatever each preview's length. */}
          {/* One line: a preview's own line breaks would make the row as tall as its record. */}
          <TraceTarget className="font-mono">
            {(summary ?? summarizeEvent(msg)).replace(/\s+/g, " ").trim()}
          </TraceTarget>
          <TraceMeta>{formatTime(msg.timestamp)}</TraceMeta>
        </TraceLine>
      </TraceCollapsibleTrigger>
      {/* Built only while open: a rendered record (Markdown, a code block, a table) costs
          something, and a Trace has hundreds of rows the reader never opens. */}
      <TraceCollapsibleContent className="space-y-2">
        <EventBody msg={msg} />
        {/* The status, only when the record did not complete: completed is the absence of a mark. */}
        {status !== undefined && status !== "completed" && (
          <Badge variant={statusVariant(status)}>{status}</Badge>
        )}
      </TraceCollapsibleContent>
    </TraceCollapsible>
  );
}
