import {
  stripTerminalSequences,
  visibleWidth,
  wrapTextWithAnsi,
  type Markdown,
  type Tokens,
} from "@earendil-works/pi-tui";
import { closeOpenAnsiAtLineEnd, type ScreenTheme } from "../theme.js";

const HTML_BR_RE = /^<br\s*\/?>$/i;
const OSC8_HYPERLINK_RE =
  /\x1b\]8;[^;\x1b\x07]*;([^\x1b\x07]+)(?:\x1b\\|\x07)([\s\S]*?)\x1b\]8;;(?:\x1b\\|\x07)/g;
const CONTINUATION_PREFIX_RE = /^[ │]*$/;
const WRAP_PREFIX_RE = /^(?:(?: *│ )+ *| +)/;
// Private-use sentinel plus 4 spaces keeps Pi's block lexer in paragraph/inline mode
// (4 leading spaces after index 0 prevent `^ {0,3}(?:\$\$|\\\[)` block-math interrupts).
const INLINE_SENTINEL = "\uE000    ";
const INLINE_SENTINEL_PREFIX_RE = /^\uE000 {0,4}/;

function trimOuterBlankLines(lines: readonly string[]): string[] {
  let start = 0;
  let end = lines.length;
  while (start < end && lines[start]!.trimEnd() === "") start += 1;
  while (end > start && lines[end - 1]!.trimEnd() === "") end -= 1;
  const out: string[] = [];
  for (let i = start; i < end; i += 1) {
    out.push(lines[i]!.replace(/ +$/, ""));
  }
  return out;
}

interface Osc8Span {
  readonly start: number;
  readonly end: number;
  readonly url: string;
  readonly cleanInner: string;
  appendUrl: boolean;
}

function extractOsc8Spans(line: string): Osc8Span[] {
  if (!line.includes("\x1b]8;")) return [];
  const spans: Osc8Span[] = [];
  OSC8_HYPERLINK_RE.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = OSC8_HYPERLINK_RE.exec(line)) !== null) {
    spans.push({
      start: match.index,
      end: match.index + match[0].length,
      url: match[1]!,
      cleanInner: stripTerminalSequences(match[2]!),
      appendUrl: false,
    });
  }
  return spans;
}

function shouldAppendLinkUrl(url: string, fullLabel: string): boolean {
  const trimmed = fullLabel.trim();
  const hrefCompare = url.startsWith("mailto:") ? url.slice(7) : url;
  return trimmed !== url && trimmed !== hrefCompare && !fullLabel.includes(url);
}

function pushWrappedNoColorLine(out: string[], plain: string, safeWidth: number): void {
  if (visibleWidth(plain) <= safeWidth) {
    out.push(plain);
    return;
  }
  const prefix = plain.match(WRAP_PREFIX_RE)?.[0] ?? "";
  const prefixWidth = prefix ? visibleWidth(prefix) : 0;
  if (prefixWidth > 0 && safeWidth - prefixWidth >= 2) {
    for (const wrapped of wrapTextWithAnsi(plain.slice(prefix.length), safeWidth - prefixWidth)) {
      out.push(`${prefix}${wrapped}`.replace(/ +$/, ""));
    }
    return;
  }
  for (const wrapped of wrapTextWithAnsi(plain, safeWidth)) {
    out.push(wrapped);
  }
}

/**
 * Normalize lines rendered by pi-tui's Markdown under NO_COLOR so OSC 8 hyperlink escapes
 * emitted on hyperlink-capable terminals are converted into readable plain `label (url)` text
 * (appending `(url)` after the last wrapped fragment of a link) with zero remaining escape
 * sequences and strictly bounded within `width`.
 */
function stripOsc8ForNoColor(lines: readonly string[], width: number): string[] {
  if (!lines.some((line) => line.includes("\x1b"))) return [...lines];

  const safeWidth = Math.max(1, width);
  const lineSpans = lines.map(extractOsc8Spans);

  let activeUrl = "";
  let activeLabel = "";
  let activeLast: Osc8Span | null = null;
  const flushActive = (): void => {
    if (!activeLast) return;
    activeLast.appendUrl = shouldAppendLinkUrl(activeUrl, activeLabel);
    activeUrl = "";
    activeLabel = "";
    activeLast = null;
  };

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i]!;
    const spans = lineSpans[i]!;
    if (spans.length === 0) {
      flushActive();
      continue;
    }
    for (let j = 0; j < spans.length; j += 1) {
      const span = spans[j]!;
      const continuesPrev =
        j === 0 &&
        activeLast !== null &&
        span.url === activeUrl &&
        CONTINUATION_PREFIX_RE.test(stripTerminalSequences(line.slice(0, span.start)));
      if (continuesPrev) {
        activeLabel += span.cleanInner;
        activeLast = span;
      } else {
        flushActive();
        activeUrl = span.url;
        activeLabel = span.cleanInner;
        activeLast = span;
      }
      if (j < spans.length - 1 || stripTerminalSequences(line.slice(span.end)).trim() !== "") {
        flushActive();
      }
    }
  }
  flushActive();

  const out: string[] = [];
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i]!;
    if (!line.includes("\x1b")) {
      out.push(line);
      continue;
    }
    const spans = lineSpans[i]!;
    let rewritten = line;
    if (spans.length > 0) {
      rewritten = "";
      let cursor = 0;
      for (const span of spans) {
        rewritten += line.slice(cursor, span.start);
        rewritten += span.appendUrl ? `${span.cleanInner} (${span.url})` : span.cleanInner;
        cursor = span.end;
      }
      rewritten += line.slice(cursor);
    }
    const plain = stripTerminalSequences(rewritten).replace(/ +$/, "");
    pushWrappedNoColorLine(out, plain, safeWidth);
  }

  return out;
}

/** Render a Markdown block or whole document through pi-tui's `Markdown`, honoring `NO_COLOR`. */
export function renderPiBlock(
  piMarkdown: Markdown,
  source: string,
  width: number,
  theme: ScreenTheme,
): string[] {
  const safeWidth = Math.max(1, width);
  piMarkdown.setText(source);
  const rendered = piMarkdown.render(safeWidth);
  const normalized = theme.colorEnabled ? rendered : stripOsc8ForNoColor(rendered, safeWidth);
  const trimmed = trimOuterBlankLines(normalized);
  return theme.colorEnabled ? trimmed.map(closeOpenAnsiAtLineEnd) : trimmed;
}

function splitCellByBr(cell: Tokens.TableCell): string[] {
  const tokens = cell.tokens;
  if (!tokens || tokens.length === 0) return [cell.text];

  let hasBr = false;
  for (const token of tokens) {
    if (token.type === "br" || (token.type === "html" && HTML_BR_RE.test(token.raw.trim()))) {
      hasBr = true;
      break;
    }
  }
  if (!hasBr) return [cell.text];

  const segments: string[] = [];
  let current = "";
  for (const token of tokens) {
    if (token.type === "br" || (token.type === "html" && HTML_BR_RE.test(token.raw.trim()))) {
      segments.push(current);
      current = "";
    } else {
      current += token.raw;
    }
  }
  segments.push(current);
  return segments;
}

/**
 * Render a table cell's inline Markdown via pi-tui's `Markdown` so CJK bare-URL boundaries,
 * CJK emphasis, strict strikethrough, inline LaTeX, HTML comments, and OSC 8 / NO_COLOR links
 * match Pi natively while preserving explicit `<br>` cell breaks.
 */
export function renderPiInlineCell(
  piMarkdown: Markdown,
  cell: Tokens.TableCell | undefined,
  theme: ScreenTheme,
): string {
  if (!cell || cell.text.trim().length === 0) return "";
  const segments = splitCellByBr(cell);
  return segments
    .map((segment) => {
      if (segment.trim().length === 0) return "";
      const renderWidth = Math.max(128, segment.length * 4 + 32);
      const lines = renderPiBlock(piMarkdown, `${INLINE_SENTINEL}${segment}`, renderWidth, theme);
      if (lines.length === 0) return "";
      const first = lines[0]!;
      lines[0] = first.startsWith(INLINE_SENTINEL)
        ? first.slice(INLINE_SENTINEL.length)
        : first.replace(INLINE_SENTINEL_PREFIX_RE, "");
      return lines.join("\n");
    })
    .join("\n");
}
