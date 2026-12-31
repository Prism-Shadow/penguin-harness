import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import type { ReactElement, ReactNode } from "react";
import { runtimeLanguageGeneration, subscribeToRuntimeLanguages } from "./code-languages";
import { CHUNK_LINES, alignRows, chunkRows, splitHighlighted } from "./code-lines";
import type { CodeRow, HighlightedLines } from "./code-lines";
import { useGutterClip } from "./gutter-clip";
import type { CodeHighlighter } from "./highlight-options";
import { cells, useWrapRows } from "./wrap-rows";

const CodeHighlighterContext = createContext<CodeHighlighter | null>(null);

/**
 * Supplies the highlighter every code surface below it uses unless it is handed its own. Mount it
 * once, around the app; pass a module-level function, since a new one re-highlights every block.
 */
export function CodeHighlighterProvider({
  highlight,
  children,
}: {
  highlight: CodeHighlighter | null;
  children?: ReactNode;
}): ReactElement {
  return (
    <CodeHighlighterContext.Provider value={highlight}>{children}</CodeHighlighterContext.Provider>
  );
}

/** The nearest provider's highlighter, or null where none is mounted. */
export function useCodeHighlighter(): CodeHighlighter | null {
  return useContext(CodeHighlighterContext);
}

/**
 * What a `highlight` prop resolves to: a function is used as given, `true` means the provider's,
 * `false` means none.
 */
function resolveHighlighter(
  highlight: boolean | CodeHighlighter,
  provided: CodeHighlighter | null,
): CodeHighlighter | null {
  if (typeof highlight === "function") return highlight;
  return highlight ? provided : null;
}

/**
 * The numbered lines of a source file, coloured once the highlighter has answered, for the kit's
 * `SourceCode` to draw. The highlighter is the nearest `CodeHighlighterProvider`'s, or the one
 * handed in. Until it answers, and for a language it doesn't carry, the lines are plain.
 */
export function useCodeLayout({
  code,
  language,
  highlight = true,
  lineNumbers = false,
  wrap = false,
  settleMs = 0,
  overlaid = false,
}: {
  code: string;
  language: string;
  highlight?: boolean | CodeHighlighter;
  lineNumbers?: boolean;
  wrap?: boolean;
  settleMs?: number;
  overlaid?: boolean;
}) {
  const highlighter = resolveHighlighter(highlight, useCodeHighlighter());
  const [highlighted, setHighlighted] = useState<{
    code: string;
    html: string;
    /** The same markup cut into lines, for a numbered surface; null when it could not be. */
    lines: HighlightedLines | null;
  }>();
  // A plugin's languages arrive after the first paint, so a block rendered before them
  // resolved to "no grammar" and would stay unhighlighted for the life of the page. The
  // generation is part of the effect's deps, so a registration re-runs the highlight once.
  const languageGeneration = useSyncExternalStore(
    subscribeToRuntimeLanguages,
    runtimeLanguageGeneration,
    runtimeLanguageGeneration,
  );

  useEffect(() => {
    if (highlighter === null) {
      setHighlighted(undefined);
      return;
    }
    let alive = true;
    const run = () => {
      // Through a resolved promise, so a highlighter that throws instead of rejecting lands in the
      // same catch.
      void Promise.resolve()
        .then(() => highlighter(code, language, { blockLines: lineNumbers }))
        .then((out) => {
          if (alive && out !== undefined) {
            setHighlighted({
              code,
              html: out,
              lines: lineNumbers ? splitHighlighted(out, code) : null,
            });
          }
        })
        .catch(() => {
          // Unknown language / failed to load: keep the unhighlighted fallback.
        });
    };
    if (settleMs <= 0) {
      run();
      return () => {
        alive = false;
      };
    }
    const timer = window.setTimeout(run, settleMs);
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [code, language, highlighter, lineNumbers, settleMs, languageGeneration]);

  // Split once per code change, and only where a gutter needs it: the digit count sizes the
  // gutter, and the unhighlighted fallback renders the lines it returns.
  const lines = useMemo(() => (lineNumbers ? code.split("\n") : null), [code, lineNumbers]);
  // Only the current text's own highlight may be shown (see settleMs).
  const html = highlighted?.code === code ? highlighted.html : undefined;
  /**
   * The `dangerouslySetInnerHTML` payload, held stable across renders that do not change the
   * markup. React compares this prop by object identity and re-sets `innerHTML` whenever it
   * differs, so a fresh `{ __html }` literal rebuilds every node in the block on every render
   * of the surrounding component — discarding any selection the reader had made inside it, and
   * re-parsing the whole highlighted body for nothing.
   */
  const htmlProp = useMemo(() => (html === undefined ? undefined : { __html: html }), [html]);

  /**
   * A numbered surface draws line by line, from the newest highlight it has — the current text's
   * or an earlier one, whose lines still colour the lines that did not change. Only markup that
   * could not be cut into lines falls back to the whole block.
   */
  const split = highlighted?.lines ?? null;
  const byLine = lines !== null && (split !== null || html === undefined);
  const drawn = useRef<CodeRow[]>([]);
  const nextKey = useRef(0);
  const rows = useMemo(
    () =>
      byLine && lines !== null
        ? alignRows(drawn.current, lines, split, () => (nextKey.current += 1))
        : null,
    [byLine, lines, split],
  );
  useEffect(() => {
    if (rows !== null) drawn.current = rows;
  }, [rows]);
  const chunks = useMemo(() => (rows === null ? null : chunkRows(rows)), [rows]);

  /**
   * Unwrapped, the numbers are a column of their own, sticky at the scroll box's left edge, and
   * the code layer is clipped under it as it scrolls sideways (gutter-clip.ts). Wrapped, nothing
   * scrolls sideways, and each line draws its own number in front of its first row (reader.css),
   * which is what keeps a number beside its line however many rows the line wraps to.
   */
  const column = lines !== null && !wrap;
  const lineCount = lines?.length ?? 0;
  const numbers = useMemo(
    () => (column ? Array.from({ length: lineCount }, (_, i) => String(i + 1)).join("\n") : ""),
    [column, lineCount],
  );
  /** Unwrapped, every chunk is as wide as the longest line, drawn or not (reader.css). */
  const longest = useMemo(() => {
    let max = 0;
    if (column && lines !== null) for (const line of lines) max = Math.max(max, cells(line));
    return max;
  }, [column, lines]);
  const surfaceRef = useRef<HTMLDivElement>(null);
  const layerRef = useRef<HTMLElement | null>(null);
  const gutterRef = useRef<HTMLDivElement>(null);
  useGutterClip({ surface: surfaceRef, layer: layerRef, gutter: gutterRef }, column);
  const setLayer = useCallback((el: HTMLElement | null) => {
    layerRef.current = el;
  }, []);
  /**
   * An editor's textarea over the code lays its own text out whole, so every line under it is
   * laid out too (reader.css's `.code-overlaid`) and needs no estimate.
   */
  useWrapRows(
    { surface: surfaceRef, layer: layerRef },
    wrap && !overlaid ? lines : null,
    CHUNK_LINES,
    String(lineCount).length + 2,
  );

  return {
    surfaceRef,
    gutterRef,
    setLayer,
    column,
    numbers,
    chunks,
    split,
    htmlProp,
    lines,
    longest,
  };
}
