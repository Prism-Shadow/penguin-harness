/**
 * Markdown as reading text: `Md` renders a Markdown string through the shared pipeline
 * (markdown-plugins.ts), and `Prose` is `Md` in its reading box — the `.md-body` typography in
 * prose.css, in one of three densities.
 *
 * `Md` is memoized by text identity. A chat's stream model mutates items in place and only
 * reassigns `text` when a delta arrives, so every settled message keeps the same string instance
 * across the per-frame version bumps — the shallow prop compare then skips its entire
 * micromark → mdast → React re-parse, and only the actively-streaming message re-renders. Without
 * this, each animation frame during a stream re-parsed the WHOLE transcript (O(n²) over a long
 * reply), which visibly froze the UI while large code blocks streamed in.
 *
 * Fenced code blocks render through CodeBlock (language chrome + copy button + highlighting).
 * `streaming` disables highlighting while deltas are still arriving — re-tokenizing a growing
 * block every frame is O(n²) work — and the settle re-render (new string instance,
 * streaming=false) highlights each block exactly once. Inline code keeps the default rendering
 * (`.md-body code` in prose.css). An `a2ui` or `mermaid` fence is drawn as a component instead,
 * on the same settle (see MdPre).
 *
 * KaTeX is held back the same way, for the same reason: `streaming` swaps the rehype stage for the
 * table pass alone, so a formula shows its own TeX source until the message settles and is typeset
 * once (see STREAMING_REHYPE_PLUGINS in markdown-plugins.ts for the measurements). KaTeX's own
 * stylesheet is imported here, so a consumer never loads it on its own; the `.katex` rules in
 * prose.css out-rank it by specificity, whichever of the two a bundle happens to emit first.
 *
 * Tables are boxed and their cells classified on every render, streaming or not
 * (markdown-table.ts); markdown-table.css, imported here after prose.css, styles them, and
 * `.md-body` maps its custom properties onto the theme.
 *
 * `arrivals`, from a host whose theme fades streaming text in (StreamText), adds one rehype pass
 * that puts each run of newly arrived text in a `data-arrive` span, or marks an element that
 * arrived whole; a fenced block's runs ride on its `<code>` to CodeBlock (stream-arrivals.ts).
 * Without arrivals the stage is exactly the shared one.
 *
 * Links open in a new tab unless a `ProseLinksProvider` above decides otherwise — the Web App's
 * conversation sends a link to a Workspace file to its Files panel that way. A
 * `ProseBlockTrailerProvider` above may add something below a paragraph or a list item from the
 * links inside it, once the text has settled (block-trailer.tsx).
 *
 * Two optional props open the renderer to a surface with its own nodes — the channel message body,
 * which keeps `@mentions` as chips — without a second copy of the pipeline drifting from this one.
 * They only ever ADD to the shared stage and to the maps below; nothing a surface passes can take
 * the shared plugins away.
 */
import { createContext, isValidElement, memo, useContext, useMemo } from "react";
import type { ComponentPropsWithoutRef, ReactElement, ReactNode } from "react";
import ReactMarkdown from "react-markdown";
import type { Components, ExtraProps, Options } from "react-markdown";
import { A2uiBlock } from "../a2ui/a2ui-block";
import { MermaidBlock } from "../a2ui/mermaid-block";
import { CodeBlock } from "../code-block/code-block";
import { FileCapsule } from "../file-capsule/file-capsule";
import { ICONS } from "../../icons/icons";
import { MdListItem, MdParagraph } from "./block-trailer";
import { REHYPE_PLUGINS, REMARK_PLUGINS, STREAMING_REHYPE_PLUGINS } from "./markdown-plugins";
import { useProseLinkResolver } from "./prose-links";
import { decodeArrivals, rehypeStreamArrivals } from "./stream-arrivals";
import type { RevealArrival } from "./stream-arrivals";
import "katex/dist/katex.min.css";
import "./prose.css";
import "./markdown-table.css";

/** Flatten a react-markdown code element's children to plain text (string or string array in practice). */
function codeText(children: unknown): string {
  if (typeof children === "string") return children;
  if (Array.isArray(children)) return children.filter((c) => typeof c === "string").join("");
  return "";
}

/**
 * Fenced-block adapter: unwraps the <pre><code class="language-x"> pair react-markdown emits into
 * CodeBlock.
 *
 * `language-math` is the exception. remark-math models block math as a fence in that language and
 * rehype-katex replaces the whole pair before this adapter is consulted — except while streaming,
 * where the rehype stage is off, and the block would otherwise pick up CodeBlock's chrome and copy
 * button for the few hundred milliseconds before it settles into a formula. A plain <pre> is the
 * source either way, so the settle changes the typesetting and nothing else.
 *
 * Two languages are components rather than code: an `a2ui` fence is a block from the A2UI
 * catalog (a choice, a form, steps, a callout, a widget) and a `mermaid` fence a diagram. Both take
 * `streaming` the way the highlighter does — a quiet placeholder while deltas arrive, drawn once
 * on the settle — and both fall back to their source in a CodeBlock when they cannot be drawn.
 * They are module-level components, so routing to them adds no element type per render.
 *
 * A block still fading in (stream-arrivals.ts) carries its own arrival and its code's runs on the
 * `<code>`; they go to CodeBlock, which fades the block and the runs.
 */
function MdPre({ children, streaming }: { children?: ReactNode; streaming: boolean }) {
  if (isValidElement(children)) {
    const props = children.props as {
      className?: string;
      children?: unknown;
      "data-arrive"?: string;
      "data-arrivals"?: string;
    };
    const language = /language-([\w+-]+)/.exec(props.className ?? "")?.[1] ?? "";
    if (language === "math") return <pre>{children}</pre>;
    const code = codeText(props.children).replace(/\n$/, "");
    if (language === "a2ui") return <A2uiBlock source={code} streaming={streaming} />;
    if (language === "mermaid") return <MermaidBlock source={code} streaming={streaming} />;
    const arrive = props["data-arrive"] === undefined ? undefined : Number(props["data-arrive"]);
    return (
      <CodeBlock
        language={language}
        code={code}
        highlight={!streaming}
        arrive={arrive}
        arrivals={decodeArrivals(props["data-arrivals"])}
      />
    );
  }
  return <pre>{children}</pre>;
}

type RehypePlugins = NonNullable<Options["rehypePlugins"]>;

// The link resolver lives in its own module, which plain text's links (`LinkedText`) read without
// the Markdown pipeline; it is re-exported here, where it has always been imported from.
export {
  PROSE_NEW_TAB,
  ProseLinksProvider,
  useProseLinkResolver,
  type ProseLinkBehavior,
  type ProseLinkResolver,
} from "./prose-links";

/** The text of rendered children with their markup dropped; null when they hold a picture. */
function plainText(children: ReactNode): string | null {
  if (typeof children === "string" || typeof children === "number") return String(children);
  if (Array.isArray(children)) {
    const parts = children.map((child: ReactNode) => plainText(child));
    return parts.includes(null) ? null : parts.join("");
  }
  if (isValidElement(children)) {
    if (children.type === "img") return null;
    return plainText((children.props as { children?: ReactNode }).children);
  }
  return "";
}

/**
 * Link adapter. With no resolver above, every link opens in a new tab (`target="_blank"` +
 * `rel="noreferrer"`, which also implies `noopener`), unconditionally, so a click never navigates
 * the app away. A resolver decides per href. All other anchor props react-markdown supplies
 * (`href`, ...) are forwarded as-is — only its non-DOM `node` prop is stripped — and the behaviour
 * sits after the spread so it always wins. A link title (`[text](url "title")`) becomes the shared
 * tooltip's text rather than a native `title`, like every other hover hint. Long-URL wrapping is
 * CSS (`.md-body a` in prose.css).
 */
function MdLink({
  node: _node,
  children,
  title,
  ...anchorProps
}: ComponentPropsWithoutRef<"a"> & ExtraProps) {
  const { file, ...behavior } = useProseLinkResolver()(anchorProps.href);
  const name = plainText(children);
  if (file !== undefined && name !== null) {
    return (
      <FileCapsule glyph={ICONS.file} hint={file.hint} label={file.label} onClick={file.open}>
        {name}
      </FileCapsule>
    );
  }
  return (
    <a {...anchorProps} data-tooltip={title} {...behavior}>
      {children}
    </a>
  );
}

/**
 * What a surface adds to every `Md` below it: remark passes appended after the shared stage (and
 * before an `Md`'s own `extraPlugins`), and element overrides merged under its own `components`.
 * It is how a surface whose Markdown is drawn deep inside a package component (a conversation's
 * replies, through `AssistantText` and `StreamText`) reaches that Markdown without a prop
 * threaded through every layer. Pass one value that keeps its identity, as with the link resolver.
 */
export interface MdExtensions {
  plugins: NonNullable<Options["remarkPlugins"]>;
  components: Components;
}

const MdExtensionsContext = createContext<MdExtensions | null>(null);

/**
 * Hands every `Md` below `extensions`, on top of those of a provider above: its plugins run after
 * theirs, and its components win. `null` restores the shared pipeline alone.
 */
export function MdExtensionsProvider({
  extensions,
  children,
}: {
  extensions: MdExtensions | null;
  children?: ReactNode;
}): ReactElement {
  const outer = useContext(MdExtensionsContext);
  const merged = useMemo(
    () =>
      outer === null || extensions === null
        ? extensions
        : {
            plugins: [...outer.plugins, ...extensions.plugins],
            components: { ...outer.components, ...extensions.components },
          },
    [outer, extensions],
  );
  return <MdExtensionsContext.Provider value={merged}>{children}</MdExtensionsContext.Provider>;
}

/**
 * The two `components` maps, built once at module scope instead of inline per render.
 * react-markdown uses `components.pre` as the element **type**, so a fresh arrow each render is
 * a new type on every commit: React unmounts and remounts every code block, dropping the user's
 * text selection and resetting each block's Copy-button state — ~8 times a second while a reply
 * streams, including for blocks that closed long ago. `streaming` is the only thing the adapter
 * closes over, so one frozen map per value is enough; the single flip between them happens on
 * the settle render, which re-parses the message anyway — the same render the rehype stage
 * flips on. The `a` adapter closes over nothing — its resolver comes from context, not from a
 * closure — so both maps share the one `MdLink` reference. The block adapters, which add a
 * block trailer, are in the settled map alone: a trailer is never asked about a half-written link.
 */
const STREAMING_COMPONENTS: Components = {
  pre: (props) => <MdPre streaming>{props.children}</MdPre>,
  a: MdLink,
};
const SETTLED_COMPONENTS: Components = {
  pre: (props) => <MdPre streaming={false}>{props.children}</MdPre>,
  a: MdLink,
  p: MdParagraph,
  li: MdListItem,
};

/**
 * The settled map, for a read-only Markdown surface that renders through react-markdown itself
 * and keeps the code-block chrome. A surface that only swaps the link and image adapters (the
 * file browser) passes them to `Md` instead.
 */
export const SETTLED_MD_COMPONENTS: Components = SETTLED_COMPONENTS;

export interface MdProps {
  text: string;
  /** The text is still arriving: no highlighting, no KaTeX, until it settles. */
  streaming?: boolean;
  /**
   * Remark plugins a surface adds to the shared stage, for a node of its own — the channel
   * message body adds the pass that turns its `@mentions` into elements. They are appended to
   * REMARK_PLUGINS rather than replacing it: a renderer that dropped the shared list would end
   * bare URLs and typeset math differently from every other one, which is the drift
   * markdown-plugins.ts exists to prevent.
   */
  extraPlugins?: NonNullable<Options["remarkPlugins"]>;
  /**
   * Element overrides merged over the two maps above, which keep `pre` and `a`. A module
   * constant, for the same reason those are: react-markdown uses a component as the element
   * *type*, so a fresh function per render remounts everything it renders.
   */
  components?: Components;
  /**
   * Runs of the text still fading in, as offsets into it (StreamText under a `fade` reveal):
   * they are put in `data-arrive` runs for the theme to fade (stream-arrivals.ts). Empty or
   * missing, the output is the shared pipeline's.
   */
  arrivals?: readonly RevealArrival[];
}

/** A rehype stage with the arrivals pass after it, or the stage itself when nothing is fading. */
function withArrivals(
  stage: RehypePlugins,
  arrivals: readonly RevealArrival[] | undefined,
): RehypePlugins {
  return arrivals === undefined || arrivals.length === 0
    ? stage
    : [...stage, [rehypeStreamArrivals, { arrivals }]];
}

/** The Markdown alone, for a caller that supplies its own `.md-body` box. */
export const Md = memo(function Md({
  text,
  streaming = false,
  extraPlugins,
  components,
  arrivals,
}: MdProps) {
  const extensions = useContext(MdExtensionsContext);
  const base = streaming ? STREAMING_COMPONENTS : SETTLED_COMPONENTS;
  const plugins = [...(extensions?.plugins ?? []), ...(extraPlugins ?? [])];
  return (
    <ReactMarkdown
      remarkPlugins={plugins.length === 0 ? REMARK_PLUGINS : [...REMARK_PLUGINS, ...plugins]}
      rehypePlugins={withArrivals(streaming ? STREAMING_REHYPE_PLUGINS : REHYPE_PLUGINS, arrivals)}
      components={
        extensions === null && components === undefined
          ? base
          : { ...base, ...extensions?.components, ...components }
      }
    >
      {text}
    </ReactMarkdown>
  );
});

/**
 * How dense the reading box is: `body` the full typography; `compact` one size tighter, for a
 * message that is a line in a stream (a channel bubble); `flush` the full typography with the
 * outermost block's margins dropped, for a box that brings its own inset.
 */
export type ProseVariant = "body" | "compact" | "flush";

const VARIANT: Record<ProseVariant, string> = {
  body: "md-body",
  compact: "md-body md-compact",
  flush: "md-body md-body-flush",
};

export interface ProseProps extends MdProps {
  variant?: ProseVariant;
  /** Size, ink and layout from the caller; the box sets the reading face and the typography. */
  className?: string;
}

/** Markdown in its reading box. */
export function Prose({ variant = "body", className = "", ...md }: ProseProps) {
  return (
    <div className={`${VARIANT[variant]} font-sans ${className}`}>
      <Md {...md} />
    </div>
  );
}
