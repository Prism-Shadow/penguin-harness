import type { MarkdownTheme } from "@earendil-works/pi-tui";
import type { TerminalAppearance, TerminalColorDepth } from "../theme.js";
import { highlightCodeBlock, type SyntaxPalette } from "./highlight.js";

/** Semantic text styles for Markdown roles beyond `pi-tui`'s `MarkdownTheme`. */
export interface MarkdownRoles {
  readonly heading1: (text: string) => string;
  readonly heading2: (text: string) => string;
  readonly heading3: (text: string) => string;
  readonly tableHeader: (text: string) => string;
  readonly listBullet: (text: string) => string;
  readonly listNumber: (text: string) => string;
}

export const SGR_SEQUENCE_RE = /\x1b\[([0-9;]*)m/g;

const ORDERED_MARKER_RE = /^\s*\d+[.)]/;
const LEADING_OSC_RE = /^(?:\x1b\][^\x1b\x07]*(?:\x1b\\|\x07))+/;
const FG_OPEN_START_RE = /^\x1b\[(?:[0-9;]*;)?(?:3[0-7]|9[0-7]|38;[25];[0-9;]+)m/;

interface SgrState {
  bold: boolean;
  dim: boolean;
  italic: boolean;
  underline: boolean;
  strikethrough: boolean;
  fg: string | null;
  bg: boolean;
}

interface ScopedSgrStyle {
  readonly fg?: string;
  readonly bold?: boolean;
  readonly italic?: boolean;
  readonly underline?: boolean;
  readonly strikethrough?: boolean;
}

function createSgrState(initial = false): SgrState {
  return {
    bold: initial,
    dim: false,
    italic: initial,
    underline: initial,
    strikethrough: initial,
    fg: initial ? "\0" : null,
    bg: initial,
  };
}

/**
 * Apply an SGR parameter string (`\x1b[<params>m`) to `state`. When `overrideFgs` and
 * `replaceFg` are provided and a foreground parameter matches `overrideFgs`, returns the
 * rewritten SGR sequence with that foreground replaced by `replaceFg`; otherwise `null`.
 */
function applySgrParams(
  state: SgrState,
  params: string,
  overrideFgs?: ReadonlySet<string>,
  replaceFg?: string,
): string | null {
  if (params.length === 0) {
    state.bold =
      state.dim =
      state.italic =
      state.underline =
      state.strikethrough =
      state.bg =
        false;
    state.fg = null;
    return null;
  }

  const parts = params.split(";");
  const tokens: string[] | null = replaceFg && overrideFgs && overrideFgs.size > 0 ? [] : null;
  let didRewrite = false;

  for (let i = 0; i < parts.length; i += 1) {
    const raw = parts[i]!;
    const code = raw.length === 0 ? 0 : Number.parseInt(raw, 10);
    let token = raw;

    if (code === 38 || code === 48 || code === 58) {
      if (parts[i + 1] === "5" && parts[i + 2] !== undefined) {
        token = `${code};5;${parts[i + 2]}`;
        i += 2;
      } else if (parts[i + 1] === "2" && parts[i + 4] !== undefined) {
        token = `${code};2;${parts[i + 2]};${parts[i + 3]};${parts[i + 4]}`;
        i += 4;
      }
    }

    if (code === 0) {
      state.bold =
        state.dim =
        state.italic =
        state.underline =
        state.strikethrough =
        state.bg =
          false;
      state.fg = null;
    } else if (code === 1) {
      state.bold = true;
    } else if (code === 2) {
      state.dim = true;
    } else if (code === 3) {
      state.italic = true;
    } else if (code === 4) {
      state.underline = true;
    } else if (code === 9) {
      state.strikethrough = true;
    } else if (code === 21) {
      state.bold = false;
    } else if (code === 22) {
      state.bold = false;
      state.dim = false;
    } else if (code === 23) {
      state.italic = false;
    } else if (code === 24) {
      state.underline = false;
    } else if (code === 29) {
      state.strikethrough = false;
    } else if ((code >= 30 && code <= 37) || (code >= 90 && code <= 97) || code === 38) {
      const fgToken = code === 38 ? token : String(code);
      if (tokens !== null && overrideFgs!.has(fgToken)) {
        token = replaceFg!;
        state.fg = replaceFg!;
        didRewrite = true;
      } else {
        state.fg = fgToken;
      }
    } else if (code === 39) {
      state.fg = null;
    } else if ((code >= 40 && code <= 47) || (code >= 100 && code <= 107) || code === 48) {
      state.bg = true;
    } else if (code === 49) {
      state.bg = false;
    }

    if (tokens !== null) tokens.push(token);
  }

  return didRewrite && tokens !== null ? `\x1b[${tokens.join(";")}m` : null;
}

/** Return whether an SGR parameter sequence clears the active background color. */
export function sgrClearsBackground(params: string): boolean {
  const state = createSgrState(false);
  state.bg = true;
  applySgrParams(state, params);
  return !state.bg;
}

/**
 * Append `\x1b[0m` to a single rendered line only when an SGR attribute remains open
 * at line end, preventing color or weight bleed across wrapped terminal rows.
 */
export function closeOpenAnsiAtLineEnd(line: string): string {
  if (!line.includes("\x1b[")) return line;
  const state = createSgrState(false);
  const re = new RegExp(SGR_SEQUENCE_RE.source, "g");
  let match: RegExpExecArray | null;
  while ((match = re.exec(line)) !== null) {
    applySgrParams(state, match[1]!);
  }
  return state.bold ||
    state.dim ||
    state.italic ||
    state.underline ||
    state.strikethrough ||
    state.fg !== null ||
    state.bg
    ? `${line}\x1b[0m`
    : line;
}

/**
 * Attribute-scoped SGR wrapper that restores this style's own attributes across inner
 * resets (including across OSC 8 hyperlink boundaries) and rewrites lower-precedence
 * ambient foreground codes listed in `overrideFgs` to `style.fg`.
 */
function wrapScopedSgr(
  enabled: boolean,
  style: ScopedSgrStyle,
  overrideFgs?: ReadonlySet<string>,
): (text: string) => string {
  const openCodes: string[] = [];
  const closeCodes: string[] = [];
  if (style.bold) {
    openCodes.push("1");
    closeCodes.push("22");
  }
  if (style.italic) {
    openCodes.push("3");
    closeCodes.push("23");
  }
  if (style.underline) {
    openCodes.push("4");
    closeCodes.push("24");
  }
  if (style.strikethrough) {
    openCodes.push("9");
    closeCodes.push("29");
  }
  if (style.fg) {
    openCodes.push(style.fg);
    closeCodes.push("39");
  }
  if (!enabled || openCodes.length === 0) return (text) => text;

  const open = `\x1b[${openCodes.join(";")}m`;
  const close = `\x1b[${closeCodes.join(";")}m`;

  return (text: string): string => {
    if (text.length === 0) return "";
    if (!text.includes("\x1b[")) return `${open}${text}${close}`;

    let out = "";
    let last = 0;
    const re = new RegExp(SGR_SEQUENCE_RE.source, "g");
    let match: RegExpExecArray | null;
    while ((match = re.exec(text)) !== null) {
      const start = match.index;
      const end = start + match[0].length;
      const probe = createSgrState(true);
      const rewritten = applySgrParams(probe, match[1]!, overrideFgs, style.fg);

      const restore: string[] = [];
      if (style.bold && !probe.bold) restore.push("1");
      if (style.italic && !probe.italic) restore.push("3");
      if (style.underline && !probe.underline) restore.push("4");
      if (style.strikethrough && !probe.strikethrough) restore.push("9");
      if (style.fg && probe.fg === null) restore.push(style.fg);

      let insertAt = end;
      let effectiveRestore: string[] = [];
      if (restore.length > 0 && end < text.length) {
        const oscMatch = LEADING_OSC_RE.exec(text.slice(end));
        if (oscMatch) insertAt += oscMatch[0].length;
        if (insertAt < text.length) {
          effectiveRestore =
            style.fg && probe.fg === null && FG_OPEN_START_RE.test(text.slice(insertAt))
              ? restore.filter((code) => code !== style.fg)
              : restore;
        }
      }

      if (rewritten === null && effectiveRestore.length === 0) continue;

      out += text.slice(last, start);
      out += rewritten ?? match[0];
      if (effectiveRestore.length > 0) {
        out += text.slice(end, insertAt);
        out += `\x1b[${effectiveRestore.join(";")}m`;
      }
      last = effectiveRestore.length > 0 ? insertAt : end;
      re.lastIndex = last;
    }

    const body = last === 0 ? text : `${out}${text.slice(last)}`;
    return `${open}${body}${close}`;
  };
}

interface MarkdownSgrPalette {
  readonly heading1: string;
  readonly heading2: string;
  readonly heading3: string;
  readonly bold: string;
  readonly code: string;
  readonly link: string;
  readonly linkUrl: string;
  readonly listBullet: string;
  readonly listNumber: string;
  readonly quoteBorder: string;
  readonly quote?: string;
  readonly tableHeader: string;
  readonly rule: string;
  readonly keyword: string;
  readonly string: string;
  readonly number: string;
  readonly symbol: string;
  readonly comment: string;
  readonly diffAdd: string;
  readonly diffRemove: string;
  readonly diffHunk: string;
  readonly diffContext: string;
}

const MARKDOWN_PALETTE_TRUECOLOR_DARK: MarkdownSgrPalette = {
  heading1: "38;2;255;158;100",
  heading2: "38;2;245;194;142",
  heading3: "38;2;228;168;132",
  bold: "38;2;245;142;182",
  code: "38;2;134;228;146",
  link: "38;2;122;186;255",
  linkUrl: "38;2;146;166;202",
  listBullet: "38;2;118;224;196",
  listNumber: "38;2;194;168;248",
  quoteBorder: "38;2;184;160;240",
  quote: "38;2;182;190;214",
  tableHeader: "38;2;246;216;132",
  rule: "38;2;112;124;154",
  keyword: "38;2;203;166;247",
  string: "38;2;166;227;161",
  number: "38;2;250;179;135",
  symbol: "38;2;137;220;235",
  comment: "38;2;147;153;178",
  diffAdd: "38;2;166;227;161",
  diffRemove: "38;2;243;139;168",
  diffHunk: "38;2;137;220;235",
  diffContext: "38;2;147;153;178",
};

const MARKDOWN_PALETTE_TRUECOLOR_LIGHT: MarkdownSgrPalette = {
  heading1: "38;2;176;58;0",
  heading2: "38;2;194;88;12",
  heading3: "38;2;152;82;28",
  bold: "38;2;184;34;100",
  code: "38;2;22;124;54",
  link: "38;2;12;96;212",
  linkUrl: "38;2;82;100;128",
  listBullet: "38;2;12;128;106",
  listNumber: "38;2;106;64;194",
  quoteBorder: "38;2;118;78;198",
  quote: "38;2;78;86;108",
  tableHeader: "38;2;142;96;0",
  rule: "38;2;142;150;168",
  keyword: "38;2;136;57;239",
  string: "38;2;42;134;42",
  number: "38;2;204;76;10",
  symbol: "38;2;18;126;134",
  comment: "38;2;100;106;126",
  diffAdd: "38;2;26;127;55",
  diffRemove: "38;2;207;34;46",
  diffHunk: "38;2;18;126;134",
  diffContext: "38;2;100;106;126",
};

const MARKDOWN_PALETTE_256_DARK: MarkdownSgrPalette = {
  heading1: "38;5;209",
  heading2: "38;5;216",
  heading3: "38;5;173",
  bold: "38;5;211",
  code: "38;5;114",
  link: "38;5;75",
  linkUrl: "38;5;110",
  listBullet: "38;5;115",
  listNumber: "38;5;183",
  quoteBorder: "38;5;141",
  quote: "38;5;146",
  tableHeader: "38;5;222",
  rule: "38;5;60",
  keyword: "38;5;183",
  string: "38;5;114",
  number: "38;5;216",
  symbol: "38;5;117",
  comment: "38;5;103",
  diffAdd: "38;5;114",
  diffRemove: "38;5;211",
  diffHunk: "38;5;117",
  diffContext: "38;5;103",
};

const MARKDOWN_PALETTE_256_LIGHT: MarkdownSgrPalette = {
  heading1: "38;5;166",
  heading2: "38;5;130",
  heading3: "38;5;137",
  bold: "38;5;162",
  code: "38;5;28",
  link: "38;5;25",
  linkUrl: "38;5;60",
  listBullet: "38;5;30",
  listNumber: "38;5;98",
  quoteBorder: "38;5;98",
  quote: "38;5;60",
  tableHeader: "38;5;136",
  rule: "38;5;247",
  keyword: "38;5;92",
  string: "38;5;28",
  number: "38;5;166",
  symbol: "38;5;30",
  comment: "38;5;242",
  diffAdd: "38;5;28",
  diffRemove: "38;5;160",
  diffHunk: "38;5;30",
  diffContext: "38;5;242",
};

const MARKDOWN_PALETTE_BASIC: MarkdownSgrPalette = {
  heading1: "33",
  heading2: "33",
  heading3: "33",
  bold: "35",
  code: "32",
  link: "34",
  linkUrl: "90",
  listBullet: "36",
  listNumber: "35",
  quoteBorder: "35",
  tableHeader: "33",
  rule: "90",
  keyword: "35",
  string: "32",
  number: "33",
  symbol: "36",
  comment: "90",
  diffAdd: "32",
  diffRemove: "31",
  diffHunk: "36",
  diffContext: "90",
};

function resolveMarkdownPalette(
  colorDepth: TerminalColorDepth,
  appearance: TerminalAppearance,
): MarkdownSgrPalette {
  if (colorDepth === "truecolor") {
    return appearance === "light"
      ? MARKDOWN_PALETTE_TRUECOLOR_LIGHT
      : MARKDOWN_PALETTE_TRUECOLOR_DARK;
  }
  if (colorDepth === "256") {
    return appearance === "light" ? MARKDOWN_PALETTE_256_LIGHT : MARKDOWN_PALETTE_256_DARK;
  }
  return MARKDOWN_PALETTE_BASIC;
}

/** Build themed `MarkdownTheme` and extended `MarkdownRoles` for the active color depth. */
export function createMarkdownTheme(
  colorEnabled: boolean,
  colorDepth: TerminalColorDepth,
  appearance: TerminalAppearance,
  diffHeaderBold: (text: string) => string,
): { readonly markdown: MarkdownTheme; readonly markdownRoles: MarkdownRoles } {
  const palette = resolveMarkdownPalette(colorDepth, appearance);
  const quoteOverrideFgs = palette.quote ? new Set([palette.quote]) : undefined;
  const linkOverrideFgs = new Set<string>([
    palette.heading1,
    palette.heading2,
    palette.heading3,
    ...(palette.quote ? [palette.quote] : []),
  ]);

  const mdBoldOpen = colorEnabled ? `\x1b[1;${palette.bold}m` : "";
  const mdBoldClose = "\x1b[22;39m";
  const unwrapPiBold = (text: string): { readonly inner: string; readonly hadBold: boolean } =>
    mdBoldOpen.length > 0 && text.startsWith(mdBoldOpen) && text.endsWith(mdBoldClose)
      ? { inner: text.slice(mdBoldOpen.length, -mdBoldClose.length), hadBold: true }
      : { inner: text, hadBold: false };

  const heading1Wrap = wrapScopedSgr(colorEnabled, { fg: palette.heading1, bold: true });
  const heading2Wrap = wrapScopedSgr(colorEnabled, { fg: palette.heading2, bold: true });
  const heading3Wrap = wrapScopedSgr(colorEnabled, { fg: palette.heading3 });
  const heading1PlainWrap = wrapScopedSgr(colorEnabled, { fg: palette.heading1 });
  const heading2PlainWrap = wrapScopedSgr(colorEnabled, { fg: palette.heading2 });

  const mdHeading1 = (text: string): string => {
    const { inner, hadBold } = unwrapPiBold(text);
    return hadBold ? heading1Wrap(inner) : heading1PlainWrap(inner);
  };
  const mdHeading2 = (text: string): string => {
    const { inner, hadBold } = unwrapPiBold(text);
    return hadBold ? heading2Wrap(inner) : heading2PlainWrap(inner);
  };
  const mdHeading3 = (text: string): string => heading3Wrap(unwrapPiBold(text).inner);
  const mdHeading = (text: string): string => {
    const { inner, hadBold } = unwrapPiBold(text);
    if (hadBold && inner.startsWith("\x1b[4m") && inner.endsWith("\x1b[24m")) {
      return heading1Wrap(inner);
    }
    return hadBold ? heading2Wrap(inner) : heading2PlainWrap(inner);
  };

  const mdBold = wrapScopedSgr(colorEnabled, { fg: palette.bold, bold: true }, quoteOverrideFgs);
  const mdCode = wrapScopedSgr(colorEnabled, { fg: palette.code });
  const mdLink = wrapScopedSgr(colorEnabled, { fg: palette.link }, linkOverrideFgs);
  const mdLinkUrl = wrapScopedSgr(colorEnabled, { fg: palette.linkUrl });
  const mdListBullet = wrapScopedSgr(colorEnabled, { fg: palette.listBullet });
  const mdListNumber = wrapScopedSgr(colorEnabled, { fg: palette.listNumber });
  const mdQuote = palette.quote
    ? wrapScopedSgr(colorEnabled, { fg: palette.quote })
    : (text: string) => text;
  const mdQuoteBorder = wrapScopedSgr(colorEnabled, { fg: palette.quoteBorder });
  const mdRule = wrapScopedSgr(colorEnabled, { fg: palette.rule });
  const mdTableHeader = wrapScopedSgr(colorEnabled, { fg: palette.tableHeader, bold: true });
  const mdItalic = wrapScopedSgr(colorEnabled, { italic: true });
  const mdUnderline = wrapScopedSgr(colorEnabled, { underline: true });
  const mdStrikethrough = wrapScopedSgr(colorEnabled, { strikethrough: true });

  const syntaxPalette: SyntaxPalette = {
    colorEnabled,
    keyword: wrapScopedSgr(colorEnabled, { fg: palette.keyword }),
    string: wrapScopedSgr(colorEnabled, { fg: palette.string }),
    comment: wrapScopedSgr(colorEnabled, { fg: palette.comment }),
    number: wrapScopedSgr(colorEnabled, { fg: palette.number }),
    symbol: wrapScopedSgr(colorEnabled, { fg: palette.symbol }),
    diffHeader: diffHeaderBold,
    diffHunk: wrapScopedSgr(colorEnabled, { fg: palette.diffHunk }),
    diffAdd: wrapScopedSgr(colorEnabled, { fg: palette.diffAdd }),
    diffRemove: wrapScopedSgr(colorEnabled, { fg: palette.diffRemove }),
    diffContext: wrapScopedSgr(colorEnabled, { fg: palette.diffContext }),
  };

  const markdownRoles: MarkdownRoles = {
    heading1: mdHeading1,
    heading2: mdHeading2,
    heading3: mdHeading3,
    tableHeader: mdTableHeader,
    listBullet: mdListBullet,
    listNumber: mdListNumber,
  };

  // Semantic Markdown roles: peach/orange headings differentiated by level/weight, rose bold,
  // bright green inline code, blue underlined links, mint bullets, lavender numbers/quote bar,
  // legible secondary quote prose, soft distinct rules, and Catppuccin-inspired code highlighting.
  const markdown: MarkdownTheme = {
    heading: mdHeading,
    link: mdLink,
    linkUrl: mdLinkUrl,
    code: mdCode,
    codeBlock: (text) => text,
    codeBlockBorder: mdRule,
    quote: mdQuote,
    quoteBorder: mdQuoteBorder,
    hr: mdRule,
    listBullet: (text) => (ORDERED_MARKER_RE.test(text) ? mdListNumber(text) : mdListBullet(text)),
    bold: mdBold,
    italic: mdItalic,
    strikethrough: mdStrikethrough,
    underline: mdUnderline,
    codeBlockIndent: "  ",
    highlightCode: (code: string, lang?: string): string[] =>
      highlightCodeBlock(code, lang, syntaxPalette),
  };

  return { markdown, markdownRoles };
}
