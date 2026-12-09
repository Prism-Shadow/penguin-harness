// @vitest-environment jsdom
/**
 * The composer card's cover and Lexical editor surface (components/chat/composer/composer.tsx):
 *
 * - Given text in the editor and focus in its text body, when a cover comes, then the editor is
 *   still the same mounted text body holding the same text, not drawn, the cover's words stand in
 *   the card's status region, and focus moves to the cover's first press; when the cover goes,
 *   focus is back in the text body and the text is as it was.
 * - Given focus in the cover, when the press it was on leaves as the cover's words change, focus
 *   goes to the cover's first press rather than to the page.
 * - Given focus elsewhere on the page, a cover coming and going never takes it.
 * - Ordinary typing, pasted text, and external fills stay literal plain text (`ParagraphNode` +
 *   `TextNode`) without assuming the buffer is Markdown; progressive Markdown shortcuts transform
 *   nodes only when actively typed, can be undone back to literal characters via `UNDO_COMMAND`,
 *   and serialize back to exact Markdown strings with synchronized `<textarea>` selection offsets.
 */
import { act, createElement } from "react";
import type { ReactNode } from "react";
import {
  $getRoot,
  $getSelection,
  $isRangeSelection,
  KEY_ENTER_COMMAND,
  PASTE_COMMAND,
  UNDO_COMMAND,
} from "lexical";
import { afterEach, describe, expect, it } from "vitest";
import {
  $setComposerSelectionRange,
  $setComposerValue,
  ComposerCard,
  mountComposerLexicalEditor,
  serializeComposerState,
} from "../src/components/chat/composer/composer";
import { AwayCover } from "../src/components/feedback/away-cover/away-cover";
import { mount, unmountAll } from "./helpers/dom";

afterEach(async () => {
  await unmountAll();
});

const press = (label: string) => createElement("button", { key: label, type: "button" }, label);
const cover = (...presses: string[]) =>
  createElement(AwayCover, {
    title: "Can't reach gpu-box right now",
    status: createElement("span", null, ...presses.map((label) => press(label))),
    note: "Messages can't be sent until it's back.",
  });
const card = (covered: ReactNode = null) =>
  createElement(ComposerCard, {
    textarea: { defaultValue: "Look at the hooks cases" },
    cover: covered,
  });

const textBody = () => document.querySelector<HTMLTextAreaElement>("textarea")!;
const lexicalBody = () => document.querySelector<HTMLElement>('[data-slot="composer-lexical"]')!;
const region = () => document.querySelector<HTMLElement>('[data-slot="cover"]')!;
const named = (label: string) =>
  [...document.querySelectorAll("button")].find((b) => b.textContent === label)!;

/** Simulate character-by-character typing into a Lexical editor so `registerMarkdownShortcuts` fires. */
function typeIntoLexical(
  editor: ReturnType<typeof mountComposerLexicalEditor>["editor"],
  text: string,
) {
  for (const ch of text) {
    editor.update(
      () => {
        let sel = $getSelection();
        if (!$isRangeSelection(sel)) {
          $getRoot().selectEnd();
          sel = $getSelection();
        }
        if ($isRangeSelection(sel)) {
          sel.insertText(ch);
        }
      },
      { discrete: true },
    );
    // Flush any follow-up transform update queued by `registerMarkdownShortcuts`.
    editor.update(() => {}, { discrete: true });
  }
}

describe("a composer card's cover", () => {
  it("stands over the editor it keeps, and hands focus over and back", async () => {
    const ui = await mount(card());
    const body = textBody();
    act(() => body.focus());
    expect(region().getAttribute("role")).toBe("status");
    expect(region().textContent).toBe("");

    await ui.rerender(card(cover("Retry now", "Stop retrying")));
    expect(textBody()).toBe(body);
    expect(body.value).toBe("Look at the hooks cases");
    expect(body.closest(".invisible")).not.toBeNull();
    expect(region().textContent).toContain("Can't reach gpu-box right now");
    expect(document.activeElement).toBe(named("Retry now"));

    await ui.rerender(card());
    expect(document.activeElement).toBe(body);
    expect(body.value).toBe("Look at the hooks cases");
    expect(body.closest(".invisible")).toBeNull();
  });

  it("keeps focus in the cover when the press it was on leaves", async () => {
    const ui = await mount(card(cover("Retry now", "Stop retrying")));
    act(() => named("Stop retrying").focus());
    await ui.rerender(card(cover("Retry", "Go to Machines")));
    expect(document.activeElement).toBe(named("Retry"));
  });

  it("never takes focus that is elsewhere on the page", async () => {
    const outside = document.createElement("button");
    document.body.appendChild(outside);
    const ui = await mount(card());
    act(() => outside.focus());
    await ui.rerender(card(cover("Retry")));
    expect(document.activeElement).toBe(outside);
    await ui.rerender(card());
    expect(document.activeElement).toBe(outside);
    outside.remove();
  });
});

describe("a composer card's Lexical editor", () => {
  it("keeps ordinary prose, snake_case, dunder identifiers, math, and operators as literal plain text", () => {
    const host = document.createElement("div");
    host.contentEditable = "true";
    document.body.appendChild(host);

    let latestText = "";
    let latestRich = false;
    const { editor, destroy } = mountComposerLexicalEditor(host, {
      initialValue: "",
      onStateChange: (state) => {
        latestText = state.text;
        latestRich = state.hasRichFormatting;
      },
    });

    try {
      const sample = "Check foo_bar_baz and __init__ where a * b == c and price is $5 or $10";
      typeIntoLexical(editor, sample);

      expect(latestText).toBe(sample);
      expect(latestRich).toBe(false);
      expect(host.querySelector("em, strong, code")).toBeNull();
    } finally {
      destroy();
      host.remove();
    }
  });

  it("applies progressive Markdown shortcuts when typed and reverts to literal characters on Undo", () => {
    const host = document.createElement("div");
    host.contentEditable = "true";
    document.body.appendChild(host);

    let latestState = { text: "", selectionStart: 0, selectionEnd: 0, hasRichFormatting: false };
    const { editor, destroy } = mountComposerLexicalEditor(host, {
      initialValue: "",
      onStateChange: (state) => {
        latestState = state;
      },
    });

    try {
      typeIntoLexical(editor, "# Heading");
      expect(host.querySelector("h1.composer-lexical-h1")?.textContent).toBe("Heading");
      expect(latestState.text).toBe("# Heading");
      expect(latestState.hasRichFormatting).toBe(true);

      // Shift+Enter exits the heading into a new plain paragraph
      editor.dispatchCommand(
        KEY_ENTER_COMMAND,
        new KeyboardEvent("keydown", { key: "Enter", shiftKey: true, cancelable: true }),
      );
      typeIntoLexical(
        editor,
        "Use **bold**, *italic*, `code`, ~~strike~~, and [docs](https://example.com)!",
      );

      expect(host.querySelector(".composer-lexical-bold")?.textContent).toBe("bold");
      expect(host.querySelector(".composer-lexical-italic")?.textContent).toBe("italic");
      expect(host.querySelector(".composer-lexical-inline-code")?.textContent).toBe("code");
      expect(host.querySelector(".composer-lexical-strike")?.textContent).toBe("strike");
      expect(host.querySelector("a.composer-lexical-link")?.textContent).toBe("docs");
      expect(latestState.text).toBe(
        "# Heading\nUse **bold**, *italic*, `code`, ~~strike~~, and [docs](https://example.com)!",
      );

      // Test Undo after a Markdown shortcut: typing `**literal**` transforms to bold, and UNDO_COMMAND
      // restores the literal `**literal**` text node without bold formatting.
      editor.update(
        () => {
          $setComposerValue("", false);
          $getRoot().selectEnd();
        },
        { discrete: true },
      );
      typeIntoLexical(editor, "**literal**");
      expect(host.querySelector(".composer-lexical-bold")?.textContent).toBe("literal");

      editor.update(
        () => {
          editor.dispatchCommand(UNDO_COMMAND, undefined);
        },
        { discrete: true },
      );
      expect(host.querySelector(".composer-lexical-bold")).toBeNull();
      expect(host.textContent).toContain("**literal**");
      expect(serializeComposerState(editor.getEditorState()).text).toContain("**literal**");
    } finally {
      destroy();
      host.remove();
    }
  });

  it("supports lists, checklists, quotes, and fenced code blocks via Shift+Enter", () => {
    const host = document.createElement("div");
    host.contentEditable = "true";
    document.body.appendChild(host);

    const { editor, destroy } = mountComposerLexicalEditor(host, {
      initialValue: "",
      onStateChange: () => {},
    });

    try {
      typeIntoLexical(editor, "- [ ] first task");
      expect(host.querySelector(".composer-lexical-li-unchecked")?.textContent).toBe("first task");

      // Shift+Enter creates the next checklist item
      editor.dispatchCommand(
        KEY_ENTER_COMMAND,
        new KeyboardEvent("keydown", { key: "Enter", shiftKey: true, cancelable: true }),
      );
      typeIntoLexical(editor, "second task");
      expect(serializeComposerState(editor.getEditorState()).text).toBe(
        "- [ ] first task\n- [ ] second task",
      );

      // Shift+Enter twice on an empty list item exits the list back to a paragraph
      editor.dispatchCommand(
        KEY_ENTER_COMMAND,
        new KeyboardEvent("keydown", { key: "Enter", shiftKey: true, cancelable: true }),
      );
      editor.dispatchCommand(
        KEY_ENTER_COMMAND,
        new KeyboardEvent("keydown", { key: "Enter", shiftKey: true, cancelable: true }),
      );

      // Typing ```ts + Shift+Enter opens a fenced CodeNode with language "ts"
      typeIntoLexical(editor, "```ts");
      editor.dispatchCommand(
        KEY_ENTER_COMMAND,
        new KeyboardEvent("keydown", { key: "Enter", shiftKey: true, cancelable: true }),
      );
      typeIntoLexical(editor, "const x = 1;");
      const codeEl = host.querySelector("code.composer-lexical-code");
      expect(codeEl).not.toBeNull();
      expect(codeEl?.getAttribute("data-language")).toBe("ts");
      expect(serializeComposerState(editor.getEditorState()).text).toBe(
        "- [ ] first task\n- [ ] second task\n```ts\nconst x = 1;\n```",
      );

      // Typing a closing ``` line inside the code block + Shift+Enter exits the code block to a paragraph
      editor.dispatchCommand(
        KEY_ENTER_COMMAND,
        new KeyboardEvent("keydown", { key: "Enter", shiftKey: true, cancelable: true }),
      );
      typeIntoLexical(editor, "```");
      editor.dispatchCommand(
        KEY_ENTER_COMMAND,
        new KeyboardEvent("keydown", { key: "Enter", shiftKey: true, cancelable: true }),
      );
      typeIntoLexical(editor, "> quoted line");
      expect(host.querySelector("blockquote.composer-lexical-quote")?.textContent).toBe(
        "quoted line",
      );

      // Round-trip selection offsets across rich blocks
      const fullText = serializeComposerState(editor.getEditorState()).text;
      for (const offset of [6, 12, 25, fullText.length - 5, fullText.length]) {
        editor.update(
          () => {
            $setComposerSelectionRange(offset, offset);
          },
          { discrete: true },
        );
        const snap = serializeComposerState(editor.getEditorState());
        expect(snap.selectionStart).toBe(offset);
        expect(snap.selectionEnd).toBe(offset);
      }
    } finally {
      destroy();
      host.remove();
    }
  });

  it("inserts pasted text as literal plain text rather than auto-parsing Markdown, and syncs ComposerCard state", async () => {
    let observedValue = "";
    await mount(
      createElement(ComposerCard, {
        textarea: {
          defaultValue: "",
          placeholder: "Ask anything",
          onChange: (e) => {
            observedValue = e.currentTarget.value;
          },
        },
      }),
    );

    const body = textBody();
    const lex = lexicalBody();
    const editorContainer = document.querySelector<HTMLElement>('[data-slot="composer-editor"]')!;

    expect(lex.getAttribute("data-empty")).toBe("true");
    expect(editorContainer.getAttribute("data-composing")).toBe("false");

    // Simulate IME composition lifecycle on the Lexical root
    act(() => {
      lex.dispatchEvent(new CompositionEvent("compositionstart", { bubbles: true }));
    });
    expect(editorContainer.getAttribute("data-composing")).toBe("true");
    act(() => {
      lex.dispatchEvent(new CompositionEvent("compositionend", { bubbles: true }));
    });
    expect(editorContainer.getAttribute("data-composing")).toBe("false");

    // Verify paste into Lexical keeps literal Markdown characters unformatted
    const host = document.createElement("div");
    host.contentEditable = "true";
    document.body.appendChild(host);
    let pastedState = { text: "", hasRichFormatting: false };
    const { editor, destroy } = mountComposerLexicalEditor(host, {
      initialValue: "",
      onStateChange: (state) => {
        pastedState = state;
      },
    });
    try {
      const fakePaste = new Event("paste", { bubbles: true, cancelable: true }) as ClipboardEvent;
      Object.defineProperty(fakePaste, "clipboardData", {
        value: {
          files: [],
          items: [],
          getData: (type: string) => (type === "text/plain" ? "# Not a heading\n**not bold**" : ""),
        },
      });
      editor.update(
        () => {
          editor.dispatchCommand(PASTE_COMMAND, fakePaste);
        },
        { discrete: true },
      );
      expect(pastedState.text).toBe("# Not a heading\n**not bold**");
      expect(pastedState.hasRichFormatting).toBe(false);
      expect(host.querySelector("h1, .composer-lexical-bold")).toBeNull();
    } finally {
      destroy();
      host.remove();
    }

    expect(body.value).toBe(observedValue);
  });
});
