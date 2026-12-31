/**
 * A tool call as the kit's Tool: a line with its state, its name, what it acts on and how long it
 * took, that opens to its parameters and its output. What the arguments say for the line is read
 * here. Its time is that of writing the arguments and of running it, without the wait for a person.
 * A value that a history window carried folded is fetched as the call is opened (elided-body.tsx).
 */
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useSyncExternalStore,
  type ReactElement,
  type ReactNode,
  type RefObject,
} from "react";
import { Link } from "react-router";
import {
  Button,
  CodeBlock,
  CodeBlockContent,
  cn,
  Diff,
  DiffContent,
  Image,
  ImageLightbox,
  ImageLightboxContent,
  ImageLightboxTrigger,
  Tool,
  ToolAction,
  ToolContent,
  ToolHeader,
  ToolInput,
  ToolMeta,
  ToolOutput,
  ToolParameter,
  ToolTarget,
  ToolTitle,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  type ToolState,
} from "@prismshadow/penguin-kit";
import { ArrowUpRightIcon, SendToBackIcon } from "lucide-react";
import { LinkedText, findPlainWebUrls } from "./linked-text";
import {
  DETACHED_TOOL_NOTE_PREFIX,
  textLabel,
  visibleText,
} from "@prismshadow/penguin-core/interfaces";

import {
  S,
  approvalKey,
  elidedArgumentsPreview,
  elidedPreview,
  localWorkTime,
  routedUrl,
  stripAnsi,
  toolDisplayName,
  useTheme,
} from "@prismshadow/penguin-web/internal";
import type { ToolCallItem } from "@prismshadow/penguin-web/internal";

import { agentIdFromRunSubagentArgs, childRunning } from "./agent-topology";
import { ElidedBodyNote, hasElidedNote } from "./elided-body";
import { usePresence } from "./presence";
import { decisionText, exitText, toolActivity, toolAwaitsReader } from "./tool-activity";
import {
  DurationText,
  RequestedScope,
  useElapsedPast,
  useRowOpen,
  type RunState,
} from "./body/transcript-parts";
import { SessionSubagentChip } from "./subagent-chip";
import type { StreamRenderContext } from "./message-stream";

/** Tools that accept the optional model-written `description` argument. */
const DESCRIBED_TOOLS = new Set([
  "exec_command",
  "input_command",
  "run_subagent",
  "input_subagent",
]);

/** The three file tools: previewed by their `file_path` argument. */
const FILE_TOOLS = new Set(["read_file", "edit_file", "write_file"]);

/**
 * The tools whose work can go on in the background: those that start it, and those that wait for
 * it.
 */
const DETACHABLE_TOOLS = new Set([
  "exec_command",
  "run_subagent",
  "input_command",
  "input_subagent",
]);

/** Tools of Traces from before 2026-09-02; `read_file` reads images since. */
const LEGACY_IMAGE_TOOLS = new Set(["read_image", "describe_image"]);

/** The argument that names a tool's file. */
function pathArgument(name: string): string | null {
  if (FILE_TOOLS.has(name)) return "file_path";
  if (LEGACY_IMAGE_TOOLS.has(name)) return "source";
  return null;
}

/** A path on one line: its last folder and its name. */
export function shortenPath(p: string): string {
  const separator = p.includes("/") ? "/" : "\\";
  const segments = p.split(separator).filter(Boolean);
  return segments.length <= 2 ? p : ["…", ...segments.slice(-2)].join(separator);
}

/**
 * A call's description and its path, from the arguments as they stream: each once its closing quote
 * is there, or the call is over. Only the tools that declare `description` are read for one:
 * another's may be an issue's body.
 */
export function toolHeaderDetails(name: string, argsJson: string, settled = true) {
  const desc =
    DESCRIBED_TOOLS.has(name) || FILE_TOOLS.has(name)
      ? extractStringField(argsJson, "description")
      : null;
  const rawDescription = desc && (desc.complete || settled) ? desc.value.trim() : "";
  const key = pathArgument(name);
  const file = key && extractStringField(argsJson, key);
  const full = file && (file.complete || settled) ? file.value.trim() : "";
  const path = full ? { short: shortenPath(full), full } : undefined;
  const description =
    rawDescription && rawDescription !== full && rawDescription !== path?.short
      ? rawDescription.replace(/\s+/g, " ")
      : undefined;
  return { description, path };
}

/** The arguments that say what a call acts on, the most telling first, and whether it is code. */
const TARGET_KEYS: readonly (readonly [key: string, code: boolean])[] = [
  ["file_path", true],
  ["path", true],
  ["source", true],
  ["cmd", true],
  ["command", true],
  ["url", true],
  ["query", false],
  ["q", false],
  ["pattern", true],
];

/** The arguments that name a file. */
const PATH_KEYS = new Set(["file_path", "path", "source"]);

/** What a row's target is: its text whole (the row cuts it), the argument it came from, and its face. */
export interface ToolRowTarget {
  key: string;
  text: string;
  code: boolean;
}

/**
 * What a call's line says after its name. `shown` is what is drawn: the description where it stands
 * for a command, a file tool's path beside it, else the target.
 */
export function toolRowDetails(name: string, argsJson: string, settled = true) {
  const { description } = toolHeaderDetails(name, argsJson, settled);
  const read = (key: string): string | null => {
    const field = extractStringField(argsJson, key);
    if (field === null || !(field.complete || settled)) return null;
    // A path keeps its own spaces (a file name may hold two in a row); anything else is one line.
    const text = PATH_KEYS.has(key) ? field.value.trim() : field.value.replace(/\s+/g, " ").trim();
    return text === "" ? null : text;
  };
  let target: ToolRowTarget | undefined;
  for (const [key, code] of TARGET_KEYS) {
    const text = read(key);
    if (text !== null) {
      target = { key, text, code };
      break;
    }
  }
  if (target === undefined) {
    // An unknown tool: its first string argument, as words.
    for (const match of argsJson.matchAll(/"([^"\\]+)"\s*:\s*"/g)) {
      const key = match[1]!;
      if (key === "description" && description !== undefined) continue;
      const text = read(key);
      if (text !== null && text !== description) target = { key, text, code: false };
      break;
    }
  }
  const path = target !== undefined && PATH_KEYS.has(target.key);
  return {
    description,
    target,
    shown: {
      description,
      target: description === undefined || path ? target : undefined,
    },
  };
}

/**
 * Launched with `run_in_background`. It is the last argument in both schemas: until the call has
 * closed it isn't there.
 */
export function isBackgroundCall(argsJson: string): boolean {
  let parsed: unknown;
  try {
    parsed = JSON.parse(argsJson);
  } catch {
    return false;
  }
  return (
    parsed !== null &&
    typeof parsed === "object" &&
    (parsed as Record<string, unknown>)["run_in_background"] === true
  );
}

/** Moved to the background while it ran. Its output says so, which is there after a reload too. */
export function isDetachedCall(output: string): boolean {
  return output.includes(DETACHED_TOOL_NOTE_PREFIX);
}

/** How long a call has run before it can be moved: a quick one would flash the button. */
export const BACKGROUND_ACTION_DELAY_MS = 10_000;

/**
 * Whether it offers to go on in the background: while it runs, after a while, with a tool that can,
 * and in the main conversation, as the route knows no subagent. One that was launched there has
 * nothing left to hand over.
 */
export function showsBackgroundAction(
  name: string,
  argsJson: string,
  executing: boolean,
  origin: readonly string[],
  executedPastDelay: boolean,
): boolean {
  return (
    executing &&
    executedPastDelay &&
    origin.length === 0 &&
    DETACHABLE_TOOLS.has(name) &&
    !isBackgroundCall(argsJson)
  );
}

/** A string in JSON that may still arrive: what is there of it, and whether its closing quote is. */
interface PartialField {
  value: string;
  complete: boolean;
}

/**
 * The value of a string field in JSON that may not be whole yet. Of a name sent twice the tool gets
 * the last.
 */
function extractStringField(argsJson: string, field: string): PartialField | null {
  const key = `"${field}"`;
  const keyIndex = argsJson.indexOf(key);
  if (keyIndex === -1) return null;
  if (argsJson.lastIndexOf(key) !== keyIndex) {
    try {
      const value = (JSON.parse(argsJson) as Record<string, unknown>)[field];
      return typeof value === "string" ? { value, complete: true } : null;
    } catch {
      // Still arriving: read as far as it is there.
    }
  }
  let i = keyIndex + key.length;
  while (/\s/.test(argsJson[i] ?? "")) i += 1;
  if (argsJson[i] !== ":") return null;
  i += 1;
  while (/\s/.test(argsJson[i] ?? "")) i += 1;
  if (argsJson[i] !== '"') return null;
  i += 1;
  let out = "";
  let escaped = false;
  for (; i < argsJson.length; i += 1) {
    const ch = argsJson[i]!;
    if (escaped) {
      out += ch === "n" ? "\n" : ch === "t" ? "\t" : ch;
      escaped = false;
      continue;
    }
    if (ch === "\\") {
      escaped = true;
      continue;
    }
    if (ch === '"') return { value: out, complete: true };
    out += ch;
  }
  return { value: out, complete: false };
}

const TICKET_SESSION_LINE_RE =
  /^\s*(session-\d{4}-\d{2}-\d{2}-\d{2}-\d{2}-\d{2}-[0-9a-f]{8})\s*$/gm;

function extractOutputSessionIds(output: string): string[] {
  const ids: string[] = [];
  for (const m of output.matchAll(TICKET_SESSION_LINE_RE)) {
    const id = m[1]!;
    if (!ids.includes(id)) ids.push(id);
    if (ids.length >= 5) break;
  }
  return ids;
}

/**
 * The Sessions its footer links to: the first five ids that stand on a line of their own. None
 * while the output is folded or streams, as half of one may stand there; none for a subagent, whose
 * row leads to it.
 */
export function sessionBadgeIds(item: ToolCallItem): string[] {
  if (item.subagent || item.subagentPointer !== undefined) return [];
  if (!item.outputComplete) return [];
  const folded = (item.elidedOutput?.entries ?? []).some(
    (e) => e.path === "payload.output" && e.head > 0 && e.head < item.output.length,
  );
  if (folded) return [];
  return extractOutputSessionIds(stripAnsi(item.output));
}

/** A denial and a call cut short are no failures: they have marks of their own. */
function toolState(item: ToolCallItem, state: RunState): ToolState {
  if (state === "waiting") return "approval-requested";
  if (state === "running") return item.callStreaming ? "input-streaming" : "input-available";
  if (state === "denied") return "output-denied";
  if (state === "failed") {
    if (item.outputStatus === "aborted") return "output-cancelled";
    return "output-error";
  }
  return state === "exited" ? "output-exited" : "output-available";
}

/** Text that may be cut, with its whole form one hover away when it differs. */
function Hinted({
  text,
  full,
  children,
}: {
  text: string;
  full?: string | null | undefined;
  children: ReactElement;
}) {
  if (!full || full === text) return children;
  return (
    <Tooltip>
      <TooltipTrigger render={children} />
      <TooltipContent className="max-w-md font-mono wrap-anywhere">{full}</TooltipContent>
    </Tooltip>
  );
}

/** The output in the kit's code well, kept at its end while it streams. */
function OutputBlock({
  text,
  streaming,
  failed,
}: {
  text: string;
  streaming: boolean;
  failed: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!streaming) return;
    const well = ref.current?.querySelector('[data-slot="code-block-content"]');
    if (well) well.scrollTop = well.scrollHeight;
  }, [text, streaming]);
  // Web addresses in it are links.
  const linked = useMemo(
    () => !streaming && !failed && text !== "" && findPlainWebUrls(text).length > 0,
    [text, streaming, failed],
  );
  if (failed && text !== "") return <ToolOutput ref={ref} errorText={text} />;
  return (
    <ToolOutput
      ref={ref}
      output={text}
      {...(linked ? { display: <LinkedText text={text} /> } : {})}
    />
  );
}

/**
 * The arguments that a call's line has no room to say whole, by name, while `watched`. The kit marks
 * a cut text, and marks it anew as the width changes.
 */
function useCutArguments(call: RefObject<HTMLElement | null>, watched: boolean): string {
  const watch = useCallback(
    (tell: () => void) => {
      if (!watched || call.current === null) return () => {};
      const marks = new MutationObserver(tell);
      marks.observe(call.current, { subtree: true, attributeFilter: ["data-cut"] });
      return () => marks.disconnect();
    },
    [call, watched],
  );
  return useSyncExternalStore(
    watch,
    () => {
      const line = watched ? call.current?.querySelector('[data-slot="tool-header"]') : null;
      return [...(line?.querySelectorAll("[data-detail]") ?? [])]
        .filter((part) => part.querySelector('[data-cut]:not([data-cut="none"])') !== null)
        .map((part) => part.getAttribute("data-detail"))
        .join(" ");
    },
    () => "",
  );
}

/** One value of a call's arguments as a parameter row shows it: a line, or a well for many. */
function ParameterValue({ value }: { value: unknown }) {
  const text = typeof value === "string" ? value : JSON.stringify(value, null, 2);
  if (!text.includes("\n")) return text;
  return (
    <CodeBlock size="sm">
      <CodeBlockContent wrap>{text}</CodeBlockContent>
    </CodeBlock>
  );
}

/**
 * One row for each argument that the line above doesn't say whole. Those that don't parse show as they
 * are.
 */
function ToolArguments({
  name,
  text,
  said,
}: {
  name: string;
  text: string;
  said: ReadonlySet<string>;
}) {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    parsed = null;
  }
  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
    return <ToolInput input={text} />;
  }
  const args = parsed as Record<string, unknown>;
  const edit =
    name === "edit_file" &&
    typeof args["old_string"] === "string" &&
    typeof args["new_string"] === "string"
      ? { before: args["old_string"], after: args["new_string"] }
      : null;
  const rows = Object.entries(args).filter(
    ([key]) => !said.has(key) && !(edit !== null && (key === "old_string" || key === "new_string")),
  );
  if (rows.length === 0 && edit === null) return null;
  const label = (key: string) =>
    key === "cmd" || key === "command"
      ? S.chat.toolParamCommand
      : key === "content" && name === "write_file"
        ? S.chat.toolParamContent
        : key;
  return (
    <ToolInput>
      {edit !== null && (
        <ToolParameter label={S.chat.toolParamChange} code={false}>
          <Diff before={edit.before} after={edit.after}>
            {/* Unwrapped: a narrow pane scrolls the diff sideways (or the kit drops to unified
                rows) rather than wrapping each line word by word. */}
            <DiffContent />
          </Diff>
        </ToolParameter>
      )}
      {rows.map(([key, value]) => (
        <ToolParameter key={key} label={label(key)} code>
          <ParameterValue value={value} />
        </ToolParameter>
      ))}
    </ToolInput>
  );
}

export function SessionToolCall({ item, ctx }: { item: ToolCallItem; ctx: StreamRenderContext }) {
  const { toolAliases } = useTheme();
  // By the origin too: a subagent's call can have the same id as one of its parent's.
  const pending = ctx.pendingApprovals.get(approvalKey(ctx.origin, item.toolCallId));

  // For the eye only: everything that is decided by a tool's name reads `item.name`.
  const displayName = toolDisplayName(item.name, toolAliases);
  const { shown, description } = toolRowDetails(item.name, item.argumentsText, !item.callStreaming);
  // The subagent's own row, under this one, is named by its task: this one does not say it as well.
  const child = item.subagent ? (item.subagentSessionId ?? "") : item.subagentPointer;
  const line: Partial<typeof shown> = child === undefined ? shown : {};
  // Without escape sequences, which old Traces have. It can be large, and grows with every delta.
  const output = useMemo(
    () => stripAnsi(elidedPreview(item.output, item.elidedOutput, "payload.output", "\n…\n")),
    [item.output, item.elidedOutput],
  );
  const outputSessionIds = useMemo(
    () => sessionBadgeIds(item),
    // The read inputs, not the item's identity: the stream re-creates the item on every delta.
    [item.subagent, item.subagentPointer, item.output, item.elidedOutput, item.outputComplete],
  );
  // A child's inline image that came folded has no picture to draw until it is fetched.
  const images = item.images?.filter((src) => src !== "") ?? [];
  const executing = item.callComplete && !item.outputComplete && !pending;
  // This page's own time of the answer first: the server's comes a moment later, and until then the
  // wait for the person would count as running.
  const executedPastDelay = useElapsedPast(
    executing
      ? (item.localApprovalAtMs ?? localWorkTime(item, item.approvalAtMs ?? item.callStartedAtMs))
      : undefined,
    BACKGROUND_ACTION_DELAY_MS,
  );
  const { state, stateLabel, duration } = toolActivity(
    item,
    !!pending,
    toolAwaitsReader(item, ctx),
  );
  const sendToBackground = ctx.onSendToBackground;

  const row = useRowOpen(false);
  const kitState = toolState(item, state);
  const shownName = displayName || S.chat.unknownTool;
  const background = isBackgroundCall(item.argumentsText) || isDetachedCall(item.output);
  const action =
    sendToBackground !== undefined &&
    showsBackgroundAction(item.name, item.argumentsText, executing, ctx.origin, executedPastDelay);
  const argumentsShown = elidedArgumentsPreview(item.argumentsText, item.elidedCall, "\n…\n");
  // The arguments the row already says whole are not repeated under it; one it cuts is, since only
  // a pointer finds the rest of it there. A command stays: its description is the model's summary.
  const callRef = useRef<HTMLDivElement>(null);
  const cut = useCutArguments(callRef, row.open).split(" ");
  const said = new Set<string>();
  if (shown.description !== undefined) said.add("description");
  if (shown.target !== undefined && shown.target.key !== "cmd" && shown.target.key !== "command")
    said.add(shown.target.key);
  for (const key of cut) said.delete(key);
  // The row's figures arrive once the call has run (its duration): they fade in where they sit,
  // and a row that loads already settled shows them at once.
  const metaRef = useRef<HTMLSpanElement>(null);
  const denied = state === "denied" ? stateLabel : undefined;
  // The mark names the state to a screen reader; who approved the call it can't say.
  const approved = state === "done" || state === "exited" ? decisionText(item) : undefined;
  const note = denied ?? exitText(item) ?? (background ? S.chat.backgroundCall : undefined);
  const metaMounted = usePresence(metaRef, duration !== undefined || note !== undefined, false);

  return (
    <div ref={callRef} data-slot="tool-call" className="flex min-w-0 flex-col gap-2">
      <Tool state={kitState} open={row.open} onOpenChange={(open) => row.setOpen(open)}>
        <ToolHeader>
          {/* The tool's own name is a hover away when another is shown, for a permission rule. */}
          <Hinted text={shownName} full={displayName === item.name ? undefined : item.name}>
            <ToolTitle>{shownName}</ToolTitle>
          </Hinted>
          {approved !== undefined && <span className="sr-only">{approved}</span>}
          {/* What the call acts on, the part of the row that gives way: the model's line about
              it, then the path (cut in the middle, so the file name stays), whole on hover. */}
          {line.description !== undefined && (
            <ToolTarget
              data-detail="description"
              // Beside a path the description takes its own width at most, and the path the rest.
              className={line.target !== undefined ? "max-w-1/2 flex-initial" : undefined}
            >
              {textLabel(line.description)}
            </ToolTarget>
          )}
          {line.target !== undefined && (
            <ToolTarget data-detail={line.target.key} code={line.target.code}>
              {/* No mark in the text turns the row around, or hides in a path. */}
              {(PATH_KEYS.has(line.target.key) ? visibleText : textLabel)(line.target.text)}
            </ToolTarget>
          )}
          {metaMounted && (
            // A refused call says who refused it in place of a time: it never ran.
            <ToolMeta ref={metaRef}>
              {note}
              {note !== undefined && duration !== undefined && " · "}
              {duration !== undefined && <DurationText duration={duration} />}
            </ToolMeta>
          )}
          {action && (
            <ToolAction>
              <Tooltip>
                <TooltipTrigger
                  render={
                    <Button
                      type="button"
                      size="xs"
                      variant="outline"
                      onClick={() => void sendToBackground?.(item.toolCallId)}
                    />
                  }
                >
                  <SendToBackIcon data-icon="inline-start" />
                  {S.chat.sendToBackground}
                </TooltipTrigger>
                <TooltipContent className="max-w-xs">{S.chat.sendToBackgroundHint}</TooltipContent>
              </Tooltip>
            </ToolAction>
          )}
        </ToolHeader>
        <ToolContent>
          <RequestedScope requested={row.requested}>
            {/* While the call waits on the reader its question shows what is asked, whole: the
                parameters are not said twice. */}
            {argumentsShown && !pending && (
              <ToolArguments name={item.name} text={argumentsShown} said={said} />
            )}
            {(output || item.outputStreaming) && (
              <OutputBlock
                text={output}
                streaming={item.outputStreaming}
                failed={kitState === "output-error"}
              />
            )}
            {images.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {images.map(routedUrl).map((src, i) => (
                  <ImageLightbox key={i}>
                    <ImageLightboxTrigger render={<button type="button" />}>
                      <Image
                        src={src}
                        alt={S.chat.toolImageAlt}
                        loading="lazy"
                        variant="outline"
                        fit="contain"
                        className="h-40 w-auto max-w-full data-[state=error]:w-64"
                      />
                    </ImageLightboxTrigger>
                    <ImageLightboxContent src={src} alt={S.chat.toolImageAlt} />
                  </ImageLightbox>
                ))}
              </div>
            )}
            {hasElidedNote(item) && <ElidedBodyNote item={item} />}
          </RequestedScope>
        </ToolContent>
      </Tool>
      {child !== undefined ? (
        <SessionSubagentChip
          sessionId={child}
          model={item.subagent ?? null}
          running={childRunning(child, item.subagent, ctx.listedSubagents)}
          agentId={agentIdFromRunSubagentArgs(item.argumentsText)}
          task={
            description ??
            extractStringField(item.argumentsText, "prompt")?.value.trim().split("\n")[0]
          }
          ctx={ctx}
        />
      ) : outputSessionIds.length > 0 ? (
        <div className="flex flex-wrap gap-1.5 ps-6">
          {outputSessionIds.map((sid) => (
            <Button
              key={sid}
              size="xs"
              variant="outline"
              nativeButton={false}
              className="font-mono"
              render={<Link to={`/chat/${sid}`} />}
            >
              <ArrowUpRightIcon data-icon="inline-start" />
              {sid}
            </Button>
          ))}
        </div>
      ) : null}
    </div>
  );
}
