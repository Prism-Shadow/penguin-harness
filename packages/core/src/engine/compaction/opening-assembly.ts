/**
 * Unified opening assembly, controlled envelope separation, and fallback hand-off rendering.
 */
import {
  buildCarriedUserRequestBlock,
  buildContextSummaryText,
  buildModelSwitchMessage,
  extractCarriedUserRequest,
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
import {
  imageUrlMessage,
  inlineData,
  isCompleteModelMessage,
  userText,
} from "@prismshadow/amsp/records";
import type {
  AmspRecord,
  ErrorCode,
  TextPayload,
  TextSender,
  ToolCallOutputPayload,
  ToolCallPayload,
} from "@prismshadow/amsp/records";
import {
  DEFAULT_COMPACTION_HANDOFF_NOTE,
  DEFAULT_ZERO_LLM_HANDOFF_NOTE,
  ZERO_LLM_NOTE_LEAD,
} from "../../state/compaction-config.js";
import { isText, textOf } from "../payloads.js";
import {
  RESTORED_SECTION_TITLES,
  RESTORED_STATE_LEAD,
  renderRestoredStateSections,
} from "./restore-state.js";
import type { RestoredStateBundle } from "./restore-state.js";
import type { CanonicalTurn } from "./types.js";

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

const EXCERPTS_HEADING = "## Earlier recent-turn excerpts (trimmed from retained window)";

/** Formats bounded excerpt lines for canonical turns late-evicted from `retained_tail` during headroom trimming. */
export function formatTurnExcerpts(turns: readonly CanonicalTurn[], maxCharsPerItem = 240): string {
  if (turns.length === 0) return "";
  const lines: string[] = [EXCERPTS_HEADING];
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
  /** The Agent's `handoff_note` template for `fallback_error` (undefined: the built-in one). A skipped summary is no failed one and never opens with it. */
  customHandoffTemplate?: string;
  /** Scratchpad-substituted zero-LLM template when `outcome === "zero_llm"`. */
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
  /** Character cap per item for `lateEvictedTurns` excerpts (defaults to 240). */
  lateExcerptMaxChars?: number;
  /** Restored working-state bundle from `restore_state`. */
  restoredState: RestoredStateBundle | null;
  /** Manual `/compact <focus>` text, trimmed (`""` or `undefined` when absent). */
  focus?: string;
  /** Carried human request items to embed inside `[Carried user request]…[/Carried user request]`. */
  carriedItems?: readonly CarriedUserRequestItem[];
  /** Closing Trace shard path, when backed by a Trace file. */
  tracePath?: string;
  /** Workspace root directory (for `recent_files` coverage checks). */
  workspaceDir: string;
  /** When set, wraps the assembled opening as `[model_switch_from]` instead of `[context_summary]`. */
  modelSwitchOrigin?: ModelSwitchOrigin;
}

/** Input as an opening names it, attachments as their records had them (`carriedRecordsOf` reads it back). */
export function carriedItemsOf(records: readonly AmspRecord[]): CarriedUserRequestItem[] {
  return records.flatMap((record): CarriedUserRequestItem[] => {
    const p = record.payload as {
      type?: string;
      text?: string;
      sender?: TextSender;
      image_url?: string;
      data?: string;
      mime_type?: string;
    };
    if (p.type === "text" && typeof p.text === "string") {
      return [{ text: p.text, ...(p.sender !== undefined ? { sender: p.sender } : {}) }];
    }
    if (p.type === "image_url" && typeof p.image_url === "string") {
      return [{ text: p.image_url, attachment: "image" }];
    }
    if (p.type === "inline_data" && typeof p.data === "string") {
      return [
        { text: p.data, attachment: { mimeType: p.mime_type ?? "application/octet-stream" } },
      ];
    }
    return [];
  });
}

/** The input an opening names, as the records to send. */
export function carriedRecordsOf(items: readonly CarriedUserRequestItem[]): AmspRecord[] {
  return items.map((item) => {
    if (item.attachment === undefined) return userText(item.text, item.sender);
    return item.attachment === "image"
      ? imageUrlMessage(item.text)
      : inlineData("user", item.text, item.attachment.mimeType);
  });
}

const withText = (opening: AmspRecord, text: string): AmspRecord =>
  ({ ...opening, payload: { ...opening.payload, text } }) as AmspRecord;

/**
 * `opening` with `items` named in its `[Carried user request]` block, in place of what it named
 * before; without an opening, one that holds the block alone. It is how input nobody answered yet
 * gets into the file of the context it is sent in, where a restart finds it.
 */
export function nameCarried(
  opening: AmspRecord | null,
  items: readonly CarriedUserRequestItem[],
): AmspRecord | null {
  if (items.length === 0) return opening;
  const block = buildCarriedUserRequestBlock(items);
  const body = opening && extractCarriedUserRequest(textOf(opening)).openingWithoutCarried;
  if (!opening || !body) return userText(markerBlock(MARKER_TAGS.contextSummary, block), "harness");
  const close = /\n\[\/[a-z_]+\]\s*$/.exec(body);
  const end = close ? close.index : body.length;
  return withText(opening, `${body.slice(0, end)}\n\n${block}${body.slice(end)}`);
}

/** An opening as the model gets it: without the input it names, which is sent as such. Null when it holds nothing else. */
export function wireOpening(opening: AmspRecord | null): AmspRecord | null {
  if (!opening || !isText(opening)) return opening;
  const { openingWithoutCarried, carriedItems } = extractCarriedUserRequest(textOf(opening));
  if (carriedItems.length === 0) return opening;
  return openingWithoutCarried !== "" ? withText(opening, openingWithoutCarried) : null;
}

const RESTORED_STATE_LINES = new RegExp(
  `^(?:## (?:${RESTORED_SECTION_TITLES.join("|")})\\b|${RESTORED_STATE_LEAD}$)`,
  "gm",
);
const SUMMARY_TRACE_LINE =
  /\n+Trace file of the compacted context \(JSONL, one record per line\): [^\n]*$/;

const KEPT_TURNS_LINE = /^The newest [^\n]* directly in your active context window\.\n\n/;

/** Text ahead of the restored sections: it can't pass a line of its own off as theirs. */
const sanitizeProse = (text: string): string =>
  sanitizeOpeningSection(text).replace(RESTORED_STATE_LINES, "\\$&");

/** An opening's text between its tags, without the input it names. */
function openingText(opening: AmspRecord | null): string {
  const wire = wireOpening(opening);
  if (!wire || !isText(wire)) return "";
  const tag = MARKER_TAGS.contextSummary;
  return textOf(wire)
    .trim()
    .replace(new RegExp(`^\\[${tag}\\]\\n?`), "")
    .replace(new RegExp(`\\n?\\[/${tag}\\]$`), "");
}

/** An opening's own text: without the working state restored behind it and the Trace file it names. */
export function openingBody(opening: AmspRecord | null): string {
  let body = openingText(opening);
  // Only this line says that restored state follows: a summary may have such headings of its own.
  const restored = `\n${body}`.indexOf(`\n${RESTORED_STATE_LEAD}\n`);
  if (restored !== -1) body = body.slice(0, restored);
  return body.replace(SUMMARY_TRACE_LINE, "").trim();
}

/** What a note quotes of an opening: its own text and the Trace file it names, not the state of its moment. */
export function quotedOpening(opening: AmspRecord): string {
  return openingBody(opening) + (SUMMARY_TRACE_LINE.exec(openingText(opening))?.[0] ?? "");
}

/**
 * What a context that opens without a new summary says of the conversation before the last one:
 * the opening's own text, but no note of a skipped summary, which says nothing of it. The state
 * of its moment, its Trace file and such a note it gets anew, so none of them piles up.
 */
export function openingProse(opening: AmspRecord | null): string | undefined {
  let body = openingBody(opening);
  if (body.replace(KEPT_TURNS_LINE, "").startsWith(ZERO_LLM_NOTE_LEAD)) {
    const excerpts = body.indexOf(EXCERPTS_HEADING);
    body = excerpts === -1 ? "" : body.slice(excerpts);
  }
  return body === "" ? undefined : body;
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

  if (
    (input.outcome === "summary" || input.outcome === "zero_llm") &&
    input.summaryBody !== undefined &&
    input.summaryBody.trim() !== ""
  ) {
    const cleanSummary = sanitizeProse(input.summaryBody.trim());
    if (cleanSummary !== "") nonCarriedBlocks.push(cleanSummary);
  } else if (input.outcome === "zero_llm" || input.outcome === "fallback_error") {
    const hasCustom =
      input.outcome === "fallback_error" && input.customHandoffTemplate !== undefined;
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
      input.errorCode !== undefined || input.errorMessage !== undefined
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
      hasCustom &&
      input.customHandoffTemplate!.trim() !== "" &&
      !input.customHandoffTemplate!.includes("{{ERROR}}") &&
      errorVal !== ""
    ) {
      rendered = `${errorVal}\n\n${rendered}`;
    }

    if (input.outcome === "zero_llm" && input.retainedTail.length > 0) {
      rendered = `The newest ${count(input.retainedTail.length, "turn")} remain directly in your active context window.\n\n${rendered}`;
    }

    // Sanitize envelope tags while preserving the template's own `Trace file (JSONL...):` line when no custom forgery occurred.
    const expectedTraceLine = `Trace file (JSONL, one record per line): ${input.tracePath || NOT_RECORDED}`;
    const sanitizedLines = rendered.split("\n").map((line) => {
      if (line === expectedTraceLine) {
        return line;
      }
      return sanitizeProse(line);
    });
    const cleanRendered = sanitizedLines.join("\n").trim();
    if (cleanRendered !== "") nonCarriedBlocks.push(cleanRendered);
  }

  // Ahead of the restored sections: `openingProse` takes what stands before them.
  if (input.lateEvictedTurns && input.lateEvictedTurns.length > 0) {
    const excerptText = sanitizeOpeningSection(
      formatTurnExcerpts(input.lateEvictedTurns, input.lateExcerptMaxChars),
    );
    if (excerptText !== "") nonCarriedBlocks.push(excerptText);
  }

  if (rawRestoredSections.length > 0) nonCarriedBlocks.push(RESTORED_STATE_LEAD);
  for (const section of rawRestoredSections) {
    const clean = sanitizeOpeningSection(section.trim());
    if (clean !== "") nonCarriedBlocks.push(clean);
  }

  if (input.focus !== undefined && input.focus.trim() !== "") {
    const cleanFocus = sanitizeOpeningSection(`Compaction focus: ${input.focus.trim()}`);
    nonCarriedBlocks.push(cleanFocus);
  }

  const carriedBlock = carried.length > 0 ? buildCarriedUserRequestBlock(carried) : "";

  const trailerLines: string[] = [];
  if (!input.modelSwitchOrigin && input.tracePath !== undefined && !proseAlreadyNamesTracePath) {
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
    carriedBlock === ""
  ) {
    const cleanSummary = sanitizeProse((input.summaryBody ?? "").trim());
    return userText(buildContextSummaryText(cleanSummary, input.tracePath), "harness");
  }

  return userText(markerBlock(MARKER_TAGS.contextSummary, finalInner), "harness");
}
