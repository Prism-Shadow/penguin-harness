/**
 * MessageRow, MessageBubble and MessageMeta
 * (src/components/chat/message-bubble/message-bubble.tsx): what the person sent, on the right with
 * its footer under it, and the run's one-line notices. Every word arrives as a prop.
 */
import { createElement } from "react";
import { describe, expect, it } from "vitest";
import {
  MessageBubble,
  MessageMeta,
  MessageRow,
} from "../src/components/chat/message-bubble/message-bubble";
import { markupStructure, renderStatic } from "../src/testing";

describe("MessageBubble", () => {
  it("sets a prompt's text in its bubble", () => {
    const html = renderStatic(createElement(MessageBubble, { variant: "user" }, "hello"));
    // The person's own words follow the accent; the neutral fill is for what is not theirs.
    expect(html).toMatch(/<p [^>]*>hello<\/p><\/div>$/);
  });

  it("draws a plain notice as its text alone, with no controls", () => {
    const html = renderStatic(createElement(MessageBubble, { variant: "notice" }, "Aborted"));
    expect(markupStructure(html)).toMatch(/^<p>.*Aborted.*<\/p>$/s);
    expect(html).not.toContain("<button");
  });

  it("draws a reconnect notice with its controls last", () => {
    const html = renderStatic(
      createElement(
        MessageBubble,
        {
          variant: "notice",
          tone: "attention",
          actions: createElement("button", { type: "button" }, "Retry now"),
        },
        createElement("span", null, "Reconnecting"),
      ),
    );
    expect(html).toMatch(
      />Reconnecting<\/span><\/span><span [^>]*><button [^>]*>Retry now<\/button>/,
    );
  });
});

describe("MessageRow", () => {
  it("holds the message, then its footer", () => {
    const html = renderStatic(
      createElement(
        MessageRow,
        null,
        createElement("p", null, "hello"),
        createElement("i", null, "10:24"),
      ),
    );
    expect(markupStructure(html)).toBe("<div><p>hello</p><i>10:24</i></div>");
  });

  it("plays its entrance unless it takes the place of a row already on screen", () => {
    const arriving = renderStatic(createElement(MessageRow, null, "hello"));
    const replacing = renderStatic(createElement(MessageRow, { animate: false }, "hello"));
    expect(arriving).toContain("anim-msg");
    expect(replacing).not.toContain("anim-msg");
  });
});

describe("MessageMeta", () => {
  it("shows the time and a copy button named by its label", () => {
    const html = renderStatic(
      createElement(MessageMeta, { time: "10:24", copy: { text: "hi", label: "Copy message" } }),
    );
    expect(html).toContain(">10:24</span>");
    expect(html).toContain('aria-label="Copy message"');
  });

  it("has no copy button when there is nothing to copy", () => {
    expect(renderStatic(createElement(MessageMeta, { time: "10:24" }))).not.toContain("<button");
  });

  it("keeps a waiting message's status in view while its actions wait for the pointer", () => {
    const html = renderStatic(
      createElement(MessageMeta, {
        status: "Pending",
        actions: createElement("button", { type: "button" }, "Interrupt"),
        copy: { text: "hi", label: "Copy message" },
      }),
    );
    // The status is the footer's first part, outside the part that is hidden until hover.
    const hidden = html.indexOf("sm:opacity-0");
    expect(html.indexOf(">Pending</span>")).toBeLessThan(hidden);
    expect(html.indexOf(">Interrupt</button>")).toBeGreaterThan(hidden);
    expect(html.indexOf('aria-label="Copy message"')).toBeGreaterThan(html.indexOf("Interrupt"));
  });
});
