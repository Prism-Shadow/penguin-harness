/**
 * One entry of the conversation on the screen. The reducer changes its items in place, so an entry
 * is drawn again when the few values it shows have changed, and gives the same lines otherwise:
 * a long conversation costs one comparison per entry and frame.
 */
import {
  Markdown,
  truncateToWidth,
  wrapTextWithAnsi,
  type Component,
  type TuiMouseEvent,
  type TuiMouseEventResult,
} from "@earendil-works/pi-tui";
import { parseBackgroundTaskDoneMessage } from "@prismshadow/penguin-core";
import { compactionDegraded } from "@prismshadow/penguin-library-session/transcript/compaction-summary";
import {
  localWorkTime,
  sessionRunning,
  type ChatItem,
  type StreamModel,
  type ToolCallItem,
} from "@prismshadow/penguin-library-session/transcript/stream-model";
import type { Messages } from "@prismshadow/penguin-server/cli";
import { formatModelLabel } from "../switch-model-command.js";
import { humanizeDuration } from "../render.js";
import { renderPartialToolCall } from "../tool-render.js";
import { clean } from "./text.js";
import { bold, cyan, dim, green, markdownTheme, red, yellow } from "./theme.js";

/** How many of a tool's last lines show while the block is folded. */
const TAIL = 5;

/** A line of the chat itself, between the entries of the conversation. */
export interface Notice {
  kind: "notice";
  text: string;
}

export class Entry implements Component {
  private key = "";
  private lines: readonly string[] = [];
  private markdown: Markdown | null = null;
  private open: boolean | null = null;

  constructor(
    private readonly item: ChatItem | Notice,
    private readonly t: Messages,
    private readonly allOpen: () => boolean,
  ) {}

  invalidate(): void {
    this.key = "";
    this.markdown?.invalidate();
  }

  private get expanded(): boolean {
    return this.open ?? this.allOpen();
  }

  /** A click folds or unfolds this block alone; ctrl+o does it for all. */
  handleMouse(event: TuiMouseEvent): TuiMouseEventResult | undefined {
    if (event.type !== "click" || !/^(tool_call|thinking)$/.test(this.item.kind)) return undefined;
    this.open = !this.expanded;
    return { handled: true };
  }

  render(width: number): readonly string[] {
    const key = `${width} ${this.expanded} ${shown(this.item)}`;
    if (key !== this.key) {
      const lines = this.draw(Math.max(8, width));
      this.lines = lines.length > 0 ? ["", ...lines] : [];
      this.key = key;
    }
    return this.lines;
  }

  private draw(width: number): readonly string[] {
    const { item, t } = this;
    const wrap = (text: string): string[] => wrapTextWithAnsi(text, width);
    const note = (text: string): string[] => wrap(clean(text)).map(dim);
    switch (item.kind) {
      case "notice":
        return wrap(item.text);
      case "background_notice":
        return background(item.text, width) ?? [];
      case "user_text":
      case "user_steering": {
        if (item.kind === "user_text" && item.sender === "harness") return [];
        return background(item.text, width) ?? said(item.text, width);
      }
      case "user_image":
        return [`${cyan("› ")}${dim("[image]")}`];
      case "assistant_text":
        this.markdown ??= new Markdown("", 0, 0, markdownTheme);
        this.markdown.setText(clean(item.text));
        return this.markdown.render(width);
      case "thinking": {
        const lines = note(item.thinking);
        const last = item.streaming ? lines.slice(-1) : [];
        return [dim(t.tui.thinking), ...(this.expanded ? lines : last)];
      }
      case "tool_call":
        return this.drawTool(item, width);
      case "subagent":
        return [childLine(item.model, item.sessionId, width)];
      case "compaction":
        if (item.running) return note(t.compactionStart(item.mode, item.reason));
        return note(
          t.compactionStop(
            item.mode,
            item.status ?? "completed",
            undefined,
            item.errorMessage,
            compactionDegraded(item)
              ? { room: item.errorCode === "rejected" || item.errorCode === "output_truncated" }
              : undefined,
          ),
        );
      case "model_change":
        return note(
          t.switchModelDone(
            formatModelLabel(item.from.provider, item.from.modelId),
            formatModelLabel(item.to.provider, item.to.modelId),
          ),
        );
      case "mcp_connect": {
        if (item.running) return note(t.mcpConnectStart(item.servers));
        const failed = (item.results ?? [])
          .filter((r) => item.failed?.includes(r.server))
          .map((r) => ({ server: r.server, error: r.error ?? "" }));
        if (failed.length === 0 && !item.aborted) return [];
        return note(t.mcpConnectStop(item.durationMs ?? 0, failed, item.aborted === true));
      }
      case "abort": {
        const { errorCode, errorMessage, reason } = item;
        return wrap(yellow(clean(t.abortLabel({ errorCode, errorMessage, reason }))));
      }
      case "llm_error":
        return wrap(red(clean(t.llmFatalLabel(item.errorMessage))));
      case "reconnect":
        return item.gaveUp
          ? wrap(red(clean(t.reconnectGaveUpLabel(item.attempt, item.errorMessage))))
          : note(t.reconnectLabel(item.status, item.attempt, item.errorCode));
      case "task_stats":
        return [];
    }
  }

  private drawTool(item: ToolCallItem, width: number): string[] {
    const call =
      renderPartialToolCall(item.name, item.argumentsText, { final: item.callComplete }) ??
      item.name;
    const { body, note, more } = result(item, this.expanded ? Infinity : TAIL);
    const refused = item.decision === "deny" || item.decision === "forbidden";
    const failed = note !== "" || (item.outputStatus ?? "completed") !== "completed";
    const facts = [
      refused ? this.t.approvalDecision(item.decision!) : "",
      note,
      elapsed(item),
    ].filter(Boolean);
    const suffix = facts.length > 0 ? `  ${dim(facts.join(" · "))}` : "";
    const cut = (line: string): string => dim(`  │ ${truncateToWidth(line, width - 4, "…")}`);
    const lines = body === "" ? [] : body.split("\n");
    const child = item.subagent;
    return [
      truncateToWidth(
        `${mark(!item.outputComplete, refused || failed)} ${clean(call)}`,
        Math.max(8, width - (suffix === "" ? 0 : 28)),
        "…",
      ) + suffix,
      ...(child ? [`  ${childLine(child, item.subagentSessionId ?? "", width - 2)}`] : []),
      ...(more ? [cut("… (ctrl+o)")] : []),
      ...lines.flatMap((l) => (this.expanded ? wrapTextWithAnsi(l, width - 4) : [l])).map(cut),
    ];
  }
}

const mark = (running: boolean, failed: boolean): string =>
  failed ? red("✗") : running ? yellow("●") : green("✓");

/** What a person said, under a mark of its own. */
function said(text: string, width: number): string[] {
  const lines = wrapTextWithAnsi(clean(text), width - 2);
  return lines.map((line, i) => `${i === 0 ? cyan("› ") : "  "}${bold(line)}`);
}

/** The report of a command or subagent that worked in the background, where `text` is one. */
function background(text: string, width: number): string[] | null {
  const parsed = parseBackgroundTaskDoneMessage(text);
  if (parsed === null) return null;
  const { id, detail, status } = parsed.done;
  const line = `${mark(false, status !== "completed")} ${dim(clean([id, detail].filter(Boolean).join(" · ")))}`;
  return [truncateToWidth(line, width, "…")];
}

/** A subagent on one line: whether it works, who it is, and what it did last. */
function childLine(child: StreamModel, id: string, width: number): string {
  const facts = [child.meta?.agentId ?? id, lastActivity(child)].filter(Boolean);
  const line = `${mark(sessionRunning(child), false)} ${dim(clean(facts.join(" · ")))}`;
  return truncateToWidth(line.replaceAll("\n", " "), width, "…");
}

function lastActivity(child: StreamModel): string {
  const last = child.items.findLast((i) => i.kind === "tool_call" || i.kind === "assistant_text");
  if (last?.kind === "tool_call") {
    return (
      renderPartialToolCall(last.name, last.argumentsText, { final: last.callComplete }) ??
      last.name
    );
  }
  return last?.kind === "assistant_text" ? last.text.trim().slice(-200).split("\n").at(-1)! : "";
}

/**
 * The last `count` lines of a tool's output, and what a command did: the harness appends that as
 * the last line. Only what shows is read, so a long output costs no more than a short one.
 */
function result(item: ToolCallItem, count: number): { body: string; note: string; more: boolean } {
  const { output } = item;
  let from = output.length;
  for (let lines = 0; from > 0 && lines < count + 2; lines += 1) {
    from = count === Infinity ? 0 : output.lastIndexOf("\n", from - 1);
  }
  const text = clean(output.slice(Math.max(0, from))).trimEnd();
  const at = item.outputComplete
    ? /\n?\[(exit code: \d+|terminated by signal \w+)\]$/.exec(text)
    : null;
  const lines = (at === null ? text : text.slice(0, at.index)).replace(/^\n+/, "").split("\n");
  return {
    body: lines.slice(-count).join("\n"),
    note: at?.[1] ?? "",
    more: from > 0 || lines.length > count,
  };
}

/** How long a call took, or has been running; nothing while it waits for an answer. */
function elapsed(item: ToolCallItem): string {
  if (item.durationMs !== undefined) return humanizeDuration(item.durationMs);
  const from = localWorkTime(item, item.approvalAtMs ?? item.callStartedAtMs);
  if (from === undefined || item.outputComplete || !item.decision) return "";
  const seconds = Math.floor((Date.now() - from) / 1000);
  return seconds > 0 ? humanizeDuration(seconds * 1000) : "";
}

/** The values of an item that `draw` reads, as short as they can tell a change. */
function shown(item: ChatItem | Notice): string {
  switch (item.kind) {
    case "assistant_text":
      return `${item.text.length} ${item.streaming}`;
    case "thinking":
      return `${item.thinking.length} ${item.streaming}`;
    case "tool_call":
      return `${item.name} ${item.argumentsText.length} ${item.callComplete} ${item.output.length} ${item.outputComplete} ${item.outputStatus} ${item.decision} ${elapsed(item)} ${shownChild(item.subagent)}`;
    case "subagent":
      return shownChild(item.model);
    case "compaction":
    case "mcp_connect":
      return `${item.running}`;
    case "reconnect":
      return `${item.status} ${item.attempt} ${item.gaveUp}`;
    default:
      return "";
  }
}

const shownChild = (child: StreamModel | undefined): string =>
  child === undefined
    ? ""
    : `${child.meta?.agentId} ${sessionRunning(child)} ${child.items.length} ${lastActivity(child)}`;
