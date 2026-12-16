/**
 * reply-link.ts: how an href in a conversation's Markdown is sorted (resolveReplyLink) and what a
 * click on each kind does (replyLinkBehavior). The hrefs here are the shapes the renderer
 * actually hands the link adapter — micromark percent-encodes non-ASCII, and react-markdown
 * empties any scheme it does not trust — which md.test.ts pins through the real pipeline. A route
 * is whatever the live page table answers (lib/app-route.ts); the table here holds the shapes the
 * App's modules declare.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import type { MouseEvent } from "react";
import { NEW_TAB, replyLinkBehavior, resolveReplyLink } from "../src/lib/reply-link";
import { isAppRoute } from "../src/web-app/match-live-page";
import type { WebAppPage } from "../src/web-app/page-table";

const WS = "/home/user/workspaces/tmp-1";

const page = (path: string): WebAppPage => ({
  id: path,
  key: path,
  path,
  frame: "shell",
  nav: "none",
  admin: false,
  released: true,
  order: 0,
  Component: () => null,
});
/** Home's catch-all, conversations, company mode, an Agent's page and a workbench's pages. */
const PAGES = [
  "*",
  "/chat/:sessionId?",
  "/org/*",
  "/agents/:agentId",
  "/app/:projectId/:agentId/:workbenchId",
  "/app/:projectId/:agentId/:workbenchId/:tabKey",
].map(page);
const ROUTES = (pathname: string) => isAppRoute(PAGES, pathname);

describe("resolveReplyLink", () => {
  it("a relative href is a Workspace file", () => {
    expect(resolveReplyLink("pelican-bike.html", WS)).toEqual({
      kind: "file",
      path: "pelican-bike.html",
    });
    expect(resolveReplyLink("sub/dir/a.txt", WS)).toEqual({ kind: "file", path: "sub/dir/a.txt" });
  });

  it("keeps the lines a file link names, after the name or as an anchor", () => {
    const at = (from: number, to: number) => ({
      kind: "file",
      path: "src/a.ts",
      lines: { from, to },
    });
    expect(resolveReplyLink("src/a.ts:42", WS)).toEqual(at(42, 42));
    expect(resolveReplyLink("src/a.ts#L42", WS)).toEqual(at(42, 42));
    expect(resolveReplyLink("src/a.ts#L42-L50", WS)).toEqual(at(42, 50));
    expect(resolveReplyLink("src/a.ts#usage", WS)).toEqual({ kind: "file", path: "src/a.ts" });
  });

  it("a leading ./ and inner . segments drop", () => {
    expect(resolveReplyLink("./pelican-bike.html", WS)).toEqual({
      kind: "file",
      path: "pelican-bike.html",
    });
    expect(resolveReplyLink("./sub/./a.md", WS)).toEqual({ kind: "file", path: "sub/a.md" });
  });

  it("percent-encoding is decoded, so CJK and spaced names resolve to the name on disk", () => {
    expect(resolveReplyLink("%E9%B9%88%E9%B9%95.html", WS)).toEqual({
      kind: "file",
      path: "鹈鹕.html",
    });
    expect(resolveReplyLink("docs/%E6%8A%A5%E5%91%8A%20v2.md", WS)).toEqual({
      kind: "file",
      path: "docs/报告 v2.md",
    });
  });

  it("a query or hash is ignored for the lookup", () => {
    expect(resolveReplyLink("report.html?v=2#top", WS)).toEqual({
      kind: "file",
      path: "report.html",
    });
    expect(resolveReplyLink("report.html#section", WS)).toEqual({
      kind: "file",
      path: "report.html",
    });
    // Nothing left once the query is gone.
    expect(resolveReplyLink("?v=2", WS)).toEqual({ kind: "none" });
  });

  it("a .. that climbs out of the Workspace goes nowhere; one that stays inside pops", () => {
    expect(resolveReplyLink("../secret.txt", WS)).toEqual({ kind: "none" });
    expect(resolveReplyLink("a/../../b.txt", WS)).toEqual({ kind: "none" });
    expect(resolveReplyLink("%2E%2E/secret.txt", WS)).toEqual({ kind: "none" });
    expect(resolveReplyLink("a/../b.txt", WS)).toEqual({ kind: "file", path: "b.txt" });
  });

  it("an absolute path counts only inside the Session's Workspace", () => {
    expect(resolveReplyLink(`${WS}/out/pelican-bike.html`, WS)).toEqual({
      kind: "file",
      path: "out/pelican-bike.html",
    });
    expect(resolveReplyLink("/etc/hosts", WS)).toEqual({ kind: "none" });
    expect(resolveReplyLink(`${WS}-other/a.txt`, WS)).toEqual({ kind: "none" });
    expect(resolveReplyLink(WS, WS)).toEqual({ kind: "none" });
    // No Workspace known: an absolute path cannot be placed, a relative one still can.
    expect(resolveReplyLink(`${WS}/a.txt`, null)).toEqual({ kind: "none" });
    expect(resolveReplyLink("a.txt", null)).toEqual({ kind: "file", path: "a.txt" });
  });

  it("a Windows Workspace matches its paths with either separator", () => {
    const winWs = "C:\\Users\\me\\ws";
    expect(resolveReplyLink("sub%5Ca.txt", winWs)).toEqual({ kind: "file", path: "sub/a.txt" });
    expect(resolveReplyLink("./sub/a.txt", winWs)).toEqual({ kind: "file", path: "sub/a.txt" });
  });

  it("a scheme or a protocol-relative href is external", () => {
    for (const href of [
      "https://example.com/pelican-bike.html",
      "HTTP://EXAMPLE.COM",
      "mailto:someone@example.com",
      "//cdn.example.com/app.js",
    ]) {
      expect(resolveReplyLink(href, WS)).toEqual({ kind: "external" });
    }
  });

  it("#id is an in-page anchor, decoded; a bare # goes nowhere", () => {
    expect(resolveReplyLink("#user-content-fn-1", WS)).toEqual({
      kind: "anchor",
      id: "user-content-fn-1",
    });
    expect(resolveReplyLink("#%E7%BB%93%E8%AE%BA", WS)).toEqual({ kind: "anchor", id: "结论" });
    expect(resolveReplyLink("#", WS)).toEqual({ kind: "none" });
  });

  it("an empty href (the renderer's replacement for an untrusted scheme), ~ paths and bad escapes go nowhere", () => {
    expect(resolveReplyLink("", WS)).toEqual({ kind: "none" });
    expect(resolveReplyLink(undefined, WS)).toEqual({ kind: "none" });
    expect(resolveReplyLink("~/notes.md", WS)).toEqual({ kind: "none" });
    expect(resolveReplyLink("%E9%B9", WS)).toEqual({ kind: "none" });
  });

  it("a path a page of the table answers resolves as a route", () => {
    expect(
      resolveReplyLink("/chat/session-2026-11-19-09-52-07-48a86320", WS, null, ROUTES),
    ).toEqual({
      kind: "route",
      to: "/chat/session-2026-11-19-09-52-07-48a86320",
    });
    expect(resolveReplyLink("/chat/2556a209", WS, null, ROUTES)).toEqual({
      kind: "route",
      to: "/chat/2556a209",
    });
    expect(resolveReplyLink("/org", WS, null, ROUTES)).toEqual({ kind: "route", to: "/org" });
    expect(resolveReplyLink("/org/tickets", WS, null, ROUTES)).toEqual({
      kind: "route",
      to: "/org/tickets",
    });
    expect(resolveReplyLink("/org/tickets?state=open#top", WS, null, ROUTES)).toEqual({
      kind: "route",
      to: "/org/tickets?state=open#top",
    });
    // The conversations page answers its bare path too.
    expect(resolveReplyLink("/chat", WS, null, ROUTES)).toEqual({ kind: "route", to: "/chat" });
  });

  it("a workbench page link is a route, its query and hash kept", () => {
    const task = "/app/proj-1/agent-1/llamaboard/main?at=%2Ftasks%2Frun-7";
    expect(resolveReplyLink(task, WS, null, ROUTES)).toEqual({ kind: "route", to: task });
    expect(resolveReplyLink("/app/proj-1/agent-1/llamaboard#top", WS, null, ROUTES)).toEqual({
      kind: "route",
      to: "/app/proj-1/agent-1/llamaboard#top",
    });
    expect(
      resolveReplyLink(`http://localhost:17469${task}`, WS, "http://localhost:17469", ROUTES),
    ).toEqual({ kind: "route", to: task });
  });

  it("with no page table, no path is a route", () => {
    expect(resolveReplyLink("/chat/2556a209", WS)).toEqual({ kind: "none" });
    expect(resolveReplyLink("/app/proj-1/agent-1/llamaboard/main", WS)).toEqual({ kind: "none" });
  });

  it("a rooted path inside the Workspace is its file, even where a route shares its shape", () => {
    const ws = "/app/workspace";
    expect(resolveReplyLink("/app/workspace/out/report.html", ws, null, ROUTES)).toEqual({
      kind: "file",
      path: "out/report.html",
    });
  });

  it("an absolute URL on the page's own origin resolves as a route", () => {
    const origin = "http://localhost:17469";
    // The URL parser's normalization is what the origin comparison reads, so case, default
    // ports and protocol-relative spellings all land on the route; query and hash ride.
    expect(resolveReplyLink("http://localhost:17469/chat/2556a209", WS, origin, ROUTES)).toEqual({
      kind: "route",
      to: "/chat/2556a209",
    });
    expect(resolveReplyLink("HTTP://LOCALHOST:17469/chat/x?y=1#z", WS, origin, ROUTES)).toEqual({
      kind: "route",
      to: "/chat/x?y=1#z",
    });
    expect(resolveReplyLink("//localhost:17469/org/tickets", WS, origin, ROUTES)).toEqual({
      kind: "route",
      to: "/org/tickets",
    });
    expect(resolveReplyLink("http://localhost:17469/chat/../chat/x", WS, origin, ROUTES)).toEqual({
      kind: "route",
      to: "/chat/x",
    });
    expect(
      resolveReplyLink("HTTP://LOCALHOST/chat/x?y=1#z", WS, "http://localhost", ROUTES),
    ).toEqual({
      kind: "route",
      to: "/chat/x?y=1#z",
    });
    expect(resolveReplyLink("http://localhost:80/chat/x", WS, "http://localhost", ROUTES)).toEqual({
      kind: "route",
      to: "/chat/x",
    });
  });

  it("an absolute URL on another origin — another deployment's port included — stays external", () => {
    const origin = "http://localhost:17469";
    // Same host, another port: another deployment on this machine is not this app.
    expect(resolveReplyLink("http://localhost:9200/chat/2556a209", WS, origin, ROUTES)).toEqual({
      kind: "external",
    });
    expect(resolveReplyLink("http://localhost:9200/org/tickets", WS, origin, ROUTES)).toEqual({
      kind: "external",
    });
    // A different spelling of the same machine is a different origin, not this app.
    expect(resolveReplyLink("http://127.0.0.1:17469/chat/2556a209", WS, origin, ROUTES)).toEqual({
      kind: "external",
    });
    // Another scheme, or no page origin known: a URL carrying its own host is never claimed.
    expect(resolveReplyLink("https://localhost:17469/chat/2556a209", WS, origin, ROUTES)).toEqual({
      kind: "external",
    });
    expect(resolveReplyLink("http://localhost:17469/chat/2556a209", WS, null, ROUTES)).toEqual({
      kind: "external",
    });
    // On its own origin, a URL that is not a route path is still just another page.
    expect(resolveReplyLink("http://localhost:17469/file.md", WS, origin, ROUTES)).toEqual({
      kind: "external",
    });
  });

  it("an href on another host stays external, however much it resembles a local route", () => {
    for (const href of [
      "https://evil.com/chat/session-2026-11-19-09-52-07-48a86320",
      "//evil.com/chat/x",
      "http://localhost.evil.com/chat/x",
      "http://127.0.0.1.evil.com/chat/x",
      "http://localhost@evil.com/chat/x",
      "http://localhost:80@evil.com/chat/x",
      "http://localhost./chat/x",
      "https://example.com/org/tickets",
    ]) {
      expect(resolveReplyLink(href, WS, null, ROUTES)).toEqual({ kind: "external" });
    }
  });

  it("a path only home's catch-all answers is no route and goes on to the file sorting", () => {
    // The URL parser normalizes these first; what is left matches no page but `*`.
    expect(resolveReplyLink("/chat/x/y", WS, null, ROUTES)).toEqual({ kind: "none" });
    expect(resolveReplyLink("/chat/x/../..", WS, null, ROUTES)).toEqual({ kind: "none" });
    expect(resolveReplyLink("/etc/hosts", WS, null, ROUTES)).toEqual({ kind: "none" });
    expect(resolveReplyLink("/app/proj-1", WS, null, ROUTES)).toEqual({ kind: "none" });
    expect(resolveReplyLink("http://localhost/chat/x/../../etc", WS, null, ROUTES)).toEqual({
      kind: "external",
    });
    expect(resolveReplyLink("http://localhost/file.md", WS, "http://localhost", ROUTES)).toEqual({
      kind: "external",
    });
    expect(resolveReplyLink(`${WS}/out/pelican-bike.html`, WS, null, ROUTES)).toEqual({
      kind: "file",
      path: "out/pelican-bike.html",
    });
  });
});

/** A click event carrying just what the handlers read. */
function click(currentTarget: unknown = { parentElement: null }) {
  return {
    preventDefault: vi.fn(),
    currentTarget,
  } as unknown as MouseEvent<HTMLAnchorElement> & { preventDefault: ReturnType<typeof vi.fn> };
}

describe("replyLinkBehavior", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("a Workspace file opens in the Files panel instead of a new tab", () => {
    const openFile = vi.fn();
    const behavior = replyLinkBehavior("./pelican-bike.html", {
      workspace: WS,
      openFile,
      openRoute: vi.fn(),
    });
    expect(behavior.target).toBeUndefined();
    expect(behavior.rel).toBeUndefined();
    const event = click();
    behavior.onClick!(event);
    expect(event.preventDefault).toHaveBeenCalledOnce();
    expect(openFile).toHaveBeenCalledExactlyOnceWith("pelican-bike.html", undefined);
  });

  it("a file that may not exist still opens the panel on its path", () => {
    // No existence check on the way: the panel's own state reports a missing file.
    const openFile = vi.fn();
    replyLinkBehavior("missing/nowhere.html", { workspace: WS, openFile, openRoute: vi.fn() })
      .onClick!(click());
    expect(openFile).toHaveBeenCalledExactlyOnceWith("missing/nowhere.html", undefined);
  });

  it("an external link keeps the new tab and no click handler", () => {
    const openFile = vi.fn();
    const behavior = replyLinkBehavior("https://example.com", {
      workspace: WS,
      openFile,
      openRoute: vi.fn(),
    });
    expect(behavior).toBe(NEW_TAB);
    expect(behavior.onClick).toBeUndefined();
  });

  it("an href with nowhere to go neither navigates nor opens anything", () => {
    const openFile = vi.fn();
    const openRoute = vi.fn();
    for (const href of ["../secret.txt", "/etc/hosts", ""]) {
      const behavior = replyLinkBehavior(href, {
        workspace: WS,
        isRoute: ROUTES,
        openFile,
        openRoute,
      });
      expect(behavior.target).toBeUndefined();
      const event = click();
      behavior.onClick!(event);
      expect(event.preventDefault).toHaveBeenCalledOnce();
    }
    expect(openFile).not.toHaveBeenCalled();
    expect(openRoute).not.toHaveBeenCalled();
  });

  it("an anchor scrolls to the nearest element with that id, without navigating", () => {
    vi.stubGlobal("CSS", { escape: (value: string) => value });
    const openFile = vi.fn();
    // Two replies in one transcript, each with its own footnote 1: the one in the clicked
    // link's reply is the target, not the first in the document.
    const inReply = { scrollIntoView: vi.fn() };
    const elsewhere = { scrollIntoView: vi.fn() };
    const transcript = {
      parentElement: null,
      querySelector: (selector: string) => (selector === "#user-content-fn-1" ? elsewhere : null),
    };
    const reply = {
      parentElement: transcript,
      querySelector: (selector: string) => (selector === "#user-content-fn-1" ? inReply : null),
    };
    const paragraph = { parentElement: reply, querySelector: () => null };
    const behavior = replyLinkBehavior("#user-content-fn-1", {
      workspace: WS,
      openFile,
      openRoute: vi.fn(),
    });
    expect(behavior.target).toBeUndefined();
    const event = click({ parentElement: paragraph });
    behavior.onClick!(event);
    expect(event.preventDefault).toHaveBeenCalledOnce();
    expect(inReply.scrollIntoView).toHaveBeenCalledOnce();
    expect(elsewhere.scrollIntoView).not.toHaveBeenCalled();
    expect(openFile).not.toHaveBeenCalled();
  });

  it("an internal route navigates in-place instead of being blocked", () => {
    const openFile = vi.fn();
    const openRoute = vi.fn();
    const behavior = replyLinkBehavior("/chat/session-2026-11-19-09-52-07-48a86320", {
      workspace: WS,
      isRoute: ROUTES,
      openFile,
      openRoute,
    });
    expect(behavior.target).toBeUndefined();
    const event = click();
    behavior.onClick!(event);
    expect(event.preventDefault).toHaveBeenCalledOnce();
    expect(openRoute).toHaveBeenCalledExactlyOnceWith("/chat/session-2026-11-19-09-52-07-48a86320");
    expect(openFile).not.toHaveBeenCalled();
  });

  it("a workbench page link navigates in place to its route, query kept", () => {
    const openFile = vi.fn();
    const openRoute = vi.fn();
    const task = "/app/proj-1/agent-1/llamaboard/main?at=%2Ftasks%2Frun-7";
    const behavior = replyLinkBehavior(task, {
      workspace: WS,
      isRoute: ROUTES,
      openFile,
      openRoute,
    });
    expect(behavior.target).toBeUndefined();
    const event = click();
    behavior.onClick!(event);
    expect(event.preventDefault).toHaveBeenCalledOnce();
    expect(openRoute).toHaveBeenCalledExactlyOnceWith(task);
    expect(openFile).not.toHaveBeenCalled();
  });

  it("a route on the page's own origin navigates in-place on a plain click and is the browser's on a modified one", () => {
    const openRoute = vi.fn();
    const href = "http://localhost:17469/chat/2556a209";
    const behavior = replyLinkBehavior(href, {
      workspace: WS,
      origin: "http://localhost:17469",
      isRoute: ROUTES,
      openFile: vi.fn(),
      openRoute,
    });
    // Plain: in place, on the path the URL parser normalized out of the href.
    const plain = click();
    behavior.onClick!(plain);
    expect(plain.preventDefault).toHaveBeenCalledOnce();
    expect(openRoute).toHaveBeenCalledExactlyOnceWith("/chat/2556a209");
    // Ctrl (or any modifier): the browser's own gesture — new tab, nothing prevented.
    const modified = Object.assign(click(), { ctrlKey: true });
    behavior.onClick!(modified);
    expect(modified.preventDefault).not.toHaveBeenCalled();
    expect(openRoute).toHaveBeenCalledOnce();
  });

  it("a route on another deployment's origin keeps the browser's own new tab", () => {
    const openRoute = vi.fn();
    const behavior = replyLinkBehavior("http://localhost:9200/chat/2556a209", {
      workspace: WS,
      origin: "http://localhost:17469",
      isRoute: ROUTES,
      openFile: vi.fn(),
      openRoute,
    });
    expect(behavior).toBe(NEW_TAB);
    expect(behavior.onClick).toBeUndefined();
    expect(openRoute).not.toHaveBeenCalled();
  });

  it("a plain click on a web link goes where the conversation opens it, and no new tab opens", () => {
    const openWeb = vi.fn(() => true);
    const behavior = replyLinkBehavior("https://example.com/docs?q=1", {
      workspace: WS,
      openRoute: vi.fn(),
      openWeb,
    });
    // The new tab stays on the element for every click the conversation does not take.
    expect(behavior.target).toBe("_blank");
    const event = click();
    behavior.onClick!(event);
    expect(openWeb).toHaveBeenCalledExactlyOnceWith("https://example.com/docs?q=1");
    expect(event.preventDefault).toHaveBeenCalledOnce();
  });

  it("a web link the conversation declines keeps its new tab", () => {
    const behavior = replyLinkBehavior("https://example.com", {
      workspace: WS,
      openRoute: vi.fn(),
      openWeb: () => false,
    });
    const event = click();
    behavior.onClick!(event);
    expect(event.preventDefault).not.toHaveBeenCalled();
  });

  it("a modified or middle click on a web link is the browser's own, never offered", () => {
    const openWeb = vi.fn(() => true);
    const behavior = replyLinkBehavior("https://example.com", {
      workspace: WS,
      openRoute: vi.fn(),
      openWeb,
    });
    for (const modifier of [
      { ctrlKey: true },
      { metaKey: true },
      { shiftKey: true },
      { button: 1 },
    ]) {
      const event = Object.assign(click(), modifier) as ReturnType<typeof click>;
      behavior.onClick!(event);
      expect(event.preventDefault).not.toHaveBeenCalled();
    }
    expect(openWeb).not.toHaveBeenCalled();
  });

  it("a mail link or a protocol-relative one is never offered as a web link", () => {
    const openWeb = vi.fn(() => true);
    for (const href of ["mailto:someone@example.com", "//example.com/page"]) {
      const behavior = replyLinkBehavior(href, { workspace: WS, openRoute: vi.fn(), openWeb });
      expect(behavior).toBe(NEW_TAB);
    }
    expect(openWeb).not.toHaveBeenCalled();
  });
});
