import { Markdown, Marked, type Component, type Token, type Tokens } from "@earendil-works/pi-tui";
import type { ScreenTheme } from "../theme.js";
import { renderPiBlock } from "./inline.js";
import { renderMarkdownList } from "./list.js";
import { renderMarkdownTable } from "./table.js";

interface LogicalBlock {
  readonly token: Token;
  readonly hadSpaceBefore: boolean;
}

interface CachedStableBlock {
  readonly raw: string;
  readonly type: string;
  readonly width: number;
  readonly lines: readonly string[];
}

const blockLexer = new Marked({ gfm: true, breaks: false });
const DISPLAY_MATH_START_RE = /(?:^|\n) {0,3}(?:\$\$|\\\[)/;

function hasLinkDefinitions(
  tokenList: readonly Token[] & { readonly links: Record<string, unknown> },
): boolean {
  for (const _ in tokenList.links) return true;
  return tokenList.some((token) => token.type === "def");
}

function hasDisplayMath(tokens: readonly Token[]): boolean {
  for (const token of tokens) {
    if (
      token.type === "code" ||
      token.type === "space" ||
      token.type === "hr" ||
      token.type === "table"
    ) {
      continue;
    }
    if (token.type === "blockquote") {
      if (hasDisplayMath((token as Tokens.Blockquote).tokens ?? [])) return true;
      continue;
    }
    if (token.type === "list") {
      for (const item of (token as Tokens.List).items) {
        if (hasDisplayMath(item.tokens)) return true;
      }
      continue;
    }
    if (DISPLAY_MATH_START_RE.test(token.raw)) {
      return true;
    }
  }
  return false;
}

function shouldInsertBlankBetween(prev: LogicalBlock, next: LogicalBlock): boolean {
  if (!next.hadSpaceBefore && prev.token.type === "paragraph" && next.token.type === "list") {
    return false;
  }
  return true;
}

/**
 * Assistant Markdown renderer built on `@earendil-works/pi-tui`'s `Markdown`.
 *
 * Delegates entire documents to pi-tui's `Markdown` when no top-level lists/tables exist,
 * or when reference link definitions or display math (including multi-paragraph `$$`) are
 * present. Otherwise routes `list` blocks through actual-row-aware spacing and `table`
 * blocks through borderless natural-width / narrow-record layout (rendering cell inline
 * Markdown through Pi), caching settled prefix blocks while streaming.
 */
export class TranscriptMarkdown implements Component {
  private text: string;
  private streaming: boolean;
  private readonly theme: ScreenTheme;
  private readonly piMarkdown: Markdown;
  private piSubheadingMarkdown: Markdown | null = null;
  private cachedText: string | undefined;
  private cachedStreaming: boolean | undefined;
  private cachedWidth = -1;
  private cachedLines: readonly string[] | null = null;
  private stableBlocks: CachedStableBlock[] = [];
  private usingWholePi = false;

  constructor(text: string, theme: ScreenTheme, streaming = false) {
    this.text = text;
    this.theme = theme;
    this.streaming = streaming;
    this.piMarkdown = new Markdown("", 0, 0, theme.markdown);
  }

  setText(text: string, streaming = this.streaming): void {
    if (this.text === text && this.streaming === streaming) return;
    this.text = text;
    this.streaming = streaming;
    this.cachedLines = null;
  }

  setStreaming(streaming: boolean): void {
    if (this.streaming === streaming) return;
    this.streaming = streaming;
    this.cachedLines = null;
  }

  invalidate(): void {
    this.piMarkdown.invalidate();
    this.piSubheadingMarkdown?.invalidate();
    this.stableBlocks = [];
    this.cachedLines = null;
    this.cachedWidth = -1;
    this.usingWholePi = false;
  }

  private getSubheadingMarkdown(): Markdown {
    if (this.piSubheadingMarkdown === null) {
      this.piSubheadingMarkdown = new Markdown("", 0, 0, {
        ...this.theme.markdown,
        heading: this.theme.markdownRoles.heading3,
      });
    }
    return this.piSubheadingMarkdown;
  }

  private renderBlockToken(
    token: Token,
    width: number,
    isStreamingTail: boolean,
  ): readonly string[] {
    if (token.type === "table") {
      return renderMarkdownTable(token as Tokens.Table, width, this.theme, this.piMarkdown, {
        streaming: isStreamingTail,
      });
    }
    if (token.type === "list") {
      return renderMarkdownList(token as Tokens.List, width, this.theme, this.piMarkdown);
    }
    if (token.type === "heading" && (token as Tokens.Heading).depth >= 3) {
      return renderPiBlock(this.getSubheadingMarkdown(), token.raw, width, this.theme);
    }
    return renderPiBlock(this.piMarkdown, token.raw, width, this.theme);
  }

  render(width: number): readonly string[] {
    const safeWidth = Math.max(1, width);
    if (
      this.cachedLines !== null &&
      this.cachedWidth === safeWidth &&
      this.cachedText === this.text &&
      this.cachedStreaming === this.streaming
    ) {
      return this.cachedLines;
    }

    this.cachedText = this.text;
    this.cachedStreaming = this.streaming;
    this.cachedWidth = safeWidth;

    if (this.text.trim().length === 0) {
      this.stableBlocks = [];
      if (this.usingWholePi) {
        this.piMarkdown.invalidate();
        this.usingWholePi = false;
      }
      this.cachedLines = [];
      return this.cachedLines;
    }

    const tokenList = blockLexer.lexer(this.text);
    const hasCustomBlock = (tokenList as readonly Token[]).some(
      (token) =>
        token.type === "table" ||
        token.type === "list" ||
        (token.type === "heading" && (token as Tokens.Heading).depth >= 3),
    );
    const useWholePi =
      !hasCustomBlock || hasLinkDefinitions(tokenList) || hasDisplayMath(tokenList);

    if (useWholePi) {
      this.stableBlocks = [];
      if (!this.usingWholePi) {
        this.piMarkdown.invalidate();
        this.usingWholePi = true;
      }
      const lines = renderPiBlock(this.piMarkdown, this.text, safeWidth, this.theme);
      this.cachedLines = lines;
      return lines;
    }

    if (this.usingWholePi) {
      this.stableBlocks = [];
      this.piMarkdown.invalidate();
      this.usingWholePi = false;
    }

    const blocks: LogicalBlock[] = [];
    let pendingSpace = false;
    for (const token of tokenList as readonly Token[]) {
      if (token.type === "space") {
        pendingSpace = true;
        continue;
      }
      blocks.push({ token, hadSpaceBefore: pendingSpace });
      pendingSpace = false;
    }

    if (blocks.length === 0) {
      this.stableBlocks = [];
      this.cachedLines = [];
      return this.cachedLines;
    }

    // While streaming, retain the final block (e.g. a growing table or partial table header)
    // as mutable until a subsequent block arrives or streaming ends.
    const stableCount = this.streaming ? Math.max(0, blocks.length - 1) : blocks.length;
    const prevStable = this.stableBlocks;
    const nextStable: CachedStableBlock[] = [];

    const renderedBlocks: { readonly block: LogicalBlock; readonly lines: readonly string[] }[] =
      [];

    for (let i = 0; i < blocks.length; i += 1) {
      const entry = blocks[i]!;
      const isStable = i < stableCount;
      let blockLines: readonly string[];

      if (isStable) {
        const cached = prevStable[i];
        if (
          cached !== undefined &&
          cached.width === safeWidth &&
          cached.type === entry.token.type &&
          cached.raw === entry.token.raw
        ) {
          blockLines = cached.lines;
        } else {
          blockLines = this.renderBlockToken(entry.token, safeWidth, false);
        }
        nextStable.push({
          raw: entry.token.raw,
          type: entry.token.type,
          width: safeWidth,
          lines: blockLines,
        });
      } else {
        blockLines = this.renderBlockToken(entry.token, safeWidth, true);
      }

      if (blockLines.length > 0) {
        renderedBlocks.push({ block: entry, lines: blockLines });
      }
    }

    this.stableBlocks = nextStable;

    const lines: string[] = [];
    for (let i = 0; i < renderedBlocks.length; i += 1) {
      const current = renderedBlocks[i]!;
      if (i > 0) {
        const prev = renderedBlocks[i - 1]!;
        if (shouldInsertBlankBetween(prev.block, current.block) && lines[lines.length - 1] !== "") {
          lines.push("");
        }
      }
      for (const line of current.lines) {
        lines.push(line);
      }
    }

    this.cachedLines = lines;
    return lines;
  }
}
