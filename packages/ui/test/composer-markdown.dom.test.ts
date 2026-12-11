// @vitest-environment jsdom
/**
 * The composer's text body (components/chat/composer/composer-text.tsx) and its Markdown
 * highlight (composer-markdown.ts), on a real page.
 *
 * - Given a controlled composer, whatever reaches the text body — typed, pasted, or restored by
 *   the caller as a draft or a recalled message — is what the caller holds, character for
 *   character: no Markdown is parsed and written back.
 * - Given Markdown in the draft, the highlight repeats the text exactly, marks headings, strong
 *   text and code, and leaves code, paths, sums and tildes plain (no strikethrough).
 * - Given an IME composition, the highlight stands aside until it ends.
 */
import { act, createElement, useState } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { ComposerCard } from "../src/components/chat/composer/composer";
import { fire, mount, type, unmountAll } from "./helpers/dom";

afterEach(async () => {
  await unmountAll();
});

/** Drafts that a Markdown round trip would rewrite. */
const VERBATIM = [
  "* not a list item, just a star",
  "def f(*args, **kwargs): return 2*3*4",
  "copy C:\\temp\\*.txt to D:\\",
  "x \\* y and a \\_literal\\_",
  "3. foo\n5. bar\n+ a\n* b",
  "# comment in a shell snippet\n> quoted\n- **bold** item and `code`",
  "```py\nprint('*a*')\n```\nafter the fence",
  "trailing spaces  \n\n\nand blank lines\n",
];

/** A composer whose caller keeps the text, as the chat input does, and records every change. */
function harness(initial = "") {
  const changes: string[] = [];
  let setText: (text: string) => void = () => {};
  function Harness() {
    const [text, set] = useState(initial);
    setText = set;
    return createElement(ComposerCard, {
      textarea: {
        value: text,
        onChange: (e) => {
          changes.push(e.target.value);
          set(e.target.value);
        },
      },
    });
  }
  return { element: createElement(Harness), changes, restore: (t: string) => setText(t) };
}

const textBody = () => document.querySelector<HTMLTextAreaElement>("textarea")!;
const layer = () => document.querySelector<HTMLElement>('[data-slot="composer-highlight"]');
const marked = (mark: string) =>
  [...(layer()?.querySelectorAll<HTMLElement>(`[data-mark~="${mark}"]`) ?? [])].map(
    (el) => el.textContent,
  );

describe("the composer's text body", () => {
  it.each(VERBATIM)("holds typed text exactly as typed: %j", async (draft) => {
    const h = harness();
    await mount(h.element);
    await type(textBody(), draft);
    expect(h.changes).toEqual([draft]);
    expect(textBody().value).toBe(draft);
  });

  it.each(VERBATIM)("shows a restored draft exactly as it was: %j", async (draft) => {
    const h = harness();
    await mount(h.element);
    await act(async () => h.restore(draft));
    expect(textBody().value).toBe(draft);
    expect(h.changes).toEqual([]);
  });

  it("leaves a paste to the browser, which inserts only the pasted text", async () => {
    const h = harness("keep *this* as typed: ");
    await mount(h.element);
    const paste = new Event("paste", { bubbles: true, cancelable: true });
    await fire(textBody(), paste);
    expect(paste.defaultPrevented).toBe(false);
    await type(textBody(), "keep *this* as typed: x \\* y");
    expect(h.changes).toEqual(["keep *this* as typed: x \\* y"]);
  });
});

describe("the composer's Markdown highlight", () => {
  it("repeats the draft exactly, marking headings, strong text, code and their markers", async () => {
    const draft = "# Release notes\n- **bold** item and `code`\n> a quote";
    await mount(harness(draft).element);
    expect(layer()?.hidden).toBe(false);
    expect(layer()?.getAttribute("aria-hidden")).toBe("true");
    expect(layer()?.textContent).toBe(draft);
    expect(marked("heading")).toEqual([" Release notes"]);
    expect(marked("strong")).toEqual(["bold"]);
    expect(marked("code")).toEqual(["code"]);
    expect(marked("marker")).toEqual(["#", "-", "**", "**", "`", "`", "> "]);
  });

  it("leaves code, paths and sums plain", async () => {
    const draft =
      "def f(*args, **kwargs): return 2*3*4\nx**2 + y**2\nsnake_case and __init__\nC:\\temp\\*.txt";
    await mount(harness(draft).element);
    expect(layer()?.textContent).toBe(draft);
    expect(marked("emphasis")).toEqual([]);
    expect(marked("strong")).toEqual([]);
  });

  it("draws tildes as plain text, never struck through", async () => {
    const draft = "~~old~~ plan, 1~3 days, ~5 min, a~~b~~c";
    await mount(harness(draft).element);
    expect(layer()?.textContent).toBe(draft);
    expect(layer()?.querySelectorAll("[data-mark]")).toHaveLength(0);
    expect(layer()?.querySelectorAll('[class*="line-through"]')).toHaveLength(0);
  });

  it("is not drawn while there is nothing to highlight", async () => {
    await mount(harness("").element);
    expect(layer()?.hidden ?? true).toBe(true);
  });

  it("stands aside while an IME composition is open, and comes back when it ends", async () => {
    const h = harness("**粗体**");
    await mount(h.element);
    await fire(textBody(), new CompositionEvent("compositionstart", { bubbles: true }));
    expect(layer()?.hidden).toBe(true);
    await type(textBody(), "**粗体** 中文");
    await fire(textBody(), new CompositionEvent("compositionend", { bubbles: true, data: "中文" }));
    expect(layer()?.hidden).toBe(false);
    expect(layer()?.textContent).toBe("**粗体** 中文");
    expect(h.changes).toEqual(["**粗体** 中文"]);
  });
});
