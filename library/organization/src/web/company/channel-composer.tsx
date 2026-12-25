/**
 * A channel's composer: the kit's PromptInput (Enter sends, Shift+Enter breaks the line, an
 * IME's accepting Enter never sends; the box grows with the draft, then scrolls) and the `@`
 * autocomplete — the kit's Combobox list, anchored to the composer, listing the channel's own
 * members (employees with their titles, then people, then everyone) ranked against what was
 * typed, by id or by name. The arrow keys walk it from the box, Enter or Tab picks, Escape or a
 * click elsewhere dismisses it for that token until it changes.
 *
 * A pick writes the name the message will render (`@Ada Lovelace`), not the id the server
 * resolves: the draft tracks each picked mention as a range and the send converts it back
 * (mention-draft.ts has the rules). A mention is one block — an edit that reaches into it
 * takes all of it, and the caret steps over it — tinted the way a sent chip is by a layer
 * drawn behind the transparent textarea with the textarea's own metrics and the text itself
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

import {
  Combobox,
  ComboboxContent,
  ComboboxGroup,
  ComboboxItem,
  ComboboxLabel,
  ComboboxList,
  InputGroupAddon,
  PromptInput,
  PromptInputBody,
  PromptInputSubmit,
  PromptInputTextarea,
  Mention,
} from "@prismshadow/penguin-kit";
import {
  S,
  TEXT_ONLY_BOX,
  currentPlatform,
  isSendShortcut,
  refusePastedFiles,
  useOutsideWords,
  useSendShortcut,
  type OutsideWords,
} from "@prismshadow/penguin-web/internal";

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
  draftFromWire,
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

/** What the empty box says, longest first: with the whole name, then with ever less of it. */
export function channelHints(channel: string): string[] {
  const name = [...channel];
  const lengths = name.map((_, cut) =>
    name
      .slice(0, name.length - cut)
      .join("")
      .trimEnd(),
  );
  return [...new Set(lengths)].map((part, i) =>
    S.company.channels.placeholder(i === 0 ? channel : `${part}…`),
  );
}

export function ChannelComposer({
  channel,
  candidates,
  names,
  initialText = "",
  onTextChange,
  outsideWords,
  onSend,
}: {
  /** The channel's name, which the box's hint addresses. */
  channel: string;
  candidates: readonly MentionCandidate[];
  names: ReadonlyMap<string, string>;
  /** The draft this channel was left with. Read once, at mount. */
  initialText?: string;
  /** Every change of the box's text, the clearing after a send included. */
  onTextChange?: (text: string) => void;
  /** What other devices and windows write into the same draft. */
  outsideWords?: OutsideWords;
  /** Sends the draft; resolves true once it is in the stream (the draft is then cleared). */
  onSend: (text: string) => Promise<boolean>;
}) {
  const labelOf = (wire: string) => mentionLabel(wire, names, S.company.principalAll);
  const [draft, setDraftState] = useState<MentionDraft>(() => draftFromWire(initialText, labelOf));
  const text = draft.text;
  const [caret, setCaret] = useState(text.length);
  // The names can arrive after the box: a kept text nobody has changed yet takes them then.
  const [named, setNamed] = useState(names);
  if (named !== names) {
    setNamed(names);
    if (initialText !== "" && draftWireText(draft) === initialText) {
      const next = draftFromWire(initialText, labelOf);
      setDraftState(next);
      setCaret(next.text.length);
    }
  }
  const setDraft = (next: MentionDraft) => {
    setDraftState(next);
    onTextChange?.(draftWireText(next));
  };
  const [highlight, setHighlight] = useState(0);
  /** The `start:query` token Escape dismissed the panel for; typing on changes the token and reopens it. */
  const [dismissed, setDismissed] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const sendShortcut = useSendShortcut();
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const layerRef = useRef<HTMLDivElement>(null);
  /** The composer's text frame: what the mention list is anchored to. */
  const anchorRef = useRef<HTMLDivElement>(null);
  const listId = useId();
  const hints = useMemo(() => channelHints(channel), [channel]);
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
   * Keeps the highlight layer on the textarea's lines: the textarea's own box metrics (the kit
   * sets them), its scroll offset, and the width a vertical scrollbar takes once the draft
   * outgrows the cap — the layer has none of its own, so without the extra padding it would
   * wrap a few characters later than the box.
   */
  const syncLayer = () => {
    const el = inputRef.current;
    const layer = layerRef.current;
    if (!el || !layer) return;
    const cs = getComputedStyle(el);
    const scrollbar = el.offsetWidth - el.clientWidth - 2 * el.clientLeft;
    Object.assign(layer.style, {
      top: `${el.offsetTop}px`,
      left: `${el.offsetLeft}px`,
      width: `${el.offsetWidth}px`,
      height: `${el.offsetHeight}px`,
      padding: cs.padding,
      paddingRight: scrollbar > 0 ? `calc(${cs.paddingRight} + ${scrollbar}px)` : cs.paddingRight,
      borderWidth: cs.borderWidth,
      font: cs.font,
      letterSpacing: cs.letterSpacing,
      lineHeight: cs.lineHeight,
      tabSize: cs.tabSize,
    });
    layer.scrollTop = el.scrollTop;
  };

  // The kit's textarea grows with its content; the layer follows every size it takes.
  useLayoutEffect(() => {
    syncLayer();
  }, [text]);
  useEffect(() => {
    const el = inputRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => syncLayer());
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useLayoutEffect(() => {
    draftRef.current = draft;
    draftHistory.current = draftRemember(draftHistory.current, draft);
    const at = pendingCaret.current;
    if (at !== null) {
      pendingCaret.current = null;
      inputRef.current?.setSelectionRange(at, at);
    }
  }, [draft]);

  const outside = useOutsideWords(outsideWords, inputRef, {
    leaving: sending,
    show: (next) => {
      setDraftState({ text: next, mentions: [] });
      setCaret(next.length);
    },
    // A picked mention reads another way here than in the stored text, whose places don't fit
    // then. The words stay stored, and stand in the box when the channel is opened again.
    canShow: (next) => next === "" || draft.mentions.length === 0,
  });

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
    // While an input method is composing the name after the @, the keys are its own.
    if (panelOpen && !e.nativeEvent.isComposing) {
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
      if ((e.key === "Enter" && !e.shiftKey) || e.key === "Tab") {
        e.preventDefault();
        if (active) pick(active);
        return;
      }
    }
    // The Enter that sends (`sends`, below) does so through the PromptInput's own submit.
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

  // The suggestions by kind, each run under its kind's label.
  const groups: Array<{ kind: MentionKind; items: Array<{ c: MentionCandidate; i: number }> }> = [];
  suggestions.forEach((c, i) => {
    const last = groups[groups.length - 1];
    if (last !== undefined && last.kind === c.kind) last.items.push({ c, i });
    else groups.push({ kind: c.kind, items: [{ c, i }] });
  });
  const optionId = (c: MentionCandidate) => `${listId}-${c.principal}`;

  return (
    <PromptInput
      // The raised card, as the chat composer (one composer across the app).
      variant="raised"
      className="shrink-0"
      {...TEXT_ONLY_BOX}
      onSubmit={() => send()}
    >
      <PromptInputBody>
        {/* The layer and the box share this frame; the list hangs off it. */}
        <div ref={anchorRef} className="relative flex min-w-0 flex-1">
          <div
            ref={layerRef}
            aria-hidden
            className="pointer-events-none absolute overflow-hidden border-transparent whitespace-pre-wrap break-words text-transparent"
          >
            {segments.map((seg, i) =>
              seg.mention ? (
                <Mention key={i} variant="backdrop" data-mention="">
                  {seg.text}
                </Mention>
              ) : (
                <span key={i}>{seg.text}</span>
              ),
            )}
            {/* A trailing newline only takes a line in the layer when something follows it. */}
            {"\u200b"}
          </div>
          <PromptInputTextarea
            ref={inputRef}
            value={text}
            hints={hints}
            aria-label={S.company.channels.placeholder(channel)}
            // The kit has no mention autocomplete for PromptInput. The box stays a textbox (a
            // textarea may not take role=combobox) and names the list below while it is open.
            aria-autocomplete="list"
            aria-controls={panelOpen ? listId : undefined}
            aria-activedescendant={panelOpen && active ? optionId(active) : undefined}
            disabled={sending}
            autoComplete="off"
            data-1p-ignore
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
                  : (draftRecall(draftHistory.current, value) ?? draftFollowEdit(draft, value, at)),
              );
              setCaret(at);
              focusAt.current = at;
            }}
            onCompositionStart={() => {
              composingFrom.current = draft;
              outside.composition.onCompositionStart();
            }}
            onCompositionEnd={(e) => {
              const base = composingFrom.current;
              composingFrom.current = null;
              outside.composition.onCompositionEnd();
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
            onPaste={(e) => {
              refusePastedFiles(e);
              expectClip("insertFromPaste", e.clipboardData);
            }}
            onDragStart={onDragStart}
            onDrop={(e) => expectClip("insertFromDrop", e.dataTransfer)}
            onScroll={syncLayer}
            onKeyDown={onKeyDown}
            sends={(e) => isSendShortcut(e.nativeEvent, sendShortcut, currentPlatform())}
            onBlur={() => {
              if (panelOpen) setDismissed(tokenKey);
            }}
            rows={1}
            // The kit's transparent top border is the top inset; this is the matching bottom one.
            className="relative min-h-0 pb-3"
          />
        </div>
      </PromptInputBody>
      {/* The composer has no toolbar, so it has no footer row either: Send sits at the end of the
          text's own row (pinned to its last line as the text grows), and the box rests one line
          tall. */}
      <InputGroupAddon align="inline-end" className="me-0 self-end py-1.75 pe-1.75">
        <PromptInputSubmit status={sending ? "submitted" : "ready"} />
      </InputGroupAddon>
      {/* The kit's Combobox list, opened and walked from the box: the box keeps the focus, its
          arrow keys move the highlight, and the list is anchored to the composer. */}
      <Combobox
        open={panelOpen}
        onOpenChange={(open) => {
          if (!open) setDismissed(tokenKey);
        }}
        items={suggestions}
        filter={null}
        value={null}
        onValueChange={(c: MentionCandidate | null) => {
          if (c !== null) pick(c);
        }}
        itemToStringLabel={(c: MentionCandidate) => c.principal}
      >
        <ComboboxContent
          anchor={anchorRef}
          side="top"
          align="start"
          initialFocus={false}
          finalFocus={false}
          className="w-80 min-w-0"
        >
          <ComboboxList id={listId} aria-label={S.company.channels.mentionPanel}>
            {groups.map((g) => (
              <ComboboxGroup key={g.kind}>
                <ComboboxLabel>{kindTitle(g.kind)}</ComboboxLabel>
                {g.items.map(({ c, i }) => (
                  <ComboboxItem
                    key={c.principal}
                    value={c}
                    // The walk is the box's own (the focus stays in it), so the option's id, which
                    // the box's aria-activedescendant names, and the highlight are set from here.
                    {...{ id: optionId(c), "data-highlighted": i === highlight ? "" : undefined }}
                    // The box keeps the focus: a pointer pick must not take it.
                    onMouseDown={(e) => e.preventDefault()}
                    onMouseEnter={() => setHighlight(i)}
                    className="gap-3"
                  >
                    <PrincipalChip principal={c.principal} names={names} />
                    <span className="ms-auto shrink-0 text-xs text-muted-foreground">
                      {c.kind === "all"
                        ? S.company.channels.mentionAllDesc
                        : c.kind === "employee"
                          ? (c.detail ?? "")
                          : ""}
                    </span>
                  </ComboboxItem>
                ))}
              </ComboboxGroup>
            ))}
          </ComboboxList>
        </ComboboxContent>
      </Combobox>
    </PromptInput>
  );
}
