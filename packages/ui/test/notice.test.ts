/**
 * Notice (src/components/feedback/notice/notice.tsx) and the page to-do built on it
 * (src/components/feedback/todo-notice/todo-notice.tsx): the three variants are layouts of one
 * NoticeStrip, the parts sit in the hook's slots, and the action slots come in reading order
 * with the affirmative one last.
 */
import { createElement } from "react";
import { describe, expect, it } from "vitest";
import { Notice } from "../src/components/feedback/notice/notice";
import type { NoticeVariant } from "../src/components/feedback/notice/notice";
import { TodoNotice } from "../src/components/feedback/todo-notice/todo-notice";
import { DEFAULT_UI_STRINGS, UiStringsProvider } from "../src/strings";
import { classTokens, renderStatic, markupStructure } from "../src/testing";

const noop = () => {};

describe("Notice", () => {
  it("draws every variant through the notice strip, in the tone's words for the hook", () => {
    for (const variant of ["strip", "callout", "inline"] satisfies NoticeVariant[]) {
      const html = renderStatic(
        createElement(Notice, { tone: "attention", variant, children: "Heads up" }),
      );
      expect(classTokens(html), variant).toContain("ui-notice");
      expect(html).toContain('data-tone="warning"');
    }
  });

  it("puts its parts in the hook's slots", () => {
    const html = renderStatic(
      createElement(Notice, {
        tone: "info",
        title: "Update",
        glyph: "M4 4h16",
        action: { label: "View", onClick: noop },
        children: "Version 0.3.0 is available.",
      }),
    );
    expect(html).toMatch(/data-slot="icon" aria-hidden="true"[^>]*><svg/);
    expect(markupStructure(html)).toContain('<p data-slot="title">Update</p>');
    expect(html).toContain('<div data-slot="body">Version 0.3.0 is available.</div>');
    expect(html).toMatch(/data-slot="actions"[\s\S]*>View<\/button>/);
  });

  it("orders the actions dismiss, retry, then the affirmative action", () => {
    const html = renderStatic(
      createElement(Notice, {
        tone: "danger",
        dismiss: { label: "Ignore", onClick: noop },
        retry: { label: "Retry", onClick: noop },
        action: { label: "Fix", onClick: noop },
        children: "Failed",
      }),
    );
    const at = (text: string) => html.indexOf(`>${text}</button>`);
    expect(at("Ignore")).toBeLessThan(at("Retry"));
    expect(at("Retry")).toBeLessThan(at("Fix"));
  });

  it("shows the close cross, named in the interface's words, for a dismiss with no label", () => {
    const html = renderStatic(
      createElement(
        UiStringsProvider,
        { strings: { ...DEFAULT_UI_STRINGS, dismiss: "关闭" } },
        createElement(Notice, {
          tone: "neutral",
          dismiss: { onClick: noop },
          children: "Archived",
        }),
      ),
    );
    expect(html).toContain('aria-label="关闭"');
  });
  it("keeps a lone close cross on the body's line, while buttons may take a row of their own", () => {
    const body = /<div data-slot="lead" class="[^"]*\bflex-1\b[^"]*"><div class="min-w-0">/;
    const cross = renderStatic(
      createElement(Notice, { tone: "attention", dismiss: { onClick: noop }, children: "x" }),
    );
    expect(cross).toMatch(body);
    const buttons = renderStatic(
      createElement(Notice, {
        tone: "attention",
        dismiss: { onClick: noop },
        action: { label: "Fix", onClick: noop },
        children: "x",
      }),
    );
    expect(buttons).not.toMatch(body);
  });

  it("holds a single-line notice with no action at a button's height without adding a control", () => {
    const html = renderStatic(
      createElement(Notice, {
        tone: "neutral",
        variant: "strip",
        singleLine: true,
        children: "Busy",
      }),
    );
    // The row keeps a button's height through a stand-in no pointer, key or reader reaches.
    expect(html).toMatch(/<span aria-hidden="true" class="[^"]*\binvisible\b[^"]*"><span class="/);
    expect(html).not.toContain("<button");
    expect(html).not.toContain('data-slot="actions"');
  });

  it("floats a card on the overlay surface, keeping its own surface over a wallpaper", () => {
    const html = renderStatic(
      createElement(Notice, {
        tone: "attention",
        variant: "floating",
        singleLine: true,
        className: "w-full",
        action: { label: "Hand back", onClick: noop },
        dismiss: { onClick: noop, ariaLabel: "Hide" },
        children: "You have control",
      }),
    );
    // The tint may be translucent: an opaque box under it, which takes the caller's layout.
    expect(html).toMatch(/^<div class="[^"]*\bbg-overlay\b[^"]*\bw-full\b[^"]*"><div /);
    expect(html).toContain("data-floating");
    expect(html).not.toContain("data-wallpaper-surface");
    expect(html.indexOf(">Hand back</button>")).toBeLessThan(html.indexOf('aria-label="Hide"'));
  });

  it("closes with a cross", () => {
    const html = renderStatic(
      createElement(Notice, {
        tone: "attention",
        dismiss: { onClick: noop },
        children: "Heads up",
      }),
    );
    const cross = html.slice(html.indexOf('<button type="button" aria-label="Dismiss"'));
    expect(cross).not.toBe("");
  });

  it("lays a banner out as one centred line: the sentence, its action word, the cross at the far edge", () => {
    const html = renderStatic(
      createElement(Notice, {
        tone: "attention",
        variant: "banner",
        action: { label: "Change it now", onClick: noop },
        dismiss: { ariaLabel: "Close", onClick: noop },
        children: "This account still uses its initial password.",
      }),
    );
    expect(html).toContain("data-banner");
    expect(html.indexOf("initial password")).toBeLessThan(html.indexOf(">Change it now<"));
    // The action is a word in the sentence's line, not a boxed button.
    expect(html).toMatch(/<button type="button"[^>]*class="[^"]*">Change it now</);
    // The cross stands out of the flow at the far edge, named as the caller asked.
    expect(html).toMatch(
      /data-slot="actions" class="absolute[^"]*right-[^"]*"><button[^>]*aria-label="Close"/,
    );
    expect(html.match(/<button/g)).toHaveLength(2);
  });
});

describe("TodoNotice", () => {
  const todo = (withAction: boolean) => {
    const notice = {
      text: "3 skills can be updated",
      dismissLabel: "Mark as read",
      onDismiss: noop,
    };
    // The action comes whole or not at all (its label and its handler together).
    return renderStatic(
      createElement(
        TodoNotice,
        withAction ? { ...notice, actionLabel: "Update all", onAction: noop } : notice,
      ),
    );
  };

  it("is an attention callout whose buttons fold the sentence into their names", () => {
    const html = todo(true);
    expect(html).toContain('data-tone="warning"');
    expect(html).toContain('aria-label="Mark as read · 3 skills can be updated"');
    expect(html).toContain('aria-label="Update all · 3 skills can be updated"');
    expect(html.indexOf(">Mark as read<")).toBeLessThan(html.indexOf(">Update all<"));
  });

  it("offers the dismiss alone where nothing can be updated", () => {
    const html = todo(false);
    expect(html).toContain(">Mark as read<");
    expect(html.match(/<button/g)).toHaveLength(1);
  });
});
