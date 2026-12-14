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
  /\x1b\]8;;([^\x1b\x07]*)(?:\x1b\\|\x07)([\s\S]*?)\x1b\]8;;(?:\x1b\\|\x07)/g;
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

/**
 * Normalize lines rendered by pi-tui's Markdown under NO_COLOR so OSC 8 hyperlink escapes
 * emitted on hyperlink-capable terminals are converted into readable plain `label (url)` text
 * with zero remaining escape sequences and strictly bounded within `width`.
 */
function stripOsc8ForNoColor(lines: readonly string[], width: number): string[] {
  const hasEsc = lines.some((line) => line.includes("\x1b"));
  if (!hasEsc) return [...lines];

  const safeWidth = Math.max(1, width);
  const appendedUrls = new Set<string>();
  const out: string[] = [];

  for (const line of lines) {
    if (!line.includes("\x1b")) {
      out.push(line);
      continue;
    }
    const unwrapped = line.replace(
      OSC8_HYPERLINK_RE,
      (_match, url: string, inner: string): string => {
        const cleanInner = stripTerminalSequences(inner);
        const hrefCompare = url.startsWith("mailto:") ? url.slice(7) : url;
        if (
          !url ||
          cleanInner === url ||
          cleanInner === hrefCompare ||
          cleanInner.includes(url) ||
          appendedUrls.has(url)
        ) {
          return cleanInner;
        }
        appendedUrls.add(url);
        return `${cleanInner} (${url})`;
      },
    );
    const plain = stripTerminalSequences(unwrapped).replace(/ +$/, "");
    if (visibleWidth(plain) <= safeWidth) {
      out.push(plain);
    } else {
      for (const wrapped of wrapTextWithAnsi(plain, safeWidth)) {
        out.push(stripTerminalSequences(wrapped));
      }
    }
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
