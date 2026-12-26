/**
 * A reply's Markdown through the app's own plugins alone (src/lib/markdown/markdown-plugins.ts), so a
 * test reads what the plugins made, without the elements the kit's `Markdown` draws around it.
 */
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ReactMarkdown from "react-markdown";
import { documentGrammar } from "../../src/lib/document-grammar";

type Plugins = NonNullable<typeof documentGrammar.rehypePlugins>;

export function replyMarkup(
  text: string,
  { streaming = false, plugins = [] }: { streaming?: boolean; plugins?: Plugins } = {},
): string {
  const stage = streaming ? documentGrammar.streamingRehypePlugins : documentGrammar.rehypePlugins;
  return renderToStaticMarkup(
    createElement(
      ReactMarkdown,
      {
        remarkPlugins: documentGrammar.remarkPlugins,
        rehypePlugins: [...(stage ?? []), ...plugins],
        components: documentGrammar.components,
      },
      text,
    ),
  );
}
