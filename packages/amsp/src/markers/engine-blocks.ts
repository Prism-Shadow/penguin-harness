/**
 * Engine-synthesized marker blocks: the interruption/retry transcripts and the compaction
 * summary. These are produced by the ReAct loop (and rebuilt by Trace replay), never by a
 * host — but their spelling belongs here with the rest of the markers so the engine and the
 * resume path cannot drift apart (they used to duplicate the `[context_summary]` template).
 */
import { markerBlock, markerClose, markerOpen, matchDualForm } from "./block.js";
import { MARKER_TAGS, TRANSCRIPT_TAGS } from "./tags.js";
import type { TextSender } from "../records/types.js";

/**
 * Wraps a compaction summary, or the hand-off note written in its place, as the new context's
 * first input: `[context_summary]…[/context_summary]`. Given the compacted context's Trace file,
 * a blank line and one line naming it follow the body; without one the block is main's.
 */
export function buildContextSummaryText(body: string, tracePath?: string): string {
  if (tracePath === undefined) return markerBlock(MARKER_TAGS.contextSummary, body);
  return markerBlock(
    MARKER_TAGS.contextSummary,
    `${body}\n\nTrace file of the compacted context (JSONL, one record per line): ${tracePath}`,
  );
}

/** Options controlling compaction `[summary]` extraction. */
export interface SummaryExtractOptions {
  /** Strip top-level `[analysis]…[/analysis]` and `<analysis>…</analysis>` blocks outside the summary span. */
  stripAnalysis?: boolean;
}

/** The summary tag's two spellings, current form first (see block.ts for the dual-form policy). */
const SUMMARY_TAG_FORMS: readonly (readonly [open: string, close: string])[] = [
  [markerOpen(MARKER_TAGS.summary), markerClose(MARKER_TAGS.summary)],
  [`<${MARKER_TAGS.summary}>`, `</${MARKER_TAGS.summary}>`],
];

/**
 * Summary close tags spelled with mixed brackets, `[/summary>` and `</summary]`: a reply that
 * closed the tag half in the other form (deepseek-flash observed, about one summary in ten).
 * Either one closes a summary opened in either form and is stripped where stray, so it never
 * rides into the next context; a reply without one reads exactly as it did before.
 */
const MIXED_SUMMARY_CLOSES: readonly string[] = [
  `[/${MARKER_TAGS.summary}>`,
  `</${MARKER_TAGS.summary}]`,
];

/** The analysis scratchpad tag's two open spellings and four close spellings. */
const ANALYSIS_OPENS: readonly string[] = [
  markerOpen(MARKER_TAGS.analysis),
  `<${MARKER_TAGS.analysis}>`,
];

const ANALYSIS_CLOSES: readonly string[] = [
  markerClose(MARKER_TAGS.analysis),
  `</${MARKER_TAGS.analysis}>`,
  `[/${MARKER_TAGS.analysis}>`,
  `</${MARKER_TAGS.analysis}]`,
];

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** A regex alternative matching every close of a summary opened in `close`'s form. */
function summaryCloseSource(close: string): string {
  return `(?:${[close, ...MIXED_SUMMARY_CLOSES].map(escapeRegExp).join("|")})`;
}

/**
 * Removes, in order, each form's blocks (closed by their own close or a mixed one) and its stray
 * tags, then stray mixed closes — for well-formed tags, exactly what stripMarkerBlocks removes.
 */
const SUMMARY_STRIPS: readonly RegExp[] = [
  ...SUMMARY_TAG_FORMS.flatMap(([open, close]) => [
    new RegExp(`${escapeRegExp(open)}[\\s\\S]*?${summaryCloseSource(close)}`, "g"),
    new RegExp(`${escapeRegExp(open)}|${escapeRegExp(close)}`, "g"),
  ]),
  new RegExp(MIXED_SUMMARY_CLOSES.map(escapeRegExp).join("|"), "g"),
];

/** `text` without summary blocks and stray summary tags, mixed-bracket closes included. */
function stripSummaryTags(text: string): string {
  return SUMMARY_STRIPS.reduce((out, pattern) => out.replace(pattern, ""), text);
}

/** Where the first close of a summary opened in `close`'s form starts at or after `from`, or -1. */
function summaryCloseAt(raw: string, from: number, close: string): number {
  let at = -1;
  for (const spelling of [close, ...MIXED_SUMMARY_CLOSES]) {
    const i = raw.indexOf(spelling, from);
    if (i !== -1 && (at === -1 || i < at)) at = i;
  }
  return at;
}

/** Where the first close of a summary starts together with its matched spelling, or null. */
function summaryCloseMatchAt(
  raw: string,
  from: number,
  close: string,
): { index: number; token: string } | null {
  let best: { index: number; token: string } | null = null;
  for (const spelling of [close, ...MIXED_SUMMARY_CLOSES]) {
    const i = raw.indexOf(spelling, from);
    if (i !== -1 && (best === null || i < best.index)) {
      best = { index: i, token: spelling };
    }
  }
  return best;
}

/** Where the earliest analysis close starts at or after `from`, or null. */
function analysisCloseMatchAt(raw: string, from: number): { index: number; token: string } | null {
  let best: { index: number; token: string } | null = null;
  for (const spelling of ANALYSIS_CLOSES) {
    const i = raw.indexOf(spelling, from);
    if (i !== -1 && (best === null || i < best.index)) {
      best = { index: i, token: spelling };
    }
  }
  return best;
}

/** Earliest summary open tag at or after `from`, or null. */
function nextSummaryOpenAt(
  raw: string,
  from: number,
): { index: number; open: string; close: string } | null {
  let best: { index: number; open: string; close: string } | null = null;
  for (const [open, close] of SUMMARY_TAG_FORMS) {
    const i = raw.indexOf(open, from);
    if (i !== -1 && (best === null || i < best.index)) {
      best = { index: i, open, close };
    }
  }
  return best;
}

/**
 * Strips top-level `[analysis]…[/analysis]` and `<analysis>…</analysis>` blocks outside matched
 * summary spans, while preserving any literal `[analysis]` text written inside a summary block.
 * Unclosed trailing analysis blocks are stripped when no summary open tag follows them.
 */
export function stripAnalysisBlocks(raw: string): string {
  const hasAnySummaryOpen = nextSummaryOpenAt(raw, 0) !== null;
  let out = "";
  let pos = 0;
  while (pos < raw.length) {
    const nextSummary = nextSummaryOpenAt(raw, pos);
    let nextAnalysis: { index: number; open: string } | null = null;
    for (const open of ANALYSIS_OPENS) {
      const i = raw.indexOf(open, pos);
      if (i !== -1 && (nextAnalysis === null || i < nextAnalysis.index)) {
        nextAnalysis = { index: i, open };
      }
    }
    if (nextSummary === null && nextAnalysis === null) {
      out += raw.slice(pos);
      break;
    }
    if (
      nextSummary !== null &&
      (nextAnalysis === null || nextSummary.index <= nextAnalysis.index)
    ) {
      out += raw.slice(pos, nextSummary.index);
      const afterOpen = nextSummary.index + nextSummary.open.length;
      const closed = summaryCloseMatchAt(raw, afterOpen, nextSummary.close);
      if (closed === null) {
        out += raw.slice(nextSummary.index);
        break;
      }
      const end = closed.index + closed.token.length;
      out += raw.slice(nextSummary.index, end);
      pos = end;
      continue;
    }
    // Top-level analysis open tag comes first.
    out += raw.slice(pos, nextAnalysis!.index);
    const afterOpen = nextAnalysis!.index + nextAnalysis!.open.length;
    const closed = analysisCloseMatchAt(raw, afterOpen);
    if (closed !== null) {
      pos = closed.index + closed.token.length;
      continue;
    }
    const laterSummary = nextSummaryOpenAt(raw, afterOpen);
    if (laterSummary !== null) {
      pos = laterSummary.index;
      continue;
    }
    if (!hasAnySummaryOpen) {
      break;
    }
    out += raw.slice(nextAnalysis!.index);
    break;
  }
  return out;
}

/**
 * The text after a reply's first `[summary]` open tag (the legacy `<summary>` one when it has no
 * square tag) up to its close, a mixed-bracket one included, else to the reply's end — stray
 * summary tags stripped, trimmed; `closed` says whether a close was found; null without an open
 * tag. Unlike {@link extractSummary} it reads only inside the tag, so it tells a summary from a
 * preamble before tool calls, and keeps a summary cut off before it closed.
 */
export function summaryInTags(
  raw: string,
  opts?: SummaryExtractOptions,
): { text: string; closed: boolean } | null {
  const input = opts?.stripAnalysis ? stripAnalysisBlocks(raw) : raw;
  for (const [open, close] of SUMMARY_TAG_FORMS) {
    const start = input.indexOf(open);
    if (start === -1) continue;
    const from = start + open.length;
    const end = summaryCloseAt(input, from, close);
    const inside = end === -1 ? input.slice(from) : input.slice(from, end);
    return { text: stripSummaryTags(inside).trim(), closed: end !== -1 };
  }
  return null;
}

/** Each form's summary block, its body captured; a mixed-bracket close ends it too. */
const SUMMARY_PATTERNS: readonly RegExp[] = SUMMARY_TAG_FORMS.map(
  ([open, close]) =>
    new RegExp(`${escapeRegExp(open)}([\\s\\S]*?)${summaryCloseSource(close)}`, "g"),
);

/**
 * Extracts the summary the model wrote during compaction, with a tolerance ladder (issue #170:
 * some models — deepseek-v4-flash observed — treat the tags as a "title" and write the body
 * outside them):
 *   1. the first `[summary]…[/summary]` pair whose content is non-empty once stray summary
 *      tags are stripped (so a nested `[summary]` line doesn't hide the text after it);
 *   2. otherwise, everything left after stripping the (empty) summary blocks and stray tags —
 *      rescues output shaped `[summary]\n[/summary]\n<the actual summary>`;
 *   3. tagless output stays used verbatim. An empty return means the output was genuinely
 *      empty — the caller treats that as a failed attempt.
 * Step 1 preserves the historical result for every healthy output, so resume re-extracting
 * from an old Trace reconstructs the same summary the live session used.
 *
 * The legacy `<summary></summary>` form must stay accepted **indefinitely**:
 * `compaction.prompt` is persisted in every existing agent's `system_config.yaml`, so old
 * agents keep instructing the model to use the angle-bracket tags.
 */
export function extractSummary(raw: string, opts?: SummaryExtractOptions): string {
  const input = opts?.stripAnalysis ? stripAnalysisBlocks(raw) : raw;
  for (const pattern of SUMMARY_PATTERNS) {
    for (const match of input.matchAll(pattern)) {
      const inside = stripSummaryTags(match[1]!).trim();
      if (inside !== "") return inside;
    }
  }
  return stripSummaryTags(input).trim();
}

// ---------------------------------------------------------------------------
// Controlled opening envelope sanitization & reversible [Carried user request]
// ---------------------------------------------------------------------------

/** Controlled envelope tags and mixed closes that non-carried opening sections must never forge. */
const CONTROLLED_OPENING_TAG_RE = new RegExp(
  [
    ...(
      [
        MARKER_TAGS.contextSummary,
        MARKER_TAGS.modelSwitchFrom,
        MARKER_TAGS.carriedUserRequest,
      ] as const
    ).flatMap((tag) => {
      const t = escapeRegExp(tag);
      return [`\\[${t}\\]`, `\\[/${t}\\]`, `<${t}>`, `</${t}>`, `\\[/${t}>`, `</${t}\\]`];
    }),
  ].join("|"),
  "g",
);

/** Controlled trailer line prefixes reserved exclusively for the bottom trailer block. */
const CONTROLLED_TRAILER_LINE_RE = /^([ \t]*)(Trace file\b)/gm;

/**
 * Escapes literal opening-envelope closing/opening tags and controlled trailer line prefixes inside
 * non-carried opening content (summaries, restored files, historical user quotes, turn excerpts,
 * manual focus, and rendered hand-off prose) so untrusted content can never forge engine markers.
 */
export function sanitizeOpeningSection(text: string): string {
  return text
    .replace(CONTROLLED_OPENING_TAG_RE, (m) => `${m[0]}\\${m.slice(1)}`)
    .replace(CONTROLLED_TRAILER_LINE_RE, "$1\\$2");
}

/** One carried user-side item stored inside a `[Carried user request]` envelope. */
export interface CarriedUserRequestItem {
  /** A text's words; an attachment's `image_url`, or its `data`, as the record had it. */
  text: string;
  sender?: TextSender;
  /** Set on an attachment: `image` for an `image_url` record, else an `inline_data` record's MIME type. */
  attachment?: "image" | { mimeType: string };
}

function escapeCarriedString(text: string): string {
  return text.replace(/[\\[<]/g, (ch) => {
    if (ch === "\\") return "\\\\";
    if (ch === "[") return "\\x5b";
    return "\\x3c";
  });
}

function unescapeCarriedString(text: string): string {
  return text.replace(/\\(\\|x5b|x3c)/g, (_m, tok: string) => {
    if (tok === "\\") return "\\";
    if (tok === "x5b") return "[";
    return "<";
  });
}

const VALID_SENDERS = new Set<TextSender>(["user", "parent_agent", "harness", "server"]);

/**
 * Serializes carried user-side items into a self-contained, reversibly escaped
 * `[Carried user request]…[/Carried user request]` block. Every content line is prefixed with
 * `| ` and has `\`, `[`, and `<` backslash-escaped so no inner text can ever collide with
 * outer markers, item headers, or trailer lines.
 */
export function buildCarriedUserRequestBlock(items: readonly CarriedUserRequestItem[]): string {
  if (items.length === 0) return "";
  const encoded = items.map((item) => {
    const header =
      item.attachment === "image"
        ? "item image:"
        : item.attachment !== undefined
          ? `item data ${encodeURIComponent(item.attachment.mimeType)}:`
          : item.sender !== undefined
            ? `item ${item.sender}:`
            : "item:";
    const body = escapeCarriedString(item.text)
      .split("\n")
      .map((line) => `| ${line}`)
      .join("\n");
    return `${header}\n${body}`;
  });
  return markerBlock(MARKER_TAGS.carriedUserRequest, encoded.join("\n"));
}

const CARRIED_BLOCK_RE = new RegExp(
  `(?:^|\\n)\\[${escapeRegExp(MARKER_TAGS.carriedUserRequest)}\\]\\n([\\s\\S]*?)\\n\\[/${escapeRegExp(MARKER_TAGS.carriedUserRequest)}\\](?=\\n|$)`,
);

function parseCarriedBody(rawBody: string): CarriedUserRequestItem[] {
  const items: CarriedUserRequestItem[] = [];
  let currentSender: TextSender | undefined;
  let attachment: CarriedUserRequestItem["attachment"];
  let currentLines: string[] | null = null;
  const flush = () => {
    if (currentLines !== null) {
      items.push({
        text: unescapeCarriedString(currentLines.join("\n")),
        ...(currentSender !== undefined ? { sender: currentSender } : {}),
        ...(attachment !== undefined ? { attachment } : {}),
      });
      currentLines = null;
      currentSender = undefined;
      attachment = undefined;
    }
  };
  for (const line of rawBody.split("\n")) {
    const headerMatch = /^item(?: ([a-z_]+)(?: ([\w.!~*'()%-]+))?)?:$/.exec(line);
    if (headerMatch) {
      flush();
      if (headerMatch[1] === "image") attachment = "image";
      else if (headerMatch[1] === "data" && headerMatch[2] !== undefined) {
        attachment = { mimeType: decodeURIComponent(headerMatch[2]) };
      }
      const maybeSender = headerMatch[1] as TextSender | undefined;
      currentSender =
        maybeSender !== undefined && VALID_SENDERS.has(maybeSender) ? maybeSender : undefined;
      currentLines = [];
      continue;
    }
    if (currentLines !== null && line.startsWith("| ")) {
      currentLines.push(line.slice(2));
    }
  }
  flush();
  return items;
}

/**
 * Extracts and reversibly decodes at most one `[Carried user request]` block from an engine
 * opening (`[context_summary]…[/context_summary]` or `[model_switch_from]…[/model_switch_from]`).
 * If removing the carried block leaves an otherwise-empty `[context_summary]` wrapper (such as a
 * `discard` closure carrying pending human input), `openingWithoutCarried` collapses to `""`.
 */
export function extractCarriedUserRequest(openingText: string): {
  openingWithoutCarried: string;
  carriedItems: CarriedUserRequestItem[];
} {
  const match = CARRIED_BLOCK_RE.exec(openingText);
  if (!match) return { openingWithoutCarried: openingText, carriedItems: [] };
  const carriedItems = parseCarriedBody(match[1]!);
  const blockStart = openingText[match.index] === "\n" ? match.index + 1 : match.index;
  const blockEnd = match.index + match[0].length;
  let remaining = (openingText.slice(0, blockStart) + openingText.slice(blockEnd)).replace(
    /\n{3,}/g,
    "\n\n",
  );
  // Clean up leading/trailing blank lines right inside the outer tags, and collapse
  // a wrapper that carried nothing except [Carried user request] (the discard + carried-input case).
  const emptyWrapper = /^\[context_summary\]\s*\[\/context_summary\]\s*$/;
  if (emptyWrapper.test(remaining)) {
    remaining = "";
  } else {
    remaining = remaining
      .replace(/^(\[(?:context_summary|model_switch_from)\]\n)\n+/, "$1")
      .replace(/\n+(\n\[\/(?:context_summary|model_switch_from)\]\s*)$/, "$1");
  }
  return { openingWithoutCarried: remaining, carriedItems };
}

/** One transcribed line inside a turn block: an inner tag, optional attributes, and the body. */
function transcriptLine(tag: string, body: string, attrs = ""): string {
  return `  [${tag}${attrs}]${body}[/${tag}]`;
}

/** `[user_input]…[/user_input]` — a text input of the interrupted turn. */
export function transcribeUserInput(text: string): string {
  return transcriptLine(TRANSCRIPT_TAGS.userInput, text);
}

/** `[thinking]…[/thinking]` — a thinking segment the model produced before the interruption. */
export function transcribeThinking(thinking: string): string {
  return transcriptLine(TRANSCRIPT_TAGS.thinking, thinking);
}

/** `[text]…[/text]` — a text segment the model produced before the interruption. */
export function transcribeText(text: string): string {
  return transcriptLine(TRANSCRIPT_TAGS.text, text);
}

/** `[tool_call name=… id=…]arguments[/tool_call]` — a tool call already issued. */
export function transcribeToolCall(name: string, toolCallId: string, args: string): string {
  return transcriptLine(TRANSCRIPT_TAGS.toolCall, args, ` name="${name}" id="${toolCallId}"`);
}

/** `[tool_call_output id=… status=…]output[/tool_call_output]` — a tool result already produced. */
export function transcribeToolCallOutput(
  toolCallId: string,
  status: string,
  output: string,
): string {
  return transcriptLine(
    TRANSCRIPT_TAGS.toolCallOutput,
    output,
    ` id="${toolCallId}" status="${status}"`,
  );
}

/**
 * `[request_error code=…]message[/request_error]` — how the last failed attempt's request
 * ended: the unified error code, and the provider's or transport's text exactly as it came
 * (empty when the failure carried none, such as an idle timeout). Written so the model can
 * judge for itself what went wrong before it carries on; the harness adds no reading of its
 * own. A block holds at most one such line, the latest failure's: see stripRequestErrorLines.
 */
export function transcribeRequestError(
  code: string | undefined,
  message: string | undefined,
): string {
  return transcriptLine(TRANSCRIPT_TAGS.requestError, message ?? "", code ? ` code="${code}"` : "");
}

const REQUEST_ERROR_LINE = new RegExp(
  `^ {2}\\[${TRANSCRIPT_TAGS.requestError}(?: [^\\]]*)?\\][\\s\\S]*?\\[/${TRANSCRIPT_TAGS.requestError}\\]\\n?`,
  "gm",
);

/**
 * The inner lines of a synthetic block without their request_error line. A block carries at
 * most one, the latest failure's, so a block rebuilt from an older one (a `[turn_retried]`
 * merged into a `[turn_aborted]`, or a previous run's carry-over) drops the old line before
 * the new outcome's goes in — or stays without one when the new outcome is a user interruption.
 */
export function stripRequestErrorLines(inner: string): string {
  return inner.replace(REQUEST_ERROR_LINE, "").replace(/\n$/, "");
}

/** Wraps transcribed lines as the interruption block resent as carry-over. */
export function buildTurnAbortedBlock(lines: readonly string[]): string {
  return [`[${MARKER_TAGS.turnAborted}]`, ...lines, `[/${MARKER_TAGS.turnAborted}]`].join("\n");
}

/** Wraps transcribed lines as the reconnect-retry block appended to the resent input. */
export function buildTurnRetriedBlock(lines: readonly string[]): string {
  return [`[${MARKER_TAGS.turnRetried}]`, ...lines, `[/${MARKER_TAGS.turnRetried}]`].join("\n");
}

/**
 * Both synthetic turn blocks share one matcher (a backreference keeps the tags paired): the
 * current square form first, then the legacy angle form — resume replays a discarded turn's
 * original input as-is, so text written to a Trace before the marker format changed can still
 * flow back in.
 */
const SYNTHETIC_BLOCK_PATTERNS: readonly [RegExp, RegExp] = [
  new RegExp(
    `^\\[(${MARKER_TAGS.turnAborted}|${MARKER_TAGS.turnRetried})\\]\\n?([\\s\\S]*?)\\n?\\[/\\1\\]\\s*$`,
  ),
  new RegExp(
    `^<(${MARKER_TAGS.turnAborted}|${MARKER_TAGS.turnRetried})>\\n?([\\s\\S]*?)\\n?</\\1>\\s*$`,
  ),
];

/**
 * If the text is an engine-synthesized whole block (`[turn_aborted]` or `[turn_retried]`),
 * strips the outer tags and returns the inner lines (possibly an empty string); otherwise
 * null. Both kinds use identical inner markup, so the content can be merged straight into a
 * new block, keeping a single-level structure.
 */
export function unwrapSyntheticBlock(text: string): string | null {
  const m = matchDualForm(SYNTHETIC_BLOCK_PATTERNS, text);
  return m ? m[2]! : null;
}
