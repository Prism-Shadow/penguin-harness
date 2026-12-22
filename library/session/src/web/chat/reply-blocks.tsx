/**
 * The languages of UI blocks other modules draw in a reply (`ChatModule.replyBlocks`), recorded by
 * the chat module at boot in their order. The chat knows none of them by name: the first one
 * whose server half runs draws every reply's body, and while none does a reply is the host's own
 * Markdown of what the blocks say, so a reply written earlier never shows its tags.
 */
import { useMemo, useSyncExternalStore } from "react";
import type { ReactElement, ReactNode } from "react";
import type { ReplyBlocks } from "@prismshadow/penguin-web-plugin";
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
export function plainReply(text: string, lang: "zh" | "en"): string {
  return entries.reduce((plain, { blocks }) => blocks.plain(plain, lang), text);
}

/** An assistant reply: its text in the reading type, its blocks drawn by whoever contributes them. */
export function ReplyText({
  text,
  streaming,
  children,
}: {
  text: string;
  streaming: boolean;
  /** Rendered after the reply once it is fully revealed. */
  children?: ReactNode;
}): ReactElement {
  const blocks = useSyncExternalStore(subscribeModuleGates, drawing, drawing);
  const { lang } = useA2uiActions();
  const shown = useMemo(
    () => (blocks === null ? plainReply(text, lang) : text),
    [blocks, text, lang],
  );
  return (
    <AssistantText
      text={shown}
      streaming={streaming}
      {...(blocks !== null ? { Body: blocks.Body } : {})}
    >
      {children}
    </AssistantText>
  );
}
