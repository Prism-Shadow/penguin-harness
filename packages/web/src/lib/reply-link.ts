/**
 * Where a link in a conversation's Markdown goes.
 *
 * A model links the files it wrote the way a README would — `[pelican-bike.html](pelican-bike.html)`,
 * relative to the Workspace it works in. The browser resolves that href against the SPA's own
 * route instead (`/chat/pelican-bike.html`, a page that does not exist), so opening it in a new
 * tab boots a second copy of the App on nothing, and inside the desktop shell every click used to
 * open another app window. Inside a conversation an href is therefore sorted before it renders:
 *
 * - `route` — the App's own routes: a root-relative href, or a URL whose origin is exactly the
 *   page's (`location.origin`), whose path a page of the live page table answers
 *   (lib/app-route.ts) — `/chat/<sessionId>`, `/org…`, a workbench's
 *   `/app/<project>/<agent>/<workbench>/<tab>?at=…`, any page a plugin contributes. Clicking
 *   navigates through the App's Router instead of reloading it, query and hash kept. A rooted
 *   href inside the Session's Workspace is that file first, whatever route shares its shape.
 * - `external` — every other href that names a scheme (`https:`, `mailto:`, …) or carries its
 *   own host (`//host`, `http://…`), whatever the host: another site, or another deployment on
 *   this machine (a different port on the same localhost). It opens in a new tab, as every
 *   chat link always has — unless, for a plain click on an absolute http(s) address, the
 *   conversation's `openWeb` takes it (the desktop's built-in browser, through the link actions
 *   other modules contribute).
 * - `anchor` — `#id`: a place inside the rendered Markdown (GFM footnotes are the anchors the
 *   renderer emits), never a navigation of the App.
 * - `file` — anything else that resolves to a Workspace-relative path. The href is
 *   percent-decoded first (the renderer encodes non-ASCII, so a CJK file name arrives as
 *   `%E4%B8%AD…`), its query and hash are dropped, and it is then normalized exactly as file
 *   mentions in a reply are (`toWorkspaceRelative`): `./` and empty segments drop, an inner `..`
 *   pops, and an absolute path counts only when it lies inside the Session's Workspace.
 * - `none` — the rest: a `..` that climbs out of the Workspace, an absolute path outside it, a
 *   `~` path, and an href the renderer emptied (react-markdown replaces every scheme it does not
 *   trust with "", `file:` URLs and Windows drive-letter paths included). Nothing in the App
 *   can open it, so it does not navigate at all.
 *
 * Existence is deliberately not checked: a link to a file that is not there still opens the
 * Files panel on that path, and the panel's own state says the file is missing.
 */
import type { MouseEvent } from "react";
import type { AppRouteTest } from "./app-route";
import { toWorkspaceRelative } from "./file-path";
import { menuLinkHref } from "./selection-menu";
import { isPlainClick } from "./shortcuts/plain-click";

export type ReplyLink =
  | { kind: "external" }
  | { kind: "anchor"; id: string }
  | { kind: "file"; path: string }
  | { kind: "route"; to: string }
  | { kind: "none" };

/**
 * The internal SPA route an href holds, when it holds one: a rooted path, or a URL whose origin
 * is the page's own, whose pathname `isRoute` (the live page table) answers. WHATWG-parsed
 * throughout, so the decision runs on the parsed URL, not the raw string: a path that normalizes
 * into a route (`/chat/../chat/x`) is one, a path that normalizes out of every page
 * (`/chat/x/../../etc`) is not, and anything that is neither rooted nor carries a scheme is a
 * Workspace file candidate and skips this entirely. A URL that carries its own host counts only
 * when its origin equals the page's `origin` — same scheme, host and port — so another
 * deployment on this machine, another port on the same localhost, stays external; when no page
 * origin is known, no host-bearing URL counts, and with no page table nothing counts at all.
 */
function internalRoute(
  href: string,
  absolute: URL | null,
  origin: string | null,
  isRoute: AppRouteTest | null,
): string | null {
  if (isRoute === null) return null;
  // A root-relative href is the page's own by definition — the parser resolves it against the
  // page. `//host/…` is protocol-relative and carries a host after all; anything else without
  // a scheme (a bare relative href) is a Workspace file candidate.
  const rootRelative = href.startsWith("/") && !href.startsWith("//");
  if (!rootRelative && absolute === null && !href.startsWith("//")) return null;
  let url: URL;
  try {
    url = absolute ?? new URL(href, origin ?? "http://localhost/");
  } catch {
    return null;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return null;
  if (!rootRelative && (origin === null || url.origin !== origin)) return null;
  return isRoute(url.pathname) ? `${url.pathname}${url.search}${url.hash}` : null;
}

const EXTERNAL: ReplyLink = { kind: "external" };
const NONE: ReplyLink = { kind: "none" };

function decode(text: string): string | null {
  try {
    return decodeURIComponent(text);
  } catch {
    return null;
  }
}

/** The href without its query or hash — where a Workspace file's own name ends. */
function stripQueryHash(href: string): string {
  const query = href.indexOf("?");
  const hash = href.indexOf("#");
  const cut = query === -1 ? hash : hash === -1 ? query : Math.min(query, hash);
  return cut === -1 ? href : href.slice(0, cut);
}

/** The Workspace file an href names once decoded and stripped of its query and hash, or `none`. */
function workspaceFile(href: string, workspace: string | null): ReplyLink {
  const decoded = decode(stripQueryHash(href));
  if (decoded === null) return NONE;
  const path = toWorkspaceRelative(decoded, workspace);
  return path === null ? NONE : { kind: "file", path };
}

/**
 * Sorts one href from a conversation's Markdown; `workspace` is the Session's absolute Workspace
 * path, `origin` the page's `location.origin`, which a URL carrying its own host must match
 * exactly to count as a route, and `isRoute` the live page table's route test (lib/app-route.ts),
 * absent where no page table is mounted and no path counts as a route (see {@link internalRoute}).
 */
export function resolveReplyLink(
  href: string | undefined,
  workspace: string | null,
  origin?: string | null,
  isRoute?: AppRouteTest | null,
): ReplyLink {
  if (href === undefined || href === "") return NONE;
  if (href.startsWith("#")) {
    const id = decode(href.slice(1));
    return id === null || id === "" ? NONE : { kind: "anchor", id };
  }
  // The parser's own scheme test: a URL carries a scheme exactly when it parses without a base.
  let absolute: URL | null = null;
  try {
    absolute = new URL(href);
  } catch {
    // Relative — rooted, protocol-relative or bare.
  }
  // A rooted path inside the Workspace is the file a model reported, even where a route shares
  // its shape (a Workspace under `/app` against the workbench pages): file links open as before.
  if (href.startsWith("/") && !href.startsWith("//")) {
    const file = workspaceFile(href, workspace);
    if (file.kind === "file") return file;
  }
  const route = internalRoute(href, absolute, origin ?? null, isRoute ?? null);
  if (route !== null) return { kind: "route", to: route };
  if (href.startsWith("//") || absolute !== null) return EXTERNAL;
  return workspaceFile(href, workspace);
}

/** What a conversation hands the Markdown it renders, so a link to a Workspace file opens in place. */
export interface WorkspaceLinks {
  /** The Session's absolute Workspace path, which an absolute href must lie inside. */
  workspace: string | null;
  /**
   * The page's `location.origin`. A URL carrying its own host counts as a route only on exactly
   * this origin — another deployment on this machine stays external — and when absent, no
   * host-bearing URL is claimed as a route at all.
   */
  origin?: string | null;
  /**
   * Whether a path is one of the App's routes — the live page table's test (lib/app-route.ts).
   * Absent or null where no page table is mounted: no path is then claimed as a route.
   */
  isRoute?: AppRouteTest | null;
  /** Opens a Workspace-relative path in the conversation's Files panel; absent when the surface has no Files panel, and a file link then keeps a new tab. */
  openFile?: (path: string) => void;
  /** Navigates to an internal SPA route (any path `isRoute` answers, query and hash kept) through the app's Router. */
  openRoute: (to: string) => void;
  /**
   * Offered a plain click on a web link (an absolute http(s) address, normalized): true when it
   * opened the link its own way, and the new tab is then not opened. Absent, or answering false,
   * the link keeps its new tab — and so does every modified or middle click.
   */
  openWeb?: (href: string) => boolean;
}

/** The attributes a rendered link adds on top of its own. */
export interface LinkBehavior {
  target?: "_blank";
  rel?: "noreferrer";
  onClick?: (event: MouseEvent<HTMLAnchorElement>) => void;
}

/**
 * A new tab with no handle back to this window (`noreferrer` implies `noopener`): an external link
 * inside a conversation — the same attributes the shared UI package gives every Markdown link
 * outside one (`PROSE_NEW_TAB`).
 */
export const NEW_TAB: LinkBehavior = { target: "_blank", rel: "noreferrer" };

const preventNavigation = (event: MouseEvent<HTMLAnchorElement>): void => event.preventDefault();

/**
 * Scrolls to the element an in-page link names, searching outward from the link: every reply
 * numbers its footnotes from 1, so one transcript can hold several `user-content-fn-1`, and the
 * one meant is the one nearest the link that was clicked.
 */
function scrollToAnchor(from: Element, id: string): void {
  for (let scope = from.parentElement; scope !== null; scope = scope.parentElement) {
    const target = scope.querySelector(`#${CSS.escape(id)}`);
    if (target !== null) {
      target.scrollIntoView({ block: "center" });
      return;
    }
  }
}

/**
 * A web link the conversation may open its own way: the new tab stays on the element, so a
 * modified or middle click (and a click `openWeb` declines) still opens one.
 */
function webLinkBehavior(url: string, openWeb: (href: string) => boolean): LinkBehavior {
  return {
    ...NEW_TAB,
    onClick: (event) => {
      if (isPlainClick(event) && openWeb(url)) event.preventDefault();
    },
  };
}

/**
 * How a link behaves inside a conversation. Only an external link opens a new tab — or, for a
 * plain click on a web address, wherever `openWeb` opens it; a Workspace file opens in the Files
 * panel, an anchor scrolls within the page, and an href with nowhere to go stays put. Each of the
 * last three prevents the default for every click, modifier keys included — the href they would
 * follow is a route of the App, never a page.
 */
type ReplyLinkObserver = (href: string | undefined, behavior: LinkBehavior) => void;
let replyLinkObserver: ReplyLinkObserver | undefined;

const RESETS_KEY = Symbol.for("penguin.web.testResets");

/** Test seam to observe the behavior computed for each rendered link without `vi.mock()`. Pass `undefined` to reset. */
export function setReplyLinkObserver(observer: ReplyLinkObserver | undefined): void {
  replyLinkObserver = observer;
  if (observer !== undefined) {
    const g = globalThis as Record<symbol, Set<() => void> | undefined>;
    (g[RESETS_KEY] ??= new Set()).add(() => {
      replyLinkObserver = undefined;
    });
  }
}

export function replyLinkBehavior(href: string | undefined, links: WorkspaceLinks): LinkBehavior {
  const link = resolveReplyLink(href, links.workspace, links.origin ?? null, links.isRoute ?? null);
  let behavior: LinkBehavior;
  switch (link.kind) {
    case "external": {
      const { openWeb } = links;
      const url = openWeb === undefined ? null : menuLinkHref(href ?? null);
      behavior = openWeb === undefined || url === null ? NEW_TAB : webLinkBehavior(url, openWeb);
      break;
    }
    case "file":
      behavior = links.openFile
        ? {
            onClick: (event) => {
              event.preventDefault();
              links.openFile!(link.path);
            },
          }
        : NEW_TAB;
      break;
    case "route":
      behavior = {
        onClick: (event) => {
          if (!isPlainClick(event)) return;
          event.preventDefault();
          links.openRoute(link.to);
        },
      };
      break;
    case "anchor":
      behavior = {
        onClick: (event) => {
          event.preventDefault();
          scrollToAnchor(event.currentTarget, link.id);
        },
      };
      break;
    case "none":
      behavior = { onClick: preventNavigation };
      break;
  }
  replyLinkObserver?.(href, behavior);
  return behavior;
}
