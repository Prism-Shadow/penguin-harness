/**
 * Plain text with its web addresses as links: a tool's output, a notice line. The addresses are
 * found by the rule a reply's bare URLs follow (markdown/bare-url-scan.ts), so one ends in the
 * same place in both; only `http(s)://` and `www.` addresses count, never a path or an email.
 *
 * The rest of the text is left exactly as it is — no other markup, no change of ink — and each
 * address is an `<a>` in the theme's inline-link look, its text as written and its href what the
 * rule makes of it (`www.…` opens as `http://www.…`). What a link does is the nearest link
 * resolver's (`ProseLinksProvider`), the one a reply's Markdown links read: inside a conversation
 * the app's own handling, elsewhere a new tab. So this package draws the anchors and the app,
 * not this component, decides where a click goes.
 *
 * The scan runs once per text and is memoized on it, so a long settled output costs one pass, and
 * text with no address renders as the bare string it was.
 */
import { useMemo } from "react";
import type { ReactNode } from "react";
import { findBareWebUrls } from "../../../markdown/bare-url-scan.js";
import { INLINE_LINK_CLASS } from "../../actions/link/link";
import { useProseLinkResolver } from "../prose/prose-links";

export function LinkedText({ text }: { text: string }): ReactNode {
  const urls = useMemo(() => findBareWebUrls(text), [text]);
  const resolve = useProseLinkResolver();
  return useMemo(() => {
    if (urls.length === 0) return text;
    const parts: ReactNode[] = [];
    let last = 0;
    for (const url of urls) {
      if (url.start > last) parts.push(text.slice(last, url.start));
      parts.push(
        <a key={url.start} href={url.href} className={INLINE_LINK_CLASS} {...resolve(url.href)}>
          {text.slice(url.start, url.end)}
        </a>,
      );
      last = url.end;
    }
    if (last < text.length) parts.push(text.slice(last));
    return parts;
  }, [text, urls, resolve]);
}
