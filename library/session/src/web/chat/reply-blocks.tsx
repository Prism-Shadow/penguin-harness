/**
 * The languages of UI blocks other modules draw in a reply (`ChatModule.replyBlocks`), recorded by
 * the chat module at boot in their order. The chat knows none of them by name: the first one
 * whose server half runs draws every reply's body, and while none does a reply is the host's own
 * Markdown of what the blocks say, so a reply written earlier never shows its tags.
 */
import { createContext, useContext, useMemo, useSyncExternalStore } from "react";
import type { ComponentType, ReactElement, ReactNode } from "react";
import type { ReplyBlocks, ReplyBodyProps, ReplyTurnInput } from "@prismshadow/penguin-web-plugin";
import { AssistantText, useA2uiActions } from "@prismshadow/penguin-ui";
import { contributionShown, subscribeModuleGates } from "@prismshadow/penguin-web/internal";

interface Entry {
  blocks: ReplyBlocks;
  /** The contributing module. */
  from: string;
}

let entries: readonly Entry[] = [];

/** The chat module's side: the contributed languages, in order. */
export function setReplyBlocks(next: readonly Entry[]): void {
  entries = next;
}

/** The language that draws replies now, or null while no contributor's server half runs. */
function drawing(): ReplyBlocks | null {
  return entries.find((entry) => contributionShown(entry.from))?.blocks ?? null;
}

/** A reply's text as it stands without the modules that would draw its blocks. */
export function plainReply(
  text: string,
  lang: "zh" | "en",
  turn: readonly ReplyTurnInput[],
): string {
  return entries.reduce((plain, { blocks }) => blocks.plain(plain, lang, turn), text);
}

const Drawn = createContext<{
  Body: ComponentType<ReplyBodyProps>;
  turn: readonly ReplyTurnInput[];
} | null>(null);

/** The contributor's `Body` with the reply's turn: one component, so a reply is never remounted. */
function DrawnBody(props: Omit<ReplyBodyProps, "turn">) {
  const drawn = useContext(Drawn);
  return drawn === null ? null : <drawn.Body {...props} turn={drawn.turn} />;
}

/** An assistant reply: its text in the reading type, its blocks drawn by whoever contributes them. */
export function ReplyText({
  text,
  streaming,
  turn,
  children,
}: {
  text: string;
  streaming: boolean;
  /** What the reply's turn held before it (reply-turn.ts). */
  turn: readonly ReplyTurnInput[];
  /** Rendered after the reply once it is fully revealed. */
  children?: ReactNode;
}): ReactElement {
  const blocks = useSyncExternalStore(subscribeModuleGates, drawing, drawing);
  const { lang } = useA2uiActions();
  const shown = useMemo(
    () => (blocks === null ? plainReply(text, lang, turn) : text),
    [blocks, text, lang, turn],
  );
  const drawn = useMemo(
    () => (blocks === null ? null : { Body: blocks.Body, turn }),
    [blocks, turn],
  );
  return (
    <Drawn.Provider value={drawn}>
      <AssistantText
        text={shown}
        streaming={streaming}
        {...(drawn !== null ? { Body: DrawnBody } : {})}
      >
        {children}
      </AssistantText>
    </Drawn.Provider>
  );
}
