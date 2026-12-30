/**
 * Floe in a conversation (`ChatModule.replyBlocks`): a reply's body drawn by the package's Floe
 * renderer, with the conversation's own Markdown for the prose and for the text inside blocks —
 * so tables, code, diagrams, formulas and an older reply's `a2ui` fences read as they always have.
 * A self-evolution card is shown only when the reply's turn reported it, drawn or as text.
 */
import { useEffect, useMemo } from "react";
import { reportedIn, toFallback } from "@prismshadow/floe";
import { Md } from "@prismshadow/penguin-ui";
import { FloeMarkdownProvider, FloeReply } from "@prismshadow/penguin-ui/floe";
import type { ReplyBlocks, ReplyBodyProps } from "@prismshadow/penguin-web-plugin";

function FloeBody({ turn, ...props }: ReplyBodyProps) {
  const reported = useMemo(() => reportedIn(turn), [turn]);
  // A long output comes to the page folded; a card in the reply needs all of what was printed.
  const { rest } = reported;
  const waits = rest !== undefined && props.text.includes("<Evolution");
  useEffect(() => {
    if (waits) rest();
  }, [waits, rest]);
  return (
    <FloeMarkdownProvider component={Md}>
      <FloeReply {...props} reported={reported} />
    </FloeMarkdownProvider>
  );
}

export const floeReplyBlocks: ReplyBlocks = {
  Body: FloeBody,
  plain: (text, lang, turn) => toFallback(text, { lang, reported: reportedIn(turn) }),
};
