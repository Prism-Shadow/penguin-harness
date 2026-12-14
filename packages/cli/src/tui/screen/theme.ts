import type { EditorTheme, MarkdownTheme, SelectListTheme } from "@earendil-works/pi-tui";
import type { NoticeTone } from "./types.js";

/**
 * Crisp minimal terminal theme using native ANSI SGR colors and a single cyan accent.
 *
 * Avoids hardcoded RGB/256-color values so light and dark terminal themes both stay
 * readable. Respects `FORCE_COLOR`, `NO_COLOR`, and `TERM=dumb`.
 */
export interface ScreenTheme {
  readonly colorEnabled: boolean;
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
  readonly editor: EditorTheme;
  readonly selectList: SelectListTheme;
  readonly markdown: MarkdownTheme;
}

/** Detect whether ANSI colors should be emitted for the current environment. */
export function detectColorSupport(isTTY: boolean, env: NodeJS.ProcessEnv = process.env): boolean {
  const force = env.FORCE_COLOR;
  if (force !== undefined && force !== "") return force !== "0";
  if (env.NO_COLOR !== undefined && env.NO_COLOR !== "") return false;
  if (env.TERM === "dumb") return false;
  return isTTY;
}

function wrapSgr(enabled: boolean, open: string, close = "\x1b[0m"): (text: string) => string {
  if (!enabled) return (text) => text;
  return (text) => (text.length === 0 ? "" : `${open}${text}${close}`);
}

/** Highlight one line inside a fenced diff/patch Markdown code block. */
function highlightDiffCodeLine(
  line: string,
  accent: (s: string) => string,
  bold: (s: string) => string,
  dim: (s: string) => string,
  diffAdd: (s: string) => string,
  diffRemove: (s: string) => string,
): string {
  if (line.startsWith("+++") || line.startsWith("---") || line.startsWith("diff --git")) {
    return bold(line);
  }
  if (line.startsWith("@@")) return accent(line);
  if (line.startsWith("+")) return diffAdd(line);
  if (line.startsWith("-")) return diffRemove(line);
  return dim(line);
}

/** Build the minimal native-color theme for the TUI screen. */
export function createScreenTheme(colorEnabled: boolean): ScreenTheme {
  const accent = wrapSgr(colorEnabled, "\x1b[36m");
  const accentBold = wrapSgr(colorEnabled, "\x1b[1;36m");
  const bold = wrapSgr(colorEnabled, "\x1b[1m");
  const dim = wrapSgr(colorEnabled, "\x1b[2m");
  const italic = wrapSgr(colorEnabled, "\x1b[3m");
  const underline = wrapSgr(colorEnabled, "\x1b[4m");
  const strikethrough = wrapSgr(colorEnabled, "\x1b[9m");
  const userMarker = accentBold;
  const userText = bold;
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

  // pi-tui's Markdown already applies underline around link() and italic around quote(),
  // so keep link() single-accent and quote() un-dimmed for high contrast on dark and light terminals.
  const markdown: MarkdownTheme = {
    heading: (text) => bold(text),
    link: (text) => accent(text),
    linkUrl: (text) => dim(text),
    code: (text) => accent(text),
    codeBlock: (text) => text,
    codeBlockBorder: (text) => dim(text),
    quote: (text) => text,
    quoteBorder: (text) => dim(text),
    hr: (text) => dim(text),
    listBullet: (text) => dim(text),
    bold: (text) => bold(text),
    italic: (text) => italic(text),
    strikethrough: (text) => strikethrough(text),
    underline: (text) => underline(text),
    codeBlockIndent: "  ",
    highlightCode: (code: string, lang?: string): string[] => {
      const lines = code.split("\n");
      const normalizedLang = lang?.trim().toLowerCase();
      if (normalizedLang === "diff" || normalizedLang === "patch") {
        return lines.map((line) =>
          highlightDiffCodeLine(line, accent, bold, dim, diffAdd, diffRemove),
        );
      }
      return lines;
    },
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

  return {
    colorEnabled,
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
    editor,
    selectList,
    markdown,
  };
}
