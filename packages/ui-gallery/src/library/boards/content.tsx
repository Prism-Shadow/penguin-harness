/**
 * 内容: the type roles (every heading rung, the display title, the text roles, inline code),
 * Markdown as reading text in its two densities, Markdown tables (a wide one that scrolls in its
 * box, with figure columns, code paths and a long prose column, and a short key/value one), the
 * Markdown reader over a long document under a title row that holds its outline and find buttons,
 * as the app's hosts place them (wide, with the outline as a rail, and narrow, with the outline
 * behind its button; the find opens from the button or with Mod+F inside the reader, in the title
 * row's place), a code block, a bare code surface with its gutter and a long wrapped one in a
 * scroll box, the diff viewer unified, side by side and read from a patch, a Mermaid diagram and one that
 * cannot be drawn, and the composer with a Markdown draft in it (editable, so the highlight can be
 * typed against) above the bubble the same draft makes once sent — all from the package.
 * Code is highlighted by the highlighter the frame provides, as in the app.
 *
 */
import { useState } from "react";
import {
  CodeBlock,
  CodeSurface,
  ComposerCard,
  DiffViewer,
  Heading,
  InlineCode,
  LinkedText,
  MarkdownReader,
  MessageBubble,
  MessageRow,
  Prose,
  ReaderFindBar,
  ReaderTools,
  Text,
  useMarkdownReader,
} from "@prismshadow/penguin-ui";
import type { HeadingLevel, TextVariant } from "@prismshadow/penguin-ui";
import { BoardGroup } from "../../foundations/shared";
import { useGallery } from "../../state";

const LEVELS: readonly HeadingLevel[] = [1, 2, 3, 4, 5, 6];
const TEXT_VARIANTS: readonly TextVariant[] = [
  "body",
  "small",
  "caption",
  "eyebrow",
  "mono",
  "label",
];

/** Code is the same in both languages: it is data, not copy. */
const CODE = `export function greet(name: string, excited = false): string {
  const mark = excited ? "!" : ".";
  return \`Hello, \${name}\${mark}\`;
}
`;

/** A file of several chunks of lines (CodeSurface draws them by 100), some long enough to wrap. */
const LONG_CODE = Array.from(
  { length: 40 },
  (_, i) => `/**
 * Step ${i + 1} folds a run of readings into one figure: each reading is weighted by how recent it is, the weights are normalised to sum to one, and the result is rounded to two places.
 */
export function step${i + 1}(readings: readonly number[]): number {
  const weights = readings.map((_, at) => at + 1);
  const sum = weights.reduce((a, b) => a + b, 0);
  const total = readings.reduce((acc, value, at) => acc + (value * weights[at]!) / sum, 0);
  return Math.round(total * 100) / 100;
}
`,
).join("\n");

const BEFORE = `import { readFile } from "node:fs/promises";

export async function loadConfig(path: string) {
  const text = await readFile(path, "utf8");
  return JSON.parse(text);
}

export const DEFAULT_PATH = "config.json";
`;

const AFTER = `import { readFile } from "node:fs/promises";

export async function loadConfig(path: string, fallback = {}) {
  const text = await readFile(path, "utf8").catch(() => null);
  return text === null ? fallback : JSON.parse(text);
}

export const DEFAULT_PATH = "penguin.config.json";
`;

const PATCH = `diff --git a/src/limits.ts b/src/limits.ts
--- a/src/limits.ts
+++ b/src/limits.ts
@@ -1,4 +1,5 @@ export const LIMITS
 export const LIMITS = {
-  uploadMb: 10,
+  uploadMb: 14,
+  previewKb: 256,
   retries: 3,
 };
`;

/** The sample document's file name: data, the same in both languages. */
const READER_FILE = "handbook/release-process.md";

/**
 * The composer holding a Markdown draft, highlighted as it is typed, and the bubble that draft
 * makes once sent: plain text, exactly as typed, its web addresses links as in the app. The draft
 * resets when the language changes.
 */
function ComposerMarkdown({ draft, sentLabel }: { draft: string; sentLabel: string }) {
  const [text, setText] = useState(draft);
  const [shown, setShown] = useState(draft);
  if (shown !== draft) {
    setShown(draft);
    setText(draft);
  }
  return (
    <div className="lib-stack lib-stack-wide" style={{ maxWidth: "46rem" }}>
      <ComposerCard textarea={{ value: text, onChange: (e) => setText(e.target.value) }} />
      <span className="lib-caption">{sentLabel}</span>
      <MessageRow>
        <MessageBubble variant="user">
          <LinkedText text={text} />
        </MessageBubble>
      </MessageRow>
    </div>
  );
}

/**
 * A reader as the app's hosts draw it: a title row naming the file, with the reader's outline and
 * find buttons at its end and an open find bar in the name's place, over the text.
 */
function ReaderHost({ text, className }: { text: string; className: string }) {
  const reader = useMarkdownReader();
  return (
    <div className={`flex flex-col overflow-hidden rounded-md border border-line ${className}`}>
      <div className="flex min-h-10 shrink-0 items-center gap-2 border-b border-line px-3 py-1.5">
        {reader.findShown ? (
          <ReaderFindBar reader={reader} className="flex-1" />
        ) : (
          <p className="min-w-0 flex-1 truncate font-mono text-xs text-fg-muted">{READER_FILE}</p>
        )}
        <ReaderTools reader={reader} />
      </div>
      <MarkdownReader reader={reader} text={text} label={READER_FILE} className="min-h-0 flex-1" />
    </div>
  );
}

/** Mermaid's own words for a line it cannot read: the same in both languages. */
const REFUSED_DIAGRAM = "flowchart LR\n  A[run (dry] --> B";

const mermaid = (source: string) => `\`\`\`mermaid\n${source}\n\`\`\``;

export function ContentBoard() {
  const t = useGallery().S.library.content;
  return (
    <div className="gf-board">
      <BoardGroup title={t.headings} aside={t.headingsHint}>
        <div className="lib-stack lib-stack-wide">
          <Heading level={1} display>
            {t.display}
          </Heading>
          {LEVELS.map((level) => (
            <Heading key={level} level={level}>
              {t.heading(level)}
            </Heading>
          ))}
        </div>
      </BoardGroup>
      <BoardGroup title={t.text}>
        <div className="lib-stack lib-stack-wide">
          {TEXT_VARIANTS.map((variant) => (
            <div key={variant} className="lib-row">
              <Text variant={variant}>{t.samples[variant]}</Text>
              <code className="lib-caption">{variant}</code>
            </div>
          ))}
          <div className="lib-row">
            <Text>
              {t.inline.before}
              <InlineCode>{t.inline.code}</InlineCode>
              {t.inline.after}
            </Text>
            <code className="lib-caption">InlineCode</code>
          </div>
        </div>
      </BoardGroup>
      <BoardGroup title={t.prose}>
        <div className="lib-stack lib-stack-wide">
          <Prose text={t.proseSample} className="text-base leading-relaxed text-fg" />
          <span className="lib-caption">{t.compact}</span>
          <Prose variant="compact" text={t.compactSample} className="text-sm text-fg" />
        </div>
      </BoardGroup>
      <BoardGroup title={t.tables} aside={t.tablesHint}>
        <div className="lib-stack lib-stack-wide">
          <span className="lib-caption">{t.tableWide}</span>
          {/* min-w-0: the stack's grid column would otherwise grow to the wide table. */}
          <Prose text={t.tableWideSample} className="min-w-0 text-base leading-relaxed text-fg" />
          <span className="lib-caption">{t.tableShort}</span>
          <Prose text={t.tableShortSample} className="min-w-0 text-base leading-relaxed text-fg" />
        </div>
      </BoardGroup>
      <BoardGroup title={t.reader} aside={t.readerHint}>
        <div className="lib-stack lib-stack-wide">
          <ReaderHost text={t.readerSample} className="h-[30rem]" />
          <span className="lib-caption">{t.readerNarrow}</span>
          <ReaderHost text={t.readerSample} className="h-[22rem] max-w-sm" />
        </div>
      </BoardGroup>
      <BoardGroup title={t.code}>
        <div className="lib-stack lib-stack-wide">
          <CodeBlock language="ts" code={CODE} />
          <span className="lib-caption">{t.surface}</span>
          <div className="lib-box text-xs leading-relaxed">
            <CodeSurface language="ts" code={CODE} lineNumbers />
          </div>
          <span className="lib-caption">{t.surfaceLong}</span>
          <div className="lib-box">
            <div className="h-[22rem] overflow-auto text-xs leading-relaxed">
              <CodeSurface language="ts" code={LONG_CODE} lineNumbers wrap />
            </div>
          </div>
        </div>
      </BoardGroup>
      <BoardGroup title={t.diff}>
        <div className="lib-stack lib-stack-wide">
          <span className="lib-caption">{t.unified}</span>
          <DiffViewer before={BEFORE} after={AFTER} language="ts" label={t.diffLabel} />
          <span className="lib-caption">{t.split}</span>
          <DiffViewer
            before={BEFORE}
            after={AFTER}
            language="ts"
            mode="split"
            label={t.diffLabel}
          />
          <span className="lib-caption">{t.patch}</span>
          <DiffViewer patch={PATCH} language="ts" label={t.patchLabel} />
        </div>
      </BoardGroup>
      <BoardGroup title={t.composer} aside={t.composerHint}>
        <ComposerMarkdown draft={t.composerDraft} sentLabel={t.composerSent} />
      </BoardGroup>
      <BoardGroup title={t.mermaid}>
        <div className="lib-stack lib-stack-wide">
          <Prose text={mermaid(t.mermaidSample)} />
          <span className="lib-caption">{t.mermaidRefusedLead}</span>
          <Prose text={mermaid(REFUSED_DIAGRAM)} />
        </div>
      </BoardGroup>
    </div>
  );
}
