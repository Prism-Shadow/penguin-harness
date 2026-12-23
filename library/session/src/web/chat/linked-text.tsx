/**
 * Plain text with its web addresses as links: a tool's output, the expanded body of the
 * background-done and harness-injected cards, a notice line, the person's own message.
 *
 * Only `http(s)://` and `www.` addresses count, never a path or an email. An address is ASCII URL
 * characters only, so it ends where Chinese text or full-width punctuation begins, and a
 * sentence's trailing punctuation (`.`, `,`, `)` it did not open, …) stays outside it.
 *
 * The rest of the text is left exactly as it is, and each address is an `<a>` in the kit's inline
 * link look, its text as written and its href what the rule makes of it (`www.…` opens as
 * `http://www.…`). What a click does is the nearest `PlainLinksProvider`'s (the conversation's,
 * set beside its `WorkspaceLinksProvider` with the same inputs, so a plain-text link and a reply's
 * Markdown link behave alike): the built-in browser or the "Open links in" setting on a plain
 * click, the system browser on Ctrl/⌘/middle click, an App route in place; elsewhere a new tab.
 *
 * `plain` draws each run between the addresses (the Session ids in a message); the addresses are
 * found first, so a mark never cuts a URL in two. The scan is memoized on the text, and text with
 * no address renders as the bare string it was.
 */
import { createContext, Fragment, useContext, useMemo, type ReactNode } from "react";
import { linkVariants } from "@prismshadow/penguin-kit";
import { replyLinkBehavior, useAppRouteTest } from "@prismshadow/penguin-web/internal";

type LinkResolver = (href: string) => ReturnType<typeof replyLinkBehavior>;

const NEW_TAB: ReturnType<typeof replyLinkBehavior> = { target: "_blank", rel: "noreferrer" };
const NEW_TAB_RESOLVER: LinkResolver = () => NEW_TAB;
const PlainLinksContext = createContext<LinkResolver>(NEW_TAB_RESOLVER);

/** The page's origin in a browser; absent elsewhere (tests), where no host-bearing URL is claimed. */
const pageOrigin: string | null = typeof location === "undefined" ? null : location.origin;

/**
 * Hands the plain-text links below the conversation's link handling: the inputs
 * `WorkspaceLinksProvider` takes, sorted by the same rule (lib/reply-link.ts). Memoized on them,
 * as every link below re-renders when it changes.
 */
export function PlainLinksProvider({
  workspace,
  onOpenFile,
  onOpenWeb,
  navigate,
  children,
}: {
  workspace: string | null;
  onOpenFile: ((path: string) => void) | undefined;
  onOpenWeb?: (href: string) => boolean;
  navigate: (to: string) => void;
  children: ReactNode;
}) {
  const isRoute = useAppRouteTest();
  const resolve = useMemo<LinkResolver>(
    () => (href) =>
      replyLinkBehavior(href, {
        workspace,
        origin: pageOrigin,
        isRoute,
        openFile: onOpenFile,
        openRoute: navigate,
        ...(onOpenWeb === undefined ? {} : { openWeb: onOpenWeb }),
      }),
    [workspace, onOpenFile, onOpenWeb, navigate, isRoute],
  );
  return <PlainLinksContext.Provider value={resolve}>{children}</PlainLinksContext.Provider>;
}

export interface PlainWebUrl {
  start: number;
  end: number;
  href: string;
}

const MAY_HOLD_URL = /https?:\/\/|www\./i;
/** An address's start, preceded by anything but an ASCII letter, digit, `@` or `.` (so an email's `www.` part stays text), then ASCII URL characters. */
const URL_RUN = /(?<![A-Za-z0-9@.])(?:https?:\/\/|www\.)[!#-;=?-[\]_a-z~]+/gi;
const TRAILING = /[.,:;!?'"*_~]$/;

function trimEnd(url: string): string {
  let out = url;
  for (;;) {
    if (TRAILING.test(out)) {
      out = out.slice(0, -1);
      continue;
    }
    const last = out.at(-1);
    const pair = last === ")" ? "(" : last === "]" ? "[" : null;
    if (pair !== null && out.split(pair).length < out.split(last!).length) {
      out = out.slice(0, -1);
      continue;
    }
    return out;
  }
}

/** The web addresses in `text`, in order. */
export function findPlainWebUrls(text: string): PlainWebUrl[] {
  if (!MAY_HOLD_URL.test(text)) return [];
  const out: PlainWebUrl[] = [];
  for (const match of text.matchAll(URL_RUN)) {
    const raw = trimEnd(match[0]);
    // A bare scheme or `www.` with nothing after it is not an address.
    if (
      /^(?:https?:\/\/|www\.)$/i.test(raw) ||
      !/[A-Za-z0-9]\.?[A-Za-z0-9]/.test(raw.replace(/^(?:https?:\/\/|www\.)/i, ""))
    )
      continue;
    const start = match.index;
    out.push({ start, end: start + raw.length, href: /^www\./i.test(raw) ? `http://${raw}` : raw });
  }
  return out;
}

const LINK_CLASS = linkVariants({ variant: "inline" });

export function LinkedText({
  text,
  plain,
}: {
  text: string;
  plain?: (run: string) => ReactNode;
}): ReactNode {
  const urls = useMemo(() => findPlainWebUrls(text), [text]);
  const resolve = useContext(PlainLinksContext);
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
        <a key={url.start} href={url.href} className={LINK_CLASS} {...resolve(url.href)}>
          {text.slice(url.start, url.end)}
        </a>,
      );
      last = url.end;
    }
    if (last < text.length) push(last, text.length);
    return parts;
  }, [text, urls, resolve, plain]);
}
