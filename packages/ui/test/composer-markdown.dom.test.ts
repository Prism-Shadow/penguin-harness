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
 * - Given bold written the Chinese way, with no space around it, it is still marked; given a `*`
 *   inside a code span or a URL, it never pairs with one outside.
 * - Given a bare URL or a link, the URL is marked without the sentence's trailing punctuation,
 *   and a `)` the URL opened stays in it.
 * - Given a fenced code block, its lines are code to the closing fence, and nothing in them is
 *   marked as emphasis.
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
    const draft = "# Release notes\n- **bold** item and `code`\n> a quote\n---";
    await mount(harness(draft).element);
    expect(layer()?.hidden).toBe(false);
    expect(layer()?.getAttribute("aria-hidden")).toBe("true");
    expect(layer()?.textContent).toBe(draft);
    expect(marked("heading")).toEqual([" Release notes"]);
    expect(marked("strong")).toEqual(["bold"]);
    // A code span's backticks are drawn with it, under one fill.
    expect(marked("code")).toEqual(["`", "code", "`"]);
    expect(marked("marker")).toEqual(["#", "-", "**", "**", "`", "`", "> ", "---"]);
  });

  it("repeats blank lines and a trailing line break exactly", async () => {
    const draft = "first\n\n\n  indented\t tab\nlast\n";
    await mount(harness(draft).element);
    expect(layer()?.textContent).toBe(draft);
  });

  it("marks bold written beside Chinese text, which puts no space around it", async () => {
    const draft = "这是**粗体**文字，**端口：**7364，价格*2*3 不是强调";
    await mount(harness(draft).element);
    expect(layer()?.textContent).toBe(draft);
    expect(marked("strong")).toEqual(["粗体", "端口："]);
    expect(marked("emphasis")).toEqual([]);
  });

  it("never pairs a `*` inside a code span or a URL with one outside it", async () => {
    const draft = "*keep `a*` whole* and *see https://example.test/a*b now*";
    await mount(harness(draft).element);
    expect(layer()?.textContent).toBe(draft);
    expect(marked("emphasis").join("")).toBe("keep `a*` whole" + "see https://example.test/a*b now");
    expect(marked("code")).toEqual(["`", "a*", "`"]);
    expect(marked("link")).toEqual(["https://example.test/a*b"]);
  });

  it("marks URLs without a sentence's trailing punctuation, keeping the parentheses they open", async () => {
    const draft =
      "see https://example.test/x_(y). and **https://example.test/z**，or [docs](https://example.test/a_(b)) or <https://example.test/c>";
    await mount(harness(draft).element);
    expect(layer()?.textContent).toBe(draft);
    expect(marked("link")).toEqual([
      "https://example.test/x_(y)",
      "https://example.test/z",
      "docs",
      "https://example.test/c",
    ]);
    expect(marked("strong")).toEqual(["https://example.test/z"]);
  });

  it("draws a fenced block as code to its closing fence, with nothing in it emphasised", async () => {
    const draft = "```py\nprint('*a*', **k)\n```\nafter **the** fence\n~~~\nstill *code*";
    await mount(harness(draft).element);
    expect(layer()?.textContent).toBe(draft);
    const kinds = [...(layer()?.querySelectorAll<HTMLElement>("[data-line]") ?? [])].map(
      (line) => line.dataset.line,
    );
    // The tilde fence is never closed, so it runs to the end of the draft, as CommonMark has it.
    expect(kinds).toEqual(["code", "code", "code", "text", "code", "code"]);
    expect(marked("strong")).toEqual(["the"]);
    expect(marked("emphasis")).toEqual([]);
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
