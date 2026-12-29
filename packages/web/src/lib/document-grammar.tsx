import type { MarkdownFence, MarkdownPipeline } from "@prismshadow/penguin-kit";
import {
  REHYPE_PLUGINS,
  REMARK_PLUGINS,
  STREAMING_REHYPE_PLUGINS,
} from "./markdown/markdown-plugins";
import { ReplyCardBlock } from "../reply-cards/reply-card";

/** Keep the grammar used by channels, including guarded dollars and the table cell classifier. */
export const documentGrammar: MarkdownPipeline = {
  // A conversation or file browser overrides this link with its own route/file resolver.
  components: {
    a: ({ node: _node, title, ...props }) => (
      <a {...props} data-tooltip={title} target="_blank" rel="noreferrer" />
    ),
  },
  remarkPlugins: REMARK_PLUGINS,
  rehypePlugins: REHYPE_PLUGINS,
  streamingRehypePlugins: STREAMING_REHYPE_PLUGINS,
  splitBlocks: true,
};

export const renderDocumentFence: MarkdownFence = (language, code, streaming) => {
  if (language === "a2ui") return <ReplyCardBlock source={code} streaming={streaming} />;
  // The first letters of "a2ui": what follows may be a card, so no code block stands there first.
  if (streaming && code === "" && "a2ui".startsWith(language)) return null;
  if (language === "math" && streaming) return <pre>{code}</pre>;
  return undefined;
};
