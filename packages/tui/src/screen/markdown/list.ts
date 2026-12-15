import {
  stripTerminalSequences,
  truncateToWidth,
  visibleWidth,
  type Markdown,
  type Token,
  type Tokens,
} from "@earendil-works/pi-tui";
import { closeOpenAnsiAtLineEnd, type ScreenTheme } from "../theme.js";
import { renderPiBlock } from "./inline.js";
import { renderMarkdownTable } from "./table.js";

const NEST_INDENT = "  ";

function clipRow(line: string, width: number, colorEnabled: boolean): string {
  if (visibleWidth(line) <= width) {
    return colorEnabled ? closeOpenAnsiAtLineEnd(line) : stripTerminalSequences(line);
  }
  const clipped = truncateToWidth(line, width, "…");
  return colorEnabled ? closeOpenAnsiAtLineEnd(clipped) : stripTerminalSequences(clipped);
}

/**
 * Return the child token's Markdown source with Marked's GFM task-list checkbox removed
 * (or `null` for standalone tight-list `checkbox` tokens), since `marker` already renders it.
 */
function listChildSource(child: Token): string | null {
  if (child.type === "checkbox") return null;
  if (
    (child.type === "paragraph" || child.type === "text") &&
    "tokens" in child &&
    Array.isArray(child.tokens) &&
    child.tokens[0]?.type === "checkbox"
  ) {
    const prefix = child.tokens[0].raw;
    const trimmedStart = child.raw.trimStart();
    return trimmedStart.startsWith(prefix) ? trimmedStart.slice(prefix.length) : child.raw;
  }
  return child.raw;
}

/**
 * Render a Markdown list with spacing refined from actual rendered rows per item.
 *
 * Short single-row tight items stay compact, while items that wrap across multiple
 * actual terminal rows (or hold nested sub-lists/blocks) receive a blank line around
 * them so long list items stay scannable without double blank gaps.
 */
export function renderMarkdownList(
  token: Tokens.List,
  width: number,
  theme: ScreenTheme,
  piMarkdown: Markdown,
  depth = 0,
): string[] {
  const safeWidth = Math.max(1, width);
  const indent = NEST_INDENT.repeat(depth);
  const startNumber = typeof token.start === "number" ? token.start : 1;
  const renderedItems: string[][] = [];

  for (let i = 0; i < token.items.length; i += 1) {
    const item = token.items[i]!;
    const bullet = token.ordered ? `${startNumber + i}. ` : "- ";
    const taskMarker = item.task ? `[${item.checked ? "x" : " "}] ` : "";
    const marker = `${bullet}${taskMarker}`;
    const styledMarker = token.ordered
      ? theme.markdownRoles.listNumber(marker)
      : theme.markdownRoles.listBullet(marker);
    const firstPrefix = `${indent}${styledMarker}`;
    const contPrefix = `${indent}${" ".repeat(visibleWidth(marker))}`;
    const prefixW = visibleWidth(firstPrefix);
    const useInlinePrefix = prefixW < safeWidth;
    const itemWidth = useInlinePrefix ? Math.max(1, safeWidth - prefixW) : safeWidth;

    const itemLines: string[] = [];
    let renderedAny = false;
    let pendingInternalGap = false;

    for (const child of item.tokens as readonly Token[]) {
      if (child.type === "space") {
        if (renderedAny) pendingInternalGap = true;
        continue;
      }

      if (child.type === "list") {
        if (!renderedAny) {
          itemLines.push(clipRow(firstPrefix.trimEnd(), safeWidth, theme.colorEnabled));
          renderedAny = true;
        }
        const nestedLines = renderMarkdownList(
          child as Tokens.List,
          safeWidth,
          theme,
          piMarkdown,
          depth + 1,
        );
        for (const nestedLine of nestedLines) {
          itemLines.push(nestedLine);
        }
        pendingInternalGap = false;
        continue;
      }

      let blockLines: string[];
      if (child.type === "table") {
        blockLines = renderMarkdownTable(child as Tokens.Table, itemWidth, theme, piMarkdown);
      } else {
        const rawSource = listChildSource(child);
        if (rawSource === null) continue;
        blockLines = renderPiBlock(piMarkdown, rawSource, itemWidth, theme);
      }

      if (blockLines.length === 0) continue;

      if (pendingInternalGap && itemLines.length > 0 && itemLines[itemLines.length - 1] !== "") {
        itemLines.push("");
      }
      pendingInternalGap = false;

      for (const line of blockLines) {
        if (!useInlinePrefix) {
          const prefix = renderedAny ? "" : firstPrefix;
          itemLines.push(clipRow(`${prefix}${line}`, safeWidth, theme.colorEnabled));
        } else if (line.length === 0) {
          itemLines.push("");
        } else {
          const prefix = renderedAny ? contPrefix : firstPrefix;
          itemLines.push(clipRow(`${prefix}${line}`, safeWidth, theme.colorEnabled));
        }
        renderedAny = true;
      }
    }

    if (!renderedAny) {
      itemLines.push(clipRow(firstPrefix.trimEnd(), safeWidth, theme.colorEnabled));
    }

    renderedItems.push(itemLines);
  }

  const lines: string[] = [];
  for (let i = 0; i < renderedItems.length; i += 1) {
    const current = renderedItems[i]!;
    for (const line of current) {
      lines.push(line);
    }
    if (i < renderedItems.length - 1) {
      const next = renderedItems[i + 1]!;
      const needsSpacing = token.loose || current.length >= 2 || next.length >= 2;
      if (needsSpacing && lines.length > 0 && lines[lines.length - 1] !== "") {
        lines.push("");
      }
    }
  }

  return lines;
}
