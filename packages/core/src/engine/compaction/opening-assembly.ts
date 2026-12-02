/**
 * Unified opening assembly, controlled envelope separation, and `handoff_fallback` rendering.
 */
import {
  buildCarriedUserRequestBlock,
  buildContextSummaryText,
  buildModelSwitchMessage,
  markerBlock,
  MARKER_TAGS,
  sanitizeOpeningSection,
  transcribeRequestError,
  transcribeText,
  transcribeToolCall,
  transcribeToolCallOutput,
  transcribeUserInput,
} from "@prismshadow/amsp/markers";
import type { CarriedUserRequestItem, ModelSwitchOrigin } from "@prismshadow/amsp/markers";
import { isCompleteModelMessage, userText } from "@prismshadow/amsp/records";
import type {
  AmspRecord,
  ErrorCode,
  TextPayload,
  ToolCallOutputPayload,
  ToolCallPayload,
} from "@prismshadow/amsp/records";
import {
  DEFAULT_COMPACTION_HANDOFF_NOTE,
  DEFAULT_ZERO_LLM_HANDOFF_NOTE,
} from "../../state/compaction-config.js";
import { renderRestoredStateSections } from "./restore-state.js";
import type { RestoredStateBundle } from "./restore-state.js";
import { serializeRetainedSliceLine } from "./slice-pointer.js";
import type { CanonicalTurn, RetainedSliceSegment } from "./types.js";

const LAST_USER_MESSAGES = 3;
const USER_MESSAGE_CHARS = 1500;
const LAST_TURN_CALLS = 4;
const QUOTE_CHARS = 500;
const NOT_RECORDED = "(not recorded)";
const BLANK_TEMPLATE = "{{ERROR}}\n{{USER_MESSAGES}}\n{{LAST_TURN}}\n{{TRACE_PATH}}";
const PLACEHOLDERS = /\{\{(ERROR|USER_MESSAGES|LAST_TURN|TRACE_PATH)\}\}/g;

function count(n: number, noun: string): string {
  return `${n} ${noun}${n === 1 ? "" : "s"}`;
}

function headOf(text: string, cap: number): string {
  if (text.length <= cap) return text;
  const code = text.charCodeAt(cap - 1);
  const head = text.slice(0, code >= 0xd800 && code <= 0xdbff ? cap - 1 : cap);
  return `${head} …[${count(text.length - head.length, "character")} left out]`;
}

function quoteTurnsUserMessages(turns: readonly CanonicalTurn[]): string {
  const users: string[] = [];
  for (const turn of turns) {
    for (const msg of turn.userInputs) {
      if (!isCompleteModelMessage(msg)) continue;
      const p = msg.payload as Partial<TextPayload>;
      if (p.type !== "text" || p.role !== "user" || typeof p.text !== "string") continue;
      const trimmed = p.text.trim();
      if (trimmed !== "") users.push(p.text);
    }
  }
  if (users.length === 0) return "";
  const last = users.slice(1).slice(-LAST_USER_MESSAGES);
  const leftOut = users.length - 1 - last.length;
  const quote = (t: string) => transcribeUserInput(headOf(t, USER_MESSAGE_CHARS));
  return [
    quote(users[0]!),
    ...(leftOut > 0 ? [`  …[${count(leftOut, "message")} left out]…`] : []),
    ...last.map(quote),
  ].join("\n");
}

function quoteLastTurn(turn: CanonicalTurn | undefined): string {
  if (!turn) return "";
  let text = "";
  const calls: AmspRecord<ToolCallPayload>[] = [];
  for (const msg of turn.assistant) {
    if (!isCompleteModelMessage(msg)) continue;
    const p = msg.payload as { type?: string; role?: string; text?: string };
    if (p.type === "text" && p.role === "assistant" && p.text) text += p.text;
    else if (p.type === "tool_call") calls.push(msg as AmspRecord<ToolCallPayload>);
  }
  const outputsById = new Map<string, ToolCallOutputPayload>();
  for (const out of turn.toolOutputs) {
    const p = out.payload as ToolCallOutputPayload;
    if (p.tool_call_id) outputsById.set(p.tool_call_id, p);
  }
  const lines: string[] = [];
  if (text.trim() !== "") lines.push(transcribeText(headOf(text, QUOTE_CHARS)));
  for (const call of calls.slice(-LAST_TURN_CALLS)) {
    const cp = call.payload;
    lines.push(
      transcribeToolCall(
        cp.name ?? "",
        cp.tool_call_id ?? "",
        headOf(cp.arguments ?? "", QUOTE_CHARS),
      ),
    );
    const out = outputsById.get(cp.tool_call_id);
    if (out) {
      lines.push(
        transcribeToolCallOutput(
          cp.tool_call_id,
          out.status ?? "completed",
          headOf(out.output ?? "", QUOTE_CHARS),
        ),
      );
    }
  }
  return lines.join("\n");
}

/** Formats bounded excerpt lines for canonical turns late-evicted from `retained_tail` during headroom trimming. */
export function formatTurnExcerpts(turns: readonly CanonicalTurn[], maxCharsPerItem = 240): string {
  if (turns.length === 0) return "";
  const lines: string[] = ["## Earlier recent-turn excerpts (trimmed from retained window)"];
  for (const turn of turns) {
    const userSnippet = turn.userInputs
      .flatMap((m) => {
        const p = m.payload as { type?: string; text?: string };
        return p.type === "text" && typeof p.text === "string" && p.text.trim()
          ? [headOf(p.text.trim().replace(/\s+/g, " "), maxCharsPerItem)]
          : [];
      })
      .join(" | ");
    const assistantSnippet = turn.assistant
      .flatMap((m) => {
        const p = m.payload as { type?: string; text?: string; name?: string };
        if (p.type === "text" && typeof p.text === "string" && p.text.trim()) {
          return [headOf(p.text.trim().replace(/\s+/g, " "), maxCharsPerItem)];
        }
        if (p.type === "tool_call" && typeof p.name === "string") {
          return [`[tool: ${p.name}]`];
        }
        return [];
      })
      .join(" ");
    const parts: string[] = [];
    if (userSnippet) parts.push(`User: ${userSnippet}`);
    if (assistantSnippet) parts.push(`Assistant: ${assistantSnippet}`);
    if (parts.length > 0) {
      lines.push(`- Turn ${turn.ordinal + 1}: ${parts.join(" -> ")}`);
    }
  }
  return lines.length > 1 ? lines.join("\n") : "";
}

export type OpeningOutcomeKind = "discard" | "summary" | "zero_llm" | "fallback_error";

export interface OpeningAssemblyInput {
  outcome: OpeningOutcomeKind;
  /** Model summary text when `outcome === "summary"`. */
  summaryBody?: string;
  /** Custom `handoff_fallback.template` (undefined uses built-in failed or zero-LLM template). */
  customHandoffTemplate?: string;
  /** Scratchpad-substituted default zero-LLM template when `outcome === "zero_llm"` and `customHandoffTemplate === undefined`. */
  defaultZeroLlmTemplate?: string;
  /** Scratchpad-substituted default error template when `outcome === "fallback_error"` and `customHandoffTemplate === undefined`. */
  defaultErrorTemplate?: string;
  /** Error pair when `outcome === "fallback_error"`. */
  errorCode?: ErrorCode;
  errorMessage?: string;
  /** Evicted turns (used for `{{USER_MESSAGES}}`, `{{LAST_TURN}}`, and `recent_files` dedup). */
  evictedPrefix: readonly CanonicalTurn[];
  /** Surviving retained turns after any headroom trimming. */
  retainedTail: readonly CanonicalTurn[];
  /** Late-evicted turns dropped from `retainedTail` during headroom trimming that were never summarized. */
  lateEvictedTurns?: readonly CanonicalTurn[];
  /** Restored working-state bundle from `restore_state`. */
  restoredState: RestoredStateBundle | null;
  /** Manual `/compact <focus>` text, trimmed (`""` or `undefined` when absent). */
  focus?: string;
  /** Carried human request items to embed inside `[Carried user request]…[/Carried user request]`. */
  carriedItems?: readonly CarriedUserRequestItem[];
  /** Serialized `RetainedSliceSegment`s for `retainedTail`. */
  retainedSegments: readonly RetainedSliceSegment[];
  /** Closing Trace shard path, when backed by a Trace file. */
  tracePath?: string;
  /** Workspace root directory (for `recent_files` coverage checks). */
  workspaceDir: string;
  /** When set, wraps the assembled opening as `[model_switch_from]` instead of `[context_summary]`. */
  modelSwitchOrigin?: ModelSwitchOrigin;
}

function suppressDefaultUserMessagesSection(template: string): string {
  return template.replace(
    /\n*The user's messages, oldest first:\n\{\{USER_MESSAGES\}\}\n*/g,
    "\n\n",
  );
}

/**
 * Renders the complete `sender: "harness"` opening `model_msg` (or `null` on `discard` when
 * `carriedItems` is empty), applying controlled envelope escaping on all non-carried sections,
 * lossless reversible `[Carried user request]` encoding on carried human requests, and the
 * controlled bottom trailer block.
 */
export function assembleOpeningMessage(input: OpeningAssemblyInput): AmspRecord | null {
  const carried = input.carriedItems ?? [];

  if (input.outcome === "discard" && !input.modelSwitchOrigin) {
    if (carried.length === 0) return null;
    const carriedBlock = buildCarriedUserRequestBlock(carried);
    return userText(markerBlock(MARKER_TAGS.contextSummary, carriedBlock), "harness");
  }

  const { sections: rawRestoredSections, hasRestoredUserMessages } = renderRestoredStateSections(
    input.restoredState,
    input.evictedPrefix,
    input.retainedTail,
    input.workspaceDir,
  );

  const nonCarriedBlocks: string[] = [];
  let proseAlreadyNamesTracePath = false;

  if (input.outcome === "summary" && input.summaryBody !== undefined) {
    const cleanSummary = sanitizeOpeningSection(input.summaryBody.trim());
    if (cleanSummary !== "") nonCarriedBlocks.push(cleanSummary);
  } else if (input.outcome === "zero_llm" || input.outcome === "fallback_error") {
    const hasCustom = input.customHandoffTemplate !== undefined;
    const explicitlyNamesUsers =
      hasCustom && input.customHandoffTemplate!.includes("{{USER_MESSAGES}}");

    let baseTemplate: string;
    if (hasCustom) {
      baseTemplate =
        input.customHandoffTemplate!.trim() !== "" ? input.customHandoffTemplate! : BLANK_TEMPLATE;
    } else if (input.outcome === "zero_llm") {
      baseTemplate = input.defaultZeroLlmTemplate ?? DEFAULT_ZERO_LLM_HANDOFF_NOTE;
    } else {
      baseTemplate = input.defaultErrorTemplate ?? DEFAULT_COMPACTION_HANDOFF_NOTE;
    }

    if (hasRestoredUserMessages && !explicitlyNamesUsers) {
      baseTemplate = suppressDefaultUserMessagesSection(baseTemplate);
    }

    const errorVal =
      input.outcome === "zero_llm"
        ? "none (LLM summarization not configured)"
        : input.errorCode !== undefined || input.errorMessage !== undefined
          ? transcribeRequestError(input.errorCode, headOf(input.errorMessage ?? "", QUOTE_CHARS))
          : "";

    const values: Record<string, string> = {
      ERROR: errorVal,
      USER_MESSAGES: quoteTurnsUserMessages(input.evictedPrefix),
      LAST_TURN: quoteLastTurn(input.evictedPrefix.at(-1)),
      TRACE_PATH: input.tracePath ?? "",
    };

    proseAlreadyNamesTracePath = baseTemplate.includes("{{TRACE_PATH}}");
    let rendered = baseTemplate.replace(
      PLACEHOLDERS,
      (_, key: string) => values[key] || NOT_RECORDED,
    );

    if (
      input.outcome === "fallback_error" &&
      hasCustom &&
      input.customHandoffTemplate!.trim() !== "" &&
      !input.customHandoffTemplate!.includes("{{ERROR}}") &&
      errorVal !== ""
    ) {
      rendered = `${errorVal}\n\n${rendered}`;
    }

    if (input.outcome === "zero_llm" && !hasCustom && input.retainedTail.length > 0) {
      rendered = `The newest ${count(input.retainedTail.length, "turn")} remain directly in your active context window.\n\n${rendered}`;
    }

    // Sanitize envelope tags while preserving the template's own `Trace file (JSONL...):` line when no custom forgery occurred.
    const sanitizedLines = rendered.split("\n").map((line) => {
      if (
        input.tracePath !== undefined &&
        line === `Trace file (JSONL, one record per line): ${input.tracePath}`
      ) {
        return line;
      }
      return sanitizeOpeningSection(line);
    });
    const cleanRendered = sanitizedLines.join("\n").trim();
    if (cleanRendered !== "") nonCarriedBlocks.push(cleanRendered);
  }

  for (const section of rawRestoredSections) {
    const clean = sanitizeOpeningSection(section.trim());
    if (clean !== "") nonCarriedBlocks.push(clean);
  }

  if (input.lateEvictedTurns && input.lateEvictedTurns.length > 0) {
    const excerptText = sanitizeOpeningSection(formatTurnExcerpts(input.lateEvictedTurns));
    if (excerptText !== "") nonCarriedBlocks.push(excerptText);
  }

  if (input.focus !== undefined && input.focus.trim() !== "") {
    const cleanFocus = sanitizeOpeningSection(`Compaction focus: ${input.focus.trim()}`);
    nonCarriedBlocks.push(cleanFocus);
  }

  const carriedBlock = carried.length > 0 ? buildCarriedUserRequestBlock(carried) : "";

  const trailerLines: string[] = [];
  if (input.retainedSegments.length > 0) {
    trailerLines.push(serializeRetainedSliceLine(input.retainedSegments));
  }
  if (
    !input.modelSwitchOrigin &&
    input.tracePath !== undefined &&
    (!proseAlreadyNamesTracePath || input.retainedSegments.length > 0)
  ) {
    trailerLines.push(
      `Trace file of the compacted context (JSONL, one record per line): ${input.tracePath}`,
    );
  }

  const bodyParts: string[] = [];
  if (nonCarriedBlocks.length > 0) bodyParts.push(nonCarriedBlocks.join("\n\n"));
  if (carriedBlock !== "") bodyParts.push(carriedBlock);
  if (trailerLines.length > 0) bodyParts.push(trailerLines.join("\n"));

  const finalInner = bodyParts.join("\n\n");

  if (input.modelSwitchOrigin) {
    return userText(buildModelSwitchMessage(input.modelSwitchOrigin, finalInner), "harness");
  }

  // Exact legacy single-summary + tracePath case uses `buildContextSummaryText` directly.
  if (
    input.outcome === "summary" &&
    rawRestoredSections.length === 0 &&
    (!input.lateEvictedTurns || input.lateEvictedTurns.length === 0) &&
    (!input.focus || input.focus.trim() === "") &&
    carriedBlock === "" &&
    input.retainedSegments.length === 0
  ) {
    const cleanSummary = sanitizeOpeningSection((input.summaryBody ?? "").trim());
    return userText(buildContextSummaryText(cleanSummary, input.tracePath), "harness");
  }

  return userText(markerBlock(MARKER_TAGS.contextSummary, finalInner), "harness");
}
