import {
  CURSOR_MARKER,
  stripTerminalSequences,
  truncateToWidth,
  visibleWidth,
  type EditorTheme,
  type MarkdownTheme,
  type SelectListTheme,
} from "@earendil-works/pi-tui";
import { highlightCodeBlock, type SyntaxPalette } from "./markdown/highlight.js";
import type { NoticeTone } from "./types.js";

/** Non-intrusive terminal background appearance hint. */
export type TerminalAppearance = "dark" | "light";

/** Detected terminal color capability tier. */
export type TerminalColorDepth = "none" | "basic" | "256" | "truecolor";

/** Optional overrides for building `ScreenTheme` without querying the terminal. */
export interface ScreenThemeOptions {
  readonly env?: NodeJS.ProcessEnv;
  readonly appearance?: TerminalAppearance;
  readonly colorDepth?: TerminalColorDepth;
}

/** Semantic text styles for the dense text-first status footer. */
export interface FooterTheme {
  readonly model: (text: string) => string;
  readonly provider: (text: string) => string;
  readonly path: (text: string) => string;
  readonly title: (text: string) => string;
  readonly branch: (text: string) => string;
  readonly separator: (text: string) => string;
  readonly hint: (text: string) => string;
  readonly metric: (text: string) => string;
  readonly metricStrong: (text: string) => string;
  readonly sparkline: (text: string) => string;
  readonly permissionAllowAll: (text: string) => string;
  readonly permissionReadOnly: (text: string) => string;
  readonly permissionAlwaysAsk: (text: string) => string;
  readonly permissionDenyAll: (text: string) => string;
  readonly permissionOther: (text: string) => string;
  readonly agentHeader: (text: string) => string;
  readonly agentLabel: (text: string) => string;
  readonly agentWaiting: (text: string) => string;
}

/**
 * Crisp Codex-inspired terminal theme using native ANSI SGR foreground colors,
 * semantic Markdown roles, and subtle adaptive surface shading on 256/truecolor terminals.
 *
 * Avoids intrusive terminal queries (no OSC 10/11 or CSI ?997 probes). Respects
 * `FORCE_COLOR`, `NO_COLOR`, `TERM=dumb`, `COLORTERM`, and `COLORFGBG`, falling back
 * cleanly on basic 16-color terminals and `NO_COLOR`.
 */
export interface ScreenTheme {
  readonly colorEnabled: boolean;
  readonly appearance: TerminalAppearance;
  readonly colorDepth: TerminalColorDepth;
  readonly surfaceShadingEnabled: boolean;
  readonly surfaceBg: (text: string) => string;
  readonly shadeRow: (line: string, width: number) => string;
  readonly accent: (text: string) => string;
  readonly accentBold: (text: string) => string;
  readonly bold: (text: string) => string;
  readonly dim: (text: string) => string;
  readonly italic: (text: string) => string;
  readonly underline: (text: string) => string;
  readonly strikethrough: (text: string) => string;
  readonly userMarker: (text: string) => string;
  readonly userText: (text: string) => string;
  readonly thinking: (text: string) => string;
  readonly success: (text: string) => string;
  readonly warning: (text: string) => string;
  readonly warningBold: (text: string) => string;
  readonly danger: (text: string) => string;
  readonly diffAdd: (text: string) => string;
  readonly diffRemove: (text: string) => string;
  readonly diffHunk: (text: string) => string;
  readonly border: (text: string) => string;
  readonly borderActive: (text: string) => string;
  readonly placeholder: (text: string) => string;
  readonly tone: (tone: NoticeTone, text: string) => string;
  readonly footer: FooterTheme;
  readonly editor: EditorTheme;
  readonly selectList: SelectListTheme;
  readonly markdown: MarkdownTheme;
}

const BASIC_ONLY_TERMS = new Set(["dumb", "vt100", "vt220", "linux", "ansi", "cons25"]);
const TRUECOLOR_TERM_PROGRAMS = new Set([
  "alacritty",
  "contour",
  "ghostty",
  "herdr",
  "hyper",
  "iterm.app",
  "kitty",
  "rex",
  "rio",
  "tabby",
  "vscode",
  "warpterminal",
  "wezterm",
  "zed",
]);
const SGR_SEQUENCE_RE = /\x1b\[([0-9;]*)m/g;
const CUBE_LEVELS = [0, 95, 135, 175, 215, 255] as const;

// Subtle neutral surface tints calibrated for dark and light terminals.
const DARK_SURFACE_TRUECOLOR_OPEN = "\x1b[48;2;48;52;60m";
const LIGHT_SURFACE_TRUECOLOR_OPEN = "\x1b[48;2;236;238;242m";
const DARK_SURFACE_256_OPEN = "\x1b[48;5;236m";
const LIGHT_SURFACE_256_OPEN = "\x1b[48;5;254m";

/** Detect whether ANSI colors should be emitted for the current environment. */
export function detectColorSupport(isTTY: boolean, env: NodeJS.ProcessEnv = process.env): boolean {
  const force = env.FORCE_COLOR;
  if (force !== undefined && force !== "") return force !== "0";
  if (env.NO_COLOR !== undefined && env.NO_COLOR !== "") return false;
  if (env.TERM === "dumb") return false;
  return isTTY;
}

/**
 * Detect terminal color depth strictly from environment variables without issuing
 * any terminal queries.
 */
export function detectColorDepth(
  colorEnabled: boolean,
  env: NodeJS.ProcessEnv = process.env,
): TerminalColorDepth {
  if (!colorEnabled) return "none";

  const force = env.FORCE_COLOR?.trim();
  if (force !== undefined && force !== "") {
    if (force === "0") return "none";
    if (force === "1") return "basic";
    if (force === "2") return "256";
    if (force === "3") return "truecolor";
  } else if (env.NO_COLOR !== undefined && env.NO_COLOR !== "") {
    return "none";
  }

  const term = (env.TERM ?? "").trim().toLowerCase();
  const colorTerm = (env.COLORTERM ?? "").trim().toLowerCase();
  const termProgram = (env.TERM_PROGRAM ?? "").trim().toLowerCase();

  if (BASIC_ONLY_TERMS.has(term)) return "basic";

  // GNU screen drops 24-bit color unless configured with a -direct terminfo entry.
  if (term.startsWith("screen")) {
    if (term.endsWith("-direct")) return "truecolor";
    if (term.includes("256")) return "256";
    return "basic";
  }

  if (
    colorTerm === "truecolor" ||
    colorTerm === "24bit" ||
    term.endsWith("-direct") ||
    term.includes("truecolor")
  ) {
    return "truecolor";
  }

  if (termProgram === "apple_terminal") {
    return "256";
  }

  if (
    TRUECOLOR_TERM_PROGRAMS.has(termProgram) ||
    Boolean(
      env.WT_SESSION ||
      env.KITTY_WINDOW_ID ||
      env.WEZTERM_PANE ||
      env.GHOSTTY_RESOURCES_DIR ||
      env.ITERM_SESSION_ID ||
      env.ALACRITTY_WINDOW_ID ||
      env.WARP_SESSION_ID,
    ) ||
    term.includes("kitty") ||
    term.includes("ghostty") ||
    term.includes("wezterm") ||
    term.includes("alacritty")
  ) {
    return "truecolor";
  }

  if (term.includes("256")) {
    return "256";
  }

  return "basic";
}

function classifyAnsiBgIndex(index: number): TerminalAppearance | null {
  if (!Number.isInteger(index) || index < 0 || index > 255) return null;
  if (index <= 6 || index === 8) return "dark";
  if (index === 7 || index <= 15) return "light";
  if (index >= 232) {
    return index >= 244 ? "light" : "dark";
  }
  const cube = index - 16;
  const r = CUBE_LEVELS[Math.floor(cube / 36)]!;
  const g = CUBE_LEVELS[Math.floor((cube % 36) / 6)]!;
  const b = CUBE_LEVELS[cube % 6]!;
  const luma = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return luma >= 128 ? "light" : "dark";
}

/**
 * Detect dark vs light terminal appearance non-intrusively from `COLORFGBG`,
 * defaulting to `"dark"` when no appearance hint is present.
 */
export function detectTerminalAppearance(env: NodeJS.ProcessEnv = process.env): TerminalAppearance {
  const colorFgBg = env.COLORFGBG?.trim();
  if (colorFgBg) {
    const parts = colorFgBg.split(";");
    for (let i = parts.length - 1; i >= 0; i -= 1) {
      const part = parts[i]!.trim();
      if (/^\d{1,3}$/.test(part)) {
        const parsed = classifyAnsiBgIndex(Number.parseInt(part, 10));
        if (parsed !== null) return parsed;
      }
    }
  }
  return "dark";
}

function resolveSurfaceBgOpen(
  colorDepth: TerminalColorDepth,
  appearance: TerminalAppearance,
): string {
  if (colorDepth === "truecolor") {
    return appearance === "light" ? LIGHT_SURFACE_TRUECOLOR_OPEN : DARK_SURFACE_TRUECOLOR_OPEN;
  }
  if (colorDepth === "256") {
    return appearance === "light" ? LIGHT_SURFACE_256_OPEN : DARK_SURFACE_256_OPEN;
  }
  return "";
}

function wrapSgr(enabled: boolean, open: string, close = "\x1b[0m"): (text: string) => string {
  if (!enabled || open.length === 0) return (text) => text;
  return (text) => (text.length === 0 ? "" : `${open}${text}${close}`);
}

function sgrClearsBackground(params: string): boolean {
  if (params.length === 0) return true;
  const parts = params.split(";");
  let cleared = false;
  for (let i = 0; i < parts.length; i += 1) {
    const raw = parts[i]!;
    const code = raw.length === 0 ? 0 : Number.parseInt(raw, 10);
    if (code === 0 || code === 49) {
      cleared = true;
    } else if ((code >= 40 && code <= 47) || (code >= 100 && code <= 107)) {
      cleared = false;
    } else if (code === 38 || code === 58) {
      if (parts[i + 1] === "5") i += 2;
      else if (parts[i + 1] === "2") i += 4;
    } else if (code === 48) {
      cleared = false;
      if (parts[i + 1] === "5") i += 2;
      else if (parts[i + 1] === "2") i += 4;
    }
  }
  return cleared;
}

function stripAnsiPreservingCursorMarker(text: string): string {
  if (!text.includes("\x1b")) return text;
  if (!text.includes(CURSOR_MARKER)) return stripTerminalSequences(text);
  return text
    .split(CURSOR_MARKER)
    .map((part) => stripTerminalSequences(part))
    .join(CURSOR_MARKER);
}

/**
 * Create a row shader that pads lines to `width`, applies `bgOpen`, re-applies it across
 * inner SGR resets that clear the background, and preserves `CURSOR_MARKER` APC sequences.
 */
export function createRowShader(
  colorEnabled: boolean,
  bgOpen: string,
): (line: string, width: number) => string {
  return (line: string, width: number): string => {
    const safeWidth = Math.max(1, width);
    let fitted = line;
    if (visibleWidth(fitted) > safeWidth) {
      const clipped = truncateToWidth(fitted, safeWidth, "…");
      fitted = colorEnabled ? clipped : stripAnsiPreservingCursorMarker(clipped);
    } else if (!colorEnabled && fitted.includes("\x1b")) {
      fitted = stripAnsiPreservingCursorMarker(fitted);
    }

    if (!bgOpen) {
      return fitted;
    }

    const pad = Math.max(0, safeWidth - visibleWidth(fitted));
    const padded = pad > 0 ? `${fitted}${" ".repeat(pad)}` : fitted;
    let endsWithReset = false;
    const reapplied = padded.replace(
      SGR_SEQUENCE_RE,
      (match: string, params: string, offset: number, whole: string): string => {
        const clearsBg = sgrClearsBackground(params);
        const atEnd = offset + match.length === whole.length;
        if (clearsBg && !atEnd) {
          return `${match}${bgOpen}`;
        }
        if (atEnd && (match === "\x1b[0m" || match === "\x1b[m")) {
          endsWithReset = true;
        }
        return match;
      },
    );

    return endsWithReset ? `${bgOpen}${reapplied}` : `${bgOpen}${reapplied}\x1b[0m`;
  };
}

/**
 * Apply subtle full-row surface shading padded to `width` while preserving inner ANSI
 * styling and `CURSOR_MARKER` APC sequences. Falls back cleanly (no background ANSI) on
 * basic 16-color terminals and emits zero ANSI under `NO_COLOR`.
 *
 * Shared helper intended for both user transcript rows and the composer surface.
 */
export function shadeSurfaceLine(line: string, width: number, theme: ScreenTheme): string {
  return theme.shadeRow(line, width);
}

/** Apply `shadeSurfaceLine` across every row of a multi-line surface block. */
export function shadeSurfaceLines(
  lines: readonly string[],
  width: number,
  theme: ScreenTheme,
): string[] {
  return lines.map((line) => theme.shadeRow(line, width));
}

interface FooterSgrPalette {
  readonly model: string;
  readonly path: string;
  readonly title: string;
  readonly branch: string;
  readonly sparkline: string;
  readonly permissionAllowAll: string;
  readonly permissionReadOnly: string;
  readonly permissionAlwaysAsk: string;
  readonly permissionDenyAll: string;
  readonly agentHeader: string;
  readonly agentLabel: string;
  readonly agentWaiting: string;
}

const FOOTER_PALETTE_TRUECOLOR_DARK: FooterSgrPalette = {
  model: "\x1b[1;38;2;242;201;107m",
  path: "\x1b[38;2;134;210;142m",
  title: "\x1b[38;2;244;169;124m",
  branch: "\x1b[38;2;196;167;231m",
  sparkline: "\x1b[38;2;116;199;212m",
  permissionAllowAll: "\x1b[1;38;2;243;108;108m",
  permissionReadOnly: "\x1b[1;38;2;126;214;148m",
  permissionAlwaysAsk: "\x1b[1;38;2;118;196;240m",
  permissionDenyAll: "\x1b[1;38;2;245;174;98m",
  agentHeader: "\x1b[1;38;2;116;199;212m",
  agentLabel: "\x1b[38;2;196;167;231m",
  agentWaiting: "\x1b[1;38;2;245;174;98m",
};

const FOOTER_PALETTE_TRUECOLOR_LIGHT: FooterSgrPalette = {
  model: "\x1b[1;38;2;154;103;0m",
  path: "\x1b[38;2;26;127;55m",
  title: "\x1b[38;2;188;76;0m",
  branch: "\x1b[38;2;111;66;193m",
  sparkline: "\x1b[38;2;14;116;144m",
  permissionAllowAll: "\x1b[1;38;2;207;34;46m",
  permissionReadOnly: "\x1b[1;38;2;26;127;55m",
  permissionAlwaysAsk: "\x1b[1;38;2;9;105;218m",
  permissionDenyAll: "\x1b[1;38;2;154;82;0m",
  agentHeader: "\x1b[1;38;2;14;116;144m",
  agentLabel: "\x1b[38;2;111;66;193m",
  agentWaiting: "\x1b[1;38;2;154;82;0m",
};

const FOOTER_PALETTE_256_DARK: FooterSgrPalette = {
  model: "\x1b[1;38;5;221m",
  path: "\x1b[38;5;114m",
  title: "\x1b[38;5;216m",
  branch: "\x1b[38;5;183m",
  sparkline: "\x1b[38;5;80m",
  permissionAllowAll: "\x1b[1;38;5;203m",
  permissionReadOnly: "\x1b[1;38;5;78m",
  permissionAlwaysAsk: "\x1b[1;38;5;117m",
  permissionDenyAll: "\x1b[1;38;5;215m",
  agentHeader: "\x1b[1;38;5;80m",
  agentLabel: "\x1b[38;5;183m",
  agentWaiting: "\x1b[1;38;5;215m",
};

const FOOTER_PALETTE_256_LIGHT: FooterSgrPalette = {
  model: "\x1b[1;38;5;136m",
  path: "\x1b[38;5;28m",
  title: "\x1b[38;5;166m",
  branch: "\x1b[38;5;98m",
  sparkline: "\x1b[38;5;30m",
  permissionAllowAll: "\x1b[1;38;5;160m",
  permissionReadOnly: "\x1b[1;38;5;28m",
  permissionAlwaysAsk: "\x1b[1;38;5;25m",
  permissionDenyAll: "\x1b[1;38;5;130m",
  agentHeader: "\x1b[1;38;5;30m",
  agentLabel: "\x1b[38;5;98m",
  agentWaiting: "\x1b[1;38;5;130m",
};

const FOOTER_PALETTE_BASIC: FooterSgrPalette = {
  model: "\x1b[1;33m",
  path: "\x1b[32m",
  title: "\x1b[33m",
  branch: "\x1b[35m",
  sparkline: "\x1b[36m",
  permissionAllowAll: "\x1b[1;31m",
  permissionReadOnly: "\x1b[1;32m",
  permissionAlwaysAsk: "\x1b[1;36m",
  permissionDenyAll: "\x1b[1;35m",
  agentHeader: "\x1b[1;36m",
  agentLabel: "\x1b[35m",
  agentWaiting: "\x1b[1;33m",
};

function resolveFooterPalette(
  colorDepth: TerminalColorDepth,
  appearance: TerminalAppearance,
): FooterSgrPalette {
  if (colorDepth === "truecolor") {
    return appearance === "light" ? FOOTER_PALETTE_TRUECOLOR_LIGHT : FOOTER_PALETTE_TRUECOLOR_DARK;
  }
  if (colorDepth === "256") {
    return appearance === "light" ? FOOTER_PALETTE_256_LIGHT : FOOTER_PALETTE_256_DARK;
  }
  return FOOTER_PALETTE_BASIC;
}

function buildFooterTheme(
  colorEnabled: boolean,
  colorDepth: TerminalColorDepth,
  appearance: TerminalAppearance,
  dim: (text: string) => string,
  accentBold: (text: string) => string,
): FooterTheme {
  const palette = resolveFooterPalette(colorDepth, appearance);
  const plain = (text: string): string => text;
  return {
    model: wrapSgr(colorEnabled, palette.model),
    provider: dim,
    path: wrapSgr(colorEnabled, palette.path),
    title: wrapSgr(colorEnabled, palette.title),
    branch: wrapSgr(colorEnabled, palette.branch),
    separator: dim,
    hint: dim,
    metric: dim,
    metricStrong: plain,
    sparkline: wrapSgr(colorEnabled, palette.sparkline),
    permissionAllowAll: wrapSgr(colorEnabled, palette.permissionAllowAll),
    permissionReadOnly: wrapSgr(colorEnabled, palette.permissionReadOnly),
    permissionAlwaysAsk: wrapSgr(colorEnabled, palette.permissionAlwaysAsk),
    permissionDenyAll: wrapSgr(colorEnabled, palette.permissionDenyAll),
    permissionOther: accentBold,
    agentHeader: wrapSgr(colorEnabled, palette.agentHeader),
    agentLabel: wrapSgr(colorEnabled, palette.agentLabel),
    agentWaiting: wrapSgr(colorEnabled, palette.agentWaiting),
  };
}

/** Build the Codex-inspired adaptive terminal theme for the TUI screen. */
export function createScreenTheme(
  colorEnabled: boolean,
  options: ScreenThemeOptions = {},
): ScreenTheme {
  const env = options.env ?? process.env;
  const colorDepth: TerminalColorDepth = colorEnabled
    ? (options.colorDepth ?? detectColorDepth(true, env))
    : "none";
  const appearance: TerminalAppearance = options.appearance ?? detectTerminalAppearance(env);
  const surfaceBgOpen = resolveSurfaceBgOpen(colorDepth, appearance);
  const surfaceShadingEnabled = colorEnabled && surfaceBgOpen.length > 0;
  const surfaceBg = wrapSgr(surfaceShadingEnabled, surfaceBgOpen, "\x1b[0m");
  const shadeRow = createRowShader(colorEnabled, surfaceBgOpen);

  const accent = wrapSgr(colorEnabled, "\x1b[36m");
  const accentBold = wrapSgr(colorEnabled, "\x1b[1;36m");
  const bold = wrapSgr(colorEnabled, "\x1b[1m");
  const dim = wrapSgr(colorEnabled, "\x1b[2m");
  const italic = wrapSgr(colorEnabled, "\x1b[3m");
  const underline = wrapSgr(colorEnabled, "\x1b[4m");
  const strikethrough = wrapSgr(colorEnabled, "\x1b[9m");
  const userMarker = accentBold;
  const userText = (text: string): string => text;
  const thinking = wrapSgr(colorEnabled, "\x1b[2;3m");
  const success = wrapSgr(colorEnabled, "\x1b[32m");
  const warning = wrapSgr(colorEnabled, "\x1b[33m");
  const warningBold = wrapSgr(colorEnabled, "\x1b[1;33m");
  const danger = wrapSgr(colorEnabled, "\x1b[31m");
  const diffAdd = success;
  const diffRemove = danger;
  const diffHunk = accent;
  const border = dim;
  const borderActive = accent;
  const placeholder = dim;

  // Attribute-scoped SGR wrappers for nested Markdown spans (links with bold/code, headings, quotes).
  const mdHeading = wrapSgr(colorEnabled, "\x1b[33m", "\x1b[39m");
  const mdCode = wrapSgr(colorEnabled, "\x1b[32m", "\x1b[39m");
  const mdLink = wrapSgr(colorEnabled, "\x1b[34m", "\x1b[39m");
  const mdBullet = wrapSgr(colorEnabled, "\x1b[36m", "\x1b[39m");
  const mdDim = wrapSgr(colorEnabled, "\x1b[2m", "\x1b[22m");
  const mdBold = wrapSgr(colorEnabled, "\x1b[1m", "\x1b[22m");
  const mdItalic = wrapSgr(colorEnabled, "\x1b[3m", "\x1b[23m");
  const mdUnderline = wrapSgr(colorEnabled, "\x1b[4m", "\x1b[24m");
  const mdStrikethrough = wrapSgr(colorEnabled, "\x1b[9m", "\x1b[29m");

  const syntaxPalette: SyntaxPalette = {
    colorEnabled,
    keyword: wrapSgr(colorEnabled, "\x1b[35m", "\x1b[39m"),
    string: mdCode,
    comment: mdDim,
    number: mdHeading,
    symbol: mdBullet,
    diffHeader: bold,
    diffHunk: accent,
    diffAdd,
    diffRemove,
    diffContext: dim,
  };

  const selectList: SelectListTheme = {
    selectedPrefix: (text) => accentBold(text),
    selectedText: (text) => bold(text),
    description: (text) => dim(text),
    scrollInfo: (text) => dim(text),
    noMatch: (text) => dim(text),
  };

  const editor: EditorTheme = {
    borderColor: border,
    selectList,
  };

  // Semantic Markdown roles: headings amber (pi-tui adds bold / H1 underline), inline code green,
  // links blue underline (pi-tui applies underline inside link()), bullets accent, emphasis bold.
  const markdown: MarkdownTheme = {
    heading: (text) => mdHeading(text),
    link: (text) => mdLink(text),
    linkUrl: (text) => mdDim(text),
    code: (text) => mdCode(text),
    codeBlock: (text) => text,
    codeBlockBorder: (text) => mdDim(text),
    quote: (text) => text,
    quoteBorder: (text) => mdDim(text),
    hr: (text) => mdDim(text),
    listBullet: (text) => mdBullet(text),
    bold: (text) => mdBold(text),
    italic: (text) => mdItalic(text),
    strikethrough: (text) => mdStrikethrough(text),
    underline: (text) => mdUnderline(text),
    codeBlockIndent: "  ",
    highlightCode: (code: string, lang?: string): string[] =>
      highlightCodeBlock(code, lang, syntaxPalette),
  };

  const tone = (kind: NoticeTone, text: string): string => {
    switch (kind) {
      case "success":
        return success(text);
      case "warning":
        return warning(text);
      case "error":
        return danger(text);
      case "muted":
        return dim(text);
      case "info":
      default:
        return accent(text);
    }
  };

  const footer = buildFooterTheme(colorEnabled, colorDepth, appearance, dim, accentBold);

  return {
    colorEnabled,
    appearance,
    colorDepth,
    surfaceShadingEnabled,
    surfaceBg,
    shadeRow,
    accent,
    accentBold,
    bold,
    dim,
    italic,
    underline,
    strikethrough,
    userMarker,
    userText,
    thinking,
    success,
    warning,
    warningBold,
    danger,
    diffAdd,
    diffRemove,
    diffHunk,
    border,
    borderActive,
    placeholder,
    tone,
    footer,
    editor,
    selectList,
    markdown,
  };
}
