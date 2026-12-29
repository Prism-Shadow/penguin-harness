/**
 * The app's code highlighter, handed to the app's code surfaces once, around the app
 * (`CodeHighlighterProvider` in app.tsx). It runs on a worker (highlighter.ts).
 *
 * The worker client is imported on the first call, not up front, so it stays in a chunk of its own
 * that a session with no code block never fetches — as it did when the code block imported it.
 */
import type { CodeHighlighter } from "./highlight-options";

export const highlightCode: CodeHighlighter = (code, language, options) =>
  import("./highlighter").then((mod) => mod.highlightToHtml(code, language, options));
