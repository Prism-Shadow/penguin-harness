/**
 * The composer's pieces: the card a message is written in, the chips staged above its text, the
 * one action button, and the slash list with the pickers a slash command opens. The toolbar's
 * triggers are `ToolbarTrigger` (toolbar-trigger.tsx) and the pickers behind them `MenuSelect`.
 *
 * - `ComposerCard` is one bordered card: the staged images and files (`AttachmentList`), the chip
 *   row, then the text body — a Lexical editor (`contenteditable`) backed by a synchronized
 *   textarea that grows with what is typed, up to about six lines, then scrolls — then a single
 *   toolbar row that never
 *   shares a line with the text. The toolbar's left group (a tight cluster of icon triggers, then a
 *   muted hint) is the part allowed to give way: it scrolls sideways on a narrow card, so the right
 *   group (status, model, the action button) always stays on screen. While a mode runs inside the
 *   composer (dictation), the caller's `strip` stands in for the left group — the tools and the
 *   hint give way to it — and the right group is untouched, so the action button never moves.
 *   The card is a size container, so the toolbar collapses by the card's own width rather than the
 *   viewport's; it takes the theme's input focus ring while anything inside it has focus, and
 *   carries the glass hook of the layer floating over the conversation.
 * - The card's `cover` stands on the card's own face in place of the editor while the editor
 *   cannot be used (the conversation's machine is out of reach): the editor stays mounted and
 *   keeps its place in the layout, laid out but not drawn, so the card neither changes size nor
 *   loses what was typed, staged or selected, and the cover's words take the card's own surface,
 *   border and corners in every theme. The card is as tall as the taller of the two, which is the
 *   editor at any common width. A cover that comes while the editor has focus takes it to its
 *   first control, and gives it back to the text body when it goes. The slot is a polite live
 *   region present from the first paint, so a cover is announced when it comes and its words when
 *   they change. The words are the shared cover's (`AwayCover`, feedback/away-cover), the same the
 *   dock's panels show under the same circumstance, and so is the focus hand-over.
 * - `ComposerBanner` is a notice that belongs to the composer (no model to send with yet), drawn
 *   as the card's top band through `ComposerCard`'s `banner`: inside the card's border and
 *   attached to its top edge, so it reads as part of the input box rather than as a card of its
 *   own. The tone tints the band; its action closes the row and wraps under the words on a
 *   narrow card.
 * - `ChipRow` is the row of chips above the text body (`TagInput` in the composer's place).
 * - `SendButton` is the action button: the accent square with the send arrow, or the stop square
 *   while a run can be stopped.
 * - `SlashMenu` is the list a `/` opens above the card: commands in the mono face, what each does
 *   muted after it, the keyboard's row highlighted and kept in view.
 * - `SlashPicker` is the titled panel a switch command opens in the same place, holding the
 *   caller's picker.
 *
 * The composer's behaviour — sending, slash matching, paste and drop, drafts — is the caller's;
 * these draw it.
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import type {
  ChangeEvent,
  ClipboardEvent as ReactClipboardEvent,
  FocusEvent,
  KeyboardEvent as ReactKeyboardEvent,
  ReactNode,
  Ref,
  SyntheticEvent,
  TextareaHTMLAttributes,
} from "react";
import type { LexicalEditor } from "lexical";
import { Button } from "../../actions/button/button";
import { hasCover, useCoverFocus } from "../../feedback/away-cover/away-cover";
import {
  NOTICE_TONE,
  NOTICE_TONE_CLASS,
  type NoticeStripTone,
} from "../../feedback/notice/notice-strip";
import { GlyphIcon } from "../../icons/glyph-icon/glyph-icon";
import { ICONS } from "../../icons/icons";
import { menuPanelClass } from "../../overlays/menu-panel/menu-panel";
import { TagInput } from "../../forms/tag-input/tag-input";
import { MenuTitle } from "../menu-select/menu-select";
import {
  $setComposerSelectionRange,
  $setComposerValue,
  COMPOSER_LEXICAL_THEME,
  COMPOSER_TRANSFORMERS,
  applyTextareaCodeFenceEnter,
  applyTextareaTypingStep,
  mountComposerLexicalEditor,
  scrollLexicalSelectionIntoView,
  serializeComposerState,
} from "./composer-lexical";
import type { SerializedComposerState } from "./composer-lexical";
import "./composer.css";

export {
  $setComposerSelectionRange,
  $setComposerValue,
  COMPOSER_LEXICAL_THEME,
  COMPOSER_TRANSFORMERS,
  mountComposerLexicalEditor,
  serializeComposerState,
};
export type { SerializedComposerState };

/** The text body's attributes: everything but its look and its starting height. */
export type ComposerTextareaProps = Omit<
  TextareaHTMLAttributes<HTMLTextAreaElement>,
  "className" | "rows"
> & { ref?: Ref<HTMLTextAreaElement> };

function measureLexicalContentHeight(lex: HTMLElement): number {
  const first = lex.firstElementChild;
  const last = lex.lastElementChild;
  if (!first || !last) return lex.scrollHeight;
  const firstRect = first.getBoundingClientRect();
  const lastRect = last.getBoundingClientRect();
  if (lastRect.bottom > firstRect.top) {
    return Math.ceil(lastRect.bottom - firstRect.top + 8);
  }
  return lex.scrollHeight;
}

function makeTextareaSyntheticEvent<E extends Event>(
  textarea: HTMLTextAreaElement,
  nativeEvent: E,
): unknown {
  return new Proxy(nativeEvent, {
    get(target, prop) {
      if (prop === "target" || prop === "currentTarget") return textarea;
      if (prop === "nativeEvent") return target;
      if (prop === "isDefaultPrevented") return () => target.defaultPrevented;
      if (prop === "isPropagationStopped") return () => false;
      if (prop === "persist") return () => {};
      const val = Reflect.get(target, prop, target);
      return typeof val === "function" ? val.bind(target) : val;
    },
  });
}

export function ComposerCard({
  banner,
  attachments,
  chips,
  textarea,
  resizeHandle,
  tools,
  hint,
  strip,
  actions,
  cover,
}: {
  /** A notice drawn as the card's top band (`ComposerBanner`), above everything else. */
  banner?: ReactNode;
  /** The images and files staged for the message (`AttachmentList`), first in the card. */
  attachments?: ReactNode;
  /** The chip row above the text body (`ChipRow`); nothing is drawn when absent. */
  chips?: ReactNode;
  /** The text body: a controlled textarea, two lines high to begin with. */
  textarea: ComposerTextareaProps;
  /** A handle for a caller-sized text body. The toolbar stays below it. */
  resizeHandle?: ReactNode;
  /** The icon triggers leading the toolbar, set as one tight cluster. */
  tools?: ReactNode;
  /** A muted line after them (how to reach the slash commands), shown once the card is wide. */
  hint?: string;
  /** What stands in for the tools and the hint while a mode runs (a dictation's readout). */
  strip?: ReactNode;
  /** The right group: status, model and the action button; it never shrinks. */
  actions?: ReactNode;
  /**
   * What the card shows in place of the editor while the editor cannot be used
   * (`AwayCover`); absent or null while it can. The editor stays mounted under it.
   */
  cover?: ReactNode;
}) {
  const {
    ref,
    value,
    defaultValue,
    autoFocus,
    disabled,
    readOnly,
    onChange,
    onSelect,
    onKeyDown,
    onKeyUp,
    onPaste,
    onFocus,
    onBlur,
    onScroll,
    onCompositionStart,
    onCompositionEnd,
    ...text
  } = textarea;
  const covered = hasCover(cover);
  const editorRef = useRef<HTMLDivElement>(null);
  const coverRef = useRef<HTMLDivElement>(null);
  const boxRef = useRef<HTMLTextAreaElement | null>(null);
  const lexicalRootRef = useRef<HTMLDivElement | null>(null);
  const lexicalEditorRef = useRef<LexicalEditor | null>(null);
  const [richActive, setRichActive] = useState(false);
  const richActiveRef = useRef(false);
  richActiveRef.current = richActive;
  const coverFocus = useCoverFocus(covered, editorRef, coverRef, () =>
    richActiveRef.current ? lexicalRootRef.current : boxRef.current,
  );

  const controlled = typeof value === "string";
  const [uncontrolledText, setUncontrolledText] = useState(() =>
    typeof defaultValue === "string" ? defaultValue : "",
  );
  const currentText = controlled ? value : uncontrolledText;
  const [composing, setComposing] = useState(false);

  const lastEmittedValueRef = useRef(currentText);
  const hasRichFormattingRef = useRef(false);
  const internalSelectionSyncRef = useRef(false);
  const initialAutoFocusRef = useRef(Boolean(autoFocus));
  const savedLexScrollTopRef = useRef(0);
  const stickToBottomRef = useRef(false);

  const handlersRef = useRef({
    controlled,
    onChange,
    onSelect,
    onKeyDown,
    onPaste,
  });
  handlersRef.current = {
    controlled,
    onChange,
    onSelect,
    onKeyDown,
    onPaste,
  };

  const setBoxRef = useCallback(
    (node: HTMLTextAreaElement | null) => {
      if (node !== null) {
        node.setSelectionRange = (
          start: number | null,
          end: number | null,
          direction?: "forward" | "backward" | "none",
        ) => {
          HTMLTextAreaElement.prototype.setSelectionRange.call(node, start, end, direction);
          if (!internalSelectionSyncRef.current && lexicalEditorRef.current !== null) {
            const s = start ?? 0;
            const e = end ?? s;
            lexicalEditorRef.current.update(
              () => {
                $setComposerSelectionRange(s, e);
              },
              { tag: "external-sync", discrete: true },
            );
          }
        };
      }
      boxRef.current = node;
      if (typeof ref === "function") ref(node);
      else if (ref !== undefined && ref !== null) {
        (ref as { current: HTMLTextAreaElement | null }).current = node;
      }
    },
    [ref],
  );

  useLayoutEffect(() => {
    const rootEl = lexicalRootRef.current;
    if (rootEl === null) return;

    const { editor, destroy } = mountComposerLexicalEditor(rootEl, {
      initialValue: lastEmittedValueRef.current,
      onStateChange: (state, isUserEdit, onLastLine) => {
        hasRichFormattingRef.current = state.hasRichFormatting;
        if (richActiveRef.current !== state.hasRichFormatting) {
          richActiveRef.current = state.hasRichFormatting;
          setRichActive(state.hasRichFormatting);
        }
        if (isUserEdit) {
          const atEnd = onLastLine || state.selectionEnd >= state.text.length;
          stickToBottomRef.current = atEnd;
          if (atEnd) {
            rootEl.scrollTop = rootEl.scrollHeight;
          } else {
            scrollLexicalSelectionIntoView(rootEl);
          }
          savedLexScrollTopRef.current = rootEl.scrollTop;
        }
        const box = boxRef.current;
        if (box !== null) {
          const proto = HTMLTextAreaElement.prototype;
          const setter = Object.getOwnPropertyDescriptor(proto, "value")?.set;
          if (setter && box.value !== state.text) {
            setter.call(box, state.text);
          }
          internalSelectionSyncRef.current = true;
          try {
            box.setSelectionRange(state.selectionStart, state.selectionEnd);
          } finally {
            internalSelectionSyncRef.current = false;
          }
          if (state.hasRichFormatting) {
            box.scrollTop = rootEl.scrollTop;
          }
        }
        const {
          controlled: isControlled,
          onChange: handleChange,
          onSelect: handleSelect,
        } = handlersRef.current;
        if (state.text !== lastEmittedValueRef.current || isUserEdit) {
          const textChanged = state.text !== lastEmittedValueRef.current;
          lastEmittedValueRef.current = state.text;
          if (!isControlled) setUncontrolledText(state.text);
          if (textChanged && box !== null && handleChange) {
            const ev = makeTextareaSyntheticEvent(
              box,
              new Event("input", { bubbles: true }),
            ) as ChangeEvent<HTMLTextAreaElement>;
            handleChange(ev);
          }
        } else if (box !== null && handleSelect) {
          const ev = makeTextareaSyntheticEvent(
            box,
            new Event("select", { bubbles: true }),
          ) as SyntheticEvent<HTMLTextAreaElement>;
          handleSelect(ev);
        }
      },
      onKeyDownIntercept: (nativeEvent) => {
        const box = boxRef.current;
        const handleKeyDown = handlersRef.current.onKeyDown;
        if (box === null || !handleKeyDown) return false;
        const currentEditor = lexicalEditorRef.current;
        if (currentEditor !== null) {
          const snap = serializeComposerState(currentEditor.getEditorState());
          internalSelectionSyncRef.current = true;
          try {
            box.setSelectionRange(snap.selectionStart, snap.selectionEnd);
          } finally {
            internalSelectionSyncRef.current = false;
          }
        }
        const ev = makeTextareaSyntheticEvent(
          box,
          nativeEvent,
        ) as ReactKeyboardEvent<HTMLTextAreaElement>;
        handleKeyDown(ev);
        return nativeEvent.defaultPrevented;
      },
      onPasteIntercept: (nativeEvent) => {
        const box = boxRef.current;
        const handlePaste = handlersRef.current.onPaste;
        if (box === null || !handlePaste) return false;
        const ev = makeTextareaSyntheticEvent(
          box,
          nativeEvent,
        ) as ReactClipboardEvent<HTMLTextAreaElement>;
        handlePaste(ev);
        return nativeEvent.defaultPrevented;
      },
    });

    lexicalEditorRef.current = editor;
    const initialSnap = serializeComposerState(editor.getEditorState());
    hasRichFormattingRef.current = initialSnap.hasRichFormatting;
    if (initialSnap.hasRichFormatting) {
      richActiveRef.current = true;
      setRichActive(true);
    }
    if (initialAutoFocusRef.current) {
      if (initialSnap.hasRichFormatting) {
        rootEl.focus();
      } else {
        boxRef.current?.focus();
      }
    }
    return () => {
      lexicalEditorRef.current = null;
      destroy();
    };
  }, []);

  useLayoutEffect(() => {
    const box = boxRef.current;
    const lex = lexicalRootRef.current;
    if (richActive) {
      if (box !== null && lex !== null && document.activeElement === box) {
        lex.focus();
      }
    } else if (box !== null && lex !== null && lex.contains(document.activeElement)) {
      box.focus();
    }
  }, [richActive]);

  useLayoutEffect(() => {
    const box = boxRef.current;
    const lex = lexicalRootRef.current;
    if (box === null || lex === null) return;
    if (richActive && !resizeHandle && currentText !== "") {
      const richHeight = Math.min(measureLexicalContentHeight(lex), 176);
      box.style.minHeight = richHeight > 60 ? `${richHeight}px` : "";
      if (stickToBottomRef.current) {
        lex.scrollTop = lex.scrollHeight;
        savedLexScrollTopRef.current = lex.scrollTop;
      } else if (lex.scrollTop === 0 && savedLexScrollTopRef.current > 0) {
        lex.scrollTop = savedLexScrollTopRef.current;
        scrollLexicalSelectionIntoView(lex);
        savedLexScrollTopRef.current = lex.scrollTop;
      } else {
        savedLexScrollTopRef.current = lex.scrollTop;
      }
      box.scrollTop = lex.scrollTop;
    } else {
      box.style.minHeight = "";
      savedLexScrollTopRef.current = 0;
      stickToBottomRef.current = false;
    }
  }, [richActive, currentText, resizeHandle]);

  useEffect(() => {
    const editor = lexicalEditorRef.current;
    if (editor === null) return;
    const editable = !disabled && !readOnly;
    if (editor.isEditable() !== editable) {
      editor.setEditable(editable);
    }
  }, [disabled, readOnly]);

  useLayoutEffect(() => {
    const editor = lexicalEditorRef.current;
    if (editor === null || currentText === lastEmittedValueRef.current) return;
    lastEmittedValueRef.current = currentText;
    editor.update(
      () => {
        $setComposerValue(currentText, true);
      },
      { tag: "external-sync", discrete: true },
    );
    const snap = serializeComposerState(editor.getEditorState());
    lastEmittedValueRef.current = snap.text;
    hasRichFormattingRef.current = snap.hasRichFormatting;
    if (richActiveRef.current !== snap.hasRichFormatting) {
      richActiveRef.current = snap.hasRichFormatting;
      setRichActive(snap.hasRichFormatting);
    }
  }, [currentText]);

  return (
    <div
      data-slot="composer"
      {...(covered ? { "data-covered": "" } : {})}
      className="ui-glass @container grid rounded-lg border border-line-emphasis bg-surface px-2.5 pb-2 pt-2 transition-[border-color,box-shadow] duration-200 focus-within:border-fg-muted focus-within:ring-2 focus-within:ring-fg-subtle/30"
    >
      {/* The editor and the cover share one cell, so the card keeps the editor's size under a
          cover; the editor is laid out but not drawn, which also takes it out of the Tab order
          and the accessibility tree. Corners inherited, so the banner's band keeps the card's. */}
      <div
        ref={editorRef}
        className={`col-start-1 row-start-1 min-w-0 rounded-[inherit] ${covered ? "invisible" : ""}`}
      >
        {banner !== undefined && banner !== null && banner !== false && (
          // Out to the card's border on three sides, clipped to its top corners whatever radius the
          // theme gives the card, and ruled off from the text below.
          <div className="-mx-2.5 -mt-2 mb-2 overflow-hidden rounded-t-[inherit] border-b border-line-muted">
            {banner}
          </div>
        )}
        {attachments !== undefined && attachments !== null && (
          <div className="mb-2">{attachments}</div>
        )}
        {chips}
        <div
          data-slot="composer-editor"
          data-composing={composing}
          data-rich={richActive}
          className="composer-editor relative min-w-0"
        >
          <textarea
            ref={setBoxRef}
            rows={2}
            tabIndex={richActive ? -1 : undefined}
            aria-hidden={richActive ? "true" : undefined}
            disabled={disabled}
            readOnly={readOnly}
            {...(value !== undefined ? { value } : {})}
            {...(defaultValue !== undefined ? { defaultValue } : {})}
            onChange={(e) => {
              const prevText = lastEmittedValueRef.current;
              const nextVal = e.currentTarget.value;
              const selEnd = e.currentTarget.selectionEnd ?? nextVal.length;
              lastEmittedValueRef.current = nextVal;
              if (!controlled) setUncontrolledText(nextVal);
              const editor = lexicalEditorRef.current;
              if (editor !== null) {
                const triggeredRich =
                  !composing && applyTextareaTypingStep(editor, prevText, nextVal, selEnd);
                if (!triggeredRich) {
                  if (nextVal === "") {
                    hasRichFormattingRef.current = false;
                    if (richActiveRef.current) {
                      richActiveRef.current = false;
                      setRichActive(false);
                    }
                  }
                  const atEnd = selEnd >= nextVal.length;
                  const targetOffset = atEnd ? Number.MAX_SAFE_INTEGER : selEnd;
                  editor.update(
                    () => {
                      $setComposerValue(nextVal, true);
                      $setComposerSelectionRange(targetOffset, targetOffset);
                    },
                    { tag: "external-sync", discrete: true },
                  );
                  const snap = serializeComposerState(editor.getEditorState());
                  if (snap.hasRichFormatting && snap.text !== nextVal) {
                    lastEmittedValueRef.current = snap.text;
                    if (!controlled) setUncontrolledText(snap.text);
                    const setter = Object.getOwnPropertyDescriptor(
                      HTMLTextAreaElement.prototype,
                      "value",
                    )?.set;
                    if (setter) setter.call(e.currentTarget, snap.text);
                  }
                  hasRichFormattingRef.current = snap.hasRichFormatting;
                  if (richActiveRef.current !== snap.hasRichFormatting) {
                    richActiveRef.current = snap.hasRichFormatting;
                    setRichActive(snap.hasRichFormatting);
                  }
                  if (snap.hasRichFormatting && lexicalRootRef.current !== null && atEnd) {
                    stickToBottomRef.current = true;
                    lexicalRootRef.current.scrollTop = lexicalRootRef.current.scrollHeight;
                    savedLexScrollTopRef.current = lexicalRootRef.current.scrollTop;
                  }
                }
              }
              onChange?.(e);
            }}
            onSelect={onSelect}
            onKeyDown={(e) => {
              onKeyDown?.(e);
              if (
                !e.defaultPrevented &&
                e.key === "Enter" &&
                e.shiftKey &&
                !composing &&
                !e.nativeEvent.isComposing &&
                lexicalEditorRef.current !== null
              ) {
                const start = e.currentTarget.selectionStart ?? 0;
                const end = e.currentTarget.selectionEnd ?? start;
                if (
                  applyTextareaCodeFenceEnter(
                    lexicalEditorRef.current,
                    e.currentTarget.value,
                    start,
                    end,
                    e.nativeEvent,
                  )
                ) {
                  e.preventDefault();
                }
              }
            }}
            onKeyUp={onKeyUp}
            onPaste={onPaste}
            onFocus={(e) => {
              if (richActiveRef.current && lexicalRootRef.current !== null) {
                lexicalRootRef.current.focus();
                return;
              }
              onFocus?.(e);
            }}
            onBlur={onBlur}
            onScroll={(e) => {
              if (!richActiveRef.current && lexicalRootRef.current !== null) {
                lexicalRootRef.current.scrollTop = e.currentTarget.scrollTop;
              }
              onScroll?.(e);
            }}
            onCompositionStart={(e) => {
              setComposing(true);
              onCompositionStart?.(e);
            }}
            onCompositionEnd={(e) => {
              setComposing(false);
              onCompositionEnd?.(e);
            }}
            {...text}
            className={`${resizeHandle ? "" : "max-h-44"} composer-textarea block min-h-[60px] w-full resize-none bg-transparent px-1 py-0.5 font-sans text-base leading-6 placeholder:text-fg-subtle focus:outline-none disabled:cursor-not-allowed disabled:opacity-60 ${richActive ? "pointer-events-none opacity-0" : ""}`}
          />
          <div
            ref={lexicalRootRef}
            data-slot="composer-lexical"
            data-lexical-editor="true"
            data-empty={currentText === "" && !composing ? "true" : "false"}
            data-disabled={disabled ? "true" : "false"}
            data-placeholder={text.placeholder ?? ""}
            contentEditable={!disabled && !readOnly}
            role="textbox"
            aria-multiline="true"
            aria-label={text["aria-label"] ?? text.placeholder}
            aria-placeholder={text.placeholder}
            aria-disabled={disabled}
            aria-readonly={readOnly}
            aria-invalid={text["aria-invalid"]}
            aria-describedby={text["aria-describedby"]}
            aria-keyshortcuts={text["aria-keyshortcuts"]}
            aria-description={text["aria-description"]}
            spellCheck={text.spellCheck}
            style={text.style}
            suppressContentEditableWarning
            onFocus={(e) => {
              const box = boxRef.current;
              if (box !== null && onFocus) {
                onFocus(
                  makeTextareaSyntheticEvent(box, e.nativeEvent) as FocusEvent<HTMLTextAreaElement>,
                );
              }
            }}
            onBlur={(e) => {
              const box = boxRef.current;
              if (box !== null && onBlur) {
                onBlur(
                  makeTextareaSyntheticEvent(box, e.nativeEvent) as FocusEvent<HTMLTextAreaElement>,
                );
              }
            }}
            onScroll={(e) => {
              if (richActiveRef.current) {
                savedLexScrollTopRef.current = e.currentTarget.scrollTop;
                const el = e.currentTarget;
                stickToBottomRef.current = el.scrollHeight - el.scrollTop - el.clientHeight <= 8;
                if (boxRef.current !== null) {
                  boxRef.current.scrollTop = el.scrollTop;
                }
              }
            }}
            onKeyUp={(e) => {
              const box = boxRef.current;
              if (box !== null && onKeyUp) {
                onKeyUp(
                  makeTextareaSyntheticEvent(
                    box,
                    e.nativeEvent,
                  ) as ReactKeyboardEvent<HTMLTextAreaElement>,
                );
              }
            }}
            onCompositionStart={(e) => {
              setComposing(true);
              const box = boxRef.current;
              if (box !== null && onCompositionStart) {
                onCompositionStart(
                  makeTextareaSyntheticEvent(box, e.nativeEvent) as unknown as Parameters<
                    NonNullable<typeof onCompositionStart>
                  >[0],
                );
              }
            }}
            onCompositionEnd={(e) => {
              setComposing(false);
              const box = boxRef.current;
              if (box !== null && onCompositionEnd) {
                onCompositionEnd(
                  makeTextareaSyntheticEvent(box, e.nativeEvent) as unknown as Parameters<
                    NonNullable<typeof onCompositionEnd>
                  >[0],
                );
              }
            }}
            className={`composer-lexical absolute inset-0 block overflow-y-auto px-1 py-0.5 font-sans text-base leading-6 text-fg focus:outline-none ${richActive ? "" : "pointer-events-none opacity-0"}`}
          />
        </div>
        {resizeHandle}
        <div className="mt-1 flex items-center justify-between gap-2 text-xs">
          <div className="no-scrollbar flex min-w-0 flex-1 items-center gap-2 overflow-x-auto">
            {strip !== undefined && strip !== null ? (
              strip
            ) : (
              <>
                <div className="flex shrink-0 items-center gap-px">{tools}</div>
                {hint !== undefined && hint !== "" && (
                  <span
                    data-tooltip={hint}
                    data-tooltip-content="text"
                    className="hidden min-w-0 truncate text-fg-subtle @lg:block"
                  >
                    {hint}
                  </span>
                )}
              </>
            )}
          </div>
          <div className="flex shrink-0 items-center gap-2">{actions}</div>
        </div>
      </div>
      <div
        ref={coverRef}
        data-slot="cover"
        role="status"
        onFocus={coverFocus.onFocus}
        onBlur={coverFocus.onBlur}
        tabIndex={covered ? -1 : undefined}
        className={`col-start-1 row-start-1 flex min-w-0 items-center justify-center focus:outline-none ${covered ? "" : "pointer-events-none"}`}
      >
        {covered && cover}
      </div>
    </div>
  );
}

/** A notice in the composer's top band: the tone's tint, the words, and an optional action. */
export function ComposerBanner({
  tone = "attention",
  action,
  children,
}: {
  tone?: NoticeStripTone;
  /** A button closing the row, in the accent. */
  action?: { label: string; onClick: () => void };
  children: ReactNode;
}) {
  return (
    <div
      data-slot="banner"
      data-tone={NOTICE_TONE[tone]}
      role="status"
      className={`flex flex-wrap items-center justify-between gap-x-3 gap-y-2 px-3 py-2 text-sm ${NOTICE_TONE_CLASS[tone]}`}
    >
      <span className="min-w-0">{children}</span>
      {action !== undefined && (
        <Button size="sm" variant="primary" onClick={action.onClick}>
          {action.label}
        </Button>
      )}
    </div>
  );
}

/** The chip row above the composer's text body. */
export function ChipRow(props: Omit<Parameters<typeof TagInput>[0], "className">) {
  return <TagInput {...props} className="mb-1" />;
}

/**
 * The composer's one action button. `send` is the accent square with the up arrow, greyed while
 * there is nothing to send; `stop` is a neutral square holding the stop mark in the danger ink,
 * never disabled — a run can always be stopped.
 */
export function SendButton({
  action,
  label,
  disabled = false,
  onClick,
}: {
  action: "send" | "stop";
  /** The accessible name and tooltip: what pressing it does now (send, steer, queue, stop). */
  label: string;
  disabled?: boolean;
  onClick: () => void;
}) {
  const stop = action === "stop";
  return (
    <button
      type="button"
      data-tooltip={label}
      aria-label={label}
      disabled={stop ? false : disabled}
      onClick={onClick}
      className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-md transition-colors duration-150 ${
        stop
          ? "bg-fill-neutral text-tone-danger-fg hover:bg-tone-danger-bg"
          : "bg-accent text-accent-fg hover:bg-accent-hover disabled:cursor-not-allowed disabled:bg-line disabled:text-fg-subtle"
      }`}
    >
      {stop ? (
        <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden className="block">
          <rect x="2" y="2" width="10" height="10" rx="2" fill="currentColor" />
        </svg>
      ) : (
        // The send arrow on its filled button keeps a heavier line than the family's, whatever
        // the theme's weight: it is the one glyph the eye looks for in the composer.
        <GlyphIcon d={ICONS.arrowUp} size={17} className="[--ui-icon-stroke:2]" />
      )}
    </button>
  );
}

/** One command in the slash list. */
export interface SlashMenuItem {
  /** The command as typed, `/compact`. */
  command: string;
  /** What it does; a long one truncates, whole in its tooltip. */
  description: string;
}

/** Slash command choices. The highlighted command follows keyboard navigation into view. */
export function SlashMenuRows({
  items,
  active,
  onActiveChange,
  onRun,
}: {
  items: readonly SlashMenuItem[];
  /** The highlighted row's index. */
  active: number;
  /** The pointer moved onto a row. */
  onActiveChange: (index: number) => void;
  /** A row was pressed. */
  onRun: (index: number) => void;
}) {
  return items.map((item, i) => (
    <button
      key={item.command}
      type="button"
      ref={i === active ? (el) => el?.scrollIntoView({ block: "nearest" }) : undefined}
      onMouseEnter={() => onActiveChange(i)}
      onClick={() => onRun(i)}
      className={`flex w-full items-center gap-2 px-3 py-1.5 text-left text-sm ${
        i === active ? "bg-line-muted" : ""
      }`}
    >
      <span className="shrink-0 font-mono text-fg">{item.command}</span>
      <span
        data-tooltip={item.description}
        data-tooltip-content="text"
        className="min-w-0 flex-1 truncate text-xs text-fg-muted"
      >
        {item.description}
      </span>
    </button>
  ));
}

/** Draw the rows above an unclipped composer, within the height available there. */
export function SlashMenu({
  maxHeight,
  ...rows
}: Parameters<typeof SlashMenuRows>[0] & { maxHeight?: number }) {
  return (
    <div
      style={{ maxHeight }}
      className={`ui-glass ${menuPanelClass} absolute bottom-full left-0 z-menu mb-1.5 w-80 max-w-[calc(100vw-2rem)] overscroll-contain`}
    >
      <SlashMenuRows {...rows} />
    </div>
  );
}

/**
 * The panel a switch command opens where the slash list was: a title bar naming the switch, then
 * the caller's picker. It has no trigger of its own, so dismissing it (a click outside, Escape) is
 * the caller's; `ref` is the panel, for that outside test.
 */
export function SlashPicker({
  title,
  maxHeight,
  ref,
  children,
}: {
  title: ReactNode;
  maxHeight?: number;
  ref?: Ref<HTMLDivElement>;
  children: ReactNode;
}) {
  return (
    <div
      ref={ref}
      style={{ maxHeight }}
      className="anim-pop absolute bottom-full left-0 z-menu mb-1.5 flex w-80 max-w-[calc(100vw-2rem)] flex-col overflow-hidden rounded-md border border-line bg-overlay py-1 shadow-lg"
    >
      <MenuTitle>{title}</MenuTitle>
      {children}
    </div>
  );
}
