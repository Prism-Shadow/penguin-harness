/**
 * Web addresses in the transcript's plain text — a tool call's output (ToolCallCard, through
 * StreamText's plain format) and a notice line (MessageBubble's `notice`) — rendered as links.
 *
 * - Given a settled tool output with URLs in it, each URL is an anchor holding the URL as written,
 *   and every other character of the output stays text, `<pre>` and all.
 * - Given the same output still streaming, it is plain text: no anchor under the reveal.
 * - Given a link resolver above (the conversation's), each anchor takes what it decides; with
 *   none, a new tab.
 * - Given a notice whose cause carries a URL, the URL is a link and the rest of the line is text.
 * - Given output or a notice with no web address, it renders exactly as before.
 * - Given a caller that marks the other runs of the text (LinkedText's `plain`), it is handed the
 *   runs between the addresses, never an address, and the whole text when it holds none.
 */
import { createElement } from "react";
import type { ReactElement } from "react";
import { describe, expect, it } from "vitest";
import { MessageBubble } from "../src/components/chat/message-bubble/message-bubble";
import { LinkedText } from "../src/components/content/linked-text/linked-text";
import { ToolCallCard } from "../src/components/chat/tool-call-card/tool-call-card";
import { ProseLinksProvider } from "../src/components/content/prose/prose";
import type { ProseLinkResolver } from "../src/components/content/prose/prose";
import { DisclosureControlContext } from "../src/components/layout/disclosure-row/disclosure-control";
import { renderStatic } from "../src/testing";

const OUTPUT =
  "Local:   http://localhost:5173/\n" +
  "Docs:    https://vite.dev/guide/（中文）\n" +
  "Mirror:  www.example.com/pkg.\n" +
  "ready in 312 ms";

/** The card expanded, as the reader opened it. */
function openCard(output: string, outputStreaming = false, around?: ProseLinkResolver): string {
  const card: ReactElement = createElement(
    DisclosureControlContext.Provider,
    { value: { open: true, requested: true, toggle() {} } },
    createElement(ToolCallCard, {
      state: outputStreaming ? "running" : "done",
      name: "Run command",
      output,
      outputStreaming,
    }),
  );
  return renderStatic(
    around === undefined
      ? card
      : createElement(ProseLinksProvider, { resolve: around, children: card }),
  );
}

/** Every anchor as `[href, its text]`. */
const links = (html: string) =>
  [...html.matchAll(/<a\b[^>]*href="([^"]*)"[^>]*>([^<]*)<\/a>/g)].map((m) => [m[1], m[2]]);
/** The `<pre>` host's content with the anchors' tags taken out: what the output reads as. */
const preText = (html: string) =>
  /<pre class="ui-stream[^>]*>([\s\S]*?)<\/pre>/.exec(html)![1]!.replace(/<\/?a\b[^>]*>/g, "");

describe("a tool call's output", () => {
  it("links each web address once settled and keeps every other character as text", () => {
    const html = openCard(OUTPUT);
    expect(links(html)).toEqual([
      ["http://localhost:5173/", "http://localhost:5173/"],
      ["https://vite.dev/guide/", "https://vite.dev/guide/"],
      ["http://www.example.com/pkg", "www.example.com/pkg"],
    ]);
    expect(preText(html)).toBe(OUTPUT);
    // The links are in the theme's link ink; nothing else in the block took a class.
    expect(html).toMatch(/<a href="http:\/\/localhost:5173\/" class="[^"]*\btext-link\b/);
  });

  it("stays plain text while it streams", () => {
    const html = openCard(OUTPUT, true);
    expect(links(html)).toEqual([]);
    expect(html).toContain("Local:   http://localhost:5173/\n");
  });

  it("takes what the conversation's link resolver decides, and a new tab without one", () => {
    const seen: (string | undefined)[] = [];
    const resolve: ProseLinkResolver = (href) => {
      seen.push(href);
      return {};
    };
    const inConversation = openCard(OUTPUT, false, resolve);
    expect(seen).toEqual([
      "http://localhost:5173/",
      "https://vite.dev/guide/",
      "http://www.example.com/pkg",
    ]);
    expect(inConversation).not.toContain("target=");
    const elsewhere = openCard(OUTPUT);
    expect(elsewhere.match(/<a\b[^>]*target="_blank" rel="noreferrer"/g)).toHaveLength(3);
  });

  it("renders an output with no web address exactly as before", () => {
    expect(openCard("total 0\n-rw-r--r-- a.txt")).toMatch(
      /<pre class="ui-stream [^"]*" data-state="done">total 0\n-rw-r--r-- a.txt<\/pre>/,
    );
  });
});

describe("a notice line", () => {
  const notice = (text: string) =>
    renderStatic(createElement(MessageBubble, { variant: "notice" }, text));

  it("links the web address in its cause and keeps the rest as text", () => {
    const html = notice(
      "[已中断]：hook_denied: 余额不足，请到 https://platform.example.com/billing 充值",
    );
    expect(links(html)).toEqual([
      ["https://platform.example.com/billing", "https://platform.example.com/billing"],
    ]);
    expect(html.replace(/<[^>]*>/g, "")).toBe(
      "[已中断]：hook_denied: 余额不足，请到 https://platform.example.com/billing 充值",
    );
  });

  it("renders a notice with no web address as its text alone", () => {
    expect(links(notice("[已中断]：用户中断"))).toEqual([]);
    expect(notice("[已中断]：用户中断")).toContain(">[已中断]：用户中断<");
  });
});

describe("text whose other runs a caller marks", () => {
  /** Marks every run it is given, so the test sees which text reached it. */
  const mark = (run: string) => createElement("mark", null, run);
  const linked = (text: string) => renderStatic(createElement(LinkedText, { text, plain: mark }));

  it("hands the caller the runs between the addresses and never an address", () => {
    const html = linked("see https://docs.example.com/a#session-1 and session-2 too");
    expect(links(html)).toEqual([
      ["https://docs.example.com/a#session-1", "https://docs.example.com/a#session-1"],
    ]);
    expect([...html.matchAll(/<mark>([^<]*)<\/mark>/g)].map((m) => m[1])).toEqual([
      "see ",
      " and session-2 too",
    ]);
  });

  it("hands the caller the whole text when it holds no address", () => {
    expect(linked("compare session-2 with session-3")).toBe(
      "<mark>compare session-2 with session-3</mark>",
    );
  });
});
