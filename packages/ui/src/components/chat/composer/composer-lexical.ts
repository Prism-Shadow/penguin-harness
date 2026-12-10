/**
 * Lexical editor configuration, Markdown shortcut registration, and AST ↔ string serialization for
 * `ComposerCard`.
 */
import { CodeHighlightNode, CodeNode, $createCodeNode, $isCodeNode } from "@lexical/code";
import { createEmptyHistoryState, registerHistory } from "@lexical/history";
import { LinkNode, $isLinkNode } from "@lexical/link";
import {
  ListItemNode,
  ListNode,
  $isListItemNode,
  $isListNode,
  registerCheckList,
  registerList,
} from "@lexical/list";
import {
  BOLD_ITALIC_STAR,
  BOLD_STAR,
  CHECK_LIST,
  CODE,
  HEADING,
  INLINE_CODE,
  ITALIC_STAR,
  LINK,
  ORDERED_LIST,
  QUOTE,
  STRIKETHROUGH,
  UNORDERED_LIST,
  $convertFromMarkdownString,
  registerMarkdownShortcuts,
  type MultilineElementTransformer,
  type TextMatchTransformer,
  type Transformer,
} from "@lexical/markdown";
import {
  HeadingNode,
  QuoteNode,
  $createQuoteNode,
  $isHeadingNode,
  $isQuoteNode,
  registerRichText,
} from "@lexical/rich-text";
import { mergeRegister } from "@lexical/utils";
import {
  COMMAND_PRIORITY_HIGH,
  KEY_DOWN_COMMAND,
  KEY_ENTER_COMMAND,
  KEY_ESCAPE_COMMAND,
  PASTE_COMMAND,
  $createLineBreakNode,
  $createParagraphNode,
  $createRangeSelection,
  $createTextNode,
  $getRoot,
  $getSelection,
  $isElementNode,
  $isLineBreakNode,
  $isParagraphNode,
  $isRangeSelection,
  $isTabNode,
  $isTextNode,
  $setSelection,
  createEditor,
  type EditorState,
  type EditorThemeClasses,
  type ElementNode,
  type LexicalEditor,
  type LexicalNode,
} from "lexical";

export const COMPOSER_LEXICAL_THEME: EditorThemeClasses = {
  paragraph: "composer-lexical-p",
  heading: {
    h1: "composer-lexical-heading composer-lexical-h1",
    h2: "composer-lexical-heading composer-lexical-h2",
    h3: "composer-lexical-heading composer-lexical-h3",
    h4: "composer-lexical-heading composer-lexical-h3",
    h5: "composer-lexical-heading composer-lexical-h3",
    h6: "composer-lexical-heading composer-lexical-h3",
  },
  quote: "composer-lexical-quote",
  list: {
    ul: "composer-lexical-ul",
    ol: "composer-lexical-ol",
    checklist: "composer-lexical-checklist",
    listitem: "composer-lexical-li",
    listitemChecked: "composer-lexical-li-checked",
    listitemUnchecked: "composer-lexical-li-unchecked",
    nested: {
      listitem: "composer-lexical-li-nested",
    },
  },
  code: "composer-lexical-code",
  link: "composer-lexical-link",
  text: {
    bold: "composer-lexical-bold",
    italic: "composer-lexical-italic",
    strikethrough: "composer-lexical-strike",
    underline: "composer-lexical-underline",
    code: "composer-lexical-inline-code",
  },
};

/**
 * Converts a bullet list item into a check list item when the user has already typed `- ` (turning
 * the line into a bullet `ListItemNode`) and then types `[ ] ` or `[x] `.
 */
const CHECK_LIST_ITEM_SHORTCUT: TextMatchTransformer = {
  dependencies: [ListNode, ListItemNode],
  export: () => null,
  importRegExp: /^\[(\s|x|X)?\]\s/,
  regExp: /^\[(\s|x|X)?\]\s$/,
  replace: (textNode, match) => {
    const parent = textNode.getParent();
    if (!$isListItemNode(parent) || parent.getFirstChild() !== textNode) return;
    const list = parent.getParent();
    if (!$isListNode(list) || (list.getListType() !== "bullet" && list.getListType() !== "check")) {
      return;
    }
    const checked = match[1]?.toLowerCase() === "x";
    if (list.getListType() !== "check") {
      list.setListType("check");
    }
    parent.setChecked(checked);
    const remainder = textNode.getTextContent().slice(match[0].length);
    if (remainder === "") {
      textNode.remove();
      parent.selectEnd();
    } else {
      textNode.setTextContent(remainder);
      textNode.select(0, 0);
    }
  },
  trigger: " ",
  type: "text-match",
};

/**
 * Fenced code block transformer that requires a closing fence on multi-line Markdown import (so an
 * unclosed ```` ``` ```` never swallows the rest of the document) while still allowing ```` ```lang ````
 * + Shift+Enter live shortcut creation.
 */
const COMPOSER_CODE: MultilineElementTransformer = {
  ...CODE,
  regExpEnd: {
    optional: true,
    regExp: /^[ \t]*`{3,}[ \t]*$/,
  },
  handleImportAfterStartMatch: ({ lines, rootNode, startLineIndex, startMatch }) => {
    const fence = startMatch[1] ?? "```";
    const fenceLength = fence.trim().length;
    const currentLine = lines[startLineIndex] ?? "";
    const afterFenceIndex = (startMatch.index ?? 0) + fence.length;
    const afterFence = currentLine.slice(afterFenceIndex);
    const singleLineEndRegex = new RegExp(`\`{${fenceLength},}[ \\t]*$`);
    if (singleLineEndRegex.test(afterFence)) {
      const endMatch = afterFence.match(singleLineEndRegex);
      if (endMatch) {
        const content = afterFence.slice(0, afterFence.lastIndexOf(endMatch[0])).trim();
        const node = $createCodeNode();
        if (content !== "") node.append($createTextNode(content));
        rootNode.append(node);
        return [true, startLineIndex];
      }
    }
    const multilineEndRegex = new RegExp(`^[ \\t]*\`{${fenceLength},}[ \\t]*$`);
    for (let i = startLineIndex + 1; i < lines.length; i++) {
      const line = lines[i]!;
      if (multilineEndRegex.test(line)) {
        const endMatch = line.match(multilineEndRegex);
        const linesInBetween = lines.slice(startLineIndex + 1, i);
        const meta = startMatch[2] ? currentLine.slice(startMatch[0].length).trim() : "";
        linesInBetween.unshift(meta ? "" : currentLine.slice(startMatch[0].length));
        CODE.replace(rootNode, null, startMatch, endMatch, linesInBetween, true);
        return [true, i];
      }
    }
    if (startLineIndex >= lines.length - 1) {
      return [false, startLineIndex];
    }
    let unclosedEnd = lines.length;
    for (let i = startLineIndex + 1; i < lines.length; i++) {
      if (lines[i]!.trim() === "") {
        const nextLine = lines[i + 1];
        if (
          nextLine !== undefined &&
          (nextLine.trim() === "" || /^\s*(?:#{1,6}\s|>\s|[-*+]\s|\d+\.\s)/.test(nextLine))
        ) {
          unclosedEnd = i;
          break;
        }
      }
    }
    const linesInBetween = lines.slice(startLineIndex + 1, unclosedEnd);
    const meta = startMatch[2] ? currentLine.slice(startMatch[0].length).trim() : "";
    linesInBetween.unshift(meta ? "" : currentLine.slice(startMatch[0].length));
    CODE.replace(rootNode, null, startMatch, null, linesInBetween, true);
    return [true, unclosedEnd - 1];
  },
};

/**
 * Curated Markdown shortcuts for an AI coding composer (Codex-style):
 * - Block shortcuts: `#`–`######` headings, `>` quote, `- [ ]` / `- [x]` checklist, `-` / `*` / `+`
 *   bullet list, `1.` ordered list, and ```` ```lang ```` fenced code block.
 * - Inline shortcuts: `` `code` ``, `***bold italic***`, `**bold**`, `*italic*`, `~~strikethrough~~`,
 *   and `[label](url)` links.
 * - Deliberately omits `_` / `__` (which collide with snake_case and Python `__dunder__` names at
 *   word boundaries) and `==` (which collides with equality comparisons in code).
 */
export const COMPOSER_TRANSFORMERS: Transformer[] = [
  HEADING,
  QUOTE,
  CHECK_LIST,
  UNORDERED_LIST,
  ORDERED_LIST,
  COMPOSER_CODE,
  INLINE_CODE,
  BOLD_ITALIC_STAR,
  BOLD_STAR,
  ITALIC_STAR,
  STRIKETHROUGH,
  CHECK_LIST_ITEM_SHORTCUT,
  LINK,
];

export interface SerializedComposerState {
  readonly text: string;
  readonly selectionStart: number;
  readonly selectionEnd: number;
  readonly hasRichFormatting: boolean;
}

function inlineDelimiters(node: LexicalNode): { open: string; close: string } {
  if (!$isTextNode(node)) return { open: "", close: "" };
  if (node.hasFormat("code")) return { open: "`", close: "`" };
  const bold = node.hasFormat("bold");
  const italic = node.hasFormat("italic");
  const strike = node.hasFormat("strikethrough");
  const emOpen = bold && italic ? "***" : bold ? "**" : italic ? "*" : "";
  const emClose = emOpen;
  const strikeOpen = strike ? "~~" : "";
  const strikeClose = strikeOpen;
  return {
    open: emOpen + strikeOpen,
    close: strikeClose + emClose,
  };
}

/**
 * Serializes the Lexical `EditorState` to the composer's string value while simultaneously
 * resolving `selectionStart` and `selectionEnd` in that string.
 *
 * - Plain `ParagraphNode`s with unformatted `TextNode`s serialize verbatim (no backslash escaping
 *   of `*`, `_`, `` ` ``, or `[` in plain text).
 * - Rich AST nodes (`HeadingNode`, `QuoteNode`, `ListNode`, `CodeNode`, `LinkNode`, and formatted
 *   `TextNode`s) serialize to their Markdown syntax.
 */
export function serializeComposerState(editorState: EditorState): SerializedComposerState {
  return editorState.read(() => {
    const root = $getRoot();
    const selection = $getSelection();
    const rangeSelection = $isRangeSelection(selection) ? selection : null;
    const anchor = rangeSelection?.anchor ?? null;
    const focus = rangeSelection?.focus ?? null;

    let out = "";
    let anchorOffset: number | null = null;
    let focusOffset: number | null = null;
    let hasRichFormatting = false;

    const checkElementPoint = (el: ElementNode, index: number) => {
      const key = el.getKey();
      if (
        anchor !== null &&
        anchor.type === "element" &&
        anchor.key === key &&
        anchor.offset === index
      ) {
        anchorOffset = out.length;
      }
      if (
        focus !== null &&
        focus.type === "element" &&
        focus.key === key &&
        focus.offset === index
      ) {
        focusOffset = out.length;
      }
    };

    const visitInlineChildren = (parent: ElementNode) => {
      const children = parent.getChildren();
      for (let i = 0; i < children.length; i++) {
        checkElementPoint(parent, i);
        const child = children[i]!;
        if ($isTextNode(child)) {
          const text = child.getTextContent();
          const { open, close } = inlineDelimiters(child);
          if (open !== "") hasRichFormatting = true;
          out += open;
          const key = child.getKey();
          if (anchor !== null && anchor.type === "text" && anchor.key === key) {
            anchorOffset = out.length + Math.min(Math.max(0, anchor.offset), text.length);
          }
          if (focus !== null && focus.type === "text" && focus.key === key) {
            focusOffset = out.length + Math.min(Math.max(0, focus.offset), text.length);
          }
          out += text;
          out += close;
        } else if ($isLinkNode(child)) {
          hasRichFormatting = true;
          out += "[";
          visitInlineChildren(child);
          out += `](${child.getURL()})`;
        } else if ($isLineBreakNode(child)) {
          out += "\n";
        } else if ($isTabNode(child)) {
          out += "\t";
        } else if ($isElementNode(child)) {
          visitInlineChildren(child);
        }
      }
      checkElementPoint(parent, children.length);
    };

    const visitList = (listNode: ListNode) => {
      hasRichFormatting = true;
      const items = listNode.getChildren();
      let firstEmitted = true;
      for (let i = 0; i < items.length; i++) {
        checkElementPoint(listNode, i);
        const item = items[i]!;
        if (!$isListItemNode(item)) continue;
        const firstChild = item.getFirstChild();
        if ($isListNode(firstChild)) {
          if (!firstEmitted) out += "\n";
          visitList(firstChild);
          firstEmitted = false;
          continue;
        }
        if (!firstEmitted) out += "\n";
        firstEmitted = false;
        const indent = "  ".repeat(Math.max(0, item.getIndent()));
        const listType = listNode.getListType();
        const prefix =
          listType === "number"
            ? `${indent}${item.getValue()}. `
            : listType === "check"
              ? `${indent}- [${item.getChecked() ? "x" : " "}] `
              : `${indent}- `;
        out += prefix;
        visitInlineChildren(item);
      }
      checkElementPoint(listNode, items.length);
    };

    const blocks = root.getChildren();
    for (let i = 0; i < blocks.length; i++) {
      checkElementPoint(root, i);
      if (i > 0) out += "\n";
      const block = blocks[i]!;
      if ($isHeadingNode(block)) {
        hasRichFormatting = true;
        const level = Math.min(6, Math.max(1, Number(block.getTag().slice(1)) || 1));
        out += `${"#".repeat(level)} `;
        visitInlineChildren(block);
      } else if ($isQuoteNode(block)) {
        hasRichFormatting = true;
        out += "> ";
        visitInlineChildren(block);
      } else if ($isListNode(block)) {
        visitList(block);
      } else if ($isCodeNode(block)) {
        hasRichFormatting = true;
        const lang = block.getLanguage() ?? "";
        out += `\`\`\`${lang}\n`;
        visitInlineChildren(block);
        out += "\n```";
      } else if ($isParagraphNode(block) || $isElementNode(block)) {
        visitInlineChildren(block);
      }
    }
    checkElementPoint(root, blocks.length);

    const resolvedAnchor = anchorOffset ?? out.length;
    const resolvedFocus = focusOffset ?? resolvedAnchor;
    return {
      text: out,
      selectionStart: Math.min(resolvedAnchor, resolvedFocus),
      selectionEnd: Math.max(resolvedAnchor, resolvedFocus),
      hasRichFormatting,
    };
  });
}

export function normalizeComposerMarkdown(value: string): string {
  return value.replace(/^(\s*-\s+)\[\](\s+)/gm, "$1[ ]$2");
}

/**
 * Populates the Lexical root from an external `value` string.
 *
 * When `parseMarkdown` is true (the default for pasted text, external fills, and rich drafts),
 * Markdown blocks and code-safe inline formats are parsed into rich Lexical AST nodes. When
 * `parseMarkdown` is false, every line is kept as a literal `ParagraphNode` + `TextNode`.
 */
export function $setComposerValue(value: string, parseMarkdown = true): void {
  const root = $getRoot();
  if (value === "") {
    root.clear();
    root.append($createParagraphNode());
    return;
  }
  if (parseMarkdown) {
    const normalized = normalizeComposerMarkdown(value);
    $convertFromMarkdownString(normalized, COMPOSER_TRANSFORMERS, root, true);
    if ($isCodeNode(root.getLastChild()) && /(?:^|\n)`{3,}[ \t]*\n*$/.test(normalized)) {
      root.append($createParagraphNode());
    }
    return;
  }
  root.clear();
  const lines = value.split("\n");
  for (const line of lines) {
    const p = $createParagraphNode();
    if (line !== "") {
      p.append($createTextNode(line));
    }
    root.append(p);
  }
}

/**
 * Maps `[rawStart, rawEnd]` offsets in the serialized string back onto a Lexical `RangeSelection`.
 */
export function $setComposerSelectionRange(rawStart: number, rawEnd: number): void {
  const root = $getRoot();
  let cursor = 0;
  let startResolved: { key: string; offset: number; type: "text" | "element" } | null = null;
  let endResolved: { key: string; offset: number; type: "text" | "element" } | null = null;

  const pointAtEndOf = (
    el: ElementNode,
  ): { key: string; offset: number; type: "text" | "element" } => {
    const last = el.getLastDescendant();
    if ($isTextNode(last)) {
      return { key: last.getKey(), offset: last.getTextContentSize(), type: "text" };
    }
    if ($isElementNode(last)) {
      return { key: last.getKey(), offset: last.getChildrenSize(), type: "element" };
    }
    return { key: el.getKey(), offset: el.getChildrenSize(), type: "element" };
  };

  const resolveInInline = (parent: ElementNode) => {
    const children = parent.getChildren();
    if (children.length === 0) {
      if (startResolved === null && rawStart <= cursor) {
        startResolved = { key: parent.getKey(), offset: 0, type: "element" };
      }
      if (endResolved === null && rawEnd <= cursor) {
        endResolved = { key: parent.getKey(), offset: 0, type: "element" };
      }
      return;
    }
    for (let i = 0; i < children.length; i++) {
      const child = children[i]!;
      if ($isTextNode(child)) {
        const text = child.getTextContent();
        const { open, close } = inlineDelimiters(child);
        cursor += open.length;
        const textStart = cursor;
        const textEnd = textStart + text.length;
        cursor = textEnd + close.length;
        if (startResolved === null && rawStart <= cursor) {
          startResolved = {
            key: child.getKey(),
            offset: Math.max(0, Math.min(text.length, rawStart - textStart)),
            type: "text",
          };
        }
        if (endResolved === null && rawEnd <= cursor) {
          endResolved = {
            key: child.getKey(),
            offset: Math.max(0, Math.min(text.length, rawEnd - textStart)),
            type: "text",
          };
        }
      } else if ($isLinkNode(child)) {
        cursor += 1;
        resolveInInline(child);
        cursor += 3 + child.getURL().length;
        if (startResolved === null && rawStart <= cursor) {
          startResolved = pointAtEndOf(child);
        }
        if (endResolved === null && rawEnd <= cursor) {
          endResolved = pointAtEndOf(child);
        }
      } else if ($isLineBreakNode(child) || $isTabNode(child)) {
        cursor += 1;
      } else if ($isElementNode(child)) {
        resolveInInline(child);
      }
    }
  };

  const resolveInList = (listNode: ListNode) => {
    const items = listNode.getChildren();
    let firstEmitted = true;
    for (const item of items) {
      if (!$isListItemNode(item)) continue;
      const firstChild = item.getFirstChild();
      if ($isListNode(firstChild)) {
        if (!firstEmitted) cursor += 1;
        resolveInList(firstChild);
        firstEmitted = false;
        continue;
      }
      if (!firstEmitted) cursor += 1;
      firstEmitted = false;
      const indent = "  ".repeat(Math.max(0, item.getIndent()));
      const listType = listNode.getListType();
      const prefix =
        listType === "number"
          ? `${indent}${item.getValue()}. `
          : listType === "check"
            ? `${indent}- [${item.getChecked() ? "x" : " "}] `
            : `${indent}- `;
      cursor += prefix.length;
      resolveInInline(item);
    }
  };

  const blocks = root.getChildren();
  for (let i = 0; i < blocks.length; i++) {
    if (i > 0) cursor += 1;
    const block = blocks[i]!;
    if ($isHeadingNode(block)) {
      const level = Math.min(6, Math.max(1, Number(block.getTag().slice(1)) || 1));
      cursor += level + 1;
      resolveInInline(block);
    } else if ($isQuoteNode(block)) {
      cursor += 2;
      resolveInInline(block);
    } else if ($isListNode(block)) {
      resolveInList(block);
    } else if ($isCodeNode(block)) {
      const lang = block.getLanguage() ?? "";
      cursor += 4 + lang.length;
      resolveInInline(block);
      cursor += 4;
      if (startResolved === null && rawStart <= cursor) {
        startResolved = pointAtEndOf(block);
      }
      if (endResolved === null && rawEnd <= cursor) {
        endResolved = pointAtEndOf(block);
      }
    } else if ($isElementNode(block)) {
      resolveInInline(block);
    }
  }

  const fallback = pointAtEndOf(root);

  const s = startResolved ?? fallback;
  const e = endResolved ?? s;
  const sel = $createRangeSelection();
  sel.anchor.set(s.key, s.offset, s.type);
  sel.focus.set(e.key, e.offset, e.type);
  $setSelection(sel);
}

function ensureDomRangeRects(): void {
  if (typeof Range === "undefined") return;
  const proto = Range.prototype as Range & {
    getBoundingClientRect?: () => DOMRect;
    getClientRects?: () => DOMRectList;
  };
  proto.getBoundingClientRect ??= () =>
    ({
      left: 0,
      top: 0,
      right: 0,
      bottom: 0,
      width: 0,
      height: 0,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    }) as DOMRect;
  proto.getClientRects ??= () => [] as unknown as DOMRectList;
}

function getOffsetInCodeNode(
  codeNode: CodeNode,
  anchorNode: LexicalNode,
  anchorOffset: number,
): number {
  let offset = 0;
  const children = codeNode.getChildren();
  if (anchorNode === codeNode) {
    for (let i = 0; i < Math.min(anchorOffset, children.length); i++) {
      offset += children[i]!.getTextContentSize();
    }
    return offset;
  }
  for (const child of children) {
    if (child === anchorNode || ($isElementNode(child) && child.isParentOf(anchorNode))) {
      return offset + Math.min(anchorOffset, child.getTextContentSize());
    }
    offset += child.getTextContentSize();
  }
  return offset;
}

function replaceCodeNodeText(codeNode: CodeNode, text: string): void {
  codeNode.clear();
  if (text === "") return;
  const lines = text.split("\n");
  for (let i = 0; i < lines.length; i++) {
    if (i > 0) codeNode.append($createLineBreakNode());
    if (lines[i] !== "") codeNode.append($createTextNode(lines[i]!));
  }
}

export function isCaretOnLastLine(editorState: EditorState): boolean {
  return editorState.read(() => {
    const root = $getRoot();
    const lastBlock = root.getLastChild();
    if (!lastBlock) return false;
    const sel = $getSelection();
    if (!$isRangeSelection(sel)) return false;
    const focusNode = sel.focus.getNode();
    if (focusNode === root) {
      return sel.focus.offset >= root.getChildrenSize() - 1;
    }
    if (focusNode.getTopLevelElement() !== lastBlock) return false;
    if ($isListNode(lastBlock)) {
      const lastItem = lastBlock.getLastChild();
      if (!lastItem || (focusNode !== lastItem && !lastItem.isParentOf(focusNode))) {
        return false;
      }
    }
    let cur: LexicalNode | null = focusNode;
    if ($isElementNode(cur) && sel.focus.type === "element") {
      const children = cur.getChildren();
      for (let i = sel.focus.offset; i < children.length; i++) {
        if ($isLineBreakNode(children[i])) return false;
      }
    }
    while (cur && cur !== lastBlock && cur !== root) {
      let sib = cur.getNextSibling();
      while (sib) {
        if ($isLineBreakNode(sib)) return false;
        sib = sib.getNextSibling();
      }
      cur = cur.getParent();
    }
    return true;
  });
}

export function scrollLexicalSelectionIntoView(rootElement: HTMLElement): void {
  if (typeof window === "undefined") return;
  if (rootElement.scrollHeight <= rootElement.clientHeight) return;
  const domSel = window.getSelection();
  if (!domSel || domSel.rangeCount === 0) return;
  const anchorNode = domSel.anchorNode;
  if (!anchorNode || !rootElement.contains(anchorNode)) return;

  const rootRect = rootElement.getBoundingClientRect();
  if (rootRect.height <= 0) return;

  const range = domSel.getRangeAt(0);
  let targetRect = range.getBoundingClientRect();
  if (targetRect.height === 0 && targetRect.top === 0) {
    const el = anchorNode instanceof HTMLElement ? anchorNode : anchorNode.parentElement;
    if (!el || el === rootElement) return;
    const elRect = el.getBoundingClientRect();
    if (elRect.height > 40) return;
    targetRect = elRect;
  }
  if (targetRect.height === 0 && targetRect.top === 0) return;

  const pad = 6;
  if (targetRect.bottom > rootRect.bottom - pad) {
    rootElement.scrollTop += targetRect.bottom - (rootRect.bottom - pad);
  } else if (targetRect.top < rootRect.top + pad) {
    rootElement.scrollTop -= rootRect.top + pad - targetRect.top;
  }
}

export interface CreateComposerLexicalOptions {
  readonly initialValue: string;
  readonly onStateChange: (
    state: SerializedComposerState,
    isUserEdit: boolean,
    onLastLine: boolean,
  ) => void;
  readonly onKeyDownIntercept?: (event: KeyboardEvent) => boolean;
  readonly onPasteIntercept?: (event: ClipboardEvent) => boolean;
}

/**
 * Creates a configured Lexical editor instance and mounts its plugins onto `rootElement`.
 */
export function mountComposerLexicalEditor(
  rootElement: HTMLElement,
  options: CreateComposerLexicalOptions,
): { editor: LexicalEditor; destroy: () => void } {
  ensureDomRangeRects();

  const editor = createEditor({
    namespace: "PenguinComposer",
    theme: COMPOSER_LEXICAL_THEME,
    nodes: [HeadingNode, QuoteNode, ListNode, ListItemNode, CodeNode, CodeHighlightNode, LinkNode],
    onError: (err) => {
      throw err;
    },
  });

  editor.update(
    () => {
      $setComposerValue(options.initialValue, true);
    },
    { tag: "external-sync", discrete: true },
  );

  editor.setRootElement(rootElement);

  const unregister = mergeRegister(
    registerRichText(editor),
    registerHistory(editor, createEmptyHistoryState(), 300),
    registerList(editor),
    registerCheckList(editor),
    registerMarkdownShortcuts(editor, COMPOSER_TRANSFORMERS),
    editor.registerCommand(KEY_ESCAPE_COMMAND, () => true, COMMAND_PRIORITY_HIGH),
    editor.registerCommand(
      KEY_DOWN_COMMAND,
      (event) => options.onKeyDownIntercept?.(event) ?? false,
      COMMAND_PRIORITY_HIGH,
    ),
    editor.registerCommand(
      KEY_ENTER_COMMAND,
      (event) => {
        if (event === null) return false;
        if (!event.shiftKey) {
          event.preventDefault();
          return true;
        }
        event.preventDefault();
        const selection = $getSelection();
        if ($isRangeSelection(selection)) {
          const anchorNode = selection.anchor.getNode();
          const topBlock = anchorNode.getTopLevelElement();
          if ($isCodeNode(topBlock)) {
            if ($isTextNode(anchorNode) && /^`{3,}\s*$/.test(anchorNode.getTextContent())) {
              const prev = anchorNode.getPreviousSibling();
              if ($isLineBreakNode(prev)) prev.remove();
              anchorNode.remove();
              const p = $createParagraphNode();
              topBlock.insertAfter(p);
              p.select();
              return true;
            }
            if (selection.isCollapsed()) {
              const codeText = topBlock.getTextContent();
              const offsetInCode = getOffsetInCodeNode(
                topBlock,
                anchorNode,
                selection.anchor.offset,
              );
              const before = codeText.slice(0, offsetInCode);
              const after = codeText.slice(offsetInCode);
              const onEmptyLine =
                /\n[ \t]*$/.test(before) && (after === "" || /^[ \t]*(?:\n|$)/.test(after));
              if (onEmptyLine) {
                const cleanBefore = before.replace(/\n[ \t]*$/, "");
                const cleanAfter = after.replace(/^[ \t]*\n?/, "");
                replaceCodeNodeText(topBlock, cleanBefore);
                const nextSibling = topBlock.getNextSibling();
                let targetParagraph: ElementNode;
                if (
                  cleanAfter.trim() === "" &&
                  $isParagraphNode(nextSibling) &&
                  nextSibling.getTextContent() === ""
                ) {
                  targetParagraph = nextSibling;
                } else {
                  targetParagraph = $createParagraphNode();
                  topBlock.insertAfter(targetParagraph);
                }
                if (cleanAfter.trim() !== "") {
                  const tempContainer = $createQuoteNode();
                  $convertFromMarkdownString(
                    normalizeComposerMarkdown(cleanAfter),
                    COMPOSER_TRANSFORMERS,
                    tempContainer,
                    true,
                  );
                  let cursorNode: LexicalNode = targetParagraph;
                  for (const child of tempContainer.getChildren()) {
                    cursorNode.insertAfter(child);
                    cursorNode = child;
                  }
                }
                targetParagraph.select();
                return true;
              }
            }
            selection.insertLineBreak();
            return true;
          }
          if ($isQuoteNode(topBlock) && topBlock.getTextContent().trim() === "") {
            const p = $createParagraphNode();
            topBlock.replace(p);
            p.select();
            return true;
          }
        }
        return editor.dispatchCommand(KEY_ENTER_COMMAND, null);
      },
      COMMAND_PRIORITY_HIGH,
    ),
    editor.registerCommand(
      PASTE_COMMAND,
      (event) => {
        if (event instanceof Event && "clipboardData" in event) {
          const clipEvent = event as ClipboardEvent;
          if (options.onPasteIntercept?.(clipEvent)) return true;
          const plain = clipEvent.clipboardData?.getData("text/plain") ?? "";
          if (plain !== "") {
            clipEvent.preventDefault();
            const sel = $getSelection();
            const anchorBlock = $isRangeSelection(sel)
              ? sel.anchor.getNode().getTopLevelElement()
              : null;
            const snap = serializeComposerState(editor.getEditorState());
            const hasMarkdownBlocks =
              /^\s*(?:#{1,6}\s|>\s|[-*+]\s|\d+\.\s|`{3,})/.test(plain) ||
              /(?:^|\n)[ \t]*`{3,}/.test(plain);
            const fenceCloseIdx =
              $isCodeNode(anchorBlock) && hasMarkdownBlocks
                ? snap.text.indexOf("\n```", snap.selectionEnd)
                : -1;
            if (fenceCloseIdx !== -1) {
              const codeBefore = snap.text.slice(0, snap.selectionStart).replace(/\n[ \t]*$/, "");
              const codeAfter = snap.text
                .slice(snap.selectionEnd, fenceCloseIdx)
                .replace(/^[ \t]*\n?/, "");
              const afterFence = snap.text.slice(fenceCloseIdx + 4).replace(/^\n/, "");
              const tailParts = [plain, codeAfter, afterFence].filter((part) => part !== "");
              const nextText = `${codeBefore}\n\`\`\`\n${tailParts.join("\n")}`;
              $setComposerValue(nextText, true);
              if (codeAfter === "" && afterFence === "") {
                $getRoot().selectEnd();
              } else {
                const caretAfter =
                  normalizeComposerMarkdown(`${codeBefore}\n\`\`\`\n`).length +
                  normalizeComposerMarkdown(plain).length;
                $setComposerSelectionRange(caretAfter, caretAfter);
              }
              return true;
            }
            const atEnd = snap.selectionEnd >= snap.text.length;
            const prefix = snap.text.slice(0, snap.selectionStart);
            const suffix = snap.text.slice(snap.selectionEnd);
            const nextText = prefix + plain + suffix;
            $setComposerValue(nextText, true);
            if (atEnd) {
              $getRoot().selectEnd();
            } else {
              const caretAfter =
                normalizeComposerMarkdown(prefix).length + normalizeComposerMarkdown(plain).length;
              $setComposerSelectionRange(caretAfter, caretAfter);
            }
            return true;
          }
        }
        return false;
      },
      COMMAND_PRIORITY_HIGH,
    ),
    editor.registerUpdateListener(({ editorState, dirtyElements, dirtyLeaves, tags }) => {
      if (tags.has("external-sync")) return;
      const isUserEdit = dirtyElements.size > 0 || dirtyLeaves.size > 0;
      const state = serializeComposerState(editorState);
      const onLastLine = isCaretOnLastLine(editorState);
      options.onStateChange(state, isUserEdit, onLastLine);
      if (isUserEdit) {
        if (onLastLine || state.selectionEnd >= state.text.length) {
          rootElement.scrollTop = rootElement.scrollHeight;
        } else {
          scrollLexicalSelectionIntoView(rootElement);
        }
      }
    }),
  );

  return {
    editor,
    destroy: () => {
      unregister();
      editor.setRootElement(null);
    },
  };
}

const SHORTCUT_TRIGGER_CHARS = new Set([" ", "*", "`", "~", ")"]);

export function applyTextareaTypingStep(
  editor: LexicalEditor,
  prevText: string,
  nextText: string,
  selEnd: number,
): boolean {
  if (nextText.length !== prevText.length + 1 || selEnd < 1 || selEnd > nextText.length) {
    return false;
  }
  const ch = nextText[selEnd - 1]!;
  if (
    !SHORTCUT_TRIGGER_CHARS.has(ch) ||
    prevText.slice(0, selEnd - 1) !== nextText.slice(0, selEnd - 1) ||
    prevText.slice(selEnd - 1) !== nextText.slice(selEnd)
  ) {
    return false;
  }
  editor.update(
    () => {
      $setComposerValue(prevText, false);
      $setComposerSelectionRange(selEnd - 1, selEnd - 1);
    },
    { discrete: true },
  );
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
  return serializeComposerState(editor.getEditorState()).hasRichFormatting;
}

export function applyTextareaCodeFenceEnter(
  editor: LexicalEditor,
  currentText: string,
  selStart: number,
  selEnd: number,
  nativeEvent: KeyboardEvent,
): boolean {
  if (selStart !== selEnd) return false;
  const lineStart = currentText.lastIndexOf("\n", selStart - 1) + 1;
  const linePrefix = currentText.slice(lineStart, selStart);
  if (!/^`{3,}[\w-]*$/.test(linePrefix)) return false;
  editor.update(
    () => {
      $setComposerValue(currentText, false);
      $setComposerSelectionRange(selStart, selEnd);
    },
    { discrete: true },
  );
  editor.dispatchCommand(KEY_ENTER_COMMAND, nativeEvent);
  editor.update(() => {}, { discrete: true });
  return serializeComposerState(editor.getEditorState()).hasRichFormatting;
}
