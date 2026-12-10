// @vitest-environment jsdom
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

      editor.dispatchCommand(
        KEY_ENTER_COMMAND,
        new KeyboardEvent("keydown", { key: "Enter", shiftKey: true, cancelable: true }),
      );
      typeIntoLexical(editor, "second task");
      expect(serializeComposerState(editor.getEditorState()).text).toBe(
        "- [ ] first task\n- [ ] second task",
      );

      editor.dispatchCommand(
        KEY_ENTER_COMMAND,
        new KeyboardEvent("keydown", { key: "Enter", shiftKey: true, cancelable: true }),
      );
      editor.dispatchCommand(
        KEY_ENTER_COMMAND,
        new KeyboardEvent("keydown", { key: "Enter", shiftKey: true, cancelable: true }),
      );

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

      editor.update(
        () => {
          $setComposerValue("**bold**\nnext", true);
          $setComposerSelectionRange(8, 8);
        },
        { discrete: true },
      );
      const afterClosingDelimiter = serializeComposerState(editor.getEditorState());
      expect(afterClosingDelimiter.selectionStart).toBe(6);
      expect(afterClosingDelimiter.selectionEnd).toBe(6);
    } finally {
      destroy();
      host.remove();
    }
  });

  it("renders pasted Markdown immediately into rich Lexical nodes and syncs ComposerCard state", async () => {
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

    act(() => {
      lex.dispatchEvent(new CompositionEvent("compositionstart", { bubbles: true }));
    });
    expect(editorContainer.getAttribute("data-composing")).toBe("true");
    act(() => {
      lex.dispatchEvent(new CompositionEvent("compositionend", { bubbles: true }));
    });
    expect(editorContainer.getAttribute("data-composing")).toBe("false");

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
          getData: (type: string) =>
            type === "text/plain" ? "# Pasted heading\n**bold text**" : "",
        },
      });
      editor.update(
        () => {
          editor.dispatchCommand(PASTE_COMMAND, fakePaste);
        },
        { discrete: true },
      );
      expect(pastedState.text).toBe("# Pasted heading\n**bold text**");
      expect(pastedState.hasRichFormatting).toBe(true);
      expect(host.querySelector("h1.composer-lexical-h1")?.textContent).toBe("Pasted heading");
      expect(host.querySelector(".composer-lexical-bold")?.textContent).toBe("bold text");
    } finally {
      destroy();
      host.remove();
    }

    expect(body.value).toBe(observedValue);

    const setNativeValue = Object.getOwnPropertyDescriptor(
      HTMLTextAreaElement.prototype,
      "value",
    )!.set!;
    act(() => {
      body.focus();
      setNativeValue.call(body, "#");
      body.setSelectionRange(1, 1);
      body.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(editorContainer.getAttribute("data-rich")).toBe("false");

    act(() => {
      setNativeValue.call(body, "# ");
      body.setSelectionRange(2, 2);
      body.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(editorContainer.getAttribute("data-rich")).toBe("true");
    expect(lex.querySelector("h1.composer-lexical-h1")).not.toBeNull();
    expect(document.activeElement).toBe(lex);

    act(() => {
      setNativeValue.call(body, "");
      body.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(editorContainer.getAttribute("data-rich")).toBe("false");

    const pastedMarkdown = [
      "# 接口重构方案",
      "> 保持外部调用方零改动",
      "- [ ] 待办任务",
      "- [x] 支持 **加粗** 和 `代码`",
      "```ts",
      "const ok = 1;",
      "```",
    ].join("\n");
    act(() => {
      setNativeValue.call(body, pastedMarkdown);
      body.setSelectionRange(pastedMarkdown.length, pastedMarkdown.length);
      body.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(editorContainer.getAttribute("data-rich")).toBe("true");
    expect(lex.querySelector("h1.composer-lexical-h1")?.textContent).toBe("接口重构方案");
    expect(lex.querySelector("blockquote.composer-lexical-quote")?.textContent).toBe(
      "保持外部调用方零改动",
    );
    expect(lex.querySelector(".composer-lexical-li-unchecked")?.textContent).toBe("待办任务");
    expect(lex.querySelector(".composer-lexical-bold")?.textContent).toBe("加粗");
    expect(lex.querySelector(".composer-lexical-inline-code")?.textContent).toBe("代码");
    expect(lex.querySelector("code.composer-lexical-code")?.getAttribute("data-language")).toBe(
      "ts",
    );

    Object.defineProperty(lex, "scrollHeight", { value: 360, configurable: true });
    Object.defineProperty(lex, "clientHeight", { value: 176, configurable: true });
    await act(async () => {
      const dt = {
        files: [],
        items: [],
        getData: (type: string) => (type === "text/plain" ? pastedMarkdown : ""),
      };
      const pasteEv = new Event("paste", { bubbles: true, cancelable: true });
      Object.defineProperty(pasteEv, "clipboardData", { value: dt });
      lex.dispatchEvent(pasteEv);
    });
    expect(lex.querySelectorAll("h1.composer-lexical-h1")).toHaveLength(2);
    expect(lex.querySelectorAll("code.composer-lexical-code")).toHaveLength(2);
    expect(lex.scrollTop).toBe(360);

    // Pressing Shift+Enter twice at the end of a code block closes it and exits to a new paragraph
    act(() => {
      textBody().focus();
      setNativeValue.call(textBody(), "```ts\nconst ok = a * b == c");
      textBody().setSelectionRange(27, 27);
      textBody().dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(lex.querySelector("code.composer-lexical-code")?.textContent).toBe(
      "const ok = a * b == c",
    );
    await act(async () => {
      lex.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "Enter",
          shiftKey: true,
          bubbles: true,
          cancelable: true,
        }),
      );
      lex.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "Enter",
          shiftKey: true,
          bubbles: true,
          cancelable: true,
        }),
      );
    });
    expect(textBody().value).toBe("```ts\nconst ok = a * b == c\n```\n");
    expect(lex.querySelectorAll("p.composer-lexical-p")).toHaveLength(1);
  });
});
