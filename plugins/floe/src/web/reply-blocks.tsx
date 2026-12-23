/**
 * Floe in a conversation (`ChatModule.replyBlocks`): a reply's body drawn by the package's Floe
 * renderer, with the conversation's own Markdown for the prose and for the text inside blocks —
 * so tables, code, diagrams, formulas and an older reply's `a2ui` fences read as they always have.
 */
import { toFallback } from "@prismshadow/floe";
import { Md } from "@prismshadow/penguin-ui";
import { FloeMarkdownProvider, FloeReply } from "@prismshadow/penguin-ui/floe";
import type { ReplyBlocks, ReplyBodyProps } from "@prismshadow/penguin-web-plugin";

function FloeBody(props: ReplyBodyProps) {
  return (
    <FloeMarkdownProvider component={Md}>
      <FloeReply {...props} />
    </FloeMarkdownProvider>
  );
}

export const floeReplyBlocks: ReplyBlocks = {
  Body: FloeBody,
  plain: (text, lang) => toFallback(text, { lang }),
};
