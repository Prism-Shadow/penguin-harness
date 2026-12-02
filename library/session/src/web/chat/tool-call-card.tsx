/**
 * A tool call of the session's stream, drawn by the shared UI package's `ToolCallCard`: this
 * binds the stream item, the pending-approval map and the session's callbacks to the card, and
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
import { useMemo } from "react";
import { Link } from "react-router";
import { DETACHED_TOOL_NOTE_PREFIX } from "@prismshadow/penguin-core/interfaces";
import { ToolCallCard, useElapsedPast } from "@prismshadow/penguin-ui";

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
import { ElidedBodyNote, hasElidedNote } from "./elided-body";
import { toolActivity } from "./tool-activity";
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

/** Read-only workspace inspection tools: previewed by `path` (defaulting to `.`), `glob`, and `pattern`. */
const INSPECTION_TOOLS = new Set(["list_files", "search_files"]);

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
  if (name === "list_files" || name === "search_files") {
    const target = inspectionTarget(name, argsJson, true);
    if (target !== null) return target.preview;
  }
  const pathArg = pathArgument(name);
  if (pathArg !== null) {
    const filePath = extractStringField(argsJson, pathArg);
    if (filePath !== null) return shortenPath(filePath.value.replace(/\s+/g, " ").trim());
  }
  return argsJson.replace(/\s+/g, " ").trim();
}

function isCompleteJsonObject(argsJson: string): boolean {
  try {
    const parsed = JSON.parse(argsJson);
    return parsed !== null && typeof parsed === "object" && !Array.isArray(parsed);
  } catch {
    return false;
  }
}

function inspectionTarget(
  name: "list_files" | "search_files",
  argsJson: string,
  settled: boolean,
): {
  preview: string;
  scopeShort: string;
  scopeFull: string;
  pattern?: string;
} | null {
  const ready = settled || isCompleteJsonObject(argsJson);
  const pathField = extractStringField(argsJson, "path");
  if (pathField !== null && !pathField.complete && !settled) return null;
  const globField = extractStringField(argsJson, "glob");
  if (globField !== null && !globField.complete && !settled) return null;
  if (pathField === null && !ready) return null;
  if (globField === null && !ready) return null;

  const fullPath =
    pathField !== null && pathField.value.trim().length > 0
      ? pathField.value.replace(/\s+/g, " ").trim()
      : ".";
  const shortPath = shortenPath(fullPath);
  const glob =
    globField !== null && globField.value.trim().length > 0
      ? globField.value.replace(/\s+/g, " ").trim()
      : "";
  const scopeShort = glob ? `${shortPath} (${glob})` : shortPath;
  const scopeFull = glob ? `${fullPath} (${glob})` : fullPath;

  if (name === "list_files") {
    return { preview: scopeShort, scopeShort, scopeFull };
  }

  const patternField = extractStringField(argsJson, "pattern");
  if (patternField === null || (!patternField.complete && !settled)) return null;
  if (patternField.value.length === 0) return null;
  const singlePattern = patternField.value.replace(/\s+/g, " ").trim();
  const pattern = singlePattern.length > 0 ? singlePattern : JSON.stringify(patternField.value);
  return {
    preview: `${pattern} in ${scopeShort}`,
    scopeShort,
    scopeFull,
    pattern,
  };
}

/**
 * Read a call's header from the arguments as they stream: the model-written `description`
 * argument and, for the file and inspection tools, the target path/scope/pattern. Wait for each
 * field's closing quote before showing it (#137), unless the call ended before closing the
 * string. The compact header shows both; a regular row has one subtitle and prefers the
 * description.
 *
 * Only the built-in tools that declare `description` (and the file/inspection tools, whose
 * schema may enable it) are read for one: any other tool's `description` is payload — an
 * issue's body, an event's notes — not a line about the call.
 */
export function toolHeaderDetails(name: string, argsJson: string, settled = true) {
  const desc =
    DESCRIBED_TOOLS.has(name) || FILE_TOOLS.has(name) || INSPECTION_TOOLS.has(name)
      ? extractStringField(argsJson, "description")
      : null;
  const rawDescription = desc && (desc.complete || settled) ? desc.value.trim() : "";

  if (name === "list_files" || name === "search_files") {
    const target =
      desc && !desc.complete && !settled ? null : inspectionTarget(name, argsJson, settled);
    const path = target ? { short: target.scopeShort, full: target.scopeFull } : undefined;
    const userDesc =
      rawDescription &&
      rawDescription !== target?.scopeFull &&
      rawDescription !== target?.scopeShort &&
      rawDescription !== target?.preview
        ? rawDescription.replace(/\s+/g, " ")
        : undefined;
    const subtitle = userDesc ?? target?.preview ?? null;
    const subtitleFull =
      !userDesc && target && target.scopeShort !== target.scopeFull
        ? name === "search_files" && target.pattern
          ? `${target.pattern} in ${target.scopeFull}`
          : target.scopeFull
        : null;
    return {
      description: userDesc ?? target?.pattern,
      path,
      subtitle,
      subtitleFull,
    };
  }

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
  if (!FILE_TOOLS.has(name) && !INSPECTION_TOOLS.has(name)) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(argsJson);
  } catch {
    return null;
  }
  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) return null;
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
  if (name === "list_files") {
    const rawPath =
      typeof args["path"] === "string" && args["path"].length > 0 ? args["path"] : ".";
    push("path", rawPath);
    push("glob", args["glob"]);
    push("depth", args["depth"]);
    push("limit", args["limit"]);
    return sections.join("\n");
  }
  if (name === "search_files") {
    push("pattern", args["pattern"]);
    const rawPath =
      typeof args["path"] === "string" && args["path"].length > 0 ? args["path"] : ".";
    push("path", rawPath);
    push("glob", args["glob"]);
    if (args["literal"] === true) push("literal", true);
    push("limit", args["limit"]);
    return sections.join("\n");
  }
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

function readJsonStringAt(
  argsJson: string,
  quoteIndex: number,
): { value: string; complete: boolean; nextIndex: number } {
  let i = quoteIndex + 1;
  let out = "";
  let escaped = false;
  for (; i < argsJson.length; i += 1) {
    const ch = argsJson[i]!;
    if (escaped) {
      if (ch === "n") out += "\n";
      else if (ch === "r") out += "\r";
      else if (ch === "t") out += "\t";
      else if (ch === "b") out += "\b";
      else if (ch === "f") out += "\f";
      else if (ch === "u") {
        if (i + 5 > argsJson.length) {
          return { value: out, complete: false, nextIndex: argsJson.length };
        }
        const hex = argsJson.slice(i + 1, i + 5);
        if (/^[0-9a-fA-F]{4}$/.test(hex)) {
          out += String.fromCharCode(Number.parseInt(hex, 16));
          i += 4;
        }
      } else {
        out += ch;
      }
      escaped = false;
      continue;
    }
    if (ch === "\\") {
      escaped = true;
      continue;
    }
    if (ch === '"') return { value: out, complete: true, nextIndex: i + 1 };
    out += ch;
  }
  return { value: out, complete: false, nextIndex: argsJson.length };
}

/**
 * Extracts a top-level string property from a possibly-incomplete JSON object string, ignoring
 * matching substrings inside string values or nested objects.
 */
function extractStringField(argsJson: string, field: string): PartialField | null {
  let i = 0;
  while (/\s/.test(argsJson[i] ?? "")) i += 1;
  if (argsJson[i] !== "{") return null;
  i += 1;

  let depth = 1;
  let expectingKey = true;
  let found: PartialField | null = null;
  while (i < argsJson.length) {
    while (/\s/.test(argsJson[i] ?? "")) i += 1;
    if (i >= argsJson.length) break;
    const ch = argsJson[i]!;

    if (depth === 1 && expectingKey) {
      if (ch === "}") return found;
      if (ch !== '"') return found;
      const key = readJsonStringAt(argsJson, i);
      if (!key.complete) return found;
      i = key.nextIndex;
      while (/\s/.test(argsJson[i] ?? "")) i += 1;
      if (argsJson[i] !== ":") return found;
      i += 1;
      while (/\s/.test(argsJson[i] ?? "")) i += 1;
      if (key.value === field) {
        if (argsJson[i] !== '"') {
          found = null;
          expectingKey = false;
          continue;
        }
        const val = readJsonStringAt(argsJson, i);
        found = { value: val.value, complete: val.complete };
        if (!val.complete) return found;
        i = val.nextIndex;
        expectingKey = false;
        continue;
      }
      expectingKey = false;
      continue;
    }

    if (ch === '"') {
      const skipped = readJsonStringAt(argsJson, i);
      if (!skipped.complete) return found;
      i = skipped.nextIndex;
      continue;
    }
    if (ch === "{" || ch === "[") {
      depth += 1;
      i += 1;
      continue;
    }
    if (ch === "}" || ch === "]") {
      depth -= 1;
      if (depth <= 0) return found;
      i += 1;
      continue;
    }
    if (ch === "," && depth === 1) {
      expectingKey = true;
      i += 1;
      continue;
    }
    i += 1;
  }
  return found;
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
  if (item.subagent) return [];
  if (!item.outputComplete) return [];
  const folded = (item.elidedOutput?.entries ?? []).some(
    (e) => e.path === "payload.output" && e.head > 0 && e.head < item.output.length,
  );
  if (folded) return [];
  return extractOutputSessionIds(stripAnsi(item.output));
}

export function SessionToolCall({ item, ctx }: { item: ToolCallItem; ctx: StreamRenderContext }) {
  const { toolAliases } = useTheme();
  // Matched by the current origin chain + toolCallId: prevents parent/child session tool_call_id collisions from lighting each other up.
  const pending = ctx.pendingApprovals.get(approvalKey(ctx.origin, item.toolCallId));

  // Display-only, and confined to the name props below: every name-keyed decision on this card
  // (DESCRIBED_TOOLS, FILE_TOOLS, the argument previews, the subagent chip) and everywhere else in
  // the app (the tools config table, permission rules, the Trace viewer) keeps reading
  // `item.name`, so an alias can never change what a call means.
  const displayName = toolDisplayName(item.name, toolAliases);
  const { subtitle, subtitleFull } = toolHeaderDetails(
    item.name,
    item.argumentsText,
    !item.callStreaming,
  );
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
    [item.subagent, item.output, item.elidedOutput, item.outputComplete],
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
  const { state, stateLabel, duration } = toolActivity(item, !!pending);
  const sendToBackground = ctx.onSendToBackground;

  return (
    <ToolCallCard
      state={state}
      stateLabel={stateLabel}
      name={displayName || S.chat.unknownTool}
      // The tool's own name stays one hover away, for matching a Trace or writing a permission
      // rule; when nothing was aliased the tooltip would only repeat the visible text.
      nameTooltip={displayName === item.name ? undefined : item.name}
      // Settled once argument streaming stopped (or the complete call arrived): the subtitle's
      // completeness gate is lifted — whatever is there is final.
      subtitle={subtitle}
      // A file path the subtitle shortened keeps its whole form one hover away.
      subtitleFull={subtitleFull}
      duration={duration}
      // A call made with run_in_background, or moved there: the row says where its work went.
      marker={
        isBackgroundCall(item.argumentsText) || isDetachedCall(item.output)
          ? S.chat.backgroundCall
          : undefined
      }
      // "Send to background" once the call has been executing for a while: the tool hands its
      // work back as a background task and the turn carries on. No click guard: a second detach
      // is a no-op on an already-fired controller, and once the call closes the action unmounts
      // on its own — which is also the feedback.
      action={
        sendToBackground !== undefined &&
        showsBackgroundAction(
          item.name,
          item.argumentsText,
          executing,
          ctx.origin,
          executedPastDelay,
        )
          ? {
              label: S.chat.sendToBackground,
              hint: S.chat.sendToBackgroundHint,
              onClick: () => void sendToBackground(item.toolCallId),
            }
          : undefined
      }
      pending={
        pending
          ? {
              preview: previewArguments(item.name, approvalArguments),
              payload: pendingFilePayload(item.name, approvalArguments),
              // A command-policy rule asked, not the approval mode: the block says which one,
              // or a person who allowed everything would not know why this call stopped.
              ...(pending.reason?.kind === "policy"
                ? {
                    reason: {
                      text: S.chat.approvalPolicyReason(pending.reason.rule),
                      hint: S.chat.approvalPolicyReasonHint,
                    },
                  }
                : {}),
              onDecide: (decision) => ctx.onApprove(item.toolCallId, decision, ctx.origin),
              labels: { allow: S.chat.approve, deny: S.chat.deny },
            }
          : undefined
      }
      argumentsText={elidedArgumentsPreview(item.argumentsText, item.elidedCall, "\n…\n")}
      output={output}
      outputStreaming={item.outputStreaming}
      images={
        // Inline bytes live, or a windowed history page's Trace references, which the browser
        // must fetch from the machine the Session lives on.
        images.length > 0 ? { srcs: images.map(routedUrl), alt: S.chat.toolImageAlt } : undefined
      }
      bodyNote={hasElidedNote(item) ? <ElidedBodyNote item={item} /> : undefined}
      // A bound subagent: a shortcut row into the subagents panel, shown whatever the card's
      // collapsed state (the nested conversation itself no longer renders inline).
      footer={
        item.subagent ? (
          <SessionSubagentChip
            sessionId={item.subagentSessionId ?? ""}
            model={item.subagent}
            running={!item.outputComplete}
            agentId={agentIdFromRunSubagentArgs(item.argumentsText)}
            ctx={ctx}
          />
        ) : outputSessionIds.length > 0 ? (
          <div className="flex flex-wrap gap-1.5">
            {outputSessionIds.map((sid) => (
              // The Router's own link: an internal navigation with the history entry and the
              // unsaved-form guard; a modified or middle click keeps the browser's default.
              <Link
                key={sid}
                to={`/chat/${sid}`}
                className="inline-flex items-center gap-1.5 rounded-md border border-line bg-surface-raised px-2.5 py-1 font-mono text-xs text-fg transition-colors hover:bg-surface-hover"
              >
                <span>↗</span>
                <span>{sid}</span>
              </Link>
            ))}
          </div>
        ) : undefined
      }
    />
  );
}
