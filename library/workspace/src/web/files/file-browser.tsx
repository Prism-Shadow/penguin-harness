/**
 * The read-only file browser on the kit: the file tree in an aside on the left, one preview pane
 * on the right, a header line naming what is open with its Download action. A directory read
 * through the Files panel's routes (dir-browser.tsx) is drawn by this.
 *
 * What this owns is the layout and the preview: the two panes and their scroll caps, and how each
 * kind of file is drawn — Markdown in the Markdown reader (with an outline and a find, whose
 * buttons sit in the header line beside Download, and whose open find bar takes the path's place
 * there), text in the kit's code block, an image and a PDF from their own URLs. What the host owns
 * is where the files come from: the rows, a preview's content, and what a relative Markdown
 * reference points at.
 */
import { useMemo, type ReactNode } from "react";
import type { Components } from "react-markdown";
import {
  CodeBlock,
  CodeBlockContent,
  CodeBlockLine,
  Empty,
  EmptyHeader,
  EmptyTitle,
  Image,
  useHighlightedCode,
} from "@prismshadow/penguin-kit";
import { DownloadIcon } from "lucide-react";
import {
  bodyWithoutFrontmatter,
  languageForFileName,
  useMarkdownReader,
} from "@prismshadow/penguin-ui";

import { FileTree, type FileTreeRow } from "./file-tree";
import { FilesAction, FilesPath } from "./frame";
import { MediaPreview } from "./media-preview";
import { FileDocument, ReaderFindBar, ReaderTools } from "./reader-tools";
import { TreeSkeleton } from "./tree-pane";

/** A reference naming a scheme of its own (`https:`, `mailto:`) points outside the browsed files. */
const EXTERNAL_REF_RE = /^[a-z][a-z0-9+.-]*:/i;

/** Past this size, highlighting a text preview costs more than the colours are worth. */
const HIGHLIGHT_LIMIT = 64 * 1024;

/** How a read-only preview draws a file. */
export type FileBrowserPreviewKind =
  "text" | "md" | "image" | "pdf" | "video" | "audio" | "unsupported";

/** The file in the preview pane, and everything it takes to draw it. */
export interface FileBrowserPreview {
  /** The tree row path of the previewed file (what the tree highlights). */
  path: string;
  name: string;
  kind: FileBrowserPreviewKind;
  /** text / md content once loaded. */
  content?: string;
  truncated?: boolean;
  loading?: boolean;
  /** The read failed: its words, and the report offer for a failure. */
  error?: ReactNode;
  /** Where an image / pdf / video / audio file is served from. */
  url?: string;
  /** A download action in the header when present. */
  downloadUrl?: string;
  /**
   * Downloads the file the caller's way (the app's downloader, which lists it with its
   * progress): the header's download is then a button rather than the link above.
   */
  onDownload?: () => void;
}

export interface FileBrowserProps<Row extends FileTreeRow> {
  rows: readonly Row[];
  treeLabel: string;
  selectedPath: string | null;
  loadingDirs?: ReadonlySet<string>;
  rowTrailing?: (row: Row) => ReactNode;
  /** The listing is in flight: with no rows to draw, both panes wait with a skeleton. */
  treeLoading?: boolean;
  /** The listing failed: the aside says so, above whatever rows it does have. */
  treeError?: ReactNode;
  /** The header line while nothing is previewed. */
  headerFallback: string;
  preview: FileBrowserPreview | null;
  emptyPreview: string;
  emptyDirLabel: string;
  truncatedLabel: string;
  unsupportedLabel: string;
  /** The preview body for a video or audio file the browser cannot play; omitted, `unsupportedLabel`. */
  unplayableLabel?: string;
  downloadLabel: string;
  /** Markdown: drop a leading frontmatter block before rendering. */
  stripFrontmatter?: boolean;
  isFindKey?: (event: KeyboardEvent) => boolean;
  findShortcut?: string | null;
  /** What a relative Markdown reference points at; null leaves it as the file wrote it. */
  resolveRef?: (ref: string) => { url: string; treePath?: string } | null;
  onToggleDir: (dir: string) => void;
  onOpenFile: (path: string) => void;
}

/** Text in the kit's code block, highlighted while it is small enough to be worth it. */
function TextPreview({ name, code }: { name: string; code: string }) {
  const language = code.length <= HIGHLIGHT_LIMIT ? languageForFileName(name) : "text";
  const lines = useHighlightedCode(code, language);
  return (
    <CodeBlock>
      <CodeBlockContent lineNumbers>
        {lines.map((line, index) => (
          <CodeBlockLine key={index}>{line}</CodeBlockLine>
        ))}
      </CodeBlockContent>
    </CodeBlock>
  );
}

export function FileBrowser<Row extends FileTreeRow>({
  rows,
  treeLabel,
  selectedPath,
  loadingDirs,
  rowTrailing,
  treeLoading = false,
  treeError = null,
  headerFallback,
  preview,
  emptyPreview,
  emptyDirLabel,
  truncatedLabel,
  unsupportedLabel,
  unplayableLabel,
  downloadLabel,
  stripFrontmatter = false,
  isFindKey,
  findShortcut,
  resolveRef,
  onToggleDir,
  onOpenFile,
}: FileBrowserProps<Row>) {
  const reader = useMarkdownReader({ isFindKey, findShortcut });

  /**
   * The Markdown adapters, rebuilt only when the host's resolver changes: react-markdown takes
   * these as element types, so a fresh map every render would remount the whole body.
   */
  const markdownComponents = useMemo<Components>(() => {
    const target = (ref: string): { url: string; treePath?: string } | null => {
      if (EXTERNAL_REF_RE.test(ref)) return null;
      return resolveRef?.(ref) ?? null;
    };
    return {
      img: ({ src, alt }) => {
        const resolved = typeof src === "string" ? target(src) : null;
        const url = resolved === null ? src : resolved.url;
        return <img src={url} alt={alt ?? ""} loading="lazy" className="max-w-full" />;
      },
      a: ({ href, children }) => {
        // An in-page anchor keeps the default behaviour; a link out of the browsed files opens
        // in a tab of its own, so it never navigates the app away from what is being read.
        if (typeof href !== "string" || href.startsWith("#")) return <a href={href}>{children}</a>;
        if (EXTERNAL_REF_RE.test(href)) {
          return (
            <a href={href} target="_blank" rel="noreferrer">
              {children}
            </a>
          );
        }
        const resolved = target(href);
        if (resolved === null) return <a href={href}>{children}</a>;
        const treePath = resolved.treePath;
        return (
          <a
            href={resolved.url}
            onClick={(event) => {
              if (treePath === undefined) return;
              event.preventDefault();
              onOpenFile(treePath);
            }}
          >
            {children}
          </a>
        );
      },
    };
  }, [resolveRef, onOpenFile]);

  const readable =
    preview !== null &&
    preview.kind === "md" &&
    preview.loading !== true &&
    preview.error === undefined
      ? preview
      : null;

  const truncatedNote = (p: FileBrowserPreview): ReactNode =>
    p.truncated === true ? (
      <p className="mt-2 text-xs text-muted-foreground">{truncatedLabel}</p>
    ) : null;

  const previewBody = (): ReactNode => {
    if (preview === null) {
      // While the listing is in flight there is nothing to open either, so the pane waits with
      // the tree rather than announcing an empty browser.
      if (treeLoading && treeError === null) return <TreeSkeleton rows={8} />;
      return (
        <Empty className="h-full">
          <EmptyHeader>
            <EmptyTitle>{emptyPreview}</EmptyTitle>
          </EmptyHeader>
        </Empty>
      );
    }
    if (preview.loading === true) return <TreeSkeleton rows={8} />;
    if (preview.error !== undefined) {
      return <p className="text-sm text-destructive">{preview.error}</p>;
    }
    if (preview.kind === "image" && preview.url !== undefined) {
      return (
        <Image
          src={preview.url}
          alt={preview.name}
          variant="outline"
          className="inline-block max-w-full align-top"
        />
      );
    }
    if (preview.kind === "pdf") {
      return (
        <iframe
          src={preview.url}
          title={preview.name}
          className="h-[50vh] w-full rounded-md border"
        />
      );
    }
    if ((preview.kind === "video" || preview.kind === "audio") && preview.url !== undefined) {
      return (
        <MediaPreview
          kind={preview.kind}
          src={preview.url}
          title={preview.name}
          unplayable={unplayableLabel ?? unsupportedLabel}
        />
      );
    }
    if (preview.kind === "text") {
      return (
        <>
          <TextPreview name={preview.name} code={preview.content ?? ""} />
          {truncatedNote(preview)}
        </>
      );
    }
    return <p className="text-sm text-muted-foreground">{unsupportedLabel}</p>;
  };

  return (
    <div className="grid grid-cols-1 overflow-hidden rounded-lg border md:grid-cols-[220px_minmax(0,1fr)]">
      {/* Both panes scroll on their own inside fixed heights, so whatever the host draws above
          the browser stays put while a file is read. */}
      <aside className="border-b md:border-e md:border-b-0">
        <div className="max-h-44 overflow-y-auto p-1 md:max-h-[50vh]">
          {treeError !== null && <p className="px-3 py-2 text-xs text-destructive">{treeError}</p>}
          {rows.length === 0 && treeLoading && treeError === null && <TreeSkeleton rows={3} />}
          <FileTree
            rows={rows}
            label={treeLabel}
            selectedPath={selectedPath}
            loadingDirs={loadingDirs}
            rowTrailing={rowTrailing}
            emptyLabel={emptyDirLabel}
            onToggleDir={onToggleDir}
            onOpenFile={onOpenFile}
          />
        </div>
      </aside>
      <section className="min-w-0">
        <div className="flex min-h-10 flex-wrap items-center gap-1 border-b px-3 py-1">
          {/* An open find bar takes the path's place where the tree stands beside the preview;
              stacked on a narrow screen it takes a line of its own under the path. */}
          <div className={`flex min-w-0 flex-1 ${reader.findShown ? "md:hidden" : ""}`}>
            {preview === null ? (
              <p className="truncate text-sm text-muted-foreground">{headerFallback}</p>
            ) : (
              <FilesPath
                crumbs={preview.path.split("/")}
                title={preview.path}
                className="text-sm"
              />
            )}
          </div>
          {preview !== null && preview.onDownload !== undefined ? (
            <FilesAction label={downloadLabel} onClick={preview.onDownload}>
              <DownloadIcon />
            </FilesAction>
          ) : (
            preview !== null &&
            preview.downloadUrl !== undefined && (
              <FilesAction
                label={downloadLabel}
                nativeButton={false}
                render={<a href={preview.downloadUrl} download={preview.name} />}
              >
                <DownloadIcon />
              </FilesAction>
            )
          )}
          <ReaderTools reader={reader} />
          <ReaderFindBar
            reader={reader}
            className="order-last basis-full md:order-first md:basis-auto md:flex-1"
          />
        </div>
        {readable !== null ? (
          <FileDocument
            key={readable.path}
            reader={reader}
            text={
              stripFrontmatter
                ? bodyWithoutFrontmatter(readable.content ?? "")
                : (readable.content ?? "")
            }
            components={markdownComponents}
            footer={truncatedNote(readable)}
            className="h-[50vh]"
          />
        ) : (
          <div className="h-[50vh] overflow-auto p-3">{previewBody()}</div>
        )}
      </section>
    </div>
  );
}
