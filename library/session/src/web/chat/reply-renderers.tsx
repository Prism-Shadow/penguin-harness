/**
 * Who draws a reply (`ChatModule.replyRenderers`, PRFC-0060). The chat knows no language of
 * blocks by name: the first contributor in `order` whose server half runs draws every reply,
 * prose included, so nothing is mounted anew when a first block arrives. While there is none, or
 * when its component throws, a reply is the app's own Markdown without the tags nobody draws
 * (plain-reply.ts), and says so when something is missing. Copy, read aloud and the outline read
 * a reply through `plainReply`.
 */
import { Component, createContext, useContext, useMemo, useSyncExternalStore } from "react";
import type { ComponentProps, ReactElement, ReactNode } from "react";
import type { ReplyBodyProps, ReplyRenderer } from "@prismshadow/penguin-web-plugin";
import { a2uiAsText } from "@prismshadow/penguin-library-session/a2ui-text";
import { withoutUndrawnTags } from "@prismshadow/penguin-library-session/plain-reply";
import { AssistantText, Md } from "@prismshadow/penguin-ui";
import {
  S,
  contributionShown,
  subscribeModuleGates,
  useLocale,
} from "@prismshadow/penguin-web/internal";

export interface ReplyRendererEntry {
  renderer: ReplyRenderer;
  /** The contributing module. */
  from: string;
  order: number;
}

let builtIn: readonly ReplyRendererEntry[] = [];
/** Null until the plugins loaded at run time are known. */
let atRunTime: readonly ReplyRendererEntry[] | null = null;
let entries: readonly ReplyRendererEntry[] = [];
const listeners = new Set<() => void>();

function changed(): void {
  entries = [...builtIn, ...(atRunTime ?? [])].sort((a, b) => a.order - b.order);
  for (const listener of [...listeners]) listener();
}

/** The chat module's side: what the modules built into the app contribute. */
export function setReplyRenderers(next: readonly ReplyRendererEntry[]): void {
  builtIn = next;
  changed();
}

/** The runtime loader's side: what the plugins it loaded contribute; null while it loads them. */
export function setRuntimeReplyRenderers(next: readonly ReplyRendererEntry[] | null): void {
  atRunTime = next;
  changed();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  const stop = subscribeModuleGates(listener);
  return () => {
    listeners.delete(listener);
    stop();
  };
}

const drawing = (): ReplyRenderer | null =>
  entries.find((entry) => contributionShown(entry.from))?.renderer ?? null;
const loaded = (): boolean => atRunTime !== null;

/** What a reply says, as Markdown without a tag. `whole` false: `text` is only its beginning. */
export function plainReply(source: string, lang: string, whole = true): string {
  const text = a2uiAsText(source, whole);
  try {
    const renderer = drawing();
    if (renderer !== null) return renderer.plain(text, lang);
  } catch (err) {
    console.error("A reply could not be read as text by the plugin that draws it:", err);
  }
  return withoutUndrawnTags(text, whole).text;
}

type StreamBody = ComponentProps<NonNullable<ComponentProps<typeof AssistantText>["Body"]>>;
type Reply = Omit<ReplyBodyProps, "text" | "streaming" | "arrivals" | "lang"> & {
  Body: ReplyRenderer["Body"];
};
const DrawnReply = createContext<Reply | null>(null);

class Guard extends Component<{ fallback: ReactNode; children: ReactNode }, { failed: boolean }> {
  override state = { failed: false };
  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true };
  }
  override componentDidCatch(err: unknown): void {
    console.error("A reply could not be drawn by its plugin:", err);
  }
  override render(): ReactNode {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}

/** One component whatever changes about a reply, so that it is never mounted anew. */
function DrawnBody(props: StreamBody): ReactElement | null {
  const drawn = useContext(DrawnReply);
  const { locale } = useLocale();
  if (drawn === null) return null;
  const { Body, ...reply } = drawn;
  const plain = (
    <div className="md-body">
      <Md
        text={withoutUndrawnTags(props.text, !props.streaming).text}
        streaming={props.streaming}
      />
    </div>
  );
  return (
    <Guard fallback={plain}>
      <Body {...props} {...reply} lang={locale} />
    </Guard>
  );
}

const noFill = (): void => {};

/** An assistant reply, drawn by whoever contributes that. */
export function ReplyText({
  text: source,
  streaming,
  replyKey,
  canAnswer,
  fill = noFill,
  children,
}: {
  text: string;
  streaming: boolean;
  /** Rendered after the reply once it is fully revealed. */
  children?: ReactNode;
} & Pick<ReplyBodyProps, "replyKey" | "canAnswer"> &
  Partial<Pick<ReplyBodyProps, "fill">>): ReactElement {
  const renderer = useSyncExternalStore(subscribe, drawing, drawing);
  const settled = useSyncExternalStore(subscribe, loaded, loaded);
  const Body = renderer?.Body;
  const text = useMemo(() => a2uiAsText(source, !streaming), [source, streaming]);
  const own = useMemo(
    () => (Body === undefined ? withoutUndrawnTags(text, !streaming) : null),
    [Body, text, streaming],
  );
  const drawn = useMemo(
    () => (Body === undefined ? null : { Body, replyKey, canAnswer, fill }),
    [Body, replyKey, canAnswer, fill],
  );
  return (
    <DrawnReply.Provider value={drawn}>
      <AssistantText
        text={own?.text ?? text}
        streaming={streaming}
        {...(drawn !== null ? { Body: DrawnBody } : {})}
      >
        {own?.incomplete === true && settled && (
          <p className="text-xs text-fg-subtle">{S.chat.replyNeedsPlugin}</p>
        )}
        {children}
      </AssistantText>
    </DrawnReply.Provider>
  );
}
