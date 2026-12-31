import { useMemo } from "react";
import { SourceCode, SourceEditor, type SourceEditorProps } from "@prismshadow/penguin-kit";
import {
  caretAfterReplace,
  languageForFileName,
  lineStartOffset,
  readCodePlace,
  restoreCodePlace,
  useCodeHighlighter,
  useCodeLayout,
  type CodeHighlighter,
} from "@prismshadow/penguin-web/internal";

const positioning = { readCodePlace, restoreCodePlace, lineStartOffset, caretAfterReplace };

/**
 * The kit's syntax roles (`--code-*` in its tokens, the ones its CodeBlock draws with) for each
 * colour the shared tokenizer writes, keyed by the light value of its pair. The tokenizer runs on
 * a worker and answers in its own two-palette theme; a file read beside a transcript's code block
 * has to be the same colours, so its answer is re-inked here: keywords and storage in ink at 600,
 * strings glacier, constants violet, tags teal, comments muted, and everything else (functions,
 * parameters, plain text) the code ink. Red is left to a diff's deleted lines.
 */
const KEYWORD = "var(--code-keyword)";
const ROLE: Readonly<Record<string, string>> = {
  "#d73a49": KEYWORD,
  "#032f62": "var(--code-string)",
  "#005cc5": "var(--code-constant)",
  "#22863a": "var(--code-tag)",
  "#6a737d": "var(--code-comment)",
};
/** A style in one of the tokenizer's own tags. The file's text may hold one too: its `<` is escaped. */
const TOKEN_STYLE = /(<(?:pre|span)\b[^>]*? )style="([^"]*)"/g;
const LIGHT_INK = /(?:^|;)color:(#[0-9a-f]{6})/i;
const ANY_INK = /(^|;)(color|--shiki-dark):#[0-9a-f]{6}/gi;
/** Bold, italic and underlined as the tokenizer names them for its light palette. */
const LIGHT_FACE = /--shiki-light-(font-weight|font-style|text-decoration):/g;

/**
 * The tokenizer's HTML in the kit's ink, the same in light and dark: every token, and the block
 * itself, whose ink a line has while it is typed and not tokenized yet.
 */
export function kitInk(html: string): string {
  return html.replace(TOKEN_STYLE, (whole, tag: string, style: string) => {
    const light = LIGHT_INK.exec(style)?.[1]?.toLowerCase();
    if (light === undefined) return whole;
    // A Markdown heading is the tokenizer's constant colour set bold: the kit reads it as a tag.
    const heading = light === "#005cc5" && style.includes("font-weight:bold");
    const ink = heading ? "var(--code-tag)" : (ROLE[light] ?? "var(--code-foreground)");
    const weight = ink === KEYWORD ? ";font-weight:600;--shiki-dark-font-weight:600" : "";
    const inked = style
      .replace(ANY_INK, (_m, start: string, name: string) => `${start}${name}:${ink}`)
      .replace(LIGHT_FACE, "$1:");
    return `${tag}style="${inked}${weight}"`;
  });
}

/** The app's highlighter, answering in the kit's ink; false while the app provides none. */
function useKitHighlighter(): CodeHighlighter | false {
  const highlight = useCodeHighlighter();
  return useMemo<CodeHighlighter | false>(
    () =>
      highlight === null
        ? false
        : async (code, language, options) => {
            const html = await highlight(code, language, options);
            return html === undefined ? undefined : kitInk(html);
          },
    [highlight],
  );
}

/** Both surfaces share the worker, runtime grammar registration and chunk measurements. */
export function FileSource({
  language,
  code,
  wrap,
}: {
  language: string;
  code: string;
  wrap: boolean;
}) {
  const highlight = useKitHighlighter();
  const layout = useCodeLayout({ language, code, highlight, wrap, lineNumbers: true });
  return <SourceCode layout={layout} wrap={wrap} className="text-xs leading-relaxed" />;
}

/** Delay tokenizing while typing and always lay out every row under the native text selection. */
export function FileEditor({
  path,
  highlight,
  ...props
}: Omit<SourceEditorProps, "layout" | "positioning"> & { path: string; highlight: boolean }) {
  const kitHighlight = useKitHighlighter();
  const layout = useCodeLayout({
    language: languageForFileName(path),
    code: props.value,
    highlight: highlight && kitHighlight,
    wrap: props.wrap,
    lineNumbers: true,
    overlaid: true,
    settleMs: 200,
  });
  return <SourceEditor {...props} layout={layout} positioning={positioning} />;
}
