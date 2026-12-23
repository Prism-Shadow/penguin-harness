/**
 * A tool call of the session's stream, as the kit's Tool (a Trace line: status mark, the tool's
 * name as a word, what the call acts on — its description, its path, its command — and its
 * duration at the row's end; opening to the parameters the row does not already say and the
 * output) with the kit's Confirmation under it while the call waits on the reader: this binds
 * the stream item,
 * the pending-approval map and the session's callbacks to them, and
 * holds the tool-specific reading of the call's arguments (the previews below), which is the
 * app's knowledge of its tools, not the card's.
 *
 * Duration accounting = **argument-generation segment + execution segment** (excludes time
 * spent waiting on human approval): the model streaming out arguments token by token is often
 * slower than the tool call itself, so reporting only the execution segment would badly
 * understate this step's cost. While waiting on approval, the already-settled generation
 * segment is shown; the wait itself is marked by the hourglass icon alone, since the approval
 * block below the row is always on screen and names the tool and its arguments.
 *
 * A call from a history window may carry its output, a long argument or a child's inline image
 * folded: the card shows the preview (head, an ellipsis line, tail — inside the argument's own
 * string when an argument was folded) and fetches the whole when it is opened (elided-body.tsx),
 * then shows that instead. An approval never shows a folded value: its block reads the call the
 * pending approval carries, which the server always sends whole.
 */
import { useEffect, useMemo, useRef, type ReactElement, type ReactNode } from "react";
import { Link } from "react-router";
import {
  Button,
  CodeBlock,
  CodeBlockContent,
  Confirmation,
  ConfirmationAction,
  ConfirmationActions,
  ConfirmationCaption,
  ConfirmationDescription,
  ConfirmationRequest,
  ConfirmationTitle,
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
import { ArrowUpRightIcon, SendToBackIcon, ShieldAlertIcon } from "lucide-react";
import { LinkedText, findPlainWebUrls } from "./linked-text";
import { DETACHED_TOOL_NOTE_PREFIX } from "@prismshadow/penguin-core/interfaces";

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

import { agentIdFromRunSubagentArgs } from "./agent-topology";
import { refreshApprovalKeys, useApprovalKey, useApprovalKeys } from "./approval-keys";
import { ElidedBodyNote, hasElidedNote } from "./elided-body";
import { Presence, usePresence } from "./presence";
import { exitText, toolActivity, toolAwaitsReader } from "./tool-activity";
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

/** The tools whose output ends with the code their command ended with. */
const COMMAND_TOOLS = new Set(["exec_command", "input_command"]);

/** The three file tools: previewed by their `file_path` argument. */
const FILE_TOOLS = new Set(["read_file", "edit_file", "write_file"]);

/**
 * The tools whose running call can be handed back as a background task: the two that own a
 * registry the work can move into (a process_id, a subagent_id). The file tools have nothing
 * to hand back, and an MCP tool has no such concept — asking would be refused.
 */
const DETACHABLE_TOOLS = new Set(["exec_command", "run_subagent"]);

/**
 * Tool names Traces carried before `read_file` absorbed image reading (2026-09-02): their
 * image argument was `source`, previewed here like a file path so an old Trace's card still
 * reads sensibly. Display-only — nothing assembles these tools any more. Removable once
 * Traces written before that date no longer need rendering.
 */
const LEGACY_IMAGE_TOOLS = new Set(["read_image", "describe_image"]);

/** The path-like argument a tool is previewed by: `file_path` for the file tools, `source` for the historical image tools. */
function pathArgument(name: string): string | null {
  if (FILE_TOOLS.has(name)) return "file_path";
  if (LEGACY_IMAGE_TOOLS.has(name)) return "source";
  return null;
}

/**
 * Shortens a path for one-line display: at most one parent directory plus the filename
 * (`…/parent/file.ts`); paths already within that shape are shown as-is (same rule as the
 * CLI's tool-render). The full path stays in the expanded arguments block.
 */
export function shortenPath(p: string): string {
  const separator = p.includes("/") ? "/" : "\\";
  const segments = p.split(separator).filter(Boolean);
  return segments.length <= 2 ? p : ["…", ...segments.slice(-2)].join(separator);
}

/**
 * Argument preview (same approach as the CLI's tool-render): exec_command shows `$ <cmd>`,
 * the file tools show their shortened file path, other tools show a single-line
 * `name(args)` prefix. Arguments may be incomplete JSON (mid-stream), so extraction is done
 * leniently. The preview deliberately keeps the real arguments (not the model-written
 * description): it heads the approval row, and the user must approve the actual command,
 * not the model's summary of it.
 */
export function previewArguments(name: string, argsJson: string): string {
  if (name === "exec_command") {
    // The schema names `cmd`; core also runs a call carrying the text as `command` (its alias,
    // see core's exec-command.ts), and a call that runs must preview — and be approved — as
    // the command it is.
    const cmd = extractStringField(argsJson, "cmd") ?? extractStringField(argsJson, "command");
    if (cmd !== null) return `$ ${cmd.value.replace(/\s+/g, " ").trim()}`;
  }
  const pathArg = pathArgument(name);
  if (pathArg !== null) {
    const filePath = extractStringField(argsJson, pathArg);
    if (filePath !== null) return shortenPath(filePath.value.replace(/\s+/g, " ").trim());
  }
  return argsJson.replace(/\s+/g, " ").trim();
}

/**
 * Read a call's header from the arguments as they stream: the model-written `description`
 * argument and, for the file tools, the file path. Wait for each field's closing quote before
 * showing it (#137), unless the call ended before closing the string. The compact header shows
 * both; a regular row has one subtitle and prefers the description.
 *
 * Only the built-in tools that declare `description` (and the file tools, whose schema may enable
 * it) are read for one: any other tool's `description` is payload — an issue's body, an event's
 * notes — not a line about the call.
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
  return {
    description,
    path,
    subtitle: description ?? path?.short ?? null,
    subtitleFull: !description && path && path.short !== full ? full : null,
  };
}

/**
 * The argument that says what a call acts on, in the order tools most often name it, and whether
 * it is code (a path, a command, a URL, a pattern) or words (a query).
 */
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
 * What a call's row says after the tool's name: the model-written description (the tools that
 * declare one) and the target, read from the arguments as they stream — a file tool's path, a
 * command, a URL, a query, and for a tool this app does not know the first of those its
 * arguments name, else its first string argument. A field shows once its closing quote has
 * arrived, or the call has settled.
 *
 * `shown` is what the row draws: the description alone when it stands for a command (the command
 * itself is one click away, in the parameters), the path beside it for a file tool, otherwise
 * the target.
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
 * Whether this call was launched with `run_in_background: true` — the argument `exec_command`
 * and `run_subagent` share, and the one that leaves work running after the tool has returned.
 * The row marks those calls the way the session list marks their conversation.
 *
 * Read from the parsed arguments rather than the streamed prefix: the flag is last in both
 * schemas, so it only exists once the call has closed, and an incomplete or malformed argument
 * string simply reads as "not background" — the mark appears with the closing brace.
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

/**
 * Whether a call was moved to the background by the user while it was executing: its output
 * carries the note the tool wrote on handing its work back. Read from the output rather than
 * remembered from the click, so the mark survives a reload — the click is nowhere in the
 * Trace, and the note is.
 */
export function isDetachedCall(output: string): boolean {
  return output.includes(DETACHED_TOOL_NOTE_PREFIX);
}

/**
 * How long a call has to have been executing before the header offers "move to background".
 * A call that finishes in a few seconds would otherwise flash the action and drop it again,
 * and the row's right end would jump with every short command; ten seconds is where waiting
 * starts to feel like waiting.
 */
export const BACKGROUND_ACTION_DELAY_MS = 10_000;

/**
 * Whether the header offers "move to background": only while the call is genuinely executing
 * (that is the whole window in which there is something to move) and has been for
 * `BACKGROUND_ACTION_DELAY_MS` (`executedPastDelay`, the card's elapsed-time gate on the
 * execution segment), only for a tool that has a background form, and only on a main-session
 * card — a subagent's call lives in the child Session's environment, which the route does not
 * target.
 *
 * A call launched with `run_in_background` is excluded: its work is already back in the
 * registry, so there is nothing left to hand over, and the row would briefly carry the
 * background glyph twice — once as the action, once as the mark that call already wears.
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

/**
 * Decoded file-tool payload for the pending-approval block: the user is approving a
 * concrete rewrite (old_string/new_string/content), so the bare path is not enough — the
 * actual arguments are rendered in the scrollable expanded style while the call is PENDING.
 * Null for other tools or unparseable arguments (arguments are complete by approval time).
 */
export function pendingFilePayload(name: string, argsJson: string): string | null {
  if (!FILE_TOOLS.has(name)) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(argsJson);
  } catch {
    return null;
  }
  if (parsed === null || typeof parsed !== "object") return null;
  const args = parsed as Record<string, unknown>;
  const sections: string[] = [];
  const push = (label: string, value: unknown): void => {
    if (value === undefined) return;
    if (typeof value === "string" && value.includes("\n")) {
      sections.push(`${label}:\n${value}`);
    } else {
      sections.push(`${label}: ${typeof value === "string" ? value : JSON.stringify(value)}`);
    }
  };
  push("file_path", args["file_path"]);
  if (name === "read_file") {
    push("offset", args["offset"]);
    push("limit", args["limit"]);
    // The image branch's question is sent to the vision model, so it is part of what is approved.
    push("prompt", args["prompt"]);
  } else if (name === "edit_file") {
    push("old_string", args["old_string"]);
    push("new_string", args["new_string"]);
    if (args["replace_all"] === true) push("replace_all", true);
  } else if (name === "write_file") {
    push("content", args["content"]);
  }
  return sections.join("\n");
}

/** A string field read from possibly-incomplete JSON: the value seen so far, and whether its closing quote has arrived (mirrors the CLI's PartialField). */
interface PartialField {
  value: string;
  complete: boolean;
}

/** Extracts the current value of a string field from a possibly-incomplete JSON object string (a simplified version, good enough for preview purposes). */
function extractStringField(argsJson: string, field: string): PartialField | null {
  const key = `"${field}"`;
  const keyIndex = argsJson.indexOf(key);
  if (keyIndex === -1) return null;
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
 * The session ids this card's footer shows as jump badges: none for a bound subagent's card
 * (its chip already leads there), none while the output is folded — the preview's cut can split
 * a line and make half of one read as a line of its own — none while the output is still
 * streaming (its buffer's end is not a line's end), and otherwise the first five distinct ids
 * that stand on a line of their own in the whole output.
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

/**
 * The kit's state for a call: its arguments streaming or the call executing is running, a wait on
 * the reader is the approval, a failure an error — save a denial (the person's or the command
 * policy's, whose abort IS the decision) and a call cut short, which have their own marks.
 */
function toolState(item: ToolCallItem, state: RunState): ToolState {
  if (state === "waiting") return "approval-requested";
  if (state === "running") return item.callStreaming ? "input-streaming" : "input-available";
  if (state === "denied") return "output-denied";
  if (state === "failed") {
    if (item.outputStatus === "aborted") return "output-cancelled";
    return "output-error";
  }
  return "output-available";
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

/**
 * The output in the tool's own code well (its label, a copy button, capped with a fade): kept
 * scrolled to its end while it streams, left where the reader put it once settled. A failed
 * call's output is the well's "Failed" form.
 */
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
  // A settled output that prints web addresses shows them as the conversation's links
  // (LinkedText): the kit's own result well, its text drawn with the anchors in it. While it
  // streams, and for output with no address, the kit's well as is.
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
 * A call's parameters under its row: one row per argument the row above does not already say
 * (its description, its path), a command as a shell line, an edit as a diff, a file's content
 * in a code well. Arguments that do not parse (still streaming, or folded by a history window)
 * show as they are in the tool's code well.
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

/** The block that asks, with the two answers and the keys that give them (approval-keys.ts). */
function WaitingApproval({
  onDecide,
  children,
}: {
  onDecide: (decision: "allow" | "deny") => Promise<void>;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const live = useApprovalKeys(ref);
  const keys = { allow: useApprovalKey("allow", live), deny: useApprovalKey("deny", live) };
  return (
    <Confirmation ref={ref} state="approval-requested" shortcutsLive={live} className="ms-6">
      {children}
      <ConfirmationActions>
        <ConfirmationAction
          decision="deny"
          aria-label={S.chat.deny}
          {...keys.deny}
          onClick={() => onDecide("deny")}
        >
          {S.chat.deny}
        </ConfirmationAction>
        <ConfirmationAction
          decision="allow"
          aria-label={S.chat.approve}
          {...keys.allow}
          onClick={() => onDecide("allow")}
        >
          {S.chat.approve}
        </ConfirmationAction>
      </ConfirmationActions>
    </Confirmation>
  );
}

export function SessionToolCall({ item, ctx }: { item: ToolCallItem; ctx: StreamRenderContext }) {
  const { toolAliases } = useTheme();
  // Matched by the current origin chain + toolCallId: prevents parent/child session tool_call_id collisions from lighting each other up.
  const pending = ctx.pendingApprovals.get(approvalKey(ctx.origin, item.toolCallId));
  // Answered: the block is on its way out, and the keys go on to the next one.
  const waits = pending !== undefined;
  useEffect(() => {
    if (!waits) refreshApprovalKeys();
  }, [waits]);

  // Display-only, and confined to the name props below: every name-keyed decision on this card
  // (DESCRIBED_TOOLS, FILE_TOOLS, the argument previews, the subagent chip) and everywhere else in
  // the app (the tools config table, permission rules, the Trace viewer) keeps reading
  // `item.name`, so an alias can never change what a call means.
  const displayName = toolDisplayName(item.name, toolAliases);
  const { shown } = toolRowDetails(item.name, item.argumentsText, !item.callStreaming);
  // What is approved is what the approval itself carries: the whole call, never a history
  // window's folded copy of it.
  const approvalArguments = pending?.toolCall.payload.arguments ?? item.argumentsText;
  // Escape sequences are stripped at render time only (the stored stream/trace data keeps its
  // raw bytes): hardened child envs should no longer produce any, but historical traces and
  // force-color programs still can (#102). Memoized — the aggregated output can be large and
  // grows on every streamed delta.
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
  // Executing = the call has finished streaming, output hasn't arrived yet, and it's not waiting on approval (approval wait time doesn't count toward execution).
  const executing = item.callComplete && !item.outputComplete && !pending;
  // Whether the execution segment has run long enough for the "move to background" action (one
  // re-render at that moment, none before or after). Local-first on the start time: this end's
  // own answer time is there the instant the pending approval clears, while the server's
  // approvalAtMs is still a broadcast away, so falling straight back to callStartedAtMs in that
  // window would count the human wait as execution and then restart the gate once the event
  // lands. Local-first also keeps the value from ever moving again, and it is the clock the
  // gate compares against.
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
  const preview = pending ? previewArguments(item.name, approvalArguments) : "";
  // What is being approved, in the model's words when it gave them: the card's title. The
  // tool's name is then the caption over it, and the real arguments are in the request below.
  const approvalTitle = pending
    ? toolRowDetails(item.name, approvalArguments).description
    : undefined;
  // The arguments the row already says are not repeated under it; a command stays, since the
  // row may cut it and its description is the model's summary, not the command.
  const said = new Set<string>();
  if (shown.description !== undefined) said.add("description");
  if (shown.target !== undefined && shown.target.key !== "cmd" && shown.target.key !== "command")
    said.add(shown.target.key);
  const payload = pending ? pendingFilePayload(item.name, approvalArguments) : null;
  // The row's figures arrive once the call has run (its duration): they fade in where they sit,
  // and a row that loads already settled shows them at once.
  const metaRef = useRef<HTMLSpanElement>(null);
  const denied = state === "denied" ? stateLabel : undefined;
  const note =
    denied ??
    (COMMAND_TOOLS.has(item.name) && item.outputComplete ? exitText(output) : undefined) ??
    (background ? S.chat.backgroundCall : undefined);
  const metaMounted = usePresence(metaRef, duration !== undefined || note !== undefined, false);

  return (
    <div data-slot="tool-call" className="flex min-w-0 flex-col gap-2">
      <Tool state={kitState} open={row.open} onOpenChange={(open) => row.setOpen(open)}>
        <ToolHeader>
          {/* The tool's own name stays one hover away when an alias shows (for matching a Trace
              or writing a permission rule); the decision wording is the mark's, to a screen
              reader. */}
          <Hinted text={shownName} full={displayName === item.name ? undefined : item.name}>
            <ToolTitle>{shownName}</ToolTitle>
          </Hinted>
          {stateLabel !== undefined && denied === undefined && (
            <span className="sr-only">{stateLabel}</span>
          )}
          {/* What the call acts on, the part of the row that gives way: the model's line about
              it, then the path (cut in the middle, so the file name stays), whole on hover. */}
          {shown.description !== undefined && (
            <ToolTarget
              data-detail="description"
              // Beside a path the description takes its own width at most, and the path the rest.
              className={shown.target !== undefined ? "max-w-1/2 flex-initial" : undefined}
            >
              {shown.description}
            </ToolTarget>
          )}
          {shown.target !== undefined && (
            <ToolTarget data-detail={shown.target.key} code={shown.target.code}>
              {shown.target.text}
            </ToolTarget>
          )}
          {metaMounted && (
            // The row's figures, in the list's column: a call made with run_in_background (or
            // moved there) says where its work went, then how long it ran; a command that ended
            // with a code of its own says that. A refused one says who refused it, in place of a
            // time: it never ran.
            <ToolMeta ref={metaRef}>
              {note}
              {note !== undefined && duration !== undefined && " · "}
              {duration !== undefined && <DurationText duration={duration} />}
            </ToolMeta>
          )}
          {action && (
            // "Send to background" once the call has executed for a while: the tool hands its
            // work back as a background task and the turn carries on. The kit puts it on a line of
            // its own under the row at every width, so the row's figures and chevron keep the
            // list's column. No click guard: a second detach is a no-op, and once the call closes
            // the action unmounts on its own.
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
            {/* While the call waits on the reader the approval block under the row shows what
                is asked, whole: the parameters are not said twice. */}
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
                    <ImageLightboxTrigger
                      // kit-native: ImageLightboxTrigger's documented render, a button around the thumbnail
                      render={<button type="button" />}
                    >
                      <Image
                        src={src}
                        alt={S.chat.toolImageAlt}
                        loading="lazy"
                        variant="outline"
                        className="h-40 w-auto max-w-full data-[state=error]:w-64 [&_img]:object-contain"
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
      {/* Once answered, the block closes up under the row (fading on effects.fast, its height on
          spatial.fast) instead of vanishing: the box takes the column's gap inside it, so the gap
          closes with it. It takes no clicks while it leaves. */}
      <Presence show={pending !== undefined} className="-mt-2" inert={pending === undefined}>
        <div className="pt-2">
          {pending && (
            // What is approved is what the approval itself carries: the whole call.
            <WaitingApproval onDecide={(d) => ctx.onApprove(item.toolCallId, d, ctx.origin)}>
              {approvalTitle !== undefined && (
                <ConfirmationCaption>{shownName}</ConfirmationCaption>
              )}
              <ConfirmationTitle>{approvalTitle ?? shownName}</ConfirmationTitle>
              <ConfirmationRequest className="flex flex-col gap-2">
                <CodeBlock size="sm">
                  <CodeBlockContent wrap className="max-h-24">
                    {preview}
                  </CodeBlockContent>
                </CodeBlock>
                {payload !== null && (
                  <CodeBlock size="sm">
                    <CodeBlockContent wrap data-sample="" className="max-h-72">
                      {payload}
                    </CodeBlockContent>
                  </CodeBlock>
                )}
              </ConfirmationRequest>
              {/* A command-policy rule asked, not the approval mode: the block says which one,
                  or a person who allowed everything would not know why this call stopped. */}
              {pending.reason?.kind === "policy" && (
                <Tooltip>
                  <TooltipTrigger
                    render={
                      <ConfirmationDescription className="flex items-center gap-1.5 [&_svg]:size-3.5 [&_svg]:shrink-0" />
                    }
                  >
                    <ShieldAlertIcon aria-hidden />
                    <span className="min-w-0">
                      {S.chat.approvalPolicyReason[0]}
                      <code className="font-mono">{pending.reason.rule}</code>
                      {S.chat.approvalPolicyReason[1]}
                    </span>
                  </TooltipTrigger>
                  <TooltipContent className="max-w-xs">
                    {S.chat.approvalPolicyReasonHint}
                  </TooltipContent>
                </Tooltip>
              )}
            </WaitingApproval>
          )}
        </div>
      </Presence>
      {/* A bound subagent: a shortcut row into the subagents panel, whatever the row's state. A
          child the history page named only by its pointer gets the same row; the panel reads
          its history. */}
      {item.subagent || item.subagentPointer !== undefined ? (
        <SessionSubagentChip
          sessionId={item.subagent ? (item.subagentSessionId ?? "") : item.subagentPointer!}
          model={item.subagent ?? null}
          running={!item.outputComplete}
          agentId={agentIdFromRunSubagentArgs(item.argumentsText)}
          ctx={ctx}
        />
      ) : outputSessionIds.length > 0 ? (
        <div className="flex flex-wrap gap-1.5 ps-6">
          {outputSessionIds.map((sid) => (
            // The Router's own link: an internal navigation with the history entry and the
            // unsaved-form guard; a modified or middle click keeps the browser's default.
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
