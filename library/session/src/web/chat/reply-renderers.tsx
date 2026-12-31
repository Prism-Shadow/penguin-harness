/**
 * Who draws a reply (`ChatModule.replyRenderers`, PRFC-0060). The chat knows no language of
 * blocks by name: the first contributor in `order` whose server half runs draws every reply,
 * prose included, so nothing is mounted anew when a first block arrives. While there is none, or
 * when its component throws, a reply is the app's own Markdown without the tags nobody draws
 * (plain-reply.ts), and says so when something is missing. Copy, read aloud and the outline read
 * a reply through `plainReply`.
 */
import { createContext, useContext, useMemo, useSyncExternalStore } from "react";
import type { ComponentProps, ReactElement, ReactNode } from "react";
import type { ReplyBodyProps, ReplyRenderer } from "@prismshadow/penguin-web-plugin";
import { withoutUndrawnTags } from "@prismshadow/penguin-library-session/plain-reply";
import { AssistantText, Md } from "@prismshadow/penguin-ui";
import { S, useLocale } from "@prismshadow/penguin-web/internal";
import { Guard, contributedStore } from "./contributed";
import type { Contributed } from "./contributed";

export interface ReplyRendererEntry extends Contributed {
  renderer: ReplyRenderer;
}

const renderers = contributedStore<ReplyRendererEntry>();
export const setReplyRenderers = renderers.setBuiltIn;
export const setRuntimeReplyRenderers = renderers.setAtRunTime;

const drawing = (): ReplyRenderer | null => renderers.first()?.renderer ?? null;

/** What a reply says, as Markdown without a tag. `whole` false: `text` is only its beginning. */
export function plainReply(text: string, lang: string, whole = true): string {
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
    <Guard what="A reply" fallback={plain}>
      <Body {...props} {...reply} lang={locale} />
    </Guard>
  );
}

const noFill = (): void => {};

/** An assistant reply, drawn by whoever contributes that. */
export function ReplyText({
  text,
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
  const renderer = useSyncExternalStore(renderers.subscribe, drawing, drawing);
  const settled = useSyncExternalStore(renderers.subscribe, renderers.loaded, renderers.loaded);
  const Body = renderer?.Body;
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
