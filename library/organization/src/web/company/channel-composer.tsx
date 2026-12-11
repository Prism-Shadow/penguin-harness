/**
 * A channel's composer: a growing textarea (Enter sends, Shift+Enter breaks the line, an
 * IME's accepting Enter never sends), the send button, and the `@` autocomplete — a listbox
 * panel standing above the box, drawn as the kit's popover surface, listing
 * the channel's own members — employees with their titles, then people, then everyone —
 * ranked against what was typed (by id or by name), walked with the arrow keys and picked with
 * Enter or Tab. Escape, or leaving the box, dismisses the panel for that token until it changes.
 *
 * The panel is composed rather than the kit's Popover: the kit's overlays move focus into
 * themselves, and here the focus must stay in the box while the walk is the box's own
 * (aria-activedescendant).
 *
 * A pick writes the name the message will render (`@Ada Lovelace`), not the id the server
 * resolves: the draft tracks each picked mention as a range and the send converts it back
 * (mention-draft.ts has the rules). A mention is one block — an edit that reaches into it
 * takes all of it, and the caret steps over it — tinted the way a sent chip is by a layer
 * drawn behind the transparent textarea: the same box, font and wrapping, with the text itself
 * invisible, so only the tint shows through and the textarea keeps native caret, selection,
 * IME and undo.
 *
 * The browser's undo stack is why the block's edits are made the way they are. A value written
 * from script leaves that stack stale: Ctrl+Z then does nothing, and a redo can bring back text
 * from before the write.
 *
 * - Backspace at a mention's end and Delete at its start are replaced, before the browser acts,
 *   by a native delete of the whole mention — one step on that stack, so Ctrl+Z restores it.
 * - Any other edit that reaches into a mention (a word delete, a keyboard app's edit) is widened
 *   after the fact and written back, which costs the undo steps before it.
 * - An undo or redo is never written back. It restores only text, so when that text is one the
 *   draft held with mentions, a short history puts the mentions back.
 * - Nothing is written back while an input method is composing, since that breaks the
 *   composition; the widening waits for compositionend.
 *
 * The clipboard carries a mention as its name, which notifies nobody. So a copy, a cut or a drag
 * of text that holds mentions also writes them in a clipboard type of this app's own, and a
 * paste or a drop of that text puts them back once the box has inserted it: the insertion stays
 * the browser's own, and so does its undo step. A cut deletes its selection itself, natively,
 * since writing the clipboard means cancelling the browser's cut.
 *
 * The unsent text is the caller's to keep (channel-draft.ts): the box starts from
 * `initialText` and reports every edit, so leaving the channel does not lose what was typed.
 * The caller remounts the composer per channel, which is what makes `initialText` apply.
 *
 * The keys are named in the placeholder and nothing is rendered under the box, the way
 * development mode's chat input reads: a line of hint below the composer is read once and
 * then costs a row of the stream on every later visit.
 */
import {
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ClipboardEvent as ReactClipboardEvent,
  type DragEvent as ReactDragEvent,
  type KeyboardEvent as ReactKeyboardEvent,
} from "react";

import { Button, Spinner } from "@prismshadow/penguin-kit";
import { SendHorizontalIcon } from "lucide-react";
import { S, fitTextarea } from "@prismshadow/penguin-web/internal";

import { PrincipalChip } from "./shared";
import {
  mentionInsertId,
  mentionLabel,
  mentionQueryAt,
  rankMentionCandidates,
  type MentionCandidate,
  type MentionKind,
} from "./channel-mentions";

import {
  EMPTY_DRAFT,
  MENTION_CLIP_TYPE,
  draftApplyClip,
  draftApplyEdit,
  draftFollowEdit,
  draftInsertMention,
  draftRecall,
  draftRemember,
  draftSegments,
  draftSlice,
  draftSnapSelection,
  draftWireText,
  mentionCovers,
  mentionDeletedByKey,
  parseClip,
  serializeClip,
  type DraftClip,
  type DraftHistory,
  type MentionDraft,
} from "./mention-draft";

/**
 * The box grows with the draft up to this many pixels, then scrolls inside — the same cap the
 * development-mode composer sets in chat-input.tsx, and deliberately a pixel count rather than
 * `max-h-40`: the root font is the reader's own (14 to 20px, `TEXT_SIZE_PX` in
 * @prismshadow/penguin-ui/boot), so a rem cap would let the box eat a different share of the
 * stream at each scale. `max-h-40` is only the outer guard; this is the one that binds.
 */
const MAX_BOX_PX = 160;

/**
 * The box's text metrics, shared by the textarea and the highlight layer behind it: any
 * difference in padding, border, font or line height would wrap the two differently and slide
 * the tint off its name.
 */
const BOX_METRICS = "rounded-lg border px-3 py-[9px] text-sm leading-5";

/**
 * The native events React's onSelect reports for a selection a pointer made: it holds the event
 * back while a button is down and fires on release. Keys and input methods arrive as
 * `keydown`, `keyup` or `selectionchange`.
 */
const POINTER_SELECT = new Set(["mouseup", "contextmenu", "dragend"]);

function kindTitle(kind: MentionKind): string {
  if (kind === "employee") return S.company.channels.employees;
  if (kind === "member") return S.company.channels.members;
  return S.company.channels.mentionAll;
}

export function ChannelComposer({
  candidates,
  names,
  initialText = "",
  onTextChange,
  onSend,
}: {
  candidates: readonly MentionCandidate[];
  names: ReadonlyMap<string, string>;
  /** The draft this channel was left with. Read once, at mount. */
  initialText?: string;
  /** Every change of the box's text, the clearing after a send included. */
  onTextChange?: (text: string) => void;
  /** Sends the draft; resolves true once it is in the stream (the draft is then cleared). */
  onSend: (text: string) => Promise<boolean>;
}) {
  const [draft, setDraftState] = useState<MentionDraft>(() => ({
    text: initialText,
    mentions: [],
  }));
  const text = draft.text;
  const [caret, setCaret] = useState(initialText.length);
  const setDraft = (next: MentionDraft) => {
    setDraftState(next);
    onTextChange?.(draftWireText(next));
  };
  const [highlight, setHighlight] = useState(0);
  /** The `start:query` token Escape dismissed the panel for; typing on changes the token and reopens it. */
  const [dismissed, setDismissed] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const layerRef = useRef<HTMLDivElement>(null);
  const listId = useId();
  const segments = useMemo(() => draftSegments(draft), [draft]);
  /** The rendered draft, for the native beforeinput listener. */
  const draftRef = useRef(draft);
  const draftHistory = useRef<DraftHistory>([]);
  /** Where the selection's focus stood after the last change: where a keyboard move starts from. */
  const focusAt = useRef(0);
  /** The caret to set once React has written a widened value back. */
  const pendingCaret = useRef<number | null>(null);
  /** The draft when an input method started composing; null while none is. */
  const composingFrom = useRef<MentionDraft | null>(null);
  /** The clip a paste or a drop is about to insert, and the input type that will insert it. */
  const incoming = useRef<{ inputType: string; clip: DraftClip } | null>(null);

  // A caret right after a picked mention (its trailing space deleted) would read its name as
  // a query; an `@` inside a mention's name is not a new one either.
  const typed = mentionQueryAt(text, caret);
  const mention = typed !== null && !mentionCovers(draft, typed.start) ? typed : null;
  const suggestions = mention === null ? [] : rankMentionCandidates(candidates, mention.query);
  const tokenKey = mention === null ? null : `${mention.start}:${mention.query}`;
  const panelOpen = mention !== null && suggestions.length > 0 && dismissed !== tokenKey;
  const active = suggestions[Math.min(highlight, Math.max(0, suggestions.length - 1))];

  /**
   * Keeps the highlight layer on the textarea's lines: its scroll offset, and the width a
   * vertical scrollbar takes once the draft outgrows the cap — the layer has none of its own,
   * so without the extra padding it would wrap a few characters later than the box.
   */
  const syncLayer = () => {
    const el = inputRef.current;
    const layer = layerRef.current;
    if (!el || !layer) return;
    const scrollbar = el.offsetWidth - el.clientWidth - 2 * el.clientLeft;
    layer.style.paddingRight = scrollbar > 0 ? `calc(0.75rem + ${scrollbar}px)` : "";
    layer.scrollTop = el.scrollTop;
  };

  // The box follows its content up to the cap, so a long draft stays in view without a
  // scrollbar appearing at the second line. `scrollHeight` is content + padding and the box
  // is border-box, so the border has to be added back — without it every line would be set
  // 2px short and the box would scroll against itself from the very first one.
  //
  // The resting height is not set here: `min-h-10` on the box and `h-10` on the button are the
  // same 2.5rem, so an empty or single-line draft sits exactly as tall as the Send button at
  // every font scale, and `min-height` outranks the height written below. The row is
  // `items-end`, so the button stays welded to the box's bottom edge as the box grows. The
  // measurement holds the box's wrapper at its height (see textarea-fit.ts), so the channel's
  // message list above is never resized by the collapse and keeps its place on every keystroke.
  useLayoutEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    fitTextarea(el, (box) =>
      Math.min(box.scrollHeight + box.offsetHeight - box.clientHeight, MAX_BOX_PX),
    );
    syncLayer();
  }, [text]);

  useLayoutEffect(() => {
    draftRef.current = draft;
    draftHistory.current = draftRemember(draftHistory.current, draft);
    const at = pendingCaret.current;
    if (at !== null) {
      pendingCaret.current = null;
      inputRef.current?.setSelectionRange(at, at);
    }
  }, [draft]);

  /** Takes an edit's result; a text that differs from what the box shows is written back, caret included. */
  const takeEdit = (result: { draft: MentionDraft; caret: number }, shown: string) => {
    setDraft(result.draft);
    setCaret(result.caret);
    focusAt.current = result.caret;
    if (result.draft.text !== shown) pendingCaret.current = result.caret;
  };

  // Backspace at a mention's end, Delete at its start: the whole mention, deleted natively.
  // React's onBeforeInput does not fire for deletions, hence the native listener; the refs keep
  // it current without re-attaching.
  useEffect(() => {
    const el = inputRef.current;
    if (el === null) return;
    const onBeforeInput = (e: InputEvent) => {
      if (!e.cancelable || composingFrom.current !== null) return;
      const span = mentionDeletedByKey(
        draftRef.current,
        e.inputType,
        el.selectionStart,
        el.selectionEnd,
      );
      if (span === null) return;
      e.preventDefault();
      el.setSelectionRange(span.start, span.end);
      // execCommand is deprecated but still the only way to edit onto the native undo stack;
      // the input event it fires reaches onChange as the key's own would have.
      if (document.execCommand?.("delete")) return;
      const value = el.value.slice(0, span.start) + el.value.slice(span.end);
      takeEdit(draftApplyEdit(draftRef.current, value, span.start), el.value);
    };
    el.addEventListener("beforeinput", onBeforeInput);
    return () => el.removeEventListener("beforeinput", onBeforeInput);
  }, []);

  /**
   * The name a mention of this token shows: exactly what a sent message's chip renders
   * (channel-markdown). A pick writes it, and a pasted mention must still read it.
   */
  const labelOf = (wire: string) => mentionLabel(wire, names, S.company.principalAll);

  const pick = (c: MentionCandidate) => {
    if (mention === null) return;
    const wire = mentionInsertId(c, candidates);
    const next = draftInsertMention(draft, mention.start, caret, labelOf(wire), wire);
    setDraft(next.draft);
    setCaret(next.caret);
    focusAt.current = next.caret;
    setHighlight(0);
    requestAnimationFrame(() => {
      const el = inputRef.current;
      if (el) {
        el.focus();
        el.setSelectionRange(next.caret, next.caret);
      }
    });
  };

  const send = async () => {
    if (text.trim() === "" || sending) return;
    const body = draftWireText(draft).trim();
    setSending(true);
    try {
      if (await onSend(body)) {
        setDraft(EMPTY_DRAFT);
        setCaret(0);
        focusAt.current = 0;
      }
    } finally {
      setSending(false);
      requestAnimationFrame(() => inputRef.current?.focus());
    }
  };

  const onKeyDown = (e: ReactKeyboardEvent<HTMLTextAreaElement>) => {
    if (panelOpen) {
      // The panel's own Esc layer: it closes the panel and nothing behind it.
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        setDismissed(tokenKey);
        return;
      }
      if (e.key === "ArrowDown") {
        e.preventDefault();
        setHighlight((h) => (h + 1) % suggestions.length);
        return;
      }
      if (e.key === "ArrowUp") {
        e.preventDefault();
        setHighlight((h) => (h - 1 + suggestions.length) % suggestions.length);
        return;
      }
      // Not while an IME is composing: its Enter accepts the candidate being typed after the @.
      if ((e.key === "Enter" || e.key === "Tab") && !e.nativeEvent.isComposing) {
        e.preventDefault();
        if (active) pick(active);
        return;
      }
    }
    // Enter sends; Shift+Enter breaks the line. The isComposing guard keeps an IME's
    // candidate-accepting Enter from sending the raw pinyin.
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      void send();
    }
  };

  // A copy or a cut of text that holds mentions writes the clipboard itself: the browser keeps
  // what a handler puts there only when the event is cancelled, and then writes nothing of its
  // own, so the plain text goes on beside the mentions. The cut's delete follows as one native
  // edit, as the browser's own cut would have been, so Ctrl+Z undoes it.
  const onCopyOrCut = (e: ReactClipboardEvent<HTMLTextAreaElement>) => {
    const el = e.currentTarget;
    const { selectionStart: from, selectionEnd: to } = el;
    const clip = draftSlice(draft, from, to);
    if (clip.mentions.length === 0) return;
    e.preventDefault();
    e.clipboardData.setData("text/plain", clip.text);
    e.clipboardData.setData(MENTION_CLIP_TYPE, serializeClip(clip));
    if (e.type !== "cut" || document.execCommand?.("delete")) return;
    takeEdit(draftApplyEdit(draft, el.value.slice(0, from) + el.value.slice(to), from), el.value);
  };

  // A paste or a drop: the clip's mentions, held until the box reports the insertion.
  const expectClip = (inputType: string, data: DataTransfer) => {
    const clip = parseClip(data.getData(MENTION_CLIP_TYPE), data.getData("text/plain"), labelOf);
    incoming.current = clip === null ? null : { inputType, clip };
  };

  // A drag keeps the browser's own `text/plain` and adds the mentions beside it.
  const onDragStart = (e: ReactDragEvent<HTMLTextAreaElement>) => {
    const el = e.currentTarget;
    const clip = draftSlice(draft, el.selectionStart, el.selectionEnd);
    if (clip.mentions.length > 0) e.dataTransfer.setData(MENTION_CLIP_TYPE, serializeClip(clip));
  };

  const rows: Array<{ c: MentionCandidate; i: number; head: boolean }> = suggestions.map(
    (c, i) => ({ c, i, head: i === 0 || suggestions[i - 1]!.kind !== c.kind }),
  );

  return (
    <div className="shrink-0 border-t border-border pt-3">
      <div className="flex items-end gap-2">
        <div className="relative min-w-0 flex-1">
            {panelOpen && (
              <div
                id={listId}
                role="listbox"
                aria-label={S.company.channels.mentionPanel}
                className="pk-dropdown-menu-content absolute bottom-full left-0 z-50 mb-1 max-h-72 w-80 max-w-full overflow-y-auto"
              >
                {rows.map(({ c, i, head }) => (
                  <div key={c.principal}>
                    {head && (
                      <div className="px-2 py-1.5 text-xs font-medium text-muted-foreground">
                        {kindTitle(c.kind)}
                      </div>
                    )}
                    {/* An option, not a menu item: the row must not take focus from the box
                        (mouse-down is swallowed) and the walk is the box's own. */}
                    <button
                      type="button"
                      role="option"
                      id={`${listId}-${c.principal}`}
                      aria-selected={i === highlight}
                      onMouseDown={(e) => e.preventDefault()}
                      onMouseEnter={() => setHighlight(i)}
                      onClick={() => pick(c)}
                      className={`flex w-full items-center justify-between gap-3 rounded-md px-2 py-1.5 text-left text-sm ${
                        i === highlight ? "bg-accent text-accent-foreground" : ""
                      }`}
                    >
                      <span className="min-w-0 truncate">
                        <PrincipalChip principal={c.principal} names={names} />
                      </span>
                      <span className="shrink-0 text-xs text-muted-foreground">
                        {c.kind === "all"
                          ? S.company.channels.mentionAllDesc
                          : c.kind === "employee"
                            ? (c.detail ?? "")
                            : ""}
                      </span>
                    </button>
                  </div>
                ))}
              </div>
            )}
            <div className="relative rounded-lg bg-background">
              <div
                ref={layerRef}
                aria-hidden
                className={`pointer-events-none absolute inset-0 overflow-hidden whitespace-pre-wrap break-words border-transparent text-transparent ${BOX_METRICS}`}
              >
                {segments.map((seg, i) =>
                  seg.mention ? (
                    <span
                      key={i}
                      data-mention=""
                      className="rounded-sm bg-foreground/10 ring-2 ring-foreground/10"
                    >
                      {seg.text}
                    </span>
                  ) : (
                    <span key={i}>{seg.text}</span>
                  ),
                )}
                {/* A trailing newline only takes a line in the layer when something follows it. */}
                {"\u200b"}
              </div>
              <textarea
                ref={inputRef}
                rows={1}
                value={text}
                placeholder={S.company.channels.placeholder}
                aria-label={S.company.channels.placeholder}
                aria-autocomplete="list"
                aria-expanded={panelOpen}
                aria-controls={panelOpen ? listId : undefined}
                aria-activedescendant={
                  panelOpen && active ? `${listId}-${active.principal}` : undefined
                }
                disabled={sending}
                autoComplete="off"
                data-1p-ignore
                onBlur={() => {
                  if (panelOpen) setDismissed(tokenKey);
                }}
                onChange={(e) => {
                  const value = e.target.value;
                  // The end of the selection: an undo, a redo or a drop leaves what it inserted
                  // selected, and the insertion ends there.
                  const at = e.target.selectionEnd;
                  const { inputType } = e.nativeEvent as InputEvent;
                  setHighlight(0);
                  // A drag within the box deletes (deleteByDrag) before it inserts, so a clip
                  // waits for the insertion its paste or drop announced.
                  const pending = incoming.current;
                  const clip =
                    pending !== null && pending.inputType === inputType ? pending.clip : null;
                  if (clip !== null) incoming.current = null;
                  const base = composingFrom.current;
                  if (base === null && inputType !== "historyUndo" && inputType !== "historyRedo") {
                    const pasted = clip === null ? null : draftApplyClip(draft, value, at, clip);
                    takeEdit(pasted ?? draftApplyEdit(draft, value, at), value);
                    return;
                  }
                  setDraft(
                    base !== null
                      ? draftFollowEdit(base, value, at)
                      : (draftRecall(draftHistory.current, value) ??
                          draftFollowEdit(draft, value, at)),
                  );
                  setCaret(at);
                  focusAt.current = at;
                }}
                onCompositionStart={() => {
                  composingFrom.current = draft;
                }}
                onCompositionEnd={(e) => {
                  const base = composingFrom.current;
                  composingFrom.current = null;
                  if (base === null) return;
                  const el = e.currentTarget;
                  takeEdit(draftApplyEdit(base, el.value, el.selectionEnd), el.value);
                }}
                onSelect={(e) => {
                  if (composingFrom.current !== null) return;
                  const el = e.currentTarget;
                  const backward = el.selectionDirection === "backward";
                  const snapped = draftSnapSelection(
                    draft,
                    { start: el.selectionStart, end: el.selectionEnd, backward },
                    POINTER_SELECT.has(e.nativeEvent.type) ? null : focusAt.current,
                  );
                  if (snapped.start !== el.selectionStart || snapped.end !== el.selectionEnd) {
                    el.setSelectionRange(snapped.start, snapped.end, el.selectionDirection);
                  }
                  focusAt.current = backward ? snapped.start : snapped.end;
                  setCaret(snapped.end);
                }}
                onCopy={onCopyOrCut}
                onCut={onCopyOrCut}
                onPaste={(e) => expectClip("insertFromPaste", e.clipboardData)}
                onDragStart={onDragStart}
                onDrop={(e) => expectClip("insertFromDrop", e.dataTransfer)}
                onScroll={syncLayer}
                onKeyDown={onKeyDown}
                className={`relative block max-h-40 min-h-10 w-full resize-none border-input bg-transparent placeholder:text-muted-foreground focus:border-ring focus:ring-3 focus:ring-ring/30 focus:outline-none disabled:opacity-60 dark:bg-input-fill/30 ${BOX_METRICS}`}
              />
            </div>
        </div>
        {/* `items-end` on the row plus a fixed height here: the button stays welded to the
            box's bottom edge as the box grows for a multi-line draft. */}
        <Button
          className="h-10 shrink-0"
          disabled={sending || text.trim() === ""}
          onClick={() => void send()}
        >
          {sending ? <Spinner /> : <SendHorizontalIcon />}
          {S.company.channels.send}
        </Button>
      </div>
    </div>
  );
}
