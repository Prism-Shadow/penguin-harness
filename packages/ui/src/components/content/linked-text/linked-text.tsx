/**
 * Plain text with its web addresses as links: a tool's output, a notice line, the person's own
 * message. The addresses are found by the rule a reply's bare URLs follow
 * (markdown/bare-url-scan.ts), so one ends in the same place in both; only `http(s)://` and
 * `www.` addresses count, never a path or an email.
 *
 * The rest of the text is left exactly as it is — no other markup, no change of ink — and each
 * address is an `<a>` in the theme's inline-link look, its text as written and its href what the
 * rule makes of it (`www.…` opens as `http://www.…`). What a link does is the nearest link
 * resolver's (`ProseLinksProvider`), the one a reply's Markdown links read: inside a conversation
 * the app's own handling, elsewhere a new tab. So this package draws the anchors and the app,
 * not this component, decides where a click goes.
 *
 * A caller that marks something else in the text (the app's Session ids in a message) passes
 * `plain`, which draws each run between the addresses; the addresses are found first, so a
 * mark never cuts a URL in two.
 *
 * The scan runs once per text and is memoized on it, so a long settled output costs one pass, and
 * text with no address renders as the bare string it was.
 */
import { Fragment, useMemo } from "react";
import type { ReactNode } from "react";
import { findBareWebUrls } from "../../../markdown/bare-url-scan.js";
import { INLINE_LINK_CLASS } from "../../actions/link/link";
import { useProseLinkResolver } from "../prose/prose-links";

export interface LinkedTextProps {
  text: string;
  /** Draws a run of text between the addresses; absent, the run is the bare string. Keep it
   * stable (a module-level function), as the rendering is memoized on it. */
  plain?: (run: string) => ReactNode;
}

export function LinkedText({ text, plain }: LinkedTextProps): ReactNode {
  const urls = useMemo(() => findBareWebUrls(text), [text]);
  const resolve = useProseLinkResolver();
  return useMemo(() => {
    if (urls.length === 0) return plain === undefined ? text : plain(text);
    const parts: ReactNode[] = [];
    const push = (from: number, to: number) => {
      const run = text.slice(from, to);
      parts.push(plain === undefined ? run : <Fragment key={`t${from}`}>{plain(run)}</Fragment>);
    };
    let last = 0;
    for (const url of urls) {
      if (url.start > last) push(last, url.start);
      parts.push(
        <a key={url.start} href={url.href} className={INLINE_LINK_CLASS} {...resolve(url.href)}>
          {text.slice(url.start, url.end)}
        </a>,
      );
      last = url.end;
    }
    if (last < text.length) push(last, text.length);
    return parts;
  }, [text, urls, resolve, plain]);
}
