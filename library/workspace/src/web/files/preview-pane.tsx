/**
 * The Files panel's right-hand column: what a chosen file looks like, on the kit. An image (the
 * kit's `Image`, click to open it in the lightbox), a PDF in the browser's own viewer, a video or
 * an audio file in the browser's own player (`MediaPreview`), Markdown in
 * the Markdown reader (with its outline and its find), source on the highlighted code surface, a
 * note for a file it cannot draw; an empty state while nothing is chosen, and a skeleton while the
 * file is on its way.
 *
 * The caller decides what the file is and fetches it; this draws the `view` it is handed. An
 * embedded page (the panel's sandboxed HTML preview) arrives as an `embed` node, because the
 * sandbox and the page's origin are the caller's security decision, not a drawing one.
 *
 * `editor` replaces the body while the file is being edited: it lays its text over the same
 * surface, so the first line sits where the source's did. The pane draws no bar of its own; what
 * acts on the file or its text is the host's, in its one title row.
 *
 * The body is the scroll box, and `bodyRef` reaches it: the caller's context menu returns focus to
 * it, and the editor's place is read off it. It is focusable only programmatically
 * (`tabIndex={-1}`), so Escape has somewhere to hand focus back to. A Markdown view is the reader's
 * own scroll box instead; the host draws the reader's outline and find buttons in its title row.
 *
 * The kit renders source and reading views from the shared worker and outline controllers.
 */
import { useRef, type Key, type ReactNode, type Ref } from "react";
import type { Components } from "react-markdown";
import {
  Button,
  CodeBlock,
  Empty,
  EmptyContent,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
  Image,
  ImageLightbox,
  ImageLightboxContent,
  ImageLightboxTrigger,
} from "@prismshadow/penguin-kit";
import { FileIcon } from "lucide-react";
import { FileSource } from "./source";
import { MediaPreview, type MediaKind } from "./media-preview";
import { FileDocument } from "./reader-tools";
import { useSwapFade } from "../motion";
import type { MarkdownReaderState } from "@prismshadow/penguin-web/internal";

import { TreeSkeleton } from "./tree-pane";

/** What the pane draws. */
export type PreviewView =
  /** Nothing chosen: an empty state, with an action (showing a hidden tree) when there is one. */
  | { kind: "empty"; title: string; action?: ReactNode }
  /** A file is chosen and on its way: the whole pane waits. */
  | { kind: "opening" }
  /** Part of the file's view is still loading (a page's source fetched on demand). */
  | { kind: "loading" }
  /** The failure's words, and the report offer after them for a failure. */
  | { kind: "error"; message: ReactNode }
  /** `reloadKey` remounts the image when the file is re-read under the same URL. */
  | { kind: "image"; src: string; alt: string; reloadKey?: Key }
  | { kind: "pdf"; src: string; title: string; reloadKey?: Key }
  /**
   * A video or an audio file in the browser's player, streamed from `src`; `unplayable` is said
   * instead when the browser cannot decode it.
   */
  | {
      kind: "media";
      media: MediaKind;
      src: string;
      title: string;
      unplayable: string;
      reloadKey?: Key;
    }
  /** An embedded page the caller frames itself, with its own sandbox. */
  | { kind: "embed"; node: ReactNode }
  /** Markdown in the reader; a new `docKey` starts the reader over for another file. */
  | {
      kind: "markdown";
      text: string;
      components?: Components;
      truncatedNote?: string;
      docKey?: Key;
    }
  /** Source on the code surface — the same surface the editor lays its textarea over. */
  | {
      kind: "source";
      code: string;
      language: string;
      wrap: boolean;
      truncatedNote?: string;
    }
  | { kind: "unsupported"; message: string };

export interface PreviewPaneProps {
  view: PreviewView;
  /** The editor, drawn in place of the body while the file is edited. */
  editor?: ReactNode;
  bodyRef?: Ref<HTMLDivElement>;
  /** The Markdown reader's state, from the host's `useMarkdownReader`. */
  reader: MarkdownReaderState;
  /**
   * Wraps what is read (the scroll box, or the reader): the caller's context-menu trigger. The
   * editor is never wrapped — the browser's own menu is how text gets pasted into it.
   */
  wrapBody?: (body: ReactNode) => ReactNode;
}

/** Whether a slot was given something to draw: `cond && node` hands over `false` when it was not. */
const given = (node: ReactNode): boolean => node !== undefined && node !== null && node !== false;

/** The small print under a preview that stopped short of the whole file. */
function TruncatedNote({ note, source }: { note: string | undefined; source: boolean }) {
  if (note === undefined) return null;
  return (
    <p
      className={
        source ? "px-3 pb-2 text-xs text-muted-foreground" : "mt-1 text-xs text-muted-foreground"
      }
    >
      … {note}
    </p>
  );
}

/**
 * A previewed picture's frame: as large as the picture and never wider than the pane. One that
 * cannot be shown has no size to give, so the frame that says so has its own.
 */
export const PREVIEW_IMAGE =
  "inline-block max-w-full align-top data-[state=error]:h-40 data-[state=error]:w-64";

/** An image, fitted to the pane; a click opens it in the lightbox. */
function ZoomableImage({ src, alt }: { src: string; alt: string }) {
  return (
    <ImageLightbox>
      <ImageLightboxTrigger render={<Button variant="ghost" className="h-auto max-w-full p-0" />}>
        <Image src={src} alt={alt} variant="outline" className={PREVIEW_IMAGE} />
      </ImageLightboxTrigger>
      <ImageLightboxContent src={src} alt={alt} />
    </ImageLightbox>
  );
}

/** The body's content for a view that has one. */
function viewBody(view: PreviewView): ReactNode {
  switch (view.kind) {
    case "loading":
      return <TreeSkeleton />;
    case "error":
      return <p className="text-sm text-destructive">{view.message}</p>;
    case "image":
      return <ZoomableImage key={view.reloadKey} src={view.src} alt={view.alt} />;
    case "pdf":
      return (
        <iframe
          key={view.reloadKey}
          src={view.src}
          title={view.title}
          className="h-full min-h-[60vh] w-full rounded-lg border"
        />
      );
    case "media":
      return (
        <MediaPreview
          kind={view.media}
          src={view.src}
          title={view.title}
          unplayable={view.unplayable}
          reloadKey={view.reloadKey}
        />
      );
    case "embed":
      return view.node;
    case "source":
      return (
        <>
          <FileSource language={view.language} code={view.code} wrap={view.wrap} />
          <TruncatedNote note={view.truncatedNote} source />
        </>
      );
    case "unsupported":
      return <p className="text-sm text-muted-foreground">{view.message}</p>;
    default:
      return null;
  }
}

export function PreviewPane({
  view,
  editor,
  bodyRef,
  reader,
  wrapBody = (body) => body,
}: PreviewPaneProps) {
  // What the pane shows next (the placeholder giving way to the file, the file to its editor)
  // fades in where the last one stood.
  const box = useRef<HTMLDivElement>(null);
  useSwapFade(
    box,
    given(editor)
      ? "editor"
      : view.kind === "markdown"
        ? `markdown:${String(view.docKey)}`
        : view.kind,
  );
  // The file's text is a code block filling the pane flat (the kit's file-browser block).
  const codeFrame = "min-h-0 flex-1 rounded-none bg-transparent ring-0";

  let content: ReactNode;
  if (view.kind === "empty") {
    content = (
      <Empty className="flex-1">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <FileIcon />
          </EmptyMedia>
          <EmptyTitle>{view.title}</EmptyTitle>
        </EmptyHeader>
        {given(view.action) && <EmptyContent>{view.action}</EmptyContent>}
      </Empty>
    );
  } else if (view.kind === "opening") {
    content = <TreeSkeleton />;
  } else if (view.kind === "markdown" && !given(editor)) {
    content = wrapBody(
      <FileDocument
        key={view.docKey}
        reader={reader}
        text={view.text}
        components={view.components}
        footer={<TruncatedNote note={view.truncatedNote} source={false} />}
        contentClassName="text-base leading-relaxed text-foreground"
        bodyRef={bodyRef}
        className="flex-1"
      />,
    );
  } else if (given(editor)) {
    content = (
      <CodeBlock className={codeFrame}>
        <div className="min-h-0 flex-1">{editor}</div>
      </CodeBlock>
    );
  } else {
    content = (
      <CodeBlock className={codeFrame}>
        {/* A reserved gutter: an image's height follows its width, and a scrollbar that comes and
            goes with the content would shake it. The source view brings its own padding, shared
            with the editor's textarea, which lies on top of it. */}
        {wrapBody(
          <div
            ref={bodyRef}
            tabIndex={-1}
            className={`min-h-0 flex-1 overflow-auto outline-none [scrollbar-gutter:stable] ${
              view.kind === "source" ? "" : "p-3"
            }`}
          >
            {viewBody(view)}
          </div>,
        )}
      </CodeBlock>
    );
  }

  return (
    <div ref={box} className="flex min-h-0 min-w-0 flex-1 flex-col">
      {content}
    </div>
  );
}
